"""
Local Text Quality & Anti-Spam Validator (100% local, $0 API cost).
Combines structural heuristics (URL spam, character repetition, keyboard mashing)
with a scikit-learn TF-IDF + LogisticRegression classifier trained on Spanish
ornithological field notes vs spam/noise examples.
"""

import re
import unicodedata

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline

from app.domain import SightingRecord, ValidatorResult

VALID_FIELD_NOTES = [
    "Ejemplar adulto posado en cardón al amanecer cerca del estero.",
    "Pareja forrajeando entre manglares durante la marea baja.",
    "Macho territorial exhibiendo plumaje brillante en el oasis serrano.",
    "Grupo de cinco individuos descansando sobre la barra de arena costera.",
    "Ave rapaz planeando sobre el acantilado y lanzándose a pescar.",
    "Observado alimentándose de néctar en flores silvestres del arroyo.",
    "Canto matutino claro entre mezquites y paloverdes del sendero.",
    "Individuo juvenil en plumaje de transición cerca de la laguna costera.",
    "Vuelo rasante sobre el mar siguiendo cardúmenes en Bahía de La Paz.",
    "Avistamiento al atardecer en zona urbana arbolada, comportamiento tranquilo.",
    "[Costa] @ Balandra - Garza buscando crustáceos en aguas someras.",
    "[Bosque] @ Sierra de la Laguna - Colibrí activo junto al manantial.",
]

SPAM_NOISE_NOTES = [
    "compra seguidores gratis gana dinero rapido bitcoin casino online",
    "asdfghjkl qwertyuiop zxcvbnm 1234567890",
    "test test prueba 123 hola jajaja lololol",
    "oferta exclusiva haz clic en el enlace promo descuento",
    "xxxxxx yyyyyy zzzzzz aaaaaaa bbbbbbb",
    "ave falsa inventada dinosaurio volador broma troll",
    "vende criptomonedas gratis telegram whatsapp click aqui",
    "000000 999999 ?????? !!!!!!!",
]

URL_PATTERN = re.compile(r"https?://|www\.|\.ru\b|\.xyz\b|t\.me/", re.IGNORECASE)
REPEATED_CHAR_PATTERN = re.compile(r"(.)\1{5,}")


def normalize_description(raw: str | None) -> str:
    if not raw:
        return ""
    cleaned = unicodedata.normalize("NFKC", raw).strip()
    return re.sub(r"\s+", " ", cleaned)


class TextQualityValidator:
    name = "text_quality"
    weight = 0.20

    def __init__(self) -> None:
        texts = VALID_FIELD_NOTES + SPAM_NOISE_NOTES
        labels = [1] * len(VALID_FIELD_NOTES) + [0] * len(SPAM_NOISE_NOTES)
        self._clf: Pipeline = Pipeline(
            [
                ("tfidf", TfidfVectorizer(ngram_range=(1, 2), lowercase=True)),
                ("lr", LogisticRegression(C=2.0, random_state=42)),
            ]
        )
        self._clf.fit(texts, labels)

    def applies_to(self, _sighting: SightingRecord) -> bool:
        return True

    def validate(self, sighting: SightingRecord) -> ValidatorResult:
        text = normalize_description(sighting.description)
        if not text:
            return ValidatorResult(
                validator_name=self.name,
                score=0.68,
                weight=self.weight,
                details={"reason": "EMPTY_DESCRIPTION_NEUTRAL"},
            )

        flags: list[str] = []
        penalty = 0.0

        if URL_PATTERN.search(text):
            penalty += 0.65
            flags.append("CONTAINS_SUSPICIOUS_URL")

        if REPEATED_CHAR_PATTERN.search(text):
            penalty += 0.45
            flags.append("EXCESSIVE_CHARACTER_REPETITION")

        alpha_chars = [c for c in text.lower() if c.isalpha()]
        if len(alpha_chars) >= 6:
            vowels = sum(1 for c in alpha_chars if c in "aeiouáéíóúü")
            vowel_ratio = vowels / len(alpha_chars)
            if vowel_ratio < 0.15 or vowel_ratio > 0.85:
                penalty += 0.50
                flags.append("KEYBOARD_MASH_VOWEL_RATIO")

        if len(text) < 6:
            penalty += 0.25
            flags.append("VERY_SHORT_NOTE")

        ml_prob = float(self._clf.predict_proba([text])[0][1])
        combined = max(0.05, min(0.98, ml_prob * 0.85 + 0.15 - penalty))

        return ValidatorResult(
            validator_name=self.name,
            score=round(combined, 3),
            weight=self.weight,
            details={
                "normalized_length": len(text),
                "ml_legitimacy_prob": round(ml_prob, 3),
                "flags": flags,
            },
        )
