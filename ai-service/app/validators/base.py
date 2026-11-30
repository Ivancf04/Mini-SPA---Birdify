from typing import Protocol

from app.domain import SightingRecord, ValidatorResult


class SightingValidator(Protocol):
    name: str
    weight: float

    def applies_to(self, sighting: SightingRecord) -> bool: ...

    def validate(self, sighting: SightingRecord) -> ValidatorResult: ...
