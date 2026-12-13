from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Any, Literal

from websockets.asyncio.server import ServerConnection

from mmotd.config import GameConfig
from mmotd.protocol import encode, error_message, session_models_message, spectate_ok_message, welcome_message
from mmotd.session_spec import SessionSpec
from mmotd.sim import GameSim

SessionStatus = Literal["created", "running", "stopped"]
ClientRole = Literal["player", "spectator"]


@dataclass
class SessionClient:
    ws: ServerConnection
    role: ClientRole
    player_id: str | None = None


@dataclass
class GameSession:
    session_id: str
    name: str
    cfg: GameConfig
    spec: SessionSpec
    template_id: str | None = None
    template_name: str | None = None
    status: SessionStatus = "created"
    sim: GameSim = field(init=False)
    clients: dict[ServerConnection, SessionClient] = field(default_factory=dict)
    object_rigs: dict[str, Any | None] = field(
        default_factory=lambda: {
            "human": None,
            "zombie": None,
            "beacon": None,
            "outbreak": None,
        }
    )

    def __post_init__(self) -> None:
        self.sim = GameSim(
            self.cfg,
            placement=self.spec.placement,
            outbreak_count=self.spec.outbreak_count,
            seed=self.spec.seed,
        )

    @property
    def player_count(self) -> int:
        return sum(1 for c in self.clients.values() if c.role == "player")

    @property
    def open_slots(self) -> int:
        return max(0, self.cfg.max_players - len(self.sim.players))

    @property
    def spectator_count(self) -> int:
        return sum(1 for c in self.clients.values() if c.role == "spectator")

    def summary(self) -> dict:
        return {
            "id": self.session_id,
            "name": self.name,
            "description": self.spec.description,
            "status": self.status,
            "players": self.player_count,
            "maxPlayers": self.cfg.max_players,
            "openSlots": self.open_slots,
            "spectators": self.spectator_count,
            "access": self.spec.access,
            "worldSize": self.spec.world_size,
            "outbreakCount": self.spec.outbreak_count,
            "placement": self.spec.placement,
            "templateId": self.template_id,
            "templateName": self.template_name,
        }

    def attach_player(
        self,
        ws: ServerConnection,
        name: str,
        join_code: str = "",
    ) -> tuple[str | None, dict | None]:
        if self.status != "running":
            return "session not running", None
        if self.spec.access == "private" and join_code != self.spec.join_code:
            return "invalid join code", None
        if any(c.ws is ws for c in self.clients.values()):
            return "already in session", None
        player_id = f"p_{uuid.uuid4().hex[:8]}"
        player = self.sim.add_player(player_id, name)
        if player is None:
            return "session full", None
        self.clients[ws] = SessionClient(ws=ws, role="player", player_id=player_id)
        return None, welcome_message(player_id, player.slot, self.session_id, "player")

    def attach_spectator(self, ws: ServerConnection) -> tuple[str | None, dict | None]:
        if ws in self.clients:
            return "already in session", None
        self.clients[ws] = SessionClient(ws=ws, role="spectator", player_id=None)
        return None, spectate_ok_message(self.session_id)

    def detach(self, ws: ServerConnection) -> None:
        client = self.clients.pop(ws, None)
        if client is None:
            return
        if client.role == "player" and client.player_id:
            self.sim.remove_player(client.player_id)

    def client_for(self, ws: ServerConnection) -> SessionClient | None:
        return self.clients.get(ws)

    async def handle_build(self, ws: ServerConnection, data: dict) -> None:
        client = self.clients.get(ws)
        if client is None:
            await ws.send(encode(error_message("not in session")))
            return
        if client.role != "player" or not client.player_id:
            await ws.send(encode(error_message("spectators cannot build")))
            return
        if self.status != "running":
            await ws.send(encode(error_message("session not running")))
            return
        kind = data.get("kind")
        x = data.get("x")
        y = data.get("y")
        if kind not in ("expansion", "tower"):
            await ws.send(encode(error_message("invalid build kind")))
            return
        if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            await ws.send(encode(error_message("invalid coordinates")))
            return
        err = self.sim.try_build(client.player_id, kind, float(x), float(y))
        if err:
            await ws.send(encode(error_message(err)))

    def tick(self) -> None:
        if self.status == "running":
            self.sim.tick_once()

    def snapshot_payload(self) -> str:
        snap = self.sim.snapshot()
        snap["sessionId"] = self.session_id
        snap["sessionName"] = self.name
        snap["sessionStatus"] = self.status
        snap["camera"] = self.spec.camera_dict()
        snap["measure"] = self.spec.measure_dict()
        snap["objects"] = self.spec.objects_dict()
        return encode(snap)

    def models_payload(self) -> str:
        return encode(session_models_message(self.object_rigs))

    async def broadcast_state(self) -> list[ServerConnection]:
        if not self.clients:
            return []
        payload = self.snapshot_payload()
        dead: list[ServerConnection] = []
        for ws in list(self.clients):
            try:
                await ws.send(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.detach(ws)
        return dead
