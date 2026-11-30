"""
Optional LLM Text Adapter (DISABLED by default: LLM_ENABLED=false).
Preserved as clean Strategy extension point for future generative LLM enrichment.
"""

from app.domain import SightingRecord, ValidatorResult


class OptionalLlmTextValidator:
    name = "llm_text_optional"
    weight = 0.15

    def __init__(self, enabled: bool = False) -> None:
        self.enabled = enabled

    def applies_to(self, sighting: SightingRecord) -> bool:
        return bool(self.enabled and sighting.description)

    def validate(self, _sighting: SightingRecord) -> ValidatorResult:
        return ValidatorResult(
            validator_name=self.name,
            score=0.80,
            weight=self.weight,
            details={"mode": "disabled_stub"},
        )
