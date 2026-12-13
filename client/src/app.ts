import { createLobbyController } from "./lobby/lobby";
import { t } from "./i18n";
import { GameSocket } from "./net";
import { createConstructorController } from "./constructor";
import { createOpsCreateController } from "./ops/create";
import { createOpsController } from "./ops/ops";
import { emptyTemplateMap } from "./ops/sectionTemplates";
import { createSessionController, type SessionReturnTo } from "./session";
import { createShellController } from "./shell/shell";
import { showToast } from "./toast";
import type {
  AppScreen,
  ClientRole,
  ServerMessage,
  GameObjectDto,
  ModelTemplateDto,
  SessionSummary,
  SessionTemplateDto,
} from "./types";

function sessionTemplatesFromMsg(raw: unknown): SessionTemplateDto[] {
  return Array.isArray(raw) ? (raw as SessionTemplateDto[]) : [];
}

export function createApp(wsUrl: string): { start: () => void } {
  const params = new URLSearchParams(location.search);
  const initialName =
    params.get("name") || `Player-${Math.floor(Math.random() * 900 + 100)}`;

  const screenShell = document.querySelector<HTMLElement>("#screen-shell")!;
  const screenLobby = document.querySelector<HTMLElement>("#screen-lobby")!;
  const screenOps = document.querySelector<HTMLElement>("#screen-ops")!;
  const screenOpsCreate = document.querySelector<HTMLElement>("#screen-ops-create")!;
  const screenConstructor = document.querySelector<HTMLElement>("#screen-constructor")!;
  const screenSession = document.querySelector<HTMLElement>("#screen-session")!;
  const toastEl = document.querySelector<HTMLElement>("#toast")!;

  let screen: AppScreen = "shell";
  let sessions: SessionSummary[] = [];
  let sessionTemplates: SessionTemplateDto[] = [];
  let modelTemplates: ModelTemplateDto[] = [];
  let gameObjects: GameObjectDto[] = [];
  let netStatus: "connecting" | "open" | "closed" = "connecting";

  const show = (next: AppScreen) => {
    screen = next;
    screenShell.classList.toggle("hidden", next !== "shell");
    screenLobby.classList.toggle("hidden", next !== "lobby");
    screenOps.classList.toggle("hidden", next !== "ops");
    screenOpsCreate.classList.toggle("hidden", next !== "ops_create");
    screenConstructor.classList.toggle("hidden", next !== "constructor");
    screenSession.classList.toggle("hidden", next !== "session");
    if (next === "constructor") ctor.mount();
  };

  const refreshLists = () => {
    if (screen === "lobby") lobby.render(sessions);
    if (screen === "ops") ops.render(sessions, sessionTemplates);
  };

  const leaveSessionToMeta = () => {
    const back = session.returnTo;
    session.unmount();
    show(back);
    socket.send({ type: "list_sessions" });
  };

  const enterSession = (role: ClientRole, selfId: string | null) => {
    const returnTo: SessionReturnTo =
      role === "spectator" || shell.mode === "admin" ? "ops" : "lobby";
    session.mount({ role, selfId, returnTo });
    show("session");
  };

  const onMessage = (msg: ServerMessage) => {
    if (msg.type === "admin_ok") {
      shell.clearAwaitingAdmin();
      shell.setError(null);
      show("ops");
      socket.send({ type: "list_sessions" });
      /* section / session / model templates are pushed on auth (see session_hub) */
      return;
    }
    if (
      msg.type === "section_templates" ||
      msg.type === "section_template_saved" ||
      msg.type === "section_template_deleted"
    ) {
      opsCreate.setTemplates(msg.templates ?? emptyTemplateMap());
      return;
    }
    if (
      msg.type === "session_templates" ||
      msg.type === "session_template_saved" ||
      msg.type === "session_template_deleted"
    ) {
      sessionTemplates = sessionTemplatesFromMsg(msg.templates);
      refreshLists();
      if (msg.type === "session_template_saved" && screen === "ops_create") {
        show("ops");
      }
      return;
    }
    if (
      msg.type === "model_templates" ||
      msg.type === "model_template_saved" ||
      msg.type === "model_template_deleted"
    ) {
      modelTemplates = Array.isArray(msg.templates) ? msg.templates : [];
      ctor.setTemplates(modelTemplates);
      if (msg.type === "model_template_saved") {
        ctor.noteSaved(msg.template.id, msg.template.name);
      }
      return;
    }
    if (
      msg.type === "game_objects" ||
      msg.type === "game_object_saved" ||
      msg.type === "game_object_deleted"
    ) {
      gameObjects = Array.isArray(msg.objects) ? msg.objects : [];
      opsCreate.setGameObjects(gameObjects);
      ctor.setGameObjects(gameObjects);
      if (msg.type === "game_object_saved") {
        ctor.noteObjectSaved(msg.object.id, msg.object.name);
      }
      return;
    }
    if (msg.type === "sessions") {
      sessions = msg.sessions;
      refreshLists();
      return;
    }
    if (msg.type === "session_created") {
      show("ops");
      socket.send({ type: "list_sessions" });
      return;
    }
    if (msg.type === "session_updated" || msg.type === "session_deleted") {
      socket.send({ type: "list_sessions" });
      return;
    }
    if (msg.type === "welcome") {
      enterSession(msg.role, msg.playerId);
      return;
    }
    if (msg.type === "spectate_ok") {
      enterSession("spectator", null);
      return;
    }
    if (msg.type === "session_models") {
      session.setObjectRigs(msg.models ?? {});
      return;
    }
    if (msg.type === "left_session") {
      if (screen === "session" && session.active) {
        leaveSessionToMeta();
      }
      return;
    }
    if (msg.type === "error") {
      if (shell.awaitingAdmin) {
        shell.clearAwaitingAdmin();
        shell.setError(msg.message);
        return;
      }
      if (screen === "constructor") {
        showToast(toastEl, msg.message);
        return;
      }
      if (screen === "ops_create") {
        const m = msg.message || "";
        if (m.includes("unknown type") && m.includes("session_template")) {
          opsCreate.setError(t("ops.sessionTemplatesUnsupported"));
        } else {
          opsCreate.setError(msg.message);
        }
        return;
      }
      if (screen === "ops" && msg.message.includes("unknown type") && msg.message.includes("session_template")) {
        showToast(toastEl, t("ops.sessionTemplatesUnsupported"));
        return;
      }
      if (screen === "ops") {
        showToast(toastEl, msg.message);
        return;
      }
      showToast(toastEl, msg.message);
      return;
    }
    if (msg.type === "state") {
      session.onState(msg);
    }
  };

  const socket = new GameSocket(
    wsUrl,
    onMessage,
    (status) => {
      netStatus = status;
      shell.setNetStatus(status);
    },
  );

  const shell = createShellController(screenShell, socket, initialName, {
    onPlayerContinue: () => {
      show("lobby");
      socket.send({ type: "list_sessions" });
    },
    onAdminAuthStart: () => {
      /* shell sets awaitingAdmin internally */
    },
  });

  const lobby = createLobbyController(
    screenLobby,
    socket,
    () => shell.displayName,
    () => show("shell"),
  );

  const openOpsCreate = () => {
    opsCreate.setError(null);
    show("ops_create");
  };

  const opsCreate = createOpsCreateController(screenOpsCreate, socket, {
    onBack: () => show("ops"),
    onCreated: () => {
      /* wait for session_created → ops */
    },
    onTemplateSaved: () => {
      /* wait for session_template_saved → ops */
    },
  });

  const ctor = createConstructorController(screenConstructor, socket, {
    onBack: () => show("ops"),
  });

  const ops = createOpsController(screenOps, socket, {
    onBack: () => show("shell"),
    onOpenCustomSession: () => {
      opsCreate.reset();
      openOpsCreate();
    },
    onNewTemplate: () => {
      opsCreate.open({ kind: "template" });
      openOpsCreate();
    },
    onEditTemplate: (tpl) => {
      opsCreate.open({
        kind: "template",
        templateId: tpl.id,
        templateLabel: tpl.name,
        spec: tpl.spec,
      });
      openOpsCreate();
    },
    onOpenConstructor: () => show("constructor"),
  });

  const session = createSessionController(screenSession, socket, leaveSessionToMeta);

  const frame = () => {
    if (screen === "session") {
      session.tickFrame(netStatus);
    }
    if (screen === "constructor") {
      ctor.tickFrame();
    }
    requestAnimationFrame(frame);
  };

  return {
    start() {
      show("shell");
      socket.connect();
      requestAnimationFrame(frame);
    },
  };
}
