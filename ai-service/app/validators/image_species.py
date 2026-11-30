"""
Image & Species Classifier Validator using TensorFlow + TF Hub (Google AIY Birds V1 MobileNetV2).
Downloads the sighting image, preprocesses to 224x224 normalized RGB tensor, runs MobileNet
inference across ~965 bird taxa, and verifies taxonomic consistency against reported species.
Gracefully degrades to image-integrity checks if TensorFlow runtime or species label is absent.
"""

from io import BytesIO

import httpx
import numpy as np
from PIL import Image

from app.domain import SightingRecord, ValidatorResult

try:
    import tensorflow as tf  # type: ignore
    import tensorflow_hub as hub  # type: ignore

    TF_AVAILABLE = True
except ImportError:
    tf = None
    hub = None
    TF_AVAILABLE = False


class ImageSpeciesValidator:
    name = "image_species"
    weight = 0.50

    def __init__(self, model_url: str, labels_url: str, timeout_s: float = 8.0) -> None:
        self.model_url = model_url
        self.labels_url = labels_url
        self.timeout_s = timeout_s
        self._layer = None
        self._labels: dict[int, str] = {}
        self._load_attempted = False

    def applies_to(self, sighting: SightingRecord) -> bool:
        return bool(sighting.photo_url and sighting.photo_url.startswith("http"))

    def _ensure_tf_model(self) -> None:
        if self._load_attempted or not TF_AVAILABLE:
            return
        self._load_attempted = True
        try:
            self._layer = hub.KerasLayer(self.model_url)
            resp = httpx.get(self.labels_url, timeout=self.timeout_s)
            if resp.status_code == 200:
                for line in resp.text.splitlines()[1:]:
                    parts = line.split(",", 1)
                    if len(parts) == 2 and parts[0].isdigit():
                        self._labels[int(parts[0])] = parts[1].strip().lower()
        except Exception:
            self._layer = None

    def _fetch_image(self, url: str) -> Image.Image | None:
        try:
            resp = httpx.get(url, timeout=self.timeout_s, follow_redirects=True)
            if resp.status_code != 200 or len(resp.content) < 512:
                return None
            img = Image.open(BytesIO(resp.content)).convert("RGB")
            return img
        except Exception:
            return None

    def validate(self, sighting: SightingRecord) -> ValidatorResult:
        assert sighting.photo_url is not None
        img = self._fetch_image(sighting.photo_url)
        if img is None:
            return ValidatorResult(
                validator_name=self.name,
                score=0.35,
                weight=self.weight,
                details={"reason": "IMAGE_UNREACHABLE_OR_CORRUPT", "tf_active": TF_AVAILABLE},
            )

        width, height = img.size
        if width < 80 or height < 80:
            return ValidatorResult(
                validator_name=self.name,
                score=0.25,
                weight=self.weight,
                details={"reason": "IMAGE_RESOLUTION_TOO_LOW", "size": [width, height]},
            )

        self._ensure_tf_model()

        # Full TensorFlow Hub MobileNetV2 inference when available
        if self._layer is not None and tf is not None:
            resized = img.resize((224, 224))
            arr = np.asarray(resized, dtype=np.float32) / 255.0
            tensor = tf.expand_dims(arr, axis=0)
            probs = np.squeeze(self._layer(tensor).numpy())
            top_indices = np.argsort(probs)[::-1][:5]

            target_sci = sighting.scientific_name.lower().strip()
            genus = target_sci.split(" ")[0] if target_sci else ""
            species_in_labelmap = any(target_sci in lbl for lbl in self._labels.values())

            top_predictions = [
                {
                    "label": self._labels.get(int(idx), f"class_{idx}"),
                    "prob": round(float(probs[idx]), 4),
                }
                for idx in top_indices
            ]

            for pred in top_predictions:
                if target_sci and target_sci in pred["label"]:
                    score = min(0.98, 0.72 + float(pred["prob"]) * 0.4)
                    return ValidatorResult(
                        validator_name=self.name,
                        score=round(score, 3),
                        weight=self.weight,
                        details={"match": "exact_species", "top": top_predictions[:3]},
                    )
                if genus and genus in pred["label"]:
                    return ValidatorResult(
                        validator_name=self.name,
                        score=0.78,
                        weight=self.weight,
                        details={"match": "genus_match", "top": top_predictions[:3]},
                    )

            # Background class (index 964 = non-bird background in AIY Birds V1)
            if int(top_indices[0]) == 964 and float(probs[top_indices[0]]) > 0.65:
                return ValidatorResult(
                    validator_name=self.name,
                    score=0.18,
                    weight=self.weight,
                    details={"match": "non_bird_background", "top": top_predictions[:2]},
                )

            fallback_score = 0.45 if species_in_labelmap else 0.76
            return ValidatorResult(
                validator_name=self.name,
                score=fallback_score,
                weight=self.weight,
                details={
                    "match": "species_mismatch"
                    if species_in_labelmap
                    else "regional_species_bird_detected",
                    "top": top_predictions[:3],
                },
            )

        # Lightweight image color/entropy check when running outside Python 3.11 TF container
        arr = np.asarray(img.resize((128, 128)), dtype=np.float32)
        std_dev = float(np.std(arr))
        score = 0.82 if std_dev > 18.0 else 0.35
        return ValidatorResult(
            validator_name=self.name,
            score=score,
            weight=self.weight,
            details={
                "mode": "image_integrity_fallback",
                "size": [width, height],
                "pixel_std": round(std_dev, 2),
            },
        )
