import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI
from pydantic import BaseModel

from app.config import Settings
from app.domain import SightingRecord
from app.pipeline import evaluate_sighting
from app.repositories.supabase_repo import SupabaseSightingsRepository
from app.validators.anomaly import GeoTemporalAnomalyValidator
from app.validators.image_species import TF_AVAILABLE, ImageSpeciesValidator
from app.validators.llm_text_adapter import OptionalLlmTextValidator
from app.validators.text_quality import TextQualityValidator

logging.basicConfig(level=logging.INFO, format="[%(asctime)s] %(levelname)s %(message)s")
logger = logging.getLogger("birdify.ai")

settings = Settings()

image_validator = ImageSpeciesValidator(settings.tfhub_model_url, settings.tfhub_labels_url)
anomaly_validator = GeoTemporalAnomalyValidator()
text_validator = TextQualityValidator()
llm_validator = OptionalLlmTextValidator(enabled=settings.llm_enabled)
ALL_VALIDATORS = [image_validator, anomaly_validator, text_validator, llm_validator]

processed_total = 0


def process_pending_once(repo: SupabaseSightingsRepository) -> dict:
    global processed_total
    freqs = repo.fetch_species_zone_frequencies()
    if freqs:
        anomaly_validator.fit_from_frequencies(freqs)

    batch = repo.fetch_pending_batch(settings.batch_size)
    counts = {"approved": 0, "flagged": 0, "rejected": 0}

    for sighting in batch:
        verdict = evaluate_sighting(sighting, ALL_VALIDATORS, settings.model_version)
        repo.persist_verdict(sighting.id, verdict)
        counts[verdict.status] += 1
        processed_total += 1
        logger.info(
            "Validated sighting %s (%s) -> %s (conf=%.3f)",
            sighting.id,
            sighting.common_name,
            verdict.status,
            verdict.confidence,
        )

    repo.record_heartbeat(settings.model_version, processed_total)
    return {"processed": len(batch), "verdicts": counts, "total_lifetime": processed_total}


async def polling_worker() -> None:
    if not settings.supabase_service_role_key:
        logger.warning("SUPABASE_SERVICE_ROLE_KEY not configured; polling worker idle.")
        return

    repo = SupabaseSightingsRepository(settings.supabase_url, settings.supabase_service_role_key)
    while True:
        try:
            await asyncio.to_thread(process_pending_once, repo)
        except Exception as exc:
            logger.error("Worker iteration error: %s", exc)
        await asyncio.sleep(settings.poll_interval_seconds)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = None
    if settings.enable_background_worker and settings.supabase_service_role_key:
        task = asyncio.create_task(polling_worker())
    yield
    if task:
        task.cancel()


app = FastAPI(
    title="Birdify AI Validation Microservice",
    version="1.0.0",
    lifespan=lifespan,
)


class ValidateSightingRequest(BaseModel):
    id: str = "preview-id"
    bird_id: str = "b1000000-0000-0000-0000-000000000001"
    common_name: str
    scientific_name: str
    season: str | None = "Todo el año"
    description: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    photo_url: str | None = None
    sighting_date: datetime | None = None


@app.get("/health")
def health():
    return {
        "ok": True,
        "service": "birdify-ai-validator",
        "model_version": settings.model_version,
        "tensorflow_available": TF_AVAILABLE,
        "processed_total": processed_total,
    }


@app.post("/v1/validate")
def validate_preview(req: ValidateSightingRequest):
    record = SightingRecord(
        id=req.id,
        bird_id=req.bird_id,
        common_name=req.common_name,
        scientific_name=req.scientific_name,
        season=req.season,
        description=req.description,
        latitude=req.latitude,
        longitude=req.longitude,
        photo_url=req.photo_url,
        sighting_date=req.sighting_date or datetime.now(timezone.utc),
    )
    verdict = evaluate_sighting(record, ALL_VALIDATORS, settings.model_version)
    return {"ok": True, "verdict": verdict}


@app.post("/v1/process-pending")
def trigger_batch():
    repo = SupabaseSightingsRepository(settings.supabase_url, settings.supabase_service_role_key)
    summary = process_pending_once(repo)
    return {"ok": True, **summary}
