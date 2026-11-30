"""
Geo-Temporal & Seasonal Anomaly Validator.
Combines deterministic ornithological rules (future dates, valid Earth/regional bounds,
migratory season consistency) with a scikit-learn IsolationForest fitted on historical
approved sightings from public.sightings.
"""

import math
from datetime import datetime, timedelta, timezone

import numpy as np
from sklearn.ensemble import IsolationForest

from app.domain import SightingRecord, ValidatorResult

# Primary Birdify study corridor: Baja California Peninsula & NW Mexico (with broad tolerance)
REGIONAL_LAT_BOUNDS = (18.0, 33.5)
REGIONAL_LON_BOUNDS = (-118.5, -104.0)


class GeoTemporalAnomalyValidator:
    name = "geo_temporal_anomaly"
    weight = 0.30

    def __init__(self, reference_frequencies: list[dict] | None = None) -> None:
        self._iso_forest: IsolationForest | None = None
        self._species_months: dict[str, set[int]] = {}
        if reference_frequencies:
            self.fit_from_frequencies(reference_frequencies)

    def fit_from_frequencies(self, rows: list[dict]) -> None:
        features: list[list[float]] = []
        species_months: dict[str, set[int]] = {}

        for r in rows:
            lat = float(r.get("lat_bucket", 24.1))
            lon = float(r.get("lon_bucket", -110.3))
            month = int(r.get("month_num", 1))
            cnt = max(int(r.get("sighting_count", 1)), 1)
            bird_id = str(r.get("bird_id", ""))

            species_months.setdefault(bird_id, set()).add(month)
            angle = 2.0 * math.pi * (month / 12.0)
            for _ in range(min(cnt, 10)):
                features.append([lat, lon, math.sin(angle), math.cos(angle)])

        self._species_months = species_months
        if len(features) >= 12:
            X = np.asarray(features, dtype=np.float64)
            model = IsolationForest(n_estimators=80, contamination=0.08, random_state=42)
            model.fit(X)
            self._iso_forest = model

    def applies_to(self, _sighting: SightingRecord) -> bool:
        return True

    def validate(self, sighting: SightingRecord) -> ValidatorResult:
        now = datetime.now(timezone.utc)
        obs_dt = (
            sighting.sighting_date
            if sighting.sighting_date.tzinfo
            else sighting.sighting_date.replace(tzinfo=timezone.utc)
        )

        # Rule 1: Future timestamp > 24h ahead is physically impossible
        if obs_dt > now + timedelta(hours=24):
            return ValidatorResult(
                validator_name=self.name,
                score=0.05,
                weight=self.weight,
                details={"reason": "FUTURE_SIGHTING_DATE"},
            )

        month = obs_dt.month
        season_text = (sighting.season or "").lower()
        score = 0.90
        flags: list[str] = []

        # Rule 2: Migratory phenology consistency
        if "invierno" in season_text and "residente" not in season_text:
            if month in (6, 7, 8):
                score -= 0.35
                flags.append("OUT_OF_WINTER_MIGRATION_WINDOW")
        elif "verano" in season_text and "residente" not in season_text:
            if month in (12, 1, 2):
                score -= 0.30
                flags.append("OUT_OF_SUMMER_BREEDING_WINDOW")

        # Rule 3: Geographic plausibility & IsolationForest anomaly score
        if sighting.latitude is not None and sighting.longitude is not None:
            lat, lon = float(sighting.latitude), float(sighting.longitude)
            if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0.0 and lon == 0.0):
                return ValidatorResult(
                    validator_name=self.name,
                    score=0.10,
                    weight=self.weight,
                    details={"reason": "INVALID_OR_NULL_ISLAND_COORDINATES", "coords": [lat, lon]},
                )

            in_corridor = (
                REGIONAL_LAT_BOUNDS[0] <= lat <= REGIONAL_LAT_BOUNDS[1]
                and REGIONAL_LON_BOUNDS[0] <= lon <= REGIONAL_LON_BOUNDS[1]
            )
            if not in_corridor:
                score -= 0.48
                flags.append("OUTSIDE_REGIONAL_DISTRIBUTION_CORRIDOR")

            if self._iso_forest is not None and in_corridor:
                angle = 2.0 * math.pi * (month / 12.0)
                sample = np.asarray(
                    [[lat, lon, math.sin(angle), math.cos(angle)]], dtype=np.float64
                )
                raw_decision = float(self._iso_forest.decision_function(sample)[0])
                if raw_decision < -0.05:
                    score -= 0.22
                    flags.append("ISOLATION_FOREST_SPATIOTEMPORAL_OUTLIER")

        final_score = round(max(0.05, min(0.98, score)), 3)
        return ValidatorResult(
            validator_name=self.name,
            score=final_score,
            weight=self.weight,
            details={"month": month, "flags": flags},
        )
