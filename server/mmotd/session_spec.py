from __future__ import annotations

from dataclasses import asdict, dataclass, replace
from typing import Any, Literal

from mmotd.config import GameConfig

WORLD_SIZES = (16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192)
PlacementAlgo = Literal[
    "symmetric",
    "ring",
    "clustered",
    "spread",
    "seeded_random",
]
AccessMode = Literal["public", "private"]

# Cap canvas/sim units so huge grids stay playable until real worldgen.
_MAX_MAP_PX = 2048
_PX_PER_CELL = 16

# World linear unit = centimetre on a 10 cm grid (10, 20, …).
MEASURE_STEP_CM = 10
DEFAULT_MEASURE_MIN_CM = 10
DEFAULT_MEASURE_MAX_CM = 2000
DEFAULT_HUMAN_HEIGHT_CM = 170
DEFAULT_HUMAN_WIDTH_CM = 50
DEFAULT_ZOMBIE_HEIGHT_CM = 170
DEFAULT_ZOMBIE_WIDTH_CM = 50
DEFAULT_BEACON_HEIGHT_CM = 400
DEFAULT_BEACON_RADIUS_CM = 80
DEFAULT_OUTBREAK_HEIGHT_CM = 250
DEFAULT_OUTBREAK_RADIUS_CM = 160


def _clean_model_id(raw: Any) -> str:
    s = str(raw or "").strip()
    if not s:
        return ""
    return "".join(c for c in s if c.isalnum() or c in "-_")[:64]


def snap_cm(value: float, step: int = MEASURE_STEP_CM) -> int:
    if step < 1:
        step = MEASURE_STEP_CM
    n = int(round(float(value) / step) * step)
    return max(step, n)


@dataclass(frozen=True)
class SessionSpec:
    name: str
    description: str
    max_players: int
    access: AccessMode
    join_code: str
    world_size: int
    outbreak_count: int
    placement: PlacementAlgo
    seed: int | None
    starting_gold: float
    income_per_sec: float
    starting_workers: int
    beacon_hp: float
    beacon_radius: float
    expansion_cost: float
    expansion_radius: float
    tower_cost: float
    enemies_per_action: int
    enemy_spawn_gap_sec: float
    enemy_hp: float
    enemy_speed: float
    enemy_beacon_damage: float
    tower_damage: float
    tower_range: float
    tower_fire_interval_sec: float
    # Client camera: height = world units visible vertically.
    camera_height_min: float
    camera_height_max: float
    camera_height_start: float
    camera_height_steps: int
    # Linear measure: centimetres, multiples of measure_step_cm.
    measure_step_cm: int
    measure_min_cm: int
    measure_max_cm: int
    human_height_cm: int
    human_width_cm: int
    zombie_height_cm: int
    zombie_width_cm: int
    beacon_height_cm: int
    beacon_body_radius_cm: int
    outbreak_height_cm: int
    outbreak_radius_cm: int
    human_model_id: str
    zombie_model_id: str
    beacon_model_id: str
    outbreak_model_id: str

    def to_public_dict(self) -> dict[str, Any]:
        d = asdict(self)
        if self.access == "private":
            d["joinCode"] = "***"
        else:
            d.pop("join_code", None)
            d["joinCode"] = ""
        # camelCase for client
        return {
            "name": self.name,
            "description": self.description,
            "maxPlayers": self.max_players,
            "access": self.access,
            "joinCode": d["joinCode"],
            "worldSize": self.world_size,
            "outbreakCount": self.outbreak_count,
            "placement": self.placement,
            "seed": self.seed,
            "startingGold": self.starting_gold,
            "incomePerSec": self.income_per_sec,
            "startingWorkers": self.starting_workers,
            "beaconHp": self.beacon_hp,
            "beaconRadius": self.beacon_radius,
            "expansionCost": self.expansion_cost,
            "expansionRadius": self.expansion_radius,
            "towerCost": self.tower_cost,
            "enemiesPerAction": self.enemies_per_action,
            "enemySpawnGapSec": self.enemy_spawn_gap_sec,
            "enemyHp": self.enemy_hp,
            "enemySpeed": self.enemy_speed,
            "enemyBeaconDamage": self.enemy_beacon_damage,
            "towerDamage": self.tower_damage,
            "towerRange": self.tower_range,
            "towerFireIntervalSec": self.tower_fire_interval_sec,
            "cameraHeightMin": self.camera_height_min,
            "cameraHeightMax": self.camera_height_max,
            "cameraHeightStart": self.camera_height_start,
            "cameraHeightSteps": self.camera_height_steps,
            "measureStepCm": self.measure_step_cm,
            "measureMinCm": self.measure_min_cm,
            "measureMaxCm": self.measure_max_cm,
            "humanHeightCm": self.human_height_cm,
            "humanWidthCm": self.human_width_cm,
            "zombieHeightCm": self.zombie_height_cm,
            "zombieWidthCm": self.zombie_width_cm,
            "beaconHeightCm": self.beacon_height_cm,
            "beaconBodyRadiusCm": self.beacon_body_radius_cm,
            "outbreakHeightCm": self.outbreak_height_cm,
            "outbreakRadiusCm": self.outbreak_radius_cm,
            "humanModelId": self.human_model_id,
            "zombieModelId": self.zombie_model_id,
            "beaconModelId": self.beacon_model_id,
            "outbreakModelId": self.outbreak_model_id,
        }

    def camera_dict(self) -> dict[str, float | int]:
        return {
            "min": self.camera_height_min,
            "max": self.camera_height_max,
            "start": self.camera_height_start,
            "steps": self.camera_height_steps,
        }

    def measure_dict(self) -> dict[str, int]:
        return {
            "stepCm": self.measure_step_cm,
            "minCm": self.measure_min_cm,
            "maxCm": self.measure_max_cm,
            "humanHeightCm": self.human_height_cm,
        }

    def objects_dict(self) -> dict[str, dict[str, int | str]]:
        return {
            "human": {
                "heightCm": self.human_height_cm,
                "widthCm": self.human_width_cm,
                "modelId": self.human_model_id,
            },
            "zombie": {
                "heightCm": self.zombie_height_cm,
                "widthCm": self.zombie_width_cm,
                "modelId": self.zombie_model_id,
            },
            "beacon": {
                "heightCm": self.beacon_height_cm,
                "radiusCm": self.beacon_body_radius_cm,
                "modelId": self.beacon_model_id,
            },
            "outbreak": {
                "heightCm": self.outbreak_height_cm,
                "radiusCm": self.outbreak_radius_cm,
                "modelId": self.outbreak_model_id,
            },
        }

    def to_game_config(self, base: GameConfig) -> GameConfig:
        side = min(self.world_size * _PX_PER_CELL, _MAX_MAP_PX)
        return replace(
            base,
            map_width=side,
            map_height=side,
            max_players=self.max_players,
            starting_gold=self.starting_gold,
            income_per_sec=self.income_per_sec,
            starting_workers=self.starting_workers,
            beacon_hp=self.beacon_hp,
            beacon_radius=self.beacon_radius,
            expansion_cost=self.expansion_cost,
            expansion_radius=self.expansion_radius,
            tower_cost=self.tower_cost,
            enemies_per_action=self.enemies_per_action,
            enemy_spawn_gap_sec=self.enemy_spawn_gap_sec,
            enemy_hp=self.enemy_hp,
            enemy_speed=self.enemy_speed,
            enemy_beacon_damage=self.enemy_beacon_damage,
            tower_damage=self.tower_damage,
            tower_range=self.tower_range,
            tower_fire_interval_sec=self.tower_fire_interval_sec,
        )


def default_spec(base: GameConfig, name: str = "") -> SessionSpec:
    return SessionSpec(
        name=name.strip() or "New session",
        description="",
        max_players=max(2, base.max_players),
        access="public",
        join_code="",
        world_size=32,
        outbreak_count=1,
        placement="symmetric",
        seed=None,
        starting_gold=base.starting_gold,
        income_per_sec=base.income_per_sec,
        starting_workers=base.starting_workers,
        beacon_hp=base.beacon_hp,
        beacon_radius=base.beacon_radius,
        expansion_cost=base.expansion_cost,
        expansion_radius=base.expansion_radius,
        tower_cost=base.tower_cost,
        enemies_per_action=base.enemies_per_action,
        enemy_spawn_gap_sec=base.enemy_spawn_gap_sec,
        enemy_hp=base.enemy_hp,
        enemy_speed=base.enemy_speed,
        enemy_beacon_damage=base.enemy_beacon_damage,
        tower_damage=base.tower_damage,
        tower_range=base.tower_range,
        tower_fire_interval_sec=base.tower_fire_interval_sec,
        camera_height_min=160.0,
        camera_height_max=12000.0,
        camera_height_start=720.0,
        camera_height_steps=5,
        measure_step_cm=MEASURE_STEP_CM,
        measure_min_cm=DEFAULT_MEASURE_MIN_CM,
        measure_max_cm=DEFAULT_MEASURE_MAX_CM,
        human_height_cm=DEFAULT_HUMAN_HEIGHT_CM,
        human_width_cm=DEFAULT_HUMAN_WIDTH_CM,
        zombie_height_cm=DEFAULT_ZOMBIE_HEIGHT_CM,
        zombie_width_cm=DEFAULT_ZOMBIE_WIDTH_CM,
        beacon_height_cm=DEFAULT_BEACON_HEIGHT_CM,
        beacon_body_radius_cm=DEFAULT_BEACON_RADIUS_CM,
        outbreak_height_cm=DEFAULT_OUTBREAK_HEIGHT_CM,
        outbreak_radius_cm=DEFAULT_OUTBREAK_RADIUS_CM,
        human_model_id="",
        zombie_model_id="",
        beacon_model_id="",
        outbreak_model_id="",
    )


def parse_session_spec(raw: dict[str, Any] | None, base: GameConfig) -> tuple[SessionSpec | None, str | None]:
    """Return (spec, error)."""
    d = raw or {}
    base_spec = default_spec(base)

    def num(key: str, alt: str, default: float | int) -> float | int:
        if key in d:
            return d[key]
        if alt in d:
            return d[alt]
        return default

    name = str(d.get("name") or base_spec.name).strip()
    if not name:
        return None, "name required"

    description = str(d.get("description") or "")
    max_players = int(num("maxPlayers", "max_players", base_spec.max_players))
    if max_players < 2:
        return None, "maxPlayers must be >= 2"

    access = str(d.get("access") or "public")
    if access not in ("public", "private"):
        return None, "invalid access"
    join_code = str(d.get("joinCode") or d.get("join_code") or "").strip()
    if access == "private" and not join_code:
        return None, "joinCode required for private access"

    world_size = int(num("worldSize", "world_size", base_spec.world_size))
    if world_size not in WORLD_SIZES:
        return None, f"worldSize must be one of {list(WORLD_SIZES)}"

    outbreak_count = int(num("outbreakCount", "outbreak_count", 1))
    if outbreak_count < 1:
        return None, "outbreakCount must be >= 1"

    placement = str(d.get("placement") or "symmetric")
    if placement not in (
        "symmetric",
        "ring",
        "clustered",
        "spread",
        "seeded_random",
    ):
        return None, "invalid placement"

    seed_raw = d.get("seed", None)
    seed: int | None
    if seed_raw is None or seed_raw == "":
        seed = None
    else:
        seed = int(seed_raw)

    try:
        spec = SessionSpec(
            name=name,
            description=description,
            max_players=max_players,
            access=access,  # type: ignore[arg-type]
            join_code=join_code,
            world_size=world_size,
            outbreak_count=outbreak_count,
            placement=placement,  # type: ignore[arg-type]
            seed=seed,
            starting_gold=float(num("startingGold", "starting_gold", base_spec.starting_gold)),
            income_per_sec=float(num("incomePerSec", "income_per_sec", base_spec.income_per_sec)),
            starting_workers=int(num("startingWorkers", "starting_workers", base_spec.starting_workers)),
            beacon_hp=float(num("beaconHp", "beacon_hp", base_spec.beacon_hp)),
            beacon_radius=float(num("beaconRadius", "beacon_radius", base_spec.beacon_radius)),
            expansion_cost=float(num("expansionCost", "expansion_cost", base_spec.expansion_cost)),
            expansion_radius=float(num("expansionRadius", "expansion_radius", base_spec.expansion_radius)),
            tower_cost=float(num("towerCost", "tower_cost", base_spec.tower_cost)),
            enemies_per_action=int(num("enemiesPerAction", "enemies_per_action", base_spec.enemies_per_action)),
            enemy_spawn_gap_sec=float(num("enemySpawnGapSec", "enemy_spawn_gap_sec", base_spec.enemy_spawn_gap_sec)),
            enemy_hp=float(num("enemyHp", "enemy_hp", base_spec.enemy_hp)),
            enemy_speed=float(num("enemySpeed", "enemy_speed", base_spec.enemy_speed)),
            enemy_beacon_damage=float(num("enemyBeaconDamage", "enemy_beacon_damage", base_spec.enemy_beacon_damage)),
            tower_damage=float(num("towerDamage", "tower_damage", base_spec.tower_damage)),
            tower_range=float(num("towerRange", "tower_range", base_spec.tower_range)),
            tower_fire_interval_sec=float(
                num("towerFireIntervalSec", "tower_fire_interval_sec", base_spec.tower_fire_interval_sec)
            ),
            camera_height_min=float(
                num("cameraHeightMin", "camera_height_min", base_spec.camera_height_min)
            ),
            camera_height_max=float(
                num("cameraHeightMax", "camera_height_max", base_spec.camera_height_max)
            ),
            camera_height_start=float(
                num("cameraHeightStart", "camera_height_start", base_spec.camera_height_start)
            ),
            camera_height_steps=int(
                num("cameraHeightSteps", "camera_height_steps", base_spec.camera_height_steps)
            ),
            measure_step_cm=int(num("measureStepCm", "measure_step_cm", base_spec.measure_step_cm)),
            measure_min_cm=int(num("measureMinCm", "measure_min_cm", base_spec.measure_min_cm)),
            measure_max_cm=int(num("measureMaxCm", "measure_max_cm", base_spec.measure_max_cm)),
            human_height_cm=int(num("humanHeightCm", "human_height_cm", base_spec.human_height_cm)),
            human_width_cm=int(num("humanWidthCm", "human_width_cm", base_spec.human_width_cm)),
            zombie_height_cm=int(num("zombieHeightCm", "zombie_height_cm", base_spec.zombie_height_cm)),
            zombie_width_cm=int(num("zombieWidthCm", "zombie_width_cm", base_spec.zombie_width_cm)),
            beacon_height_cm=int(num("beaconHeightCm", "beacon_height_cm", base_spec.beacon_height_cm)),
            beacon_body_radius_cm=int(
                num("beaconBodyRadiusCm", "beacon_body_radius_cm", base_spec.beacon_body_radius_cm)
            ),
            outbreak_height_cm=int(
                num("outbreakHeightCm", "outbreak_height_cm", base_spec.outbreak_height_cm)
            ),
            outbreak_radius_cm=int(
                num("outbreakRadiusCm", "outbreak_radius_cm", base_spec.outbreak_radius_cm)
            ),
            human_model_id=_clean_model_id(d.get("humanModelId") or d.get("human_model_id")),
            zombie_model_id=_clean_model_id(d.get("zombieModelId") or d.get("zombie_model_id")),
            beacon_model_id=_clean_model_id(d.get("beaconModelId") or d.get("beacon_model_id")),
            outbreak_model_id=_clean_model_id(
                d.get("outbreakModelId") or d.get("outbreak_model_id")
            ),
        )
    except (TypeError, ValueError) as exc:
        return None, f"invalid spec: {exc}"

    if spec.camera_height_min < 1:
        return None, "cameraHeightMin must be >= 1"
    if spec.camera_height_max <= spec.camera_height_min:
        return None, "cameraHeightMax must be > cameraHeightMin"
    if not (spec.camera_height_min <= spec.camera_height_start <= spec.camera_height_max):
        return None, "cameraHeightStart must be between min and max"
    if spec.camera_height_steps < 2:
        return None, "cameraHeightSteps must be >= 2"

    if spec.measure_step_cm < 1:
        return None, "measureStepCm must be >= 1"
    if spec.measure_min_cm < spec.measure_step_cm:
        return None, "measureMinCm must be >= measureStepCm"
    if spec.measure_max_cm < spec.measure_min_cm:
        return None, "measureMaxCm must be >= measureMinCm"
    if spec.measure_min_cm % spec.measure_step_cm != 0:
        return None, "measureMinCm must be a multiple of measureStepCm"
    if spec.measure_max_cm % spec.measure_step_cm != 0:
        return None, "measureMaxCm must be a multiple of measureStepCm"
    if spec.human_height_cm < spec.measure_min_cm:
        return None, "humanHeightCm is required and must be >= measureMinCm"

    dims = (
        ("humanHeightCm", spec.human_height_cm),
        ("humanWidthCm", spec.human_width_cm),
        ("zombieHeightCm", spec.zombie_height_cm),
        ("zombieWidthCm", spec.zombie_width_cm),
        ("beaconHeightCm", spec.beacon_height_cm),
        ("beaconBodyRadiusCm", spec.beacon_body_radius_cm),
        ("outbreakHeightCm", spec.outbreak_height_cm),
        ("outbreakRadiusCm", spec.outbreak_radius_cm),
        ("measureMinCm", spec.measure_min_cm),
        ("measureMaxCm", spec.measure_max_cm),
    )
    for key, val in dims:
        if val < spec.measure_min_cm or val > spec.measure_max_cm:
            return None, f"{key} must be between measureMinCm and measureMaxCm"
        if val % spec.measure_step_cm != 0:
            return None, f"{key} must be a multiple of measureStepCm"

    return spec, None
