from __future__ import annotations

import json
from typing import Any


def encode(msg: dict[str, Any]) -> str:
    return json.dumps(msg, separators=(",", ":"))


def decode(raw: str) -> dict[str, Any]:
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("message must be an object")
    if "type" not in data:
        raise ValueError("message missing type")
    return data


def error_message(text: str) -> dict[str, str]:
    return {"type": "error", "message": text}


def welcome_message(
    player_id: str,
    slot: int,
    session_id: str,
    role: str = "player",
) -> dict[str, Any]:
    return {
        "type": "welcome",
        "playerId": player_id,
        "slot": slot,
        "sessionId": session_id,
        "role": role,
    }


def session_models_message(models: dict[str, Any]) -> dict[str, Any]:
    return {"type": "session_models", "models": models}


def spectate_ok_message(session_id: str) -> dict[str, Any]:
    return {
        "type": "spectate_ok",
        "sessionId": session_id,
        "role": "spectator",
        "playerId": None,
        "slot": None,
    }


def admin_ok_message() -> dict[str, str]:
    return {"type": "admin_ok"}


def sessions_list_message(sessions: list[dict[str, Any]]) -> dict[str, Any]:
    return {"type": "sessions", "sessions": sessions}
