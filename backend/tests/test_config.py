"""Settings parsing and small derived values."""

from kiosk.config import Settings


def test_cors_origins_are_trimmed() -> None:
    settings = Settings(cors_origins="http://localhost:3000, https://kiosk.example")
    assert settings.cors_origin_list == ["http://localhost:3000", "https://kiosk.example"]


def test_local_environment_detection() -> None:
    assert Settings(app_env="local").is_local is True
    assert Settings(app_env="test").is_local is True
    assert Settings(app_env="prod").is_local is False
