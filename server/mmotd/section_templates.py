from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from mmotd.persist import data_path, read_json, write_json

SECTION_FIELDS: dict[str, tuple[str, ...]] = {
    "game": ("name", "maxPlayers", "outbreakCount", "worldSize", "placement"),
    "identity": ("description",),
    "slots": ("access", "joinCode"),
    "world": ("seed",),
    "economy": (
        "startingGold",
        "incomePerSec",
        "startingWorkers",
        "beaconHp",
        "beaconRadius",
        "expansionCost",
        "expansionRadius",
        "towerCost",
    ),
    "threat": (
        "enemiesPerAction",
        "enemySpawnGapSec",
        "enemyHp",
        "enemySpeed",
        "enemyBeaconDamage",
    ),
    "towers": ("towerDamage", "towerRange", "towerFireIntervalSec"),
    "camera": (
        "cameraHeightMin",
        "cameraHeightMax",
        "cameraHeightStart",
        "cameraHeightSteps",
    ),
    "measure": (
        "measureStepCm",
        "measureMinCm",
        "measureMaxCm",
        "humanHeightCm",
    ),
    "objects": (
        "humanWidthCm",
        "humanModelId",
        "zombieHeightCm",
        "zombieWidthCm",
        "zombieModelId",
        "beaconHeightCm",
        "beaconBodyRadiusCm",
        "beaconModelId",
        "outbreakHeightCm",
        "outbreakRadiusCm",
        "outbreakModelId",
    ),
}

SECTION_IDS = tuple(SECTION_FIELDS.keys())

DEFAULT_STORE_PATH = data_path("section_templates.json")


@dataclass
class SectionTemplate:
    id: str
    section: str
    name: str
    values: dict[str, Any]
    updated_at: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "section": self.section,
            "name": self.name,
            "values": self.values,
            "updatedAt": self.updated_at,
        }


def _empty_store() -> dict[str, list[dict[str, Any]]]:
    return {sid: [] for sid in SECTION_IDS}


class SectionTemplateStore:
    """Persistent per-section presets for the session constructor (admin)."""

    def __init__(self, path: Path | None = None) -> None:
        self.path = path or DEFAULT_STORE_PATH
        self._data: dict[str, list[dict[str, Any]]] = _empty_store()
        self._load()

    def _load(self) -> None:
        try:
            raw = read_json(self.path)
        except (OSError, json.JSONDecodeError):
            self._data = _empty_store()
            return
        if raw is None:
            self._data = _empty_store()
            return
        store = _empty_store()
        if isinstance(raw, dict):
            for sid in SECTION_IDS:
                items = raw.get(sid, [])
                if not isinstance(items, list):
                    continue
                cleaned: list[dict[str, Any]] = []
                for item in items:
                    tpl = self._coerce(sid, item)
                    if tpl:
                        cleaned.append(tpl.to_dict())
                store[sid] = cleaned
        self._data = store
        self._ensure_sections()

    def _ensure_sections(self) -> None:
        for sid in SECTION_IDS:
            self._data.setdefault(sid, [])

    def _persist(self) -> None:
        write_json(self.path, self._data)

    def _coerce(self, section: str, item: Any) -> SectionTemplate | None:
        if not isinstance(item, dict):
            return None
        name = str(item.get("name") or "").strip()
        if not name:
            return None
        values = item.get("values")
        if not isinstance(values, dict):
            return None
        fields = SECTION_FIELDS[section]
        filtered = {k: values[k] for k in fields if k in values}
        tid = str(item.get("id") or f"tpl_{uuid.uuid4().hex[:10]}")
        updated = item.get("updatedAt", item.get("updated_at", time.time()))
        try:
            updated_at = float(updated)
        except (TypeError, ValueError):
            updated_at = time.time()
        return SectionTemplate(
            id=tid,
            section=section,
            name=name[:64],
            values=filtered,
            updated_at=updated_at,
        )

    def list_all(self) -> dict[str, list[dict[str, Any]]]:
        return {sid: list(items) for sid, items in self._data.items()}

    def save(
        self,
        section: str,
        name: str,
        values: dict[str, Any],
        template_id: str | None = None,
    ) -> tuple[SectionTemplate | None, str | None]:
        if section not in SECTION_FIELDS:
            return None, "invalid section"
        name = name.strip()
        if not name:
            return None, "template name required"
        if not isinstance(values, dict):
            return None, "values required"

        fields = SECTION_FIELDS[section]
        filtered = {k: values[k] for k in fields if k in values}
        # seed may be null / empty
        if "seed" in fields and "seed" in values:
            filtered["seed"] = values["seed"]

        self._ensure_sections()
        items = self._data[section]
        now = time.time()

        if template_id:
            for i, item in enumerate(items):
                if item.get("id") == template_id:
                    tpl = SectionTemplate(
                        id=template_id,
                        section=section,
                        name=name[:64],
                        values=filtered,
                        updated_at=now,
                    )
                    items[i] = tpl.to_dict()
                    self._persist()
                    return tpl, None
            return None, "template not found"

        # Same name in section → overwrite
        for i, item in enumerate(items):
            if str(item.get("name") or "").lower() == name.lower():
                tpl = SectionTemplate(
                    id=str(item.get("id")),
                    section=section,
                    name=name[:64],
                    values=filtered,
                    updated_at=now,
                )
                items[i] = tpl.to_dict()
                self._persist()
                return tpl, None

        tpl = SectionTemplate(
            id=f"tpl_{uuid.uuid4().hex[:10]}",
            section=section,
            name=name[:64],
            values=filtered,
            updated_at=now,
        )
        items.append(tpl.to_dict())
        items.sort(key=lambda x: str(x.get("name") or "").lower())
        self._persist()
        return tpl, None

    def delete(self, section: str, template_id: str) -> str | None:
        if section not in SECTION_FIELDS:
            return "invalid section"
        self._ensure_sections()
        items = self._data[section]
        next_items = [i for i in items if i.get("id") != template_id]
        if len(next_items) == len(items):
            return "template not found"
        self._data[section] = next_items
        self._persist()
        return None
