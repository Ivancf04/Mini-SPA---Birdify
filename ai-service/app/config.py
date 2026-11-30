from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    supabase_url: str = "https://fkeqiaunrfgvkpfuenpp.supabase.co"
    supabase_service_role_key: str = ""
    poll_interval_seconds: int = 15
    batch_size: int = 25
    model_version: str = "birdify-ai-tf-v1.0"
    tfhub_model_url: str = "https://tfhub.dev/google/aiy/vision/classifier/birds_V1/1"
    tfhub_labels_url: str = (
        "https://www.gstatic.com/aihub/tfhub/labelmaps/aiy_birds_V1_labelmap.csv"
    )
    llm_enabled: bool = False
    enable_background_worker: bool = True
