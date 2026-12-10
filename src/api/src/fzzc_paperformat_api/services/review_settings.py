"""Local review settings; secrets are write-only through the HTTP API."""

import json
import os
import secrets
import threading
from urllib.parse import urlparse

from fzzc_paperformat_engine.config.settings import get_env
from pydantic import BaseModel, ConfigDict, Field, SecretStr

from . import workbench

TOKEN = secrets.token_urlsafe(32)
_lock = threading.RLock()


class SettingsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    references: bool
    model_enabled: bool
    base_url: str = Field(max_length=2048)
    model_name: str = Field(max_length=200)
    api_key: SecretStr | None = Field(default=None, max_length=8192)
    clear_key: bool = False


def stored():
    path = workbench.root() / "review-settings.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise TypeError
        return data
    except FileNotFoundError:
        return {}
    except (OSError, ValueError, TypeError) as exc:
        raise ValueError(
            "复核设置文件无法读取，请检查本机 review-settings.json"
        ) from exc


def effective():
    with _lock:
        return {
            "references": get_env("REFERENCE_LOOKUP", "0") == "1",
            "model_enabled": bool(get_env("LLM_BASE_URL")),
            "base_url": get_env("LLM_BASE_URL", "").rstrip("/"),
            "model_name": get_env("LLM_MODEL", ""),
            "api_key": get_env("LLM_API_KEY", ""),
            **stored(),
        }


def valid_address(base):
    try:
        parsed = urlparse(base)
        local = parsed.hostname in {"localhost", "127.0.0.1", "::1"}
        valid = bool(parsed.hostname) and not any(
            [parsed.username, parsed.password, parsed.query, parsed.fragment]
        )
        valid = valid and (
            parsed.scheme == "https" or (local and parsed.scheme == "http")
        )
        valid = valid and (parsed.port is None or 0 < parsed.port < 65536)
        return valid, local, parsed.hostname or ""
    except ValueError:
        return False, False, ""


def public(data=None):
    data = effective() if data is None else data
    valid, local, host = valid_address(data["base_url"])
    return {
        "references": data["references"],
        "model": bool(
            data["model_enabled"]
            and valid
            and data["model_name"]
            and (data["api_key"] or local)
        ),
        "model_enabled": data["model_enabled"],
        "base_url": data["base_url"] if valid else "",
        "model_name": data["model_name"],
        "destination": host if valid else "",
        "key_configured": bool(data["api_key"]),
    }


def candidate(body: SettingsInput):
    old = effective()
    data = body.model_dump(exclude={"api_key", "clear_key"})
    data["base_url"] = data["base_url"].strip().rstrip("/")
    if data["base_url"].endswith("/chat/completions"):
        data["base_url"] = data["base_url"][:-17].rstrip("/")
    data["model_name"] = data["model_name"].strip()
    key = body.api_key.get_secret_value().strip() if body.api_key is not None else None
    if body.clear_key and key:
        raise ValueError("请在填写新密钥和清除密钥之间选择一项")
    changed = data["base_url"] != old["base_url"]
    if changed and old["api_key"] and key is None and not body.clear_key:
        raise ValueError("接口地址已改变，请重新填写密钥或选择清除已保存密钥")
    data["api_key"] = "" if body.clear_key else old["api_key"] if key is None else key
    valid, local, _ = valid_address(data["base_url"])
    if data["base_url"] and not valid:
        raise ValueError(
            "接口地址须使用 HTTPS；本机服务可使用 HTTP，地址不能包含账号或查询参数"
        )
    if data["model_enabled"]:
        if not valid or not data["model_name"]:
            raise ValueError("启用模型复核前，请填写接口地址和模型名称")
        if not local and not data["api_key"]:
            raise ValueError("请填写 API Key")
    return data


def save(body: SettingsInput):
    with _lock:
        data = candidate(body)
        persisted = dict(data)
        if body.api_key is None and not body.clear_key and "api_key" not in stored():
            # An inherited environment key stays in the environment.
            persisted.pop("api_key")
        path = workbench.root() / "review-settings.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name("review-settings.tmp")
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(persisted, stream, ensure_ascii=False)
        os.replace(temporary, path)
        return public(data)
