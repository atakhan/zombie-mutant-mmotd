from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

_PKG_DATA = Path(__file__).resolve().parent.parent / "data"


def data_dir() -> Path:
    """Host-visible JSON store. Override with MMOTD_DATA_DIR (absolute or relative)."""
    raw = os.environ.get("MMOTD_DATA_DIR", "").strip()
    return Path(raw).expanduser().resolve() if raw else _PKG_DATA


def data_path(filename: str) -> Path:
    return data_dir() / filename


def read_json(path: Path) -> Any | None:
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, payload: Any) -> None:
    """Atomic replace so a crash/restart never leaves a truncated file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    text = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)
