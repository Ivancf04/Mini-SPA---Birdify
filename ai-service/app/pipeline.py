from app.domain import PipelineVerdict, SightingRecord, ValidatorResult
from app.validators.base import SightingValidator

APPROVED_THRESHOLD = 0.70
FLAGGED_THRESHOLD = 0.40


def evaluate_sighting(
    sighting: SightingRecord,
    validators: list[SightingValidator],
    model_version: str = "birdify-ai-tf-v1.0",
) -> PipelineVerdict:
    applicable = [v for v in validators if v.applies_to(sighting)]
    results: list[ValidatorResult] = [v.validate(sighting) for v in applicable]

    total_weight = sum(r.weight for r in results) or 1.0
    weighted_score = sum(r.score * r.weight for r in results) / total_weight
    confidence = round(max(0.0, min(1.0, weighted_score)), 3)

    if confidence >= APPROVED_THRESHOLD:
        status = "approved"
    elif confidence >= FLAGGED_THRESHOLD:
        status = "flagged"
    else:
        status = "rejected"

    score_by_name = {r.validator_name: r.score for r in results}
    details = {r.validator_name: r.details for r in results}

    return PipelineVerdict(
        status=status,
        confidence=confidence,
        model_version=model_version,
        species_score=score_by_name.get("image_species"),
        anomaly_score=score_by_name.get("geo_temporal_anomaly"),
        text_score=score_by_name.get("text_quality"),
        details=details,
    )
