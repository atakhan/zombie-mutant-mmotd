from __future__ import annotations

from dataclasses import asdict, dataclass, replace
from typing import Any, Literal

from mmotd.config import GameConfig
from mmotd.game_objects import (
    DEFAULT_OBJECT_IDS,
    GAME_OBJECT_ROLES,
    GameObject,
    GameObjectStore,
    ROLE_TO_SLOT,
    _clean_id,
)

WORLD_SIZES = (16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192)
PlacementAlgo = Literal[
    "symmetric",
    "ring",
    "clustered",
    "spread",
    "seeded_random",
]
AccessMode = Literal["public", "private"]

# worldSize is metres on each side; sim / models use centimetres.
CM_PER_METER = 100

MEASURE_STEP_CM = 10


def map_side_cm(world_size_m: int) -> int:
    """Playable map side length in centimetres for a worldSize in metres."""
    return max(1, int(world_size_m)) * CM_PER_METER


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
    expansion_cost: float
    expansion_radius: float
    enemies_per_action: int
    enemy_spawn_gap_sec: float
    camera_height_min: float
    camera_height_max: float
    camera_height_start: float
    measure_step_cm: int
    worker_object_id: str
    zombie_object_id: str
    beacon_object_id: str
    outbreak_object_id: str
    tower_object_id: str
    # Resolved archetypes (session lifetime; not edited in world form).
    worker: GameObject
    zombie: GameObject
    beacon: GameObject
    outbreak: GameObject
    tower: GameObject

    def object_ids(self) -> dict[str, str]:
        return {
            "worker": self.worker_object_id,
            "zombie": self.zombie_object_id,
            "beacon": self.beacon_object_id,
            "outbreak": self.outbreak_object_id,
            "tower": self.tower_object_id,
        }

    def resolved_by_role(self) -> dict[str, GameObject]:
        return {
            "worker": self.worker,
            "zombie": self.zombie,
            "beacon": self.beacon,
            "outbreak": self.outbreak,
            "tower": self.tower,
        }

    def to_public_dict(self) -> dict[str, Any]:
        d = asdict(self)
        if self.access == "private":
            d["joinCode"] = "***"
        else:
            d.pop("join_code", None)
            d["joinCode"] = ""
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
            "expansionCost": self.expansion_cost,
            "expansionRadius": self.expansion_radius,
            "enemiesPerAction": self.enemies_per_action,
            "enemySpawnGapSec": self.enemy_spawn_gap_sec,
            "cameraHeightMin": self.camera_height_min,
            "cameraHeightMax": self.camera_height_max,
            "cameraHeightStart": self.camera_height_start,
            "measureStepCm": self.measure_step_cm,
            "workerObjectId": self.worker_object_id,
            "zombieObjectId": self.zombie_object_id,
            "beaconObjectId": self.beacon_object_id,
            "outbreakObjectId": self.outbreak_object_id,
            "towerObjectId": self.tower_object_id,
        }

    def camera_dict(self) -> dict[str, float | int]:
        # Map side grows with worldSize (m→cm); form camera max often stays ~12000.
        # Raise max to at least map side so a square viewport can frame the whole map.
        # Client recomputes the exact fit height from viewport aspect.
        side = float(map_side_cm(self.world_size))
        max_h = max(float(self.camera_height_max), side)
        min_h = float(self.camera_height_min)
        start = min(max_h, max(min_h, float(self.camera_height_start)))
        return {
            "min": min_h,
            "max": max_h,
            "start": start,
        }

    def measure_dict(self) -> dict[str, int]:
        return {
            "stepCm": self.measure_step_cm,
            "humanHeightCm": self.worker.height_cm,
        }

    def objects_dict(self) -> dict[str, dict[str, int | str]]:
        out: dict[str, dict[str, int | str]] = {}
        for role, slot in ROLE_TO_SLOT.items():
            obj = self.resolved_by_role()[role]
            out[slot] = obj.footprint_for_slot()
        return out

    def model_ids_for_slots(self) -> dict[str, str]:
        return {
            slot: self.resolved_by_role()[role].model_id
            for role, slot in ROLE_TO_SLOT.items()
        }

    def to_game_config(self, base: GameConfig) -> GameConfig:
        side = map_side_cm(self.world_size)
        return replace(
            base,
            map_width=side,
            map_height=side,
            max_players=self.max_players,
            starting_gold=self.starting_gold,
            income_per_sec=self.income_per_sec,
            starting_workers=self.starting_workers,
            beacon_hp=self.beacon.hp,
            beacon_radius=self.beacon.territory_radius,
            expansion_cost=self.expansion_cost,
            expansion_radius=self.expansion_radius,
            tower_cost=self.tower.cost,
            enemies_per_action=self.enemies_per_action,
            enemy_spawn_gap_sec=self.enemy_spawn_gap_sec,
            enemy_hp=self.zombie.hp,
            enemy_speed=self.zombie.speed,
            enemy_beacon_damage=self.zombie.beacon_damage,
            tower_damage=self.tower.damage,
            tower_range=self.tower.range,
            tower_fire_interval_sec=self.tower.fire_interval_sec,
        )


def default_spec(base: GameConfig, name: str = "", store: GameObjectStore | None = None) -> SessionSpec:
    go = store or GameObjectStore()
    bundle = go.resolve_bundle(dict(DEFAULT_OBJECT_IDS))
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
        expansion_cost=base.expansion_cost,
        expansion_radius=base.expansion_radius,
        enemies_per_action=base.enemies_per_action,
        enemy_spawn_gap_sec=base.enemy_spawn_gap_sec,
        camera_height_min=160.0,
        camera_height_max=12000.0,
        camera_height_start=720.0,
        measure_step_cm=MEASURE_STEP_CM,
        worker_object_id=bundle["worker"].id,
        zombie_object_id=bundle["zombie"].id,
        beacon_object_id=bundle["beacon"].id,
        outbreak_object_id=bundle["outbreak"].id,
        tower_object_id=bundle["tower"].id,
        worker=bundle["worker"],
        zombie=bundle["zombie"],
        beacon=bundle["beacon"],
        outbreak=bundle["outbreak"],
        tower=bundle["tower"],
    )


def parse_session_spec(
    raw: dict[str, Any] | None,
    base: GameConfig,
    store: GameObjectStore | None = None,
) -> tuple[SessionSpec | None, str | None]:
    """Return (spec, error). Resolves game objects from store (seeds if missing)."""
    d = raw or {}
    go = store or GameObjectStore()
    base_spec = default_spec(base, store=go)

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

    id_map = {
        "worker": _clean_id(
            d.get("workerObjectId") or d.get("worker_object_id") or base_spec.worker_object_id
        ),
        "zombie": _clean_id(
            d.get("zombieObjectId") or d.get("zombie_object_id") or base_spec.zombie_object_id
        ),
        "beacon": _clean_id(
            d.get("beaconObjectId") or d.get("beacon_object_id") or base_spec.beacon_object_id
        ),
        "outbreak": _clean_id(
            d.get("outbreakObjectId")
            or d.get("outbreak_object_id")
            or base_spec.outbreak_object_id
        ),
        "tower": _clean_id(
            d.get("towerObjectId") or d.get("tower_object_id") or base_spec.tower_object_id
        ),
    }
    for role in GAME_OBJECT_ROLES:
        if not id_map[role]:
            id_map[role] = DEFAULT_OBJECT_IDS[role]

    bundle = go.resolve_bundle(id_map)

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
            expansion_cost=float(num("expansionCost", "expansion_cost", base_spec.expansion_cost)),
            expansion_radius=float(num("expansionRadius", "expansion_radius", base_spec.expansion_radius)),
            enemies_per_action=int(num("enemiesPerAction", "enemies_per_action", base_spec.enemies_per_action)),
            enemy_spawn_gap_sec=float(num("enemySpawnGapSec", "enemy_spawn_gap_sec", base_spec.enemy_spawn_gap_sec)),
            camera_height_min=float(
                num("cameraHeightMin", "camera_height_min", base_spec.camera_height_min)
            ),
            camera_height_max=float(
                num("cameraHeightMax", "camera_height_max", base_spec.camera_height_max)
            ),
            camera_height_start=float(
                num("cameraHeightStart", "camera_height_start", base_spec.camera_height_start)
            ),
            measure_step_cm=int(num("measureStepCm", "measure_step_cm", base_spec.measure_step_cm)),
            worker_object_id=bundle["worker"].id,
            zombie_object_id=bundle["zombie"].id,
            beacon_object_id=bundle["beacon"].id,
            outbreak_object_id=bundle["outbreak"].id,
            tower_object_id=bundle["tower"].id,
            worker=bundle["worker"],
            zombie=bundle["zombie"],
            beacon=bundle["beacon"],
            outbreak=bundle["outbreak"],
            tower=bundle["tower"],
        )
    except (TypeError, ValueError) as exc:
        return None, f"invalid spec: {exc}"

    if spec.camera_height_min < 1:
        return None, "cameraHeightMin must be >= 1"
    if spec.camera_height_max <= spec.camera_height_min:
        return None, "cameraHeightMax must be > cameraHeightMin"
    if not (spec.camera_height_min <= spec.camera_height_start <= spec.camera_height_max):
        return None, "cameraHeightStart must be between min and max"

    if spec.measure_step_cm < 1:
        return None, "measureStepCm must be >= 1"

    return spec, None
