"""
app/core/config.py
Application-wide settings loaded from environment / .env file.
Phase 5: Added rate-limiting, CORS, and metrics configuration.
"""
from functools import lru_cache
from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # ── Application ───────────────────────────────────────────────
    APP_NAME: str = "q4queue"
    VERSION: str = "0.5.0"
    ENVIRONMENT: str = "development"
    APP_URL: str = "https://app.q4queue.com"
    FRONTEND_URL: str = "https://app.q4queue.com"
    LANDING_URL: str = "https://q4queue.com"
    PUBLIC_API_URL: str = "https://app.q4queue.com"
    BACKEND_INTERNAL_URL: str = "http://backend:8000"
    UPLOAD_DIR: str = "/app/uploads"
    BACKUP_DIR: str = "/app/backups"

    # ── Security ──────────────────────────────────────────────────
    SECRET_KEY: str
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440 # 24 hours
    JWT_ALGORITHM: str = "HS256"
    SUPER_ADMIN_EMAIL: Optional[str] = None
    SUPER_ADMIN_PASSWORD: Optional[str] = None

    # ── PostgreSQL ────────────────────────────────────────────────
    DATABASE_URL: str
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20
    DB_POOL_TIMEOUT: int = 30
    DB_POOL_RECYCLE: int = 1800

    # ── Redis ─────────────────────────────────────────────────────
    REDIS_URL: str = "redis://localhost:6379/0"
    CACHE_DEFAULT_TTL: int = 300 # 5 minutes
    REDIS_POOL_SIZE: int = 20

    # ── Rate Limiting (requests per minute) ───────────────────────
    RATE_LIMIT_LOGIN: int = 10
    RATE_LIMIT_JOIN: int = 30
    RATE_LIMIT_API: int = 120
    RATE_LIMIT_WS: int = 20

    # ── CORS ──────────────────────────────────────────────────────
    CORS_ORIGINS: str = "http://localhost:3000,http://app.localhost:3000,http://localhost:3002,http://app.localhost:3002,http://127.0.0.1:3000,http://127.0.0.1:3002,https://q4queue.com,https://app.q4queue.com"

    # ── Metrics ───────────────────────────────────────────────────
    METRICS_ENABLED: bool = True

    # ── Logging ───────────────────────────────────────────────────
    LOG_LEVEL: str = "INFO"

    # ── Email / SMTP ──────────────────────────────────────────────
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_EMAIL: str = ""
    SMTP_FROM_NAME: str = "Q4Queue System"
    SMTP_TLS: bool = True
    SMTP_SSL: bool = False

    # ── WhatsApp Cloud API ────────────────────────────────────────
    WHATSAPP_ACCESS_TOKEN: Optional[str] = None
    WHATSAPP_PHONE_NUMBER_ID: Optional[str] = None
    WHATSAPP_WABA_ID: Optional[str] = None
    WHATSAPP_APP_ID: Optional[str] = None
    WHATSAPP_APP_SECRET: Optional[str] = None
    WHATSAPP_BUSINESS_ID: Optional[str] = None
    WHATSAPP_VERIFY_TOKEN: str = "qrq-whatsapp-webhook-secret"
    WHATSAPP_API_VERSION: str = "v21.0"

    # ── Plivo WebRTC ──────────────────────────────────────────────
    PLIVO_WEBRTC_USERNAME: str = ""
    PLIVO_WEBRTC_PASSWORD: str = ""
    PLIVO_SOURCE_PHONE: str = "+918035017361"

    @property
    def whatsapp_configured(self) -> bool:
        """True when all required Meta credentials are present."""
        return bool(
            self.WHATSAPP_ACCESS_TOKEN
            and self.WHATSAPP_PHONE_NUMBER_ID
            and self.WHATSAPP_WABA_ID
        )

    # ── Server ────────────────────────────────────────────────────
    APP_HOST: str = "0.0.0.0"
    APP_PORT: int = 10000

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    @property
    def database_url_async(self) -> str:
        """Ensures the DATABASE_URL uses the asyncpg driver."""
        if not self.DATABASE_URL:
            return ""
        if self.DATABASE_URL.startswith("postgres://"):
            return self.DATABASE_URL.replace("postgres://", "postgresql+asyncpg://", 1)
        if self.DATABASE_URL.startswith("postgresql://"):
            return self.DATABASE_URL.replace("postgresql://", "postgresql+asyncpg://", 1)
        if "postgresql+asyncpg://" not in self.DATABASE_URL:
            # Fallback/Append approach if it's just a host
            return self.DATABASE_URL
        return self.DATABASE_URL

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.lower() == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        if not self.CORS_ORIGINS or self.CORS_ORIGINS == "*":
            if self.is_production:
                return list(dict.fromkeys([self.APP_URL.rstrip("/"), self.FRONTEND_URL.rstrip("/"), self.LANDING_URL.rstrip("/")]))
            return [
                "http://localhost:3000",
                "http://app.localhost:3000",
                "http://localhost:3002",
                "http://app.localhost:3002",
                "http://127.0.0.1:3000",
                "http://127.0.0.1:3002",
                "https://app.q4queue.com",
                "https://q4queue.com",
            ]
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
