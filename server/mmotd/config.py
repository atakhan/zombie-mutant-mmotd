from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parent.parent / "config.json"


@dataclass(frozen=True)
class GameConfig:
    tick_hz: int
    map_width: int
    map_height: int
    max_players: int
    starting_workers: int
    starting_gold: float
    income_per_sec: float
    beacon_hp: float
    beacon_radius: float
    expansion_cost: float
    expansion_radius: float
    tower_cost: float
    tower_damage: float
    tower_range: float
    tower_fire_interval_sec: float
    tower_labor: float
    worker_speed: float
    worker_interact_range: float
    enemy_hp: float
    enemy_speed: float
    enemy_beacon_damage: float
    enemies_per_action: int
    enemy_spawn_gap_sec: float

    @property
    def dt(self) -> float:
        return 1.0 / self.tick_hz


def load_config(path: Path | None = None) -> GameConfig:
    cfg_path = path or DEFAULT_CONFIG_PATH
    raw = json.loads(cfg_path.read_text(encoding="utf-8"))
    return GameConfig(**raw)
