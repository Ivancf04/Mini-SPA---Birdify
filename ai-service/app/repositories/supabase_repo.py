from datetime import datetime, timezone

import httpx

from app.domain import PipelineVerdict, SightingRecord


class SupabaseSightingsRepository:
    def __init__(self, supabase_url: str, service_role_key: str) -> None:
        self.base_url = supabase_url.rstrip("/")
        self.headers = {
            "apikey": service_role_key,
            "Authorization": f"Bearer {service_role_key}",
            "Content-Type": "application/json",
        }

    def fetch_pending_batch(self, limit: int = 25) -> list[SightingRecord]:
        url = (
            f"{self.base_url}/rest/v1/sightings"
            f"?select=id,bird_id,description,latitude,longitude,photo_url,sighting_date,"
            f"birds(common_name,scientific_name,season)"
            f"&validation_status=eq.pending"
            f"&order=created_at.asc&limit={limit}"
        )
        resp = httpx.get(url, headers=self.headers, timeout=10.0)
        resp.raise_for_status()

        records: list[SightingRecord] = []
        for row in resp.json():
            bird = row.get("birds") or {}
            raw_dt = row.get("sighting_date") or datetime.now(timezone.utc).isoformat()
            dt = datetime.fromisoformat(raw_dt.replace("Z", "+00:00"))
            records.append(
                SightingRecord(
                    id=row["id"],
                    bird_id=row["bird_id"],
                    common_name=bird.get("common_name") or "Desconocida",
                    scientific_name=bird.get("scientific_name") or "",
                    season=bird.get("season"),
                    description=row.get("description"),
                    latitude=float(row["latitude"]) if row.get("latitude") is not None else None,
                    longitude=float(row["longitude"]) if row.get("longitude") is not None else None,
                    photo_url=row.get("photo_url"),
                    sighting_date=dt,
                )
            )
        return records

    def fetch_species_zone_frequencies(self) -> list[dict]:
        url = f"{self.base_url}/rest/v1/rpc/analytics_species_zone_frequency"
        resp = httpx.post(url, headers=self.headers, json={}, timeout=10.0)
        if resp.status_code != 200:
            return []
        return resp.json()

    def persist_verdict(self, sighting_id: str, verdict: PipelineVerdict) -> None:
        now_iso = datetime.now(timezone.utc).isoformat()

        patch_url = f"{self.base_url}/rest/v1/sightings?id=eq.{sighting_id}"
        patch_resp = httpx.patch(
            patch_url,
            headers=self.headers,
            json={
                "validation_status": verdict.status,
                "ai_confidence": verdict.confidence,
                "validated_at": now_iso,
            },
            timeout=10.0,
        )
        patch_resp.raise_for_status()

        log_url = f"{self.base_url}/rest/v1/sighting_validations"
        log_resp = httpx.post(
            log_url,
            headers=self.headers,
            json={
                "sighting_id": sighting_id,
                "model_version": verdict.model_version,
                "species_score": verdict.species_score,
                "anomaly_score": verdict.anomaly_score,
                "text_score": verdict.text_score,
                "verdict": verdict.status,
                "details": verdict.details,
            },
            timeout=10.0,
        )
        log_resp.raise_for_status()

    def record_heartbeat(self, model_version: str, processed_count: int) -> None:
        url = f"{self.base_url}/rest/v1/service_heartbeats?on_conflict=service_name"
        headers = {**self.headers, "Prefer": "resolution=merge-duplicates"}
        httpx.post(
            url,
            headers=headers,
            json={
                "service_name": "ai-validator",
                "status": "healthy",
                "model_version": model_version,
                "processed_count": processed_count,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            },
            timeout=8.0,
        )
