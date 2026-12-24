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


PRIORITY_ENDPOINTS = [
    {
        "id": "failover",
        "name": "Passerelle OmniRoute ↔ FreeLLMAPI",
        "base_url": "http://127.0.0.1:4000/v1",
        "api_key": "gateway",
        "api_key_env": "",
        "model": "auto",
    },
    {
        "id": "omniroute",
        "name": "OmniRoute",
        "base_url": "http://127.0.0.1:20128/v1",
        "api_key": "",
        "api_key_env": "OMNIROUTE_API_KEY",
        "model": "auto/best-chat",
    },
    {
        "id": "omniroute-vision",
        "name": "OmniRoute Vision",
        "base_url": "http://127.0.0.1:20128/v1",
        "api_key": "",
        "api_key_env": "OMNIROUTE_API_KEY",
        "model": "auto/best-vision",
    },
    {
        "id": "freellmapi",
        "name": "FreeLLMAPI",
        "base_url": "http://127.0.0.1:31415/v1",
        "api_key": "",
        "api_key_env": "FREELLMAPI_API_KEY",
        "model": "auto",
    },
    {
        "id": "byok",
        "name": "BYOK personnalisé",
        "base_url": "https://api.openai.com/v1",
        "api_key": "",
        "api_key_env": "",
        "model": "gpt-4o-mini",
    },
]

REMOVED_ENDPOINT_IDS = {"local", "gateway"}
DEFAULT_ROLES = {
    "structuring": "failover",
    "synthesis": "failover",
    "tutor": "failover",
    # OmniRoute's vision upstream currently fails (expired kilocode auth in
    # the user's dashboard) and the failover gateway cannot route vision;
    # FreeLLMAPI direct (auto) describes frames reliably.
    "vision": "freellmapi",
}


def default_config() -> dict:
    return {
        "endpoints": [dict(ep) for ep in PRIORITY_ENDPOINTS],
        "roles": dict(DEFAULT_ROLES),
    }


def _normalize_config(cfg: dict) -> tuple[dict, bool]:
    """Ensure priority gateways exist, drop legacy Local Studio presets."""
    changed = False
    endpoints = [ep for ep in cfg.get("endpoints", []) if ep.get("id") not in REMOVED_ENDPOINT_IDS]
    if len(endpoints) != len(cfg.get("endpoints", [])):
        changed = True
    by_id = {ep.get("id"): ep for ep in endpoints}
    ordered = []
    for prio in PRIORITY_ENDPOINTS:
        existing = by_id.pop(prio["id"], None)
        if existing is None:
            ordered.append(dict(prio))
            changed = True
        else:
            merged = {**prio, **existing}
            merged.setdefault("api_key_env", prio["api_key_env"])
            ordered.append(merged)
    ordered.extend(by_id.values())
    roles = dict(cfg.get("roles") or {})
    valid_ids = {ep["id"] for ep in ordered}
    for role, fallback in DEFAULT_ROLES.items():
        if role == "vision" and roles.get(role) == "omniroute-vision":
            roles[role] = fallback
            changed = True
        elif roles.get(role) in REMOVED_ENDPOINT_IDS or roles.get(role) not in valid_ids:
            roles[role] = fallback
            changed = True
    return {"endpoints": ordered, "roles": roles}, changed


def get_config() -> dict:
    cfg = store.get_setting("provider_config")
    if not isinstance(cfg, dict) or "endpoints" not in cfg:
        cfg = default_config()
        store.set_setting("provider_config", cfg)
        return cfg
    cfg, changed = _normalize_config(cfg)
    if changed:
        store.set_setting("provider_config", cfg)
    return cfg


def mask_config(cfg: dict) -> dict:
    out = {"endpoints": [], "roles": dict(cfg.get("roles", {}))}
    for ep in cfg.get("endpoints", []):
        key = ep.get("api_key") or ""
        masked = dict(ep)
        masked["api_key"] = ""
        if ep.get("api_key_env"):
            masked["api_key_hint"] = f"env:{ep['api_key_env']}"
        else:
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
                "api_key_env": ep.get("api_key_env") or old.get("api_key_env", ""),
                "model": ep.get("model") or "",
            }
        )
    roles = {r: incoming.get("roles", {}).get(r, DEFAULT_ROLES[r]) for r in ROLES}
    cfg = {"endpoints": endpoints, "roles": roles}
    store.set_setting("provider_config", cfg)
    return mask_config(cfg)


def resolve(role: str) -> dict:
    cfg = get_config()
    wanted = cfg.get("roles", {}).get(role, DEFAULT_ROLES.get(role, "failover"))
    for ep in cfg.get("endpoints", []):
        if ep["id"] == wanted:
            return ep
    if cfg.get("endpoints"):
        return cfg["endpoints"][0]
    raise ProviderError(f"Aucun fournisseur configuré pour le rôle « {role} ».")


def _effective_key(ep: dict) -> str:
    if ep.get("api_key"):
        return ep["api_key"]
    env_name = ep.get("api_key_env") or ""
    return os.environ.get(env_name, "") if env_name else ""


def _headers(ep: dict) -> dict:
    headers = {"Content-Type": "application/json"}
    key = _effective_key(ep)
    if key:
        headers["Authorization"] = f"Bearer {key}"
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
        # Never fall back to reasoning_content: that would leak the model's
        # internal thinking trace to the learner. Empty content raises below.
        content = message.get("content")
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
