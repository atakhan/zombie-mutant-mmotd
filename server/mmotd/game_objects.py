from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from mmotd.persist import data_path, read_json, write_json

DEFAULT_STORE_DIR = data_path("game_objects")

GAME_OBJECT_ROLES = ("worker", "zombie", "beacon", "outbreak", "tower")

ROLE_MODEL_KINDS: dict[str, tuple[str, ...]] = {
    "worker": ("worker",),
    "zombie": ("zombie",),
    "beacon": ("building", "tower"),
    "outbreak": ("building", "tower"),
    "tower": ("tower", "building"),
}

# Snapshot slot for session state (tower is sim-only).
ROLE_TO_SLOT: dict[str, str] = {
    "worker": "human",
    "zombie": "zombie",
    "beacon": "beacon",
    "outbreak": "outbreak",
}

DEFAULT_OBJECT_IDS: dict[str, str] = {
    "worker": "gobj_worker",
    "zombie": "gobj_zombie",
    "beacon": "gobj_beacon",
    "outbreak": "gobj_outbreak",
    "tower": "gobj_tower",
}

# Project-wide footprint grid (Constructor / game objects). Session only picks object ids.
SIZE_STEP_CM = 10
SIZE_MIN_CM = 10
SIZE_MAX_CM = 2000


def _as_float(v: Any, default: float = 0.0) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def _as_int(v: Any, default: int = 0) -> int:
    try:
        return int(v)
    except (TypeError, ValueError):
        return default


def _clean_id(raw: Any) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    return "".join(c for c in s if c.isalnum() or c in "-_")[:64]


def _safe_id(object_id: str) -> str:
    cleaned = "".join(c if c.isalnum() or c in "-_" else "_" for c in object_id.strip())
    return cleaned[:64]


def _snap_cm(value: float, step: int = SIZE_STEP_CM) -> int:
    if step < 1:
        step = SIZE_STEP_CM
    n = int(round(float(value) / step) * step)
    n = max(step, n)
    return max(SIZE_MIN_CM, min(SIZE_MAX_CM, n))


def footprint_size_errors(obj: GameObject) -> str | None:
    """Validate authored footprint cm against the project grid."""
    dims: list[tuple[str, int]] = [("heightCm", obj.height_cm)]
    if obj.role in ("worker", "zombie", "tower"):
        dims.append(("widthCm", obj.width_cm))
    elif obj.role == "beacon":
        dims.append(("bodyRadiusCm", obj.body_radius_cm))
    elif obj.role == "outbreak":
        dims.append(("radiusCm", obj.radius_cm))
    for key, val in dims:
        if val < SIZE_MIN_CM or val > SIZE_MAX_CM:
            return f"{key} must be between {SIZE_MIN_CM} and {SIZE_MAX_CM} cm"
        if val % SIZE_STEP_CM != 0:
            return f"{key} must be a multiple of {SIZE_STEP_CM} cm"
    return None


def seed_defs() -> list[dict[str, Any]]:
    """Built-in archetypes used when the store is empty / as parse defaults."""
    return [
        {
            "id": "gobj_worker",
            "name": "Worker",
            "role": "worker",
            "modelId": "mtpl_worker",
            "heightCm": 170,
            "widthCm": 50,
        },
        {
            "id": "gobj_zombie",
            "name": "Zombie",
            "role": "zombie",
            "modelId": "mtpl_zombie",
            "heightCm": 170,
            "widthCm": 50,
            "hp": 20,
            "speed": 55,
            "beaconDamage": 10,
        },
        {
            "id": "gobj_beacon",
            "name": "Beacon",
            "role": "beacon",
            "modelId": "mtpl_beacon",
            "heightCm": 400,
            "bodyRadiusCm": 80,
            "hp": 100,
            "territoryRadius": 1000,
        },
        {
            "id": "gobj_outbreak",
            "name": "Outbreak",
            "role": "outbreak",
            "modelId": "",
            "heightCm": 250,
            "radiusCm": 160,
        },
        {
            "id": "gobj_tower",
            "name": "Tower",
            "role": "tower",
            "modelId": "",
            "heightCm": 200,
            "widthCm": 40,
            "cost": 25,
            "damage": 5,
            "range": 90,
            "fireIntervalSec": 0.5,
        },
    ]


@dataclass
class GameObject:
    id: str
    name: str
    role: str
    model_id: str
    height_cm: int
    width_cm: int
    radius_cm: int
    body_radius_cm: int
    hp: float
    speed: float
    beacon_damage: float
    territory_radius: float
    cost: float
    damage: float
    range: float
    fire_interval_sec: float
    updated_at: float

    def to_dict(self) -> dict[str, Any]:
        d: dict[str, Any] = {
            "id": self.id,
            "name": self.name,
            "role": self.role,
            "modelId": self.model_id,
            "heightCm": self.height_cm,
            "updatedAt": self.updated_at,
        }
        if self.role in ("worker", "zombie", "tower"):
            d["widthCm"] = self.width_cm
        if self.role == "beacon":
            d["bodyRadiusCm"] = self.body_radius_cm
            d["hp"] = self.hp
            d["territoryRadius"] = self.territory_radius
        if self.role == "outbreak":
            d["radiusCm"] = self.radius_cm
        if self.role == "zombie":
            d["hp"] = self.hp
            d["speed"] = self.speed
            d["beaconDamage"] = self.beacon_damage
        if self.role == "tower":
            d["cost"] = self.cost
            d["damage"] = self.damage
            d["range"] = self.range
            d["fireIntervalSec"] = self.fire_interval_sec
        return d

    def footprint_for_slot(self) -> dict[str, int | str]:
        out: dict[str, int | str] = {
            "heightCm": self.height_cm,
            "modelId": self.model_id,
            "objectId": self.id,
        }
        if self.role in ("beacon", "outbreak"):
            out["radiusCm"] = self.body_radius_cm if self.role == "beacon" else self.radius_cm
        else:
            out["widthCm"] = self.width_cm
        return out


def clean_game_object(raw: Any, *, require_id: bool = False) -> GameObject | None:
    if not isinstance(raw, dict):
        return None
    oid = _clean_id(raw.get("id"))
    if require_id and not oid:
        return None
    name = str(raw.get("name") or "").strip()
    if not name:
        return None
    role = str(raw.get("role") or "worker").strip()
    if role not in GAME_OBJECT_ROLES:
        role = "worker"
    model_id = _clean_id(raw.get("modelId") or raw.get("model_id"))
    height = _snap_cm(_as_float(raw.get("heightCm") or raw.get("height_cm"), 170))
    width = _snap_cm(_as_float(raw.get("widthCm") or raw.get("width_cm"), 50))
    radius = _snap_cm(_as_float(raw.get("radiusCm") or raw.get("radius_cm"), 160))
    body_r = _snap_cm(
        _as_float(raw.get("bodyRadiusCm") or raw.get("body_radius_cm"), 80)
    )
    updated = float(raw.get("updatedAt") or raw.get("updated_at") or time.time())
    return GameObject(
        id=oid or f"gobj_{uuid.uuid4().hex[:10]}",
        name=name[:64],
        role=role,
        model_id=model_id,
        height_cm=height,
        width_cm=width,
        radius_cm=radius,
        body_radius_cm=body_r,
        hp=_as_float(raw.get("hp"), 100.0 if role == "beacon" else 20.0),
        speed=_as_float(raw.get("speed"), 60.0),
        beacon_damage=_as_float(
            raw.get("beaconDamage") or raw.get("beacon_damage"), 10.0
        ),
        territory_radius=_as_float(
            raw.get("territoryRadius") or raw.get("territory_radius"), 1000.0
        ),
        cost=_as_float(raw.get("cost"), 25.0),
        damage=_as_float(raw.get("damage"), 5.0),
        range=_as_float(raw.get("range"), 90.0),
        fire_interval_sec=_as_float(
            raw.get("fireIntervalSec") or raw.get("fire_interval_sec"), 0.5
        ),
        updated_at=updated,
    )


class GameObjectStore:
    """One JSON file per object: data/game_objects/<role>/<id>.json."""

    def __init__(self, root: Path | None = None) -> None:
        self.root = root or DEFAULT_STORE_DIR
        self._items: list[dict[str, Any]] = []
        self._load()

    def _file(self, role: str, object_id: str) -> Path:
        r = role if role in GAME_OBJECT_ROLES else "worker"
        return self.root / r / f"{_safe_id(object_id)}.json"

    def _ensure_seeds(self) -> None:
        existing = {str(i.get("id")) for i in self._items}
        for raw in seed_defs():
            if raw["id"] in existing:
                continue
            obj = clean_game_object(raw, require_id=True)
            if obj is None:
                continue
            self._write_one(obj)
            self._items.append(obj.to_dict())
            existing.add(obj.id)

    def _load(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        cleaned: list[dict[str, Any]] = []
        seen: set[str] = set()
        for path in sorted(self.root.glob("*/*.json")):
            if path.name.endswith(".tmp"):
                continue
            try:
                raw = read_json(path)
            except (OSError, json.JSONDecodeError):
                continue
            obj = clean_game_object(raw, require_id=True)
            if obj is None or obj.id in seen:
                continue
            seen.add(obj.id)
            cleaned.append(obj.to_dict())
        cleaned.sort(
            key=lambda i: (str(i.get("role") or ""), str(i.get("name") or ""), str(i.get("id") or ""))
        )
        self._items = cleaned
        before = len(self._items)
        self._ensure_seeds()
        if len(self._items) != before:
            self._items.sort(
                key=lambda i: (
                    str(i.get("role") or ""),
                    str(i.get("name") or ""),
                    str(i.get("id") or ""),
                )
            )

    def _write_one(self, obj: GameObject, previous_role: str | None = None) -> None:
        dest = self._file(obj.role, obj.id)
        write_json(dest, obj.to_dict())
        if previous_role and previous_role != obj.role:
            old = self._file(previous_role, obj.id)
            if old != dest and old.exists():
                old.unlink()

    def list_all(self) -> list[dict[str, Any]]:
        return [dict(i) for i in self._items]

    def get(self, object_id: str) -> dict[str, Any] | None:
        tid = str(object_id or "").strip()
        for item in self._items:
            if item.get("id") == tid:
                return dict(item)
        return None

    def get_object(self, object_id: str) -> GameObject | None:
        raw = self.get(object_id)
        if raw is None:
            return None
        return clean_game_object(raw, require_id=True)

    def resolve_role(self, role: str, object_id: str | None) -> GameObject:
        """Resolve by id; fall back to seed default for role."""
        oid = _clean_id(object_id) or DEFAULT_OBJECT_IDS.get(role, "")
        obj = self.get_object(oid) if oid else None
        if obj is not None and obj.role == role:
            return obj
        # Wrong role or missing: try default id for role
        default_id = DEFAULT_OBJECT_IDS.get(role, "")
        if default_id and default_id != oid:
            obj = self.get_object(default_id)
            if obj is not None and obj.role == role:
                return obj
        # Last resort: in-memory seed
        for raw in seed_defs():
            if raw["role"] == role:
                seeded = clean_game_object(raw, require_id=True)
                if seeded is not None:
                    return seeded
        raise RuntimeError(f"no game object for role {role}")

    def resolve_bundle(self, ids: dict[str, str]) -> dict[str, GameObject]:
        return {
            role: self.resolve_role(role, ids.get(role))
            for role in GAME_OBJECT_ROLES
        }

    def save(
        self,
        payload: dict[str, Any],
        object_id: str | None = None,
    ) -> tuple[GameObject | None, str | None]:
        raw = dict(payload)
        if object_id:
            raw["id"] = object_id
        name = str(raw.get("name") or "").strip()
        if not name:
            return None, "object name required"
        role = str(raw.get("role") or "worker")
        if role not in GAME_OBJECT_ROLES:
            return None, "invalid role"
        obj = clean_game_object(raw)
        if obj is None:
            return None, "invalid game object"
        obj.role = role
        obj.name = name[:64]
        size_err = footprint_size_errors(obj)
        if size_err:
            return None, size_err
        obj.updated_at = time.time()
        if object_id:
            for i, item in enumerate(self._items):
                if item.get("id") == object_id:
                    prev_role = str(item.get("role") or obj.role)
                    obj.id = object_id
                    self._items[i] = obj.to_dict()
                    self._write_one(obj, previous_role=prev_role)
                    return obj, None
            return None, "object not found"
        # new
        if not obj.id or obj.id in {str(i.get("id")) for i in self._items}:
            obj.id = f"gobj_{uuid.uuid4().hex[:10]}"
        self._items.append(obj.to_dict())
        self._write_one(obj)
        return obj, None

    def delete(self, object_id: str) -> str | None:
        if object_id in DEFAULT_OBJECT_IDS.values():
            return "cannot delete seed object"
        found = next((i for i in self._items if i.get("id") == object_id), None)
        if found is None:
            return "object not found"
        path = self._file(str(found.get("role") or "worker"), object_id)
        path.unlink(missing_ok=True)
        self._items = [i for i in self._items if i.get("id") != object_id]
        return None
