"""Settings parsing and small derived values."""

import pytest
from pydantic import ValidationError

from kiosk.config import Settings


def test_cors_origins_are_trimmed() -> None:
    settings = Settings(cors_origins="http://localhost:3000, https://kiosk.example")
    assert settings.cors_origin_list == ["http://localhost:3000", "https://kiosk.example"]


def test_local_environment_detection() -> None:
    assert Settings(app_env="local").is_local is True
    assert Settings(app_env="test").is_local is True
    assert (
        Settings(app_env="dev", order_token_secret="a" * 24, auth_secret="b" * 24).is_local is False
    )


def test_deployed_environments_reject_the_default_secrets() -> None:
    with pytest.raises(ValidationError, match="must be set"):
        Settings(app_env="prod")
    ok = Settings(app_env="prod", order_token_secret="a" * 24, auth_secret="b" * 24)
    assert ok.is_local is False
