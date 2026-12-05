from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parent.parent.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    ai_provider: str = "gemini"  # "gemini" | "adaption"
    adaption_api_key: str = ""
    adaption_model: str = "stack/sentinel-investigator"
    sentinel_env: str = "local"  # "local" | "cloud"
    sentinel_cors_origins: str = ""
    sentinel_mode: str = "autonomous"  # Simulation Sandbox mode: "autonomous" | "assisted"
    telemetry_interval_sec: float = 1.5
    sentinel_db_path: str = "sentinel_memory.db"
    sentinel_operator_token: str = ""
    live_lab_order_port: int = 8001
    live_lab_payment_port: int = 8002


settings = Settings()
