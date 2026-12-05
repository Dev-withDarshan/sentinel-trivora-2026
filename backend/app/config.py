from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    sentinel_mode: str = "autonomous"  # "autonomous" | "assisted"
    telemetry_interval_sec: float = 1.5
    sentinel_db_path: str = "sentinel_memory.db"


settings = Settings()
