from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Callable, Literal

from mmotd.config import GameConfig
from mmotd.pathfinding import polyline_from_nodes, shortest_path

BuildKind = Literal["expansion", "tower"]
WorkerTaskKind = Literal["goto_beacon", "build"]
WorkerActivity = Literal["idle", "moving", "working"]
PlacementAlgo = Literal[
    "symmetric",
    "ring",
    "clustered",
    "spread",
    "seeded_random",
]

MARGIN = 0.12
Pt = tuple[float, float]


@dataclass
class TerritoryDisk:
    x: float
    y: float
    radius: float


@dataclass
class PlayerState:
    player_id: str
    slot: int
    name: str
    gold: float
    workers: int
    alive: bool = True
    beacon_hp: float = 100.0
    territory: list[TerritoryDisk] = field(default_factory=list)


@dataclass
class Building:
    building_id: str
    owner_id: str
    kind: BuildKind
    x: float
    y: float


@dataclass
class Tower:
    tower_id: str
    owner_id: str
    x: float
    y: float
    cooldown: float = 0.0


@dataclass
class BuildSite:
    """Construction flag: gold already spent; labor fills until the building appears."""

    site_id: str
    owner_id: str
    kind: BuildKind
    x: float
    y: float
    labor: float = 0.0
    labor_required: float = 10.0


@dataclass
class WorkerTask:
    kind: WorkerTaskKind
    site_id: str | None = None


@dataclass
class Worker:
    worker_id: str
    owner_id: str
    x: float
    y: float
    queue: list[WorkerTask] = field(default_factory=list)
    activity: WorkerActivity = "idle"


@dataclass
class Enemy:
    enemy_id: str
    hp: float
    x: float
    y: float
    path: list[tuple[float, float]]
    traveled: float = 0.0
    target_player_id: str | None = None
    reached: bool = False


@dataclass
class MapGraph:
    nodes: dict[str, tuple[float, float]]
    edges: list[tuple[str, str]]
    adjacency: dict[str, list[str]]
    outbreak_ids: list[str]
    beacon_node_ids: list[str]  # slot index -> node id

    @property
    def outbreak_id(self) -> str:
        return self.outbreak_ids[0]


def _mulberry32(seed: int) -> Callable[[], float]:
    state = seed & 0xFFFFFFFF

    def rand() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & 0xFFFFFFFF
        z = state
        z = ((z ^ (z >> 15)) * (1 | z)) & 0xFFFFFFFF
        z ^= (z + (((z ^ (z >> 7)) * (61 | z)) & 0xFFFFFFFF)) & 0xFFFFFFFF
        return ((z ^ (z >> 14)) & 0xFFFFFFFF) / 4294967296.0

    return rand


def _clamp01(v: float) -> float:
    return min(1.0 - MARGIN, max(MARGIN, v))


def _dist(a: Pt, b: Pt) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def _on_circle(
    n: int,
    radius: float,
    cx: float = 0.5,
    cy: float = 0.5,
    phase: float = -math.pi / 2,
) -> list[Pt]:
    if n <= 0:
        return []
    if n == 1:
        return [(cx, cy)]
    out: list[Pt] = []
    for i in range(n):
        a = phase + (i / n) * math.pi * 2
        out.append((_clamp01(cx + math.cos(a) * radius), _clamp01(cy + math.sin(a) * radius)))
    return out


def _farthest_point_sample(
    count: int,
    existing: list[Pt],
    rand: Callable[[], float],
    attempts: int = 40,
) -> list[Pt]:
    pts = list(existing)
    added: list[Pt] = []
    for _ in range(count):
        best: Pt | None = None
        best_score = -1.0
        for _k in range(attempts):
            cand = (
                MARGIN + rand() * (1 - 2 * MARGIN),
                MARGIN + rand() * (1 - 2 * MARGIN),
            )
            min_d = min((_dist(cand, p) for p in pts), default=float("inf"))
            if min_d > best_score:
                best_score = min_d
                best = cand
        if best is None:
            best = (0.5, 0.5)
        pts.append(best)
        added.append(best)
    return added


def _place_symmetric(beacons_n: int, outbreaks_n: int) -> tuple[list[Pt], list[Pt]]:
    beacons = _on_circle(beacons_n, 0.38)
    if outbreaks_n == 1:
        outbreaks = [(0.5, 0.5)]
    else:
        outbreaks = _on_circle(
            outbreaks_n,
            0.16 if outbreaks_n <= 3 else 0.22,
            0.5,
            0.5,
            -math.pi / 2 + math.pi / outbreaks_n,
        )
    return beacons, outbreaks


def _place_ring(beacons_n: int, outbreaks_n: int) -> tuple[list[Pt], list[Pt]]:
    outbreaks = _on_circle(outbreaks_n, 0.28)
    phase = -math.pi / 2 + (math.pi / max(outbreaks_n, beacons_n) if outbreaks_n > 0 else 0.0)
    beacons = _on_circle(beacons_n, 0.4, 0.5, 0.5, phase)
    return beacons, outbreaks


def _place_clustered(
    beacons_n: int,
    outbreaks_n: int,
    rand: Callable[[], float],
) -> tuple[list[Pt], list[Pt]]:
    cx = 0.28 + rand() * 0.2
    cy = 0.28 + rand() * 0.2
    outbreaks: list[Pt] = []
    for _ in range(outbreaks_n):
        a = rand() * math.pi * 2
        r = 0.04 + rand() * 0.1
        outbreaks.append((_clamp01(cx + math.cos(a) * r), _clamp01(cy + math.sin(a) * r)))
    bx, by = 1 - cx, 1 - cy
    beacons = _on_circle(beacons_n, 0.18, bx, by, rand() * math.pi * 2)
    return beacons, outbreaks


def _place_spread(
    beacons_n: int,
    outbreaks_n: int,
    rand: Callable[[], float],
) -> tuple[list[Pt], list[Pt]]:
    pts = _farthest_point_sample(outbreaks_n + beacons_n, [], rand, 55)
    return pts[outbreaks_n:], pts[:outbreaks_n]


def _place_seeded_random(
    beacons_n: int,
    outbreaks_n: int,
    rand: Callable[[], float],
) -> tuple[list[Pt], list[Pt]]:
    outbreaks = _farthest_point_sample(outbreaks_n, [], rand, 45)
    beacons = _farthest_point_sample(beacons_n, outbreaks, rand, 45)
    return beacons, outbreaks


def _place_points(
    placement: PlacementAlgo,
    beacons_n: int,
    outbreaks_n: int,
    rand: Callable[[], float],
) -> tuple[list[Pt], list[Pt]]:
    if placement == "ring":
        return _place_ring(beacons_n, outbreaks_n)
    if placement == "clustered":
        return _place_clustered(beacons_n, outbreaks_n, rand)
    if placement == "spread":
        return _place_spread(beacons_n, outbreaks_n, rand)
    if placement == "seeded_random":
        return _place_seeded_random(beacons_n, outbreaks_n, rand)
    return _place_symmetric(beacons_n, outbreaks_n)


def build_placed_map(
    cfg: GameConfig,
    *,
    placement: PlacementAlgo = "symmetric",
    outbreak_count: int = 1,
    seed: int | None = None,
) -> MapGraph:
    """Build road graph from constructor placement rules (matches client minimap)."""
    w, h = float(cfg.map_width), float(cfg.map_height)
    beacons_n = max(2, min(16, cfg.max_players))
    outbreaks_n = max(1, min(32, outbreak_count))
    effective_seed = 42 if seed is None else int(seed)
    rand = _mulberry32(effective_seed)

    beacons_n01, outbreaks_n01 = _place_points(placement, beacons_n, outbreaks_n, rand)

    hx = sum(p[0] for p in outbreaks_n01) / len(outbreaks_n01)
    hy = sum(p[1] for p in outbreaks_n01) / len(outbreaks_n01)
    hub01 = (hx * 0.55 + 0.5 * 0.45, hy * 0.55 + 0.5 * 0.45)

    def to_world(p: Pt) -> Pt:
        return (p[0] * w, p[1] * h)

    nodes: dict[str, Pt] = {"hub": to_world(hub01)}
    outbreak_ids: list[str] = []
    for i, p in enumerate(outbreaks_n01):
        oid = f"outbreak_{i}"
        nodes[oid] = to_world(p)
        outbreak_ids.append(oid)

    beacon_node_ids: list[str] = []
    for i, p in enumerate(beacons_n01):
        bid = f"beacon_{i}"
        nodes[bid] = to_world(p)
        beacon_node_ids.append(bid)

    edges: list[tuple[str, str]] = []
    for oid in outbreak_ids:
        edges.append((oid, "hub"))
    for bid in beacon_node_ids:
        edges.append(("hub", bid))

    adjacency: dict[str, list[str]] = {nid: [] for nid in nodes}
    for a, b in edges:
        adjacency[a].append(b)
        adjacency[b].append(a)

    return MapGraph(
        nodes=nodes,
        edges=edges,
        adjacency=adjacency,
        outbreak_ids=outbreak_ids,
        beacon_node_ids=beacon_node_ids,
    )


def build_template_map(cfg: GameConfig) -> MapGraph:
    """Backward-compatible default: symmetric placement for cfg.max_players."""
    return build_placed_map(cfg, placement="symmetric", outbreak_count=1, seed=42)


def point_in_territory(x: float, y: float, disks: list[TerritoryDisk]) -> bool:
    for d in disks:
        if (x - d.x) ** 2 + (y - d.y) ** 2 <= d.radius ** 2:
            return True
    return False


def nearest_alive_beacon(
    players: dict[str, PlayerState],
    map_graph: MapGraph,
) -> tuple[str, str] | None:
    """Return (player_id, beacon_node_id) for closest alive beacon by path length from any outbreak."""
    best: tuple[float, str, str] | None = None
    for player in players.values():
        if not player.alive:
            continue
        node_id = map_graph.beacon_node_ids[player.slot]
        for oid in map_graph.outbreak_ids:
            path = shortest_path(
                map_graph.adjacency,
                oid,
                node_id,
                map_graph.nodes,
            )
            if path is None:
                continue
            poly = polyline_from_nodes(path, map_graph.nodes)
            length = 0.0
            for i in range(len(poly) - 1):
                x0, y0 = poly[i]
                x1, y1 = poly[i + 1]
                length += ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
            if best is None or length < best[0]:
                best = (length, player.player_id, node_id)
    if best is None:
        return None
    return best[1], best[2]


def path_to_beacon(
    map_graph: MapGraph,
    beacon_node_id: str,
    outbreak_id: str | None = None,
) -> list[tuple[float, float]] | None:
    src = outbreak_id or map_graph.outbreak_id
    node_path = shortest_path(
        map_graph.adjacency,
        src,
        beacon_node_id,
        map_graph.nodes,
    )
    if node_path is None:
        return None
    return polyline_from_nodes(node_path, map_graph.nodes)
