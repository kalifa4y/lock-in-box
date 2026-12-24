"""OpenAI-compatible LLM providers: local llama.cpp, local gateway, or BYOK.

One abstraction covers every endpoint speaking /chat/completions.
API keys live only in the local database (data/ is gitignored) and are
never written to logs or returned in clear text to the frontend.
"""
from __future__ import annotations

import base64
import os
import time
from pathlib import Path

import httpx

from . import store

ROLES = ("structuring", "synthesis", "tutor", "vision")


class ProviderError(RuntimeError):
    pass


def default_config() -> dict:
    local_base = os.environ.get("LOCKINBOX_LOCAL_LLM_URL", "http://127.0.0.1:8090/v1")
    local_model = os.environ.get("LOCKINBOX_LOCAL_LLM_MODEL", "qwen3.5-9b")
    return {
        "endpoints": [
            {
                "id": "local",
                "name": "Local (llama.cpp)",
                "base_url": local_base,
                "api_key": "",
                "model": local_model,
            },
            {
                "id": "gateway",
                "name": "Passerelle locale (OmniRoute / FreeLLMAPI)",
                "base_url": os.environ.get("LOCKINBOX_GATEWAY_URL", "http://127.0.0.1:4000/v1"),
                "api_key": "",
                "model": "",
            },
            {
                "id": "byok",
                "name": "BYOK personnalisé",
                "base_url": "https://api.openai.com/v1",
                "api_key": "",
                "model": "gpt-4o-mini",
            },
        ],
        "roles": {role: "local" for role in ROLES},
    }


def get_config() -> dict:
    cfg = store.get_setting("provider_config")
    if not isinstance(cfg, dict) or "endpoints" not in cfg:
        cfg = default_config()
        store.set_setting("provider_config", cfg)
    return cfg


def mask_config(cfg: dict) -> dict:
    out = {"endpoints": [], "roles": dict(cfg.get("roles", {}))}
    for ep in cfg.get("endpoints", []):
        key = ep.get("api_key") or ""
        masked = dict(ep)
        masked["api_key"] = ""
        masked["api_key_hint"] = ("••••" + key[-4:]) if len(key) >= 4 else ""
        out["endpoints"].append(masked)
    return out


def save_config(incoming: dict) -> dict:
    """Merge frontend payload with stored keys (empty key = keep stored key)."""
    current = get_config()
    by_id = {ep["id"]: ep for ep in current.get("endpoints", [])}
    endpoints = []
    for ep in incoming.get("endpoints", []):
        old = by_id.get(ep.get("id", ""), {})
        key = ep.get("api_key") or old.get("api_key", "")
        endpoints.append(
            {
                "id": ep.get("id") or store.new_id(),
                "name": ep.get("name") or "Endpoint",
                "base_url": (ep.get("base_url") or "").rstrip("/"),
                "api_key": key,
                "model": ep.get("model") or "",
            }
        )
    roles = {r: incoming.get("roles", {}).get(r, "local") for r in ROLES}
    cfg = {"endpoints": endpoints, "roles": roles}
    store.set_setting("provider_config", cfg)
    return mask_config(cfg)


def resolve(role: str) -> dict:
    cfg = get_config()
    wanted = cfg.get("roles", {}).get(role, "local")
    for ep in cfg.get("endpoints", []):
        if ep["id"] == wanted:
            return ep
    if cfg.get("endpoints"):
        return cfg["endpoints"][0]
    raise ProviderError(f"Aucun fournisseur configuré pour le rôle « {role} ».")


def _headers(ep: dict) -> dict:
    headers = {"Content-Type": "application/json"}
    if ep.get("api_key"):
        headers["Authorization"] = f"Bearer {ep['api_key']}"
    return headers


def _timeout() -> float:
    try:
        return float(os.environ.get("LOCKINBOX_LLM_TIMEOUT", "600"))
    except ValueError:
        return 600.0


def chat(ep: dict, messages: list[dict], max_tokens: int = 2000, temperature: float = 0.3) -> str:
    if not ep.get("base_url"):
        raise ProviderError("URL du fournisseur manquante dans les réglages.")
    payload = {"messages": messages, "temperature": temperature, "max_tokens": max_tokens}
    if ep.get("model"):
        payload["model"] = ep["model"]
    url = ep["base_url"].rstrip("/") + "/chat/completions"
    try:
        with httpx.Client(timeout=_timeout()) as client:
            resp = client.post(url, json=payload, headers=_headers(ep))
    except httpx.HTTPError as exc:
        raise ProviderError(
            f"Fournisseur {ep.get('name','')} injoignable ({ep.get('base_url')}). "
            "Vérifie qu’il est démarré, puis teste la connexion dans les réglages."
        ) from exc
    if resp.status_code >= 400:
        raise ProviderError(
            f"Le fournisseur {ep.get('name','')} a répondu HTTP {resp.status_code} : "
            f"{resp.text[:300]}"
        )
    data = resp.json()
    try:
        message = data["choices"][0]["message"]
        content = message.get("content")
        if not content:
            # Reasoning models (local Qwen/Gemma) sometimes spend the whole
            # budget in reasoning_content and leave content empty.
            content = message.get("reasoning_content") or ""
    except (KeyError, IndexError, TypeError, AttributeError) as exc:
        raise ProviderError("Réponse du fournisseur incompréhensible (aucun contenu).") from exc
    if isinstance(content, list):
        content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
    content = str(content or "").strip()
    if not content:
        raise ProviderError(
            "Le fournisseur a répondu un contenu vide (modèle de raisonnement saturé). "
            "Réessaie, ou choisis un modèle plus adapté dans les réglages."
        )
    return content


def chat_role(role: str, messages: list[dict], max_tokens: int = 2000, temperature: float = 0.3) -> str:
    return chat(resolve(role), messages, max_tokens=max_tokens, temperature=temperature)


def describe_image(ep: dict, image_path: Path, prompt: str) -> str:
    raw = image_path.read_bytes()
    mime = "image/png" if raw[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"
    uri = f"data:{mime};base64," + base64.b64encode(raw).decode()
    return chat(
        ep,
        [{"role": "user", "content": [{"type": "text", "text": prompt}, {"type": "image_url", "image_url": {"url": uri}}]}],
        max_tokens=500,
        temperature=0.2,
    )


def test_endpoint(ep: dict) -> dict:
    start = time.time()
    base = (ep.get("base_url") or "").rstrip("/")
    if not base:
        return {"ok": False, "message": "URL manquante.", "latency_ms": 0}
    try:
        with httpx.Client(timeout=8) as client:
            resp = client.get(base + "/models", headers=_headers(ep))
        latency = int((time.time() - start) * 1000)
        if resp.status_code < 400:
            ids = []
            try:
                ids = [m.get("id", "") for m in resp.json().get("data", [])][:5]
            except ValueError:
                pass
            return {
                "ok": True,
                "message": "Connexion OK. Modèles exposés : " + (", ".join(ids) if ids else "(liste non fournie)"),
                "latency_ms": latency,
            }
        return {"ok": False, "message": f"HTTP {resp.status_code} sur /models.", "latency_ms": latency}
    except httpx.HTTPError as exc:
        return {
            "ok": False,
            "message": f"Injoignable à {base} : {exc.__class__.__name__}. Le service est-il démarré ?",
            "latency_ms": int((time.time() - start) * 1000),
        }
