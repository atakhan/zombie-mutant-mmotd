from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from mmotd.persist import data_path, read_json, write_json

DEFAULT_STORE_DIR = data_path("models")
LEGACY_BLOB_NAME = "model_templates.json"

MODEL_KINDS = ("worker", "zombie", "building", "tower")
PRIM_SHAPES = ("box", "sphere", "cylinder", "capsule")


def _as_float(v: Any, default: float = 0.0) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def _clean_rig(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    kind = str(raw.get("kind") or "worker")
    if kind not in MODEL_KINDS:
        kind = "worker"
    bones_in = raw.get("bones")
    prims_in = raw.get("primitives")
    clips_in = raw.get("clips")
    if not isinstance(bones_in, list):
        bones_in = []
    if not isinstance(prims_in, list):
        prims_in = []
    if not isinstance(clips_in, list):
        clips_in = []

    bones: list[dict[str, Any]] = []
    ids: set[str] = set()
    for item in bones_in:
        if not isinstance(item, dict):
            continue
        bid = str(item.get("id") or "").strip()
        if not bid or bid in ids:
            continue
        ids.add(bid)
        parent = item.get("parentId")
        parent_id = str(parent).strip() if parent else None
        if parent_id == "":
            parent_id = None
        bones.append(
            {
                "id": bid,
                "name": str(item.get("name") or bid)[:48],
                "parentId": parent_id,
                "x": _as_float(item.get("x")),
                "y": _as_float(item.get("y")),
                "z": _as_float(item.get("z")),
                "rx": _as_float(item.get("rx")),
                "ry": _as_float(item.get("ry")),
                "rz": _as_float(item.get("rz")),
            }
        )
    bone_ids = {b["id"] for b in bones}

    primitives: list[dict[str, Any]] = []
    for item in prims_in:
        if not isinstance(item, dict):
            continue
        pid = str(item.get("id") or "").strip()
        bone_id = str(item.get("boneId") or "").strip()
        if not pid or bone_id not in bone_ids:
            continue
        shape = str(item.get("shape") or "box")
        if shape not in PRIM_SHAPES:
            shape = "box"
        color = str(item.get("color") or "#8a9a6e")
        if not color.startswith("#"):
            color = "#8a9a6e"
        primitives.append(
            {
                "id": pid,
                "name": str(item.get("name") or pid)[:48],
                "boneId": bone_id,
                "shape": shape,
                "x": _as_float(item.get("x")),
                "y": _as_float(item.get("y")),
                "z": _as_float(item.get("z")),
                "sx": max(1.0, _as_float(item.get("sx"), 10)),
                "sy": max(1.0, _as_float(item.get("sy"), 10)),
                "sz": max(1.0, _as_float(item.get("sz"), 10)),
                "color": color[:16],
            }
        )

    clips: list[dict[str, Any]] = []
    for item in clips_in:
        if not isinstance(item, dict):
            continue
        cid = str(item.get("id") or "").strip()
        if not cid:
            continue
        tracks_in = item.get("tracks")
        if not isinstance(tracks_in, list):
            tracks_in = []
        tracks: list[dict[str, Any]] = []
        for tr in tracks_in:
            if not isinstance(tr, dict):
                continue
            bone_id = str(tr.get("boneId") or "").strip()
            if bone_id not in bone_ids:
                continue
            keys_in = tr.get("keys")
            if not isinstance(keys_in, list):
                continue
            keys: list[dict[str, Any]] = []
            for k in keys_in:
                if not isinstance(k, dict):
                    continue
                t = _as_float(k.get("t"))
                t = min(1.0, max(0.0, t))
                keys.append(
                    {
                        "t": t,
                        "x": _as_float(k.get("x")),
                        "y": _as_float(k.get("y")),
                        "z": _as_float(k.get("z")),
                        "rx": _as_float(k.get("rx")),
                        "ry": _as_float(k.get("ry")),
                        "rz": _as_float(k.get("rz")),
                    }
                )
            keys.sort(key=lambda x: x["t"])
            tracks.append({"boneId": bone_id, "keys": keys})
        duration = int(_as_float(item.get("durationMs"), 800))
        clips.append(
            {
                "id": cid,
                "name": str(item.get("name") or cid)[:48],
                "durationMs": max(100, duration),
                "loop": bool(item.get("loop", True)),
                "tracks": tracks,
            }
        )

    return {
        "kind": kind,
        "name": str(raw.get("name") or "")[:64],
        "bones": bones,
        "primitives": primitives,
        "clips": clips,
    }


@dataclass
class ModelTemplate:
    id: str
    name: str
    kind: str
    rig: dict[str, Any]
    updated_at: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "kind": self.kind,
            "rig": self.rig,
            "updatedAt": self.updated_at,
        }


def _safe_id(template_id: str) -> str:
    cleaned = "".join(c if c.isalnum() or c in "-_" else "_" for c in template_id.strip())
    return cleaned[:64]


class ModelTemplateStore:
    """One JSON file per model: data/models/<kind>/<id>.json."""

    def __init__(self, root: Path | None = None) -> None:
        self.root = root or DEFAULT_STORE_DIR
        self._items: list[dict[str, Any]] = []
        self._load()

    def _file(self, kind: str, template_id: str) -> Path:
        k = kind if kind in MODEL_KINDS else "worker"
        return self.root / k / f"{_safe_id(template_id)}.json"

    def _legacy_blob(self) -> Path:
        return self.root.parent / LEGACY_BLOB_NAME

    def _migrate_legacy(self) -> None:
        blob = self._legacy_blob()
        if not blob.is_file():
            return
        try:
            raw = read_json(blob)
        except (OSError, json.JSONDecodeError):
            return
        if not isinstance(raw, list):
            return
        for item in raw:
            tpl = self._coerce(item)
            if tpl is None:
                continue
            dest = self._file(tpl.kind, tpl.id)
            if not dest.exists():
                write_json(dest, tpl.to_dict())
        blob.unlink(missing_ok=True)

    def _load(self) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        self._migrate_legacy()
        cleaned: list[dict[str, Any]] = []
        seen: set[str] = set()
        for path in sorted(self.root.glob("*/*.json")):
            if path.name.endswith(".tmp"):
                continue
            try:
                raw = read_json(path)
            except (OSError, json.JSONDecodeError):
                continue
            tpl = self._coerce(raw)
            if tpl is None or tpl.id in seen:
                continue
            seen.add(tpl.id)
            cleaned.append(tpl.to_dict())
        cleaned.sort(key=lambda i: (str(i.get("kind") or ""), str(i.get("name") or ""), str(i.get("id") or "")))
        self._items = cleaned

    def _write_one(self, tpl: ModelTemplate, previous_kind: str | None = None) -> None:
        dest = self._file(tpl.kind, tpl.id)
        write_json(dest, tpl.to_dict())
        if previous_kind and previous_kind != tpl.kind:
            old = self._file(previous_kind, tpl.id)
            if old != dest and old.exists():
                old.unlink()

    def _coerce(self, raw: Any) -> ModelTemplate | None:
        if not isinstance(raw, dict):
            return None
        tid = str(raw.get("id") or "").strip()
        name = str(raw.get("name") or "").strip()
        rig = _clean_rig(raw.get("rig") or raw)
        if not tid or not name or rig is None:
            return None
        kind = str(raw.get("kind") or rig.get("kind") or "worker")
        if kind not in MODEL_KINDS:
            kind = "worker"
        rig["kind"] = kind
        rig["name"] = name
        updated = float(raw.get("updatedAt") or raw.get("updated_at") or time.time())
        return ModelTemplate(id=tid, name=name, kind=kind, rig=rig, updated_at=updated)

    def list_all(self) -> list[dict[str, Any]]:
        return [dict(i) for i in self._items]

    def get(self, template_id: str) -> dict[str, Any] | None:
        tid = str(template_id or "").strip()
        for item in self._items:
            if item.get("id") == tid:
                return dict(item)
        return None

    def rigs_for_spec(self, spec: Any) -> dict[str, Any | None]:
        """Resolve session object model ids to rigs (None = glyph fallback)."""
        ids: dict[str, str]
        if hasattr(spec, "model_ids_for_slots"):
            ids = dict(spec.model_ids_for_slots())
        else:
            ids = {
                "human": str(getattr(spec, "human_model_id", "") or ""),
                "zombie": str(getattr(spec, "zombie_model_id", "") or ""),
                "beacon": str(getattr(spec, "beacon_model_id", "") or ""),
                "outbreak": str(getattr(spec, "outbreak_model_id", "") or ""),
            }
        out: dict[str, Any | None] = {}
        for key, tid in ids.items():
            if not tid:
                out[key] = None
                continue
            item = self.get(str(tid))
            rig = item.get("rig") if item else None
            out[key] = rig if isinstance(rig, dict) else None
        return out

    def save(
        self,
        name: str,
        rig: dict[str, Any],
        template_id: str | None = None,
    ) -> tuple[ModelTemplate | None, str | None]:
        label = name.strip()
        if not label:
            return None, "template name required"
        cleaned = _clean_rig({**rig, "name": label})
        if cleaned is None:
            return None, "invalid rig"
        if not cleaned["bones"]:
            return None, "at least one bone required"
        now = time.time()
        if template_id:
            for i, item in enumerate(self._items):
                if item.get("id") == template_id:
                    prev_kind = str(item.get("kind") or cleaned["kind"])
                    tpl = ModelTemplate(
                        id=template_id,
                        name=label,
                        kind=str(cleaned["kind"]),
                        rig=cleaned,
                        updated_at=now,
                    )
                    self._items[i] = tpl.to_dict()
                    self._write_one(tpl, previous_kind=prev_kind)
                    return tpl, None
            return None, "template not found"
        tpl = ModelTemplate(
            id=f"mtpl_{uuid.uuid4().hex[:10]}",
            name=label,
            kind=str(cleaned["kind"]),
            rig=cleaned,
            updated_at=now,
        )
        self._items.append(tpl.to_dict())
        self._write_one(tpl)
        return tpl, None

    def delete(self, template_id: str) -> str | None:
        found = next((i for i in self._items if i.get("id") == template_id), None)
        if found is None:
            return "template not found"
        path = self._file(str(found.get("kind") or "worker"), template_id)
        path.unlink(missing_ok=True)
        self._items = [i for i in self._items if i.get("id") != template_id]
        return None
