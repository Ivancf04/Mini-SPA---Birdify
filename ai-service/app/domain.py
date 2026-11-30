from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass(frozen=True)
class SightingRecord:
    id: str
    bird_id: str
    common_name: str
    scientific_name: str
    season: str | None
    description: str | None
    latitude: float | None
    longitude: float | None
    photo_url: str | None
    sighting_date: datetime


@dataclass(frozen=True)
class ValidatorResult:
    validator_name: str
    score: float
    weight: float
    details: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class PipelineVerdict:
    status: str  # 'approved' | 'flagged' | 'rejected'
    confidence: float
    model_version: str
    species_score: float | None
    anomaly_score: float | None
    text_score: float | None
    details: dict[str, Any]
