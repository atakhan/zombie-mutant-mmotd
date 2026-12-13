from __future__ import annotations

import random
import uuid
from dataclasses import dataclass, field

from mmotd.config import GameConfig
from mmotd.pathfinding import advance_along_polyline
from mmotd.world import (
    Building,
    Enemy,
    MapGraph,
    PlacementAlgo,
    PlayerState,
    TerritoryDisk,
    Tower,
    build_placed_map,
    nearest_alive_beacon,
    path_to_beacon,
    point_in_territory,
)


def _id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


@dataclass
class PendingSpawn:
    delay: float
    path: list[tuple[float, float]]
    target_player_id: str


@dataclass
class GameSim:
    cfg: GameConfig
    placement: PlacementAlgo = "symmetric"
    outbreak_count: int = 1
    seed: int | None = None
    map_graph: MapGraph = field(init=False)
    players: dict[str, PlayerState] = field(default_factory=dict)
    buildings: dict[str, Building] = field(default_factory=dict)
    towers: dict[str, Tower] = field(default_factory=dict)
    enemies: dict[str, Enemy] = field(default_factory=dict)
    tick: int = 0
    pending_spawns: list[PendingSpawn] = field(default_factory=list)
    income_accum: float = 0.0
    actions_total: int = 0
    _slot_owners: dict[int, str] = field(default_factory=dict)
    _rng: random.Random = field(init=False)

    def __post_init__(self) -> None:
        effective_seed = 42 if self.seed is None else int(self.seed)
        self._rng = random.Random(effective_seed)
        self.map_graph = build_placed_map(
            self.cfg,
            placement=self.placement,
            outbreak_count=self.outbreak_count,
            seed=self.seed,
        )

    def available_slot(self) -> int | None:
        for slot in range(self.cfg.max_players):
            if slot not in self._slot_owners:
                return slot
        return None

    def add_player(self, player_id: str, name: str) -> PlayerState | None:
        slot = self.available_slot()
        if slot is None:
            return None
        node_id = self.map_graph.beacon_node_ids[slot]
        bx, by = self.map_graph.nodes[node_id]
        player = PlayerState(
            player_id=player_id,
            slot=slot,
            name=name or f"Player {slot + 1}",
            gold=self.cfg.starting_gold,
            workers=self.cfg.starting_workers,
            alive=True,
            beacon_hp=self.cfg.beacon_hp,
            territory=[
                TerritoryDisk(x=bx, y=by, radius=self.cfg.beacon_radius),
            ],
        )
        self.players[player_id] = player
        self._slot_owners[slot] = player_id
        return player

    def remove_player(self, player_id: str) -> None:
        player = self.players.pop(player_id, None)
        if player is None:
            return
        self._slot_owners.pop(player.slot, None)

    def try_build(self, player_id: str, kind: str, x: float, y: float) -> str | None:
        player = self.players.get(player_id)
        if player is None:
            return "not in session"
        if not player.alive:
            return "beacon destroyed"
        if not (0 <= x <= self.cfg.map_width and 0 <= y <= self.cfg.map_height):
            return "out of map"
        if not point_in_territory(x, y, player.territory):
            return "outside territory"

        if kind == "expansion":
            cost = self.cfg.expansion_cost
            if player.gold < cost:
                return "not enough gold"
            player.gold -= cost
            bid = _id("b")
            self.buildings[bid] = Building(
                building_id=bid,
                owner_id=player_id,
                kind="expansion",
                x=x,
                y=y,
            )
            player.territory.append(
                TerritoryDisk(x=x, y=y, radius=self.cfg.expansion_radius)
            )
            self._spawn_threat_from_action()
            return None

        if kind == "tower":
            cost = self.cfg.tower_cost
            if player.gold < cost:
                return "not enough gold"
            player.gold -= cost
            tid = _id("t")
            self.towers[tid] = Tower(
                tower_id=tid,
                owner_id=player_id,
                x=x,
                y=y,
            )
            self.buildings[tid] = Building(
                building_id=tid,
                owner_id=player_id,
                kind="tower",
                x=x,
                y=y,
            )
            self._spawn_threat_from_action()
            return None

        return "unknown build kind"

    def _pick_outbreak_node(self) -> str:
        """A-018: random epicenter among outbreaks."""
        return self._rng.choice(self.map_graph.outbreak_ids)

    def _spawn_threat_from_action(self) -> None:
        """A-018: successful player action → enemies at outbreak."""
        target = nearest_alive_beacon(self.players, self.map_graph)
        if target is None:
            return
        player_id, beacon_node = target
        outbreak = self._pick_outbreak_node()
        path = path_to_beacon(self.map_graph, beacon_node, outbreak)
        if path is None:
            return

        count = max(0, self.cfg.enemies_per_action)
        for i in range(count):
            self.pending_spawns.append(
                PendingSpawn(
                    delay=i * self.cfg.enemy_spawn_gap_sec,
                    path=path,
                    target_player_id=player_id,
                )
            )
        self.actions_total += 1

    def _spawn_due(self, dt: float) -> None:
        still: list[PendingSpawn] = []
        for spawn in self.pending_spawns:
            spawn.delay -= dt
            if spawn.delay > 0:
                still.append(spawn)
                continue
            x, y = spawn.path[0]
            eid = _id("e")
            self.enemies[eid] = Enemy(
                enemy_id=eid,
                hp=self.cfg.enemy_hp,
                x=x,
                y=y,
                path=spawn.path,
                traveled=0.0,
                target_player_id=spawn.target_player_id,
            )
        self.pending_spawns = still

    def _tick_income(self, dt: float) -> None:
        self.income_accum += dt
        while self.income_accum >= 1.0:
            self.income_accum -= 1.0
            for player in self.players.values():
                if player.alive:
                    player.gold += self.cfg.income_per_sec

    def _tick_enemies(self, dt: float) -> None:
        dead: list[str] = []
        for enemy in self.enemies.values():
            if enemy.reached or enemy.hp <= 0:
                if enemy.hp <= 0:
                    dead.append(enemy.enemy_id)
                continue
            enemy.traveled += self.cfg.enemy_speed * dt
            x, y, traveled, reached = advance_along_polyline(enemy.path, enemy.traveled)
            enemy.x, enemy.y, enemy.traveled = x, y, traveled
            if reached:
                enemy.reached = True
                target = self.players.get(enemy.target_player_id or "")
                if target and target.alive:
                    target.beacon_hp -= self.cfg.enemy_beacon_damage
                    if target.beacon_hp <= 0:
                        target.beacon_hp = 0
                        target.alive = False
                dead.append(enemy.enemy_id)
        for eid in dead:
            self.enemies.pop(eid, None)

    def _tick_towers(self, dt: float) -> None:
        for tower in self.towers.values():
            owner = self.players.get(tower.owner_id)
            if owner is not None and not owner.alive:
                continue
            tower.cooldown = max(0.0, tower.cooldown - dt)
            if tower.cooldown > 0:
                continue
            target = None
            best_d2 = self.cfg.tower_range ** 2
            for enemy in self.enemies.values():
                if enemy.hp <= 0 or enemy.reached:
                    continue
                d2 = (enemy.x - tower.x) ** 2 + (enemy.y - tower.y) ** 2
                if d2 <= best_d2:
                    best_d2 = d2
                    target = enemy
            if target is None:
                continue
            target.hp -= self.cfg.tower_damage
            tower.cooldown = self.cfg.tower_fire_interval_sec
            if target.hp <= 0:
                self.enemies.pop(target.enemy_id, None)

    def tick_once(self) -> None:
        dt = self.cfg.dt
        self.tick += 1
        self._tick_income(dt)
        self._spawn_due(dt)
        self._tick_enemies(dt)
        self._tick_towers(dt)

    def snapshot(self) -> dict:
        roads = [
            {
                "a": {"x": self.map_graph.nodes[a][0], "y": self.map_graph.nodes[a][1]},
                "b": {"x": self.map_graph.nodes[b][0], "y": self.map_graph.nodes[b][1]},
            }
            for a, b in self.map_graph.edges
        ]
        beacons = []
        for slot, node_id in enumerate(self.map_graph.beacon_node_ids):
            x, y = self.map_graph.nodes[node_id]
            owner_id = self._slot_owners.get(slot)
            player = self.players.get(owner_id) if owner_id else None
            beacons.append(
                {
                    "slot": slot,
                    "x": x,
                    "y": y,
                    "ownerId": owner_id,
                    "hp": player.beacon_hp if player else self.cfg.beacon_hp,
                    "maxHp": self.cfg.beacon_hp,
                    "alive": player.alive if player else False,
                }
            )
        outbreaks = [
            {"x": self.map_graph.nodes[oid][0], "y": self.map_graph.nodes[oid][1]}
            for oid in self.map_graph.outbreak_ids
        ]
        primary = outbreaks[0]
        return {
            "type": "state",
            "tick": self.tick,
            "map": {"width": self.cfg.map_width, "height": self.cfg.map_height},
            "actionsTotal": self.actions_total,
            "enemiesPerAction": self.cfg.enemies_per_action,
            "outbreak": primary,
            "outbreaks": outbreaks,
            "roads": roads,
            "beacons": beacons,
            "players": [
                {
                    "id": p.player_id,
                    "slot": p.slot,
                    "name": p.name,
                    "gold": round(p.gold, 2),
                    "workers": p.workers,
                    "alive": p.alive,
                    "beaconHp": round(p.beacon_hp, 2),
                    "territory": [
                        {"x": d.x, "y": d.y, "radius": d.radius} for d in p.territory
                    ],
                }
                for p in self.players.values()
            ],
            "buildings": [
                {
                    "id": b.building_id,
                    "ownerId": b.owner_id,
                    "kind": b.kind,
                    "x": b.x,
                    "y": b.y,
                }
                for b in self.buildings.values()
            ],
            "towers": [
                {
                    "id": t.tower_id,
                    "ownerId": t.owner_id,
                    "x": t.x,
                    "y": t.y,
                }
                for t in self.towers.values()
            ],
            "enemies": [
                {
                    "id": e.enemy_id,
                    "x": e.x,
                    "y": e.y,
                    "hp": round(e.hp, 2),
                    "maxHp": self.cfg.enemy_hp,
                }
                for e in self.enemies.values()
            ],
            "costs": {
                "expansion": self.cfg.expansion_cost,
                "tower": self.cfg.tower_cost,
            },
        }
