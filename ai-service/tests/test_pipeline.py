from datetime import datetime, timedelta, timezone

from app.domain import SightingRecord, ValidatorResult
from app.pipeline import evaluate_sighting
from app.validators.anomaly import GeoTemporalAnomalyValidator
from app.validators.text_quality import TextQualityValidator


class FakeValidator:
    def __init__(self, name: str, weight: float, score: float, applicable: bool = True) -> None:
        self.name = name
        self.weight = weight
        self._score = score
        self._applicable = applicable

    def applies_to(self, _s: SightingRecord) -> bool:
        return self._applicable

    def validate(self, _s: SightingRecord) -> ValidatorResult:
        return ValidatorResult(self.name, self._score, self.weight, {"fake": True})


def make_sighting(**overrides) -> SightingRecord:
    defaults = {
        "id": "s-1",
        "bird_id": "b-1",
        "common_name": "Colibrí de Xantus",
        "scientific_name": "Basilinna xantusii",
        "season": "Todo el año (Residente)",
        "description": "Macho adulto forrajeando en flores del oasis de San José del Cabo.",
        "latitude": 23.06,
        "longitude": -109.70,
        "photo_url": None,
        "sighting_date": datetime.now(timezone.utc) - timedelta(hours=2),
    }
    defaults.update(overrides)
    return SightingRecord(**defaults)


def test_pipeline_verdict_thresholds_and_weight_redistribution():
    s = make_sighting()

    approved = evaluate_sighting(
        s,
        [
            FakeValidator("image_species", 0.5, 0.10, applicable=False),
            FakeValidator("geo_temporal_anomaly", 0.3, 0.90),
            FakeValidator("text_quality", 0.2, 0.85),
        ],
    )
    assert approved.status == "approved"
    assert approved.species_score is None
    assert approved.confidence >= 0.85

    flagged = evaluate_sighting(
        s,
        [
            FakeValidator("image_species", 0.5, 0.45),
            FakeValidator("geo_temporal_anomaly", 0.3, 0.65),
            FakeValidator("text_quality", 0.2, 0.55),
        ],
    )
    assert flagged.status == "flagged"

    rejected = evaluate_sighting(
        s,
        [
            FakeValidator("image_species", 0.5, 0.15),
            FakeValidator("geo_temporal_anomaly", 0.3, 0.20),
            FakeValidator("text_quality", 0.2, 0.10),
        ],
    )
    assert rejected.status == "rejected"


def test_local_text_validator_distinguishes_field_notes_from_spam():
    tv = TextQualityValidator()

    legit = tv.validate(
        make_sighting(
            description="Pareja de águilas pescadoras posadas junto al manglar de Balandra."
        )
    )
    assert legit.score >= 0.72

    spam = tv.validate(
        make_sighting(description="COMPRA BITCOIN GRATIS http://promo-spam.xyz haz clic ahora")
    )
    assert spam.score < 0.35
    assert "CONTAINS_SUSPICIOUS_URL" in spam.details["flags"]


def test_anomaly_validator_catches_future_dates_and_out_of_corridor_coords():
    av = GeoTemporalAnomalyValidator(
        reference_frequencies=[
            {
                "bird_id": "b-1",
                "lat_bucket": 24.0,
                "lon_bucket": -110.5,
                "month_num": m,
                "sighting_count": 3,
            }
            for m in range(1, 13)
        ]
    )

    valid_bcs = av.validate(make_sighting(latitude=24.16, longitude=-110.31))
    assert valid_bcs.score >= 0.80

    antarctica = av.validate(make_sighting(latitude=-78.0, longitude=15.0))
    assert antarctica.score < 0.50
    assert "OUTSIDE_REGIONAL_DISTRIBUTION_CORRIDOR" in antarctica.details["flags"]

    future = av.validate(
        make_sighting(sighting_date=datetime.now(timezone.utc) + timedelta(days=5))
    )
    assert future.score <= 0.10
