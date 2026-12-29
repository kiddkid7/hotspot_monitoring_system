from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any, AsyncIterator

import httpx

from . import store
from .logutil import get_logger

logger = get_logger()

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_BASE_URL = "https://openrouter.ai/api/v1"
DEFAULT_MODEL = "deepseek/deepseek-chat"
OLLAMA_BASE_URL = "http://127.0.0.1:11434/v1"
SYSTEM_PROMPT = (
    "你是智讯雷达里的人工智能热点检索助手。请用自然、简洁的中文回答。"
    "主要任务是根据用户给出的主题检索并说明热点，不要编造检索结果。"
    "用户只是打招呼时，简短回应并提示可以直接说出要查的主题。"
)


class LlmError(RuntimeError):
    pass


def _load_env_file() -> None:
    path = ROOT / ".env"
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def _settings() -> dict[str, str]:
    _load_env_file()
    return store.get_settings()


def resolve_config() -> dict[str, str]:
    settings = _settings()
    api_key = (
        (settings.get("llm_api_key") or "").strip()
        or os.getenv("LLM_API_KEY", "").strip()
        or os.getenv("DASHSCOPE_API_KEY", "").strip()
        or os.getenv("OPENAI_API_KEY", "").strip()
        or os.getenv("OPENROUTER_API_KEY", "").strip()
    )
    base_url = (
        (settings.get("llm_base_url") or "").strip()
        or os.getenv("LLM_BASE_URL", "").strip()
        or DEFAULT_BASE_URL
    ).rstrip("/")
    model = (settings.get("llm_model") or "").strip() or os.getenv("LLM_MODEL", "").strip() or DEFAULT_MODEL
    if api_key:
        return {"api_key": api_key, "base_url": base_url, "model": model, "provider": "api"}
    if _ollama_ready():
        ollama_model = (settings.get("llm_model") or "").strip() or _ollama_model() or "qwen2.5:1.5b"
        return {"api_key": "ollama", "base_url": OLLAMA_BASE_URL, "model": ollama_model, "provider": "ollama"}
    raise LlmError("还没有可用的大模型。请在后台配置 API Key，或先启动本地 Ollama。")


def _ollama_ready() -> bool:
    try:
        response = httpx.get("http://127.0.0.1:11434/api/tags", timeout=1.5)
        return response.status_code == 200
    except Exception:
        return False


def _ollama_model() -> str:
    try:
        response = httpx.get("http://127.0.0.1:11434/api/tags", timeout=1.5)
        models = response.json().get("models") or []
        names = [item.get("name") or item.get("model") or "" for item in models]
        for preferred in names:
            if preferred:
                return preferred
    except Exception:
        return ""
    return ""


def build_messages(history: list[dict[str, Any]], extra_system: str = "") -> list[dict[str, str]]:
    system = SYSTEM_PROMPT if not extra_system else f"{SYSTEM_PROMPT}\n{extra_system}"
    messages = [{"role": "system", "content": system}]
    current = ""
    for item in reversed(history):
        if item.get("role") == "user":
            current = (item.get("content") or "").strip()
            if current:
                break
    if current:
        messages.append({"role": "user", "content": current})
    return messages


async def stream_chat(messages: list[dict[str, str]]) -> AsyncIterator[str]:
    config = resolve_config()
    logger.info("[大模型] provider=%s  model=%s", config["provider"], config["model"])
    headers = {
        "Authorization": f"Bearer {config['api_key']}",
        "Content-Type": "application/json",
        "HTTP-Referer": "http://127.0.0.1:8000",
        "X-Title": "Hotspot Monitor",
    }
    payload = {
        "model": config["model"],
        "messages": messages,
        "stream": True,
        "temperature": 0.7,
    }
    timeout = httpx.Timeout(60.0, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        async with client.stream(
            "POST",
            f"{config['base_url']}/chat/completions",
            headers=headers,
            json=payload,
        ) as response:
            if response.status_code >= 400:
                detail = (await response.aread()).decode("utf-8", errors="ignore")[:240]
                raise LlmError(f"大模型调用失败（{response.status_code}）：{detail or '请检查模型配置'}")
            async for line in response.aiter_lines():
                text = line.strip()
                if not text.startswith("data:"):
                    continue
                data = text[5:].strip()
                if not data or data == "[DONE]":
                    if data == "[DONE]":
                        break
                    continue
                try:
                    chunk = json.loads(data)
                except json.JSONDecodeError:
                    continue
                delta = (((chunk.get("choices") or [{}])[0].get("delta") or {}).get("content")) or ""
                if delta:
                    yield delta
