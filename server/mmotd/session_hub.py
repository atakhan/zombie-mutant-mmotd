from __future__ import annotations

import hmac
import uuid
from dataclasses import dataclass, field

from websockets.asyncio.server import ServerConnection

from mmotd.config import GameConfig
from mmotd.protocol import (
    admin_ok_message,
    encode,
    error_message,
    sessions_list_message,
)
from mmotd.section_templates import SectionTemplateStore
from mmotd.session_templates import SessionTemplateStore
from mmotd.game_objects import GameObjectStore
from mmotd.model_templates import ModelTemplateStore
from mmotd.session import GameSession
from mmotd.session_spec import SessionSpec, default_spec, parse_session_spec


@dataclass
class HubConnection:
    ws: ServerConnection
    is_admin: bool = False
    session_id: str | None = None


@dataclass
class SessionHub:
    cfg: GameConfig
    admin_password: str
    sessions: dict[str, GameSession] = field(default_factory=dict)
    connections: dict[ServerConnection, HubConnection] = field(default_factory=dict)
    templates: SectionTemplateStore = field(default_factory=SectionTemplateStore)
    session_templates: SessionTemplateStore = field(default_factory=SessionTemplateStore)
    model_templates: ModelTemplateStore = field(default_factory=ModelTemplateStore)
    game_objects: GameObjectStore = field(default_factory=GameObjectStore)

    def connect(self, ws: ServerConnection) -> None:
        self.connections[ws] = HubConnection(ws=ws)

    def disconnect(self, ws: ServerConnection) -> None:
        link = self.connections.pop(ws, None)
        if link is None:
            return
        if link.session_id:
            session = self.sessions.get(link.session_id)
            if session:
                session.detach(ws)

    def _require_admin(self, link: HubConnection) -> str | None:
        if not link.is_admin:
            return "admin auth required"
        return None

    def _leave_session(self, link: HubConnection) -> None:
        if not link.session_id:
            return
        session = self.sessions.get(link.session_id)
        if session:
            session.detach(link.ws)
        link.session_id = None

    def create_session(
        self,
        name: str = "",
        *,
        spec: SessionSpec | None = None,
        template_id: str | None = None,
        template_name: str | None = None,
    ) -> GameSession:
        sid = f"s_{uuid.uuid4().hex[:8]}"
        resolved = spec or default_spec(
            self.cfg,
            name=name or f"Session {len(self.sessions) + 1}",
            store=self.game_objects,
        )
        game_cfg = resolved.to_game_config(self.cfg)
        session = GameSession(
            session_id=sid,
            name=resolved.name,
            cfg=game_cfg,
            spec=resolved,
            template_id=template_id,
            template_name=template_name,
            status="created",
            object_rigs=self.model_templates.rigs_for_spec(resolved),
        )
        self.sessions[sid] = session
        return session

    def start_session(self, session_id: str) -> str | None:
        session = self.sessions.get(session_id)
        if session is None:
            return "session not found"
        if session.status == "running":
            return "already running"
        if session.status == "stopped":
            # Restart allowed: resume ticking existing world
            session.status = "running"
            return None
        session.status = "running"
        return None

    def stop_session(self, session_id: str) -> str | None:
        session = self.sessions.get(session_id)
        if session is None:
            return "session not found"
        if session.status == "stopped":
            return "already stopped"
        session.status = "stopped"
        return None

    def delete_session(self, session_id: str) -> tuple[str | None, list[ServerConnection]]:
        """Remove a non-running session. Returns (error, detached websockets)."""
        session = self.sessions.get(session_id)
        if session is None:
            return "session not found", []
        if session.status == "running":
            return "stop session before delete", []
        detached = list(session.clients.keys())
        for ws in detached:
            session.detach(ws)
            link = self.connections.get(ws)
            if link is not None and link.session_id == session_id:
                link.session_id = None
        del self.sessions[session_id]
        return None, detached

    def list_summaries(self, *, admin: bool) -> list[dict]:
        items = [s.summary() for s in self.sessions.values()]
        if admin:
            return sorted(items, key=lambda x: x["name"].lower())
        return sorted(
            [i for i in items if i["status"] == "running"],
            key=lambda x: x["name"].lower(),
        )

    async def broadcast_session_lists(self) -> None:
        """Push filtered session lists so Lobby/Ops stay fresh without Refresh."""
        dead: list[ServerConnection] = []
        for ws, link in list(self.connections.items()):
            payload = encode(
                sessions_list_message(self.list_summaries(admin=link.is_admin))
            )
            try:
                await ws.send(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)

    async def handle_message(self, ws: ServerConnection, data: dict) -> None:
        link = self.connections.get(ws)
        if link is None:
            return
        msg_type = data.get("type")

        if msg_type == "auth_admin":
            password = str(data.get("password") or "")
            if hmac.compare_digest(password, self.admin_password):
                link.is_admin = True
                await ws.send(encode(admin_ok_message()))
                await ws.send(
                    encode(
                        {
                            "type": "section_templates",
                            "templates": self.templates.list_all(),
                        }
                    )
                )
                await ws.send(
                    encode(
                        {
                            "type": "session_templates",
                            "templates": self.session_templates.list_all(),
                        }
                    )
                )
                await ws.send(
                    encode(
                        {
                            "type": "model_templates",
                            "templates": self.model_templates.list_all(),
                        }
                    )
                )
                await ws.send(
                    encode(
                        {
                            "type": "game_objects",
                            "objects": self.game_objects.list_all(),
                        }
                    )
                )
            else:
                link.is_admin = False
                await ws.send(encode(error_message("invalid admin password")))
            return

        if msg_type == "list_sessions":
            await ws.send(
                encode(sessions_list_message(self.list_summaries(admin=link.is_admin)))
            )
            return

        if msg_type == "list_section_templates":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "section_templates",
                        "templates": self.templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "save_section_template":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            section = str(data.get("section") or "")
            name = str(data.get("name") or "")
            values = data.get("values")
            if not isinstance(values, dict):
                values = {}
            tid_raw = data.get("id")
            template_id = str(tid_raw) if tid_raw else None
            tpl, tpl_err = self.templates.save(section, name, values, template_id)
            if tpl_err or tpl is None:
                await ws.send(encode(error_message(tpl_err or "save failed")))
                return
            await ws.send(
                encode(
                    {
                        "type": "section_template_saved",
                        "template": tpl.to_dict(),
                        "templates": self.templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "delete_section_template":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            section = str(data.get("section") or "")
            tid = str(data.get("id") or "")
            del_err = self.templates.delete(section, tid)
            if del_err:
                await ws.send(encode(error_message(del_err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "section_template_deleted",
                        "section": section,
                        "id": tid,
                        "templates": self.templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "list_session_templates":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "session_templates",
                        "templates": self.session_templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "save_session_template":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            name = str(data.get("name") or "")
            spec_raw = data.get("spec")
            if not isinstance(spec_raw, dict):
                spec_raw = {}
            tid_raw = data.get("id")
            template_id = str(tid_raw) if tid_raw else None
            tpl, tpl_err = self.session_templates.save(name, spec_raw, template_id)
            if tpl_err or tpl is None:
                await ws.send(encode(error_message(tpl_err or "save failed")))
                return
            await ws.send(
                encode(
                    {
                        "type": "session_template_saved",
                        "template": tpl.to_dict(),
                        "templates": self.session_templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "delete_session_template":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            tid = str(data.get("id") or "")
            del_err = self.session_templates.delete(tid)
            if del_err:
                await ws.send(encode(error_message(del_err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "session_template_deleted",
                        "id": tid,
                        "templates": self.session_templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "list_model_templates":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "model_templates",
                        "templates": self.model_templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "save_model_template":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            name = str(data.get("name") or "")
            rig_raw = data.get("rig")
            if not isinstance(rig_raw, dict):
                rig_raw = {}
            tid_raw = data.get("id")
            template_id = str(tid_raw) if tid_raw else None
            tpl, tpl_err = self.model_templates.save(name, rig_raw, template_id)
            if tpl_err or tpl is None:
                await ws.send(encode(error_message(tpl_err or "save failed")))
                return
            await ws.send(
                encode(
                    {
                        "type": "model_template_saved",
                        "template": tpl.to_dict(),
                        "templates": self.model_templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "delete_model_template":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            tid = str(data.get("id") or "")
            del_err = self.model_templates.delete(tid)
            if del_err:
                await ws.send(encode(error_message(del_err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "model_template_deleted",
                        "id": tid,
                        "templates": self.model_templates.list_all(),
                    }
                )
            )
            return

        if msg_type == "list_game_objects":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "game_objects",
                        "objects": self.game_objects.list_all(),
                    }
                )
            )
            return

        if msg_type == "save_game_object":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            payload = data.get("object")
            if not isinstance(payload, dict):
                payload = {k: v for k, v in data.items() if k not in ("type", "id")}
            tid_raw = data.get("id")
            object_id = str(tid_raw) if tid_raw else None
            obj, obj_err = self.game_objects.save(payload, object_id)
            if obj_err or obj is None:
                await ws.send(encode(error_message(obj_err or "save failed")))
                return
            await ws.send(
                encode(
                    {
                        "type": "game_object_saved",
                        "object": obj.to_dict(),
                        "objects": self.game_objects.list_all(),
                    }
                )
            )
            return

        if msg_type == "delete_game_object":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            tid = str(data.get("id") or "")
            del_err = self.game_objects.delete(tid)
            if del_err:
                await ws.send(encode(error_message(del_err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "game_object_deleted",
                        "id": tid,
                        "objects": self.game_objects.list_all(),
                    }
                )
            )
            return

        if msg_type == "create_session":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            template_id: str | None = None
            template_name: str | None = None
            raw_spec = data.get("spec")
            if raw_spec is None and data.get("name"):
                raw_spec = {"name": data.get("name")}
            if not isinstance(raw_spec, dict):
                raw_spec = {}
            tid_raw = data.get("templateId") or data.get("template_id")
            if tid_raw:
                tpl = self.session_templates.get(str(tid_raw))
                if tpl is None:
                    await ws.send(encode(error_message("template not found")))
                    return
                template_id = tpl.id
                template_name = tpl.name
                raw_spec = {**tpl.spec, **raw_spec}
            spec, spec_err = parse_session_spec(raw_spec, self.cfg, store=self.game_objects)
            if spec_err or spec is None:
                await ws.send(encode(error_message(spec_err or "invalid spec")))
                return
            session = self.create_session(
                spec=spec,
                template_id=template_id,
                template_name=template_name,
            )
            await ws.send(
                encode(
                    {
                        "type": "session_created",
                        "session": session.summary(),
                    }
                )
            )
            await self.broadcast_session_lists()
            return

        if msg_type == "start_session":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            sid = str(data.get("sessionId") or "")
            start_err = self.start_session(sid)
            if start_err:
                await ws.send(encode(error_message(start_err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "session_updated",
                        "session": self.sessions[sid].summary(),
                    }
                )
            )
            await self.broadcast_session_lists()
            return

        if msg_type == "stop_session":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            sid = str(data.get("sessionId") or "")
            stop_err = self.stop_session(sid)
            if stop_err:
                await ws.send(encode(error_message(stop_err)))
                return
            await ws.send(
                encode(
                    {
                        "type": "session_updated",
                        "session": self.sessions[sid].summary(),
                    }
                )
            )
            await self.broadcast_session_lists()
            return

        if msg_type == "delete_session":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            sid = str(data.get("sessionId") or "")
            del_err, detached = self.delete_session(sid)
            if del_err:
                await ws.send(encode(error_message(del_err)))
                return
            left = encode({"type": "left_session"})
            for client_ws in detached:
                try:
                    await client_ws.send(left)
                except Exception:
                    pass
            await ws.send(encode({"type": "session_deleted", "sessionId": sid}))
            await self.broadcast_session_lists()
            return

        if msg_type == "leave_session":
            self._leave_session(link)
            await ws.send(encode({"type": "left_session"}))
            await self.broadcast_session_lists()
            return

        if msg_type == "join":
            sid = str(data.get("sessionId") or "")
            session = self.sessions.get(sid)
            if session is None:
                await ws.send(encode(error_message("session not found")))
                return
            self._leave_session(link)
            name = str(data.get("name") or "")
            join_code = str(data.get("joinCode") or data.get("join_code") or "")
            join_err, welcome = session.attach_player(ws, name, join_code=join_code)
            if join_err:
                await ws.send(encode(error_message(join_err)))
                return
            link.session_id = sid
            assert welcome is not None
            await ws.send(encode(welcome))
            await ws.send(session.models_payload())
            await ws.send(session.snapshot_payload())
            await self.broadcast_session_lists()
            return

        if msg_type == "spectate":
            err = self._require_admin(link)
            if err:
                await ws.send(encode(error_message(err)))
                return
            sid = str(data.get("sessionId") or "")
            session = self.sessions.get(sid)
            if session is None:
                await ws.send(encode(error_message("session not found")))
                return
            self._leave_session(link)
            spec_err, ok = session.attach_spectator(ws)
            if spec_err:
                await ws.send(encode(error_message(spec_err)))
                return
            link.session_id = sid
            assert ok is not None
            await ws.send(encode(ok))
            await ws.send(session.models_payload())
            await ws.send(session.snapshot_payload())
            return

        if msg_type == "build":
            if not link.session_id:
                await ws.send(encode(error_message("join a session first")))
                return
            session = self.sessions.get(link.session_id)
            if session is None:
                await ws.send(encode(error_message("session not found")))
                return
            await session.handle_build(ws, data)
            return

        await ws.send(encode(error_message(f"unknown type: {msg_type}")))

    def tick_running(self) -> None:
        for session in self.sessions.values():
            session.tick()

    async def broadcast_running(self) -> None:
        for session in self.sessions.values():
            if session.status != "running":
                continue
            dead = await session.broadcast_state()
            for ws in dead:
                link = self.connections.get(ws)
                if link is not None:
                    link.session_id = None
