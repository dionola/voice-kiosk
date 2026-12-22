"""Environment configuration. One place, validated at startup."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

AppEnv = Literal["local", "test", "dev", "prod"]


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables (or .env locally)."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: AppEnv = "local"
    aws_region: str = "ap-southeast-1"
    dynamodb_endpoint_url: str | None = Field(
        default=None,
        validation_alias=AliasChoices("AWS_ENDPOINT_URL_DYNAMODB", "DYNAMODB_ENDPOINT_URL"),
    )
    kiosk_table_name: str = "kiosk-local"
    branch_id: str = "demo"
    menu_data_path: Path = Path(__file__).resolve().parents[2] / "data" / "menu.json"
    log_level: str = "INFO"
    git_commit: str = "local"
    cors_origins: str = "http://localhost:3000"
    business_timezone: str = "Asia/Manila"
    cart_ttl_hours: int = 2
    event_bus_name: str = "kiosk-events"
    payments_fake_enabled: bool = True
    payment_provider: Literal["mock", "stripe", "paymongo"] = "mock"
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    paymongo_secret_key: str = ""
    paymongo_webhook_secret: str = ""
    # SSM parameter path (e.g. /kiosk/payments) that overrides the five values above at runtime,
    # so the live demo switches provider by writing parameters, with no redeploy.
    payment_ssm_prefix: str = ""
    order_token_secret: str = "local-dev-secret-change-me"  # noqa: S105 - local only
    order_token_ttl_hours: int = 168
    auth_secret: str = "local-auth-secret-change-me"  # noqa: S105 - local only
    auth_required: bool = False
    seed_demo_staff: bool = False  # public demo only: creates manager/cashier logins
    agent_provider: str = "offline"  # "bedrock" turns on the tool-using model agent
    agent_model_id: str = "global.amazon.nova-2-lite-v1:0"
    # Abuse limits on the costly endpoints (api/rate_limit.py); daily caps guard the wallet.
    rate_limit_enabled: bool = True
    rate_chat_per_ip_minute: int = 12
    rate_chat_per_ip_hour: int = 100
    rate_chat_per_day: int = 300
    rate_voice_per_ip_minute: int = 8
    rate_voice_per_ip_hour: int = 50
    rate_voice_per_day: int = 100
    # Monthly AI budget in dollars, chat and voice together (adapters/dynamodb/ai_budget.py). One
    # saved with scripts/ai_budget.py wins. Prices: Singapore list prices, December 2026.
    ai_monthly_budget_usd: float = Field(default=2.0, ge=0)
    agent_price_input_per_mtok: float = 0.41
    agent_price_output_per_mtok: float = 3.39
    voice_price_per_second: float = 0.0001667

    @model_validator(mode="after")
    def _no_default_secrets_when_deployed(self) -> "Settings":
        """A deployed environment must not sign sessions with the well-known local secrets."""
        defaults = {"local-dev-secret-change-me", "local-auth-secret-change-me"}
        if not self.is_local and {self.order_token_secret, self.auth_secret} & defaults:
            raise ValueError(
                "ORDER_TOKEN_SECRET and AUTH_SECRET must be set when APP_ENV is not local"
            )
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        """Split the comma-separated CORS allowlist."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def is_local(self) -> bool:
        """True when running against emulators or fakes."""
        return self.app_env in {"local", "test"}


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings object."""
    return Settings()
