from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from mmotd.persist import data_path, read_json, write_json

DEFAULT_STORE_PATH = data_path("session_templates.json")


@dataclass
class SessionTemplate:
    id: str
    name: str
    spec: dict[str, Any]
    updated_at: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "spec": self.spec,
            "updatedAt": self.updated_at,
        }


class SessionTemplateStore:
    """Full session spec presets for Ops (spawn instances from template)."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path or DEFAULT_STORE_PATH
        self._items: list[dict[str, Any]] = []
        self._load()

    def _load(self) -> None:
        try:
            raw = read_json(self.path)
        except (OSError, json.JSONDecodeError):
            self._items = []
            return
        if raw is None or not isinstance(raw, list):
            self._items = []
            return
        cleaned: list[dict[str, Any]] = []
        for item in raw:
            tpl = self._coerce(item)
            if tpl:
                cleaned.append(tpl.to_dict())
        self._items = cleaned

    def _persist(self) -> None:
        write_json(self.path, self._items)

    def _coerce(self, raw: Any) -> SessionTemplate | None:
        if not isinstance(raw, dict):
            return None
        tid = str(raw.get("id") or "").strip()
        name = str(raw.get("name") or "").strip()
        spec = raw.get("spec")
        if not tid or not name or not isinstance(spec, dict):
            return None
        updated = float(raw.get("updatedAt") or raw.get("updated_at") or time.time())
        return SessionTemplate(id=tid, name=name, spec=spec, updated_at=updated)

    def list_all(self) -> list[dict[str, Any]]:
        return [dict(i) for i in self._items]

    def get(self, template_id: str) -> SessionTemplate | None:
        for item in self._items:
            if item.get("id") == template_id:
                return self._coerce(item)
        return None

    def save(
        self,
        name: str,
        spec: dict[str, Any],
        template_id: str | None = None,
    ) -> tuple[SessionTemplate | None, str | None]:
        label = name.strip()
        if not label:
            return None, "template name required"
        if not isinstance(spec, dict) or not spec:
            return None, "spec required"

        now = time.time()
        if template_id:
            for i, item in enumerate(self._items):
                if item.get("id") == template_id:
                    tpl = SessionTemplate(
                        id=template_id,
                        name=label,
                        spec=dict(spec),
                        updated_at=now,
                    )
                    self._items[i] = tpl.to_dict()
                    self._persist()
                    return tpl, None
            return None, "template not found"

        tpl = SessionTemplate(
            id=f"stpl_{uuid.uuid4().hex[:10]}",
            name=label,
            spec=dict(spec),
            updated_at=now,
        )
        self._items.append(tpl.to_dict())
        self._persist()
        return tpl, None

    def delete(self, template_id: str) -> str | None:
        next_items = [i for i in self._items if i.get("id") != template_id]
        if len(next_items) == len(self._items):
            return "template not found"
        self._items = next_items
        self._persist()
        return None