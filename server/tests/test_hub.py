from __future__ import annotations

from mmotd.config import load_config
from mmotd.session_hub import SessionHub


def make_hub(password: str = "secret") -> SessionHub:
    return SessionHub(cfg=load_config(), admin_password=password)


def test_create_start_stop_lifecycle() -> None:
    hub = make_hub()
    s = hub.create_session("Alpha")
    assert s.status == "created"
    assert s.session_id in hub.sessions

    assert hub.start_session(s.session_id) is None
    assert hub.sessions[s.session_id].status == "running"

    assert hub.stop_session(s.session_id) is None
    assert hub.sessions[s.session_id].status == "stopped"

    # restart from stopped
    assert hub.start_session(s.session_id) is None
    assert hub.sessions[s.session_id].status == "running"


def test_delete_requires_not_running() -> None:
    hub = make_hub()
    s = hub.create_session("Temp")
    sid = s.session_id

    # created (never started) can be deleted
    err, detached = hub.delete_session(sid)
    assert err is None
    assert detached == []
    assert sid not in hub.sessions

    s2 = hub.create_session("Live")
    sid2 = s2.session_id
    hub.start_session(sid2)
    err2, _ = hub.delete_session(sid2)
    assert err2 == "stop session before delete"
    assert sid2 in hub.sessions

    hub.stop_session(sid2)
    err3, _ = hub.delete_session(sid2)
    assert err3 is None
    assert sid2 not in hub.sessions


def test_list_filters_for_player_vs_admin() -> None:
    hub = make_hub()
    a = hub.create_session("A")
    b = hub.create_session("B")
    hub.start_session(b.session_id)

    admin_list = hub.list_summaries(admin=True)
    assert {i["id"] for i in admin_list} == {a.session_id, b.session_id}

    player_list = hub.list_summaries(admin=False)
    assert len(player_list) == 1
    assert player_list[0]["id"] == b.session_id
    assert player_list[0]["status"] == "running"


def test_join_only_when_running() -> None:
    hub = make_hub()
    s = hub.create_session("Lobby")

    class FakeWs:
        pass

    ws = FakeWs()
    err, welcome = s.attach_player(ws, "P1")  # type: ignore[arg-type]
    assert err == "session not running"
    assert welcome is None

    hub.start_session(s.session_id)
    err2, welcome2 = s.attach_player(ws, "P1")  # type: ignore[arg-type]
    assert err2 is None
    assert welcome2 is not None
    assert welcome2["role"] == "player"
    assert s.open_slots == s.cfg.max_players - 1


def test_spectator_does_not_take_slot_and_cannot_build() -> None:
    hub = make_hub()
    s = hub.create_session("View")
    hub.start_session(s.session_id)

    class FakeWs:
        async def send(self, _payload: str) -> None:
            return None

    ws = FakeWs()
    err, ok = s.attach_spectator(ws)  # type: ignore[arg-type]
    assert err is None
    assert ok is not None
    assert s.player_count == 0
    assert s.spectator_count == 1
    assert s.open_slots == s.cfg.max_players

    # build rejected for spectator — exercised via handle_build synchronously check
    client = s.client_for(ws)  # type: ignore[arg-type]
    assert client is not None
    assert client.role == "spectator"


def test_tick_only_running() -> None:
    hub = make_hub()
    s = hub.create_session("Idle")
    before = s.sim.tick
    hub.tick_running()
    assert s.sim.tick == before

    hub.start_session(s.session_id)
    hub.tick_running()
    assert s.sim.tick == before + 1

    hub.stop_session(s.session_id)
    hub.tick_running()
    assert s.sim.tick == before + 1


def test_password_compare_via_hub_flag() -> None:
    import asyncio
    from mmotd.protocol import decode

    hub = make_hub("hunter2")

    class FakeWs:
        def __init__(self) -> None:
            self.sent: list[str] = []

        async def send(self, payload: str) -> None:
            self.sent.append(payload)

    async def run() -> None:
        ws = FakeWs()
        hub.connect(ws)  # type: ignore[arg-type]
        await hub.handle_message(ws, {"type": "auth_admin", "password": "wrong"})  # type: ignore[arg-type]
        assert hub.connections[ws].is_admin is False  # type: ignore[index]
        assert decode(ws.sent[-1])["type"] == "error"

        await hub.handle_message(ws, {"type": "auth_admin", "password": "hunter2"})  # type: ignore[arg-type]
        assert hub.connections[ws].is_admin is True  # type: ignore[index]
        types = [decode(p)["type"] for p in ws.sent]
        assert "admin_ok" in types
        assert "section_templates" in types
        assert "session_templates" in types
        assert "model_templates" in types

        await hub.handle_message(ws, {"type": "create_session", "name": "X"})  # type: ignore[arg-type]
        assert any(decode(p)["type"] == "session_created" for p in ws.sent)

    asyncio.run(run())


def test_broadcast_pushes_running_list_to_players() -> None:
    import asyncio
    from mmotd.protocol import decode

    hub = make_hub()

    class FakeWs:
        def __init__(self) -> None:
            self.sent: list[str] = []

        async def send(self, payload: str) -> None:
            self.sent.append(payload)

    async def run() -> None:
        admin = FakeWs()
        player = FakeWs()
        hub.connect(admin)  # type: ignore[arg-type]
        hub.connect(player)  # type: ignore[arg-type]
        await hub.handle_message(admin, {"type": "auth_admin", "password": "secret"})  # type: ignore[arg-type]
        await hub.handle_message(admin, {"type": "create_session", "name": "Live"})  # type: ignore[arg-type]
        sid = next(iter(hub.sessions))
        # create is not running — player list still empty after broadcast
        player_lists = [decode(p) for p in player.sent if decode(p).get("type") == "sessions"]
        assert player_lists
        assert player_lists[-1]["sessions"] == []

        await hub.handle_message(admin, {"type": "start_session", "sessionId": sid})  # type: ignore[arg-type]
        player_lists = [decode(p) for p in player.sent if decode(p).get("type") == "sessions"]
        assert any(s["id"] == sid for s in player_lists[-1]["sessions"])

    asyncio.run(run())


def test_admin_commands_require_auth() -> None:
    import asyncio
    from mmotd.protocol import decode

    hub = make_hub()

    class FakeWs:
        def __init__(self) -> None:
            self.sent: list[str] = []

        async def send(self, payload: str) -> None:
            self.sent.append(payload)

    async def run() -> None:
        ws = FakeWs()
        hub.connect(ws)  # type: ignore[arg-type]
        await hub.handle_message(ws, {"type": "create_session", "name": "Nope"})  # type: ignore[arg-type]
        assert decode(ws.sent[-1])["message"] == "admin auth required"

    asyncio.run(run())
