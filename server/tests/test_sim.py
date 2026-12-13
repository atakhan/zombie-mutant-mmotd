from __future__ import annotations

import math

from mmotd.config import GameConfig, load_config
from mmotd.pathfinding import advance_along_polyline, shortest_path
from mmotd.sim import GameSim
from mmotd.world import Enemy, point_in_territory


def cfg(**overrides: float | int) -> GameConfig:
    base = load_config()
    data = base.__dict__.copy()
    data.update(overrides)
    return GameConfig(**data)


def test_passive_income_over_ticks() -> None:
    sim = GameSim(cfg(income_per_sec=1, starting_gold=0, tick_hz=20))
    p = sim.add_player("p1", "A")
    assert p is not None
    for _ in range(20):
        sim.tick_once()
    assert sim.players["p1"].gold == 1.0


def test_build_outside_territory_rejected() -> None:
    sim = GameSim(cfg(beacon_radius=80))
    p = sim.add_player("p1", "A")
    assert p is not None
    err = sim.try_build("p1", "expansion", 10.0, 10.0)
    assert err == "outside territory"
    assert sim.players["p1"].gold == sim.cfg.starting_gold
    assert sim.actions_total == 0
    assert sim.pending_spawns == []


def test_build_expansion_extends_territory() -> None:
    sim = GameSim(cfg(expansion_cost=10, starting_gold=50, enemies_per_action=0))
    p = sim.add_player("p1", "A")
    assert p is not None
    disk = p.territory[0]
    x, y = disk.x, disk.y
    assert point_in_territory(x, y, p.territory)
    err = sim.try_build("p1", "expansion", x, y)
    assert err is None
    assert len(sim.players["p1"].territory) == 2
    assert sim.players["p1"].gold == 40


def test_path_outbreak_to_beacon() -> None:
    sim = GameSim(cfg())
    g = sim.map_graph
    path = shortest_path(g.adjacency, g.outbreak_id, g.beacon_node_ids[0], g.nodes)
    assert path is not None
    assert path[0] == g.outbreak_id
    assert path[-1] == "beacon_0"


def test_placement_changes_layout() -> None:
    a = GameSim(cfg(max_players=4), placement="symmetric", outbreak_count=1, seed=1)
    b = GameSim(cfg(max_players=4), placement="ring", outbreak_count=3, seed=1)
    assert len(a.map_graph.beacon_node_ids) == 4
    assert len(b.map_graph.outbreak_ids) == 3
    assert a.map_graph.nodes[a.map_graph.beacon_node_ids[0]] != b.map_graph.nodes[
        b.map_graph.beacon_node_ids[0]
    ]


def test_seed_is_deterministic() -> None:
    a = GameSim(cfg(max_players=3), placement="seeded_random", outbreak_count=2, seed=99)
    b = GameSim(cfg(max_players=3), placement="seeded_random", outbreak_count=2, seed=99)
    c = GameSim(cfg(max_players=3), placement="seeded_random", outbreak_count=2, seed=100)
    assert a.map_graph.nodes == b.map_graph.nodes
    assert a.map_graph.nodes != c.map_graph.nodes


def test_action_spawns_threat() -> None:
    """A-018: successful build queues enemies at outbreak."""
    sim = GameSim(
        cfg(
            expansion_cost=10,
            starting_gold=50,
            enemies_per_action=2,
            enemy_spawn_gap_sec=0.0,
            enemy_speed=0,
        )
    )
    p = sim.add_player("p1", "A")
    assert p is not None
    disk = p.territory[0]
    err = sim.try_build("p1", "expansion", disk.x, disk.y)
    assert err is None
    assert sim.actions_total == 1
    assert len(sim.pending_spawns) == 2
    sim.tick_once()
    assert len(sim.enemies) == 2
    ox, oy = sim.map_graph.nodes[sim.map_graph.outbreak_id]
    for enemy in sim.enemies.values():
        assert abs(enemy.x - ox) < 1e-6
        assert abs(enemy.y - oy) < 1e-6


def test_failed_action_does_not_spawn() -> None:
    sim = GameSim(cfg(enemies_per_action=3, starting_gold=0))
    p = sim.add_player("p1", "A")
    assert p is not None
    disk = p.territory[0]
    err = sim.try_build("p1", "tower", disk.x, disk.y)
    assert err == "not enough gold"
    assert sim.actions_total == 0
    assert sim.pending_spawns == []


def test_tower_damages_enemy_in_range() -> None:
    from mmotd.world import Tower

    sim = GameSim(
        cfg(
            tower_damage=5,
            tower_range=200,
            tower_fire_interval_sec=0.05,
            starting_gold=100,
            enemy_speed=0,
            enemies_per_action=0,
        )
    )
    p = sim.add_player("p1", "A")
    assert p is not None
    bx, by = p.territory[0].x, p.territory[0].y
    sim.towers["t1"] = Tower(tower_id="t1", owner_id="p1", x=bx, y=by)
    sim.enemies["e1"] = Enemy(
        enemy_id="e1",
        hp=20,
        x=bx + 10,
        y=by,
        path=[(bx + 10, by), (bx, by)],
        target_player_id="p1",
    )
    for _ in range(sim.cfg.tick_hz):
        sim.tick_once()
    if "e1" in sim.enemies:
        assert sim.enemies["e1"].hp < 20


def test_tower_places_flag_then_workers_build() -> None:
    sim = GameSim(
        cfg(
            tower_cost=10,
            tower_labor=10,
            starting_gold=50,
            starting_workers=2,
            worker_speed=500,
            worker_interact_range=40,
            enemies_per_action=0,
            tick_hz=20,
        )
    )
    p = sim.add_player("p1", "A")
    assert p is not None
    bx, by = p.territory[0].x, p.territory[0].y
    assert len(sim.workers) == 2
    err = sim.try_build("p1", "tower", bx + 20, by)
    assert err is None
    assert sim.towers == {}
    assert len(sim.build_sites) == 1
    site = next(iter(sim.build_sites.values()))
    assert site.labor_required == 10
    for w in sim.workers.values():
        assert any(t.kind == "build" and t.site_id == site.site_id for t in w.queue)
    # 2 workers × 1 labor/sec → 5 seconds to finish 10 labor (+ travel)
    for _ in range(sim.cfg.tick_hz * 8):
        sim.tick_once()
    assert sim.build_sites == {}
    assert len(sim.towers) == 1
    tower = next(iter(sim.towers.values()))
    assert abs(tower.x - (bx + 20)) < 1e-6


def test_idle_workers_return_to_beacon() -> None:
    sim = GameSim(
        cfg(
            starting_workers=1,
            worker_speed=200,
            worker_interact_range=40,
            enemies_per_action=0,
            tick_hz=20,
        )
    )
    p = sim.add_player("p1", "A")
    assert p is not None
    bx, by = sim._beacon_pos(p)
    worker = next(iter(sim.workers.values()))
    worker.x = bx + 300
    worker.y = by
    worker.queue.clear()
    for _ in range(sim.cfg.tick_hz * 3):
        sim.tick_once()
    assert math.hypot(worker.x - bx, worker.y - by) <= sim.cfg.worker_interact_range + 1
    assert worker.activity == "idle"


def test_enemy_damages_beacon_on_arrival() -> None:
    sim = GameSim(cfg(enemy_beacon_damage=10, enemy_speed=500, beacon_hp=100))
    p = sim.add_player("p1", "A")
    assert p is not None
    node = sim.map_graph.beacon_node_ids[0]
    bx, by = sim.map_graph.nodes[node]
    sim.enemies["e1"] = Enemy(
        enemy_id="e1",
        hp=20,
        x=bx,
        y=by,
        path=[(bx, by)],
        traveled=0,
        target_player_id="p1",
    )
    sim.tick_once()
    assert "e1" not in sim.enemies
    assert sim.players["p1"].beacon_hp == 90


def test_advance_along_polyline() -> None:
    pts = [(0.0, 0.0), (100.0, 0.0)]
    x, y, traveled, reached = advance_along_polyline(pts, 40)
    assert not reached
    assert abs(x - 40) < 1e-6
    assert abs(y) < 1e-6
    assert abs(traveled - 40) < 1e-6
    x2, y2, _, reached2 = advance_along_polyline(pts, 150)
    assert reached2
    assert abs(x2 - 100) < 1e-6
