import { onLocaleChange, t } from "../i18n";
import type { GameSocket } from "../net";
import type { SessionSummary, SessionTemplateDto } from "../types";

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function statusBadge(status: string): string {
  const tone =
    status === "running"
      ? "badge-success"
      : status === "created"
        ? "badge-warning"
        : "badge-neutral";
  return `<span class="badge ${tone} badge-sm">${status}</span>`;
}

function templateMeta(tpl: SessionTemplateDto): string {
  const s = tpl.spec;
  return [
    s.maxPlayers != null ? `${s.maxPlayers} ${t("ops.players")}` : null,
    s.worldSize != null ? `${s.worldSize} m` : null,
    s.placement ?? null,
    s.access ?? null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface OpsController {
  render(sessions: SessionSummary[], templates: SessionTemplateDto[]): void;
}

export function createOpsController(
  root: HTMLElement,
  socket: GameSocket,
  handlers: {
    onBack: () => void;
    onOpenCustomSession: () => void;
    onNewTemplate: () => void;
    onEditTemplate: (template: SessionTemplateDto) => void;
    onOpenConstructor: () => void;
  },
): OpsController {
  const sessionListEl = root.querySelector<HTMLElement>("#ops-session-list")!;
  const templateListEl = root.querySelector<HTMLElement>("#ops-template-list")!;
  let lastSessions: SessionSummary[] = [];
  let lastTemplates: SessionTemplateDto[] = [];

  const refreshAll = () => {
    socket.send({ type: "list_sessions" });
    socket.send({ type: "list_session_templates" });
  };

  root.querySelector("#ops-refresh")?.addEventListener("click", refreshAll);
  root.querySelector("#ops-back")?.addEventListener("click", handlers.onBack);
  root.querySelector("#ops-create-open")?.addEventListener("click", handlers.onOpenCustomSession);
  root.querySelector("#ops-template-new")?.addEventListener("click", handlers.onNewTemplate);
  root.querySelector("#ops-constructor")?.addEventListener("click", handlers.onOpenConstructor);

  const bindTemplateActions = () => {
    templateListEl.querySelectorAll<HTMLButtonElement>("[data-spawn-tpl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.spawnTpl;
        if (!id) return;
        const tpl = lastTemplates.find((x) => x.id === id);
        if (!tpl) return;
        const defaultName = String(tpl.spec.name || tpl.name || "Session");
        const entered = window.prompt(t("ops.spawnNamePrompt"), defaultName);
        if (entered === null) return;
        const name = entered.trim() || defaultName;
        socket.send({ type: "create_session", templateId: id, spec: { name } });
      });
    });
    templateListEl.querySelectorAll<HTMLButtonElement>("[data-edit-tpl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.editTpl;
        if (!id) return;
        const tpl = lastTemplates.find((x) => x.id === id);
        if (tpl) handlers.onEditTemplate(tpl);
      });
    });
    templateListEl.querySelectorAll<HTMLButtonElement>("[data-del-tpl]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.delTpl;
        const name = btn.dataset.tplName || id || "";
        if (!id) return;
        if (!window.confirm(t("ops.deleteTemplateConfirm", { name }))) return;
        socket.send({ type: "delete_session_template", id });
      });
    });
  };

  const bindSessionActions = () => {
    sessionListEl.querySelectorAll<HTMLButtonElement>("[data-start]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.start;
        if (id) socket.send({ type: "start_session", sessionId: id });
      });
    });
    sessionListEl.querySelectorAll<HTMLButtonElement>("[data-stop]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.stop;
        if (id) socket.send({ type: "stop_session", sessionId: id });
      });
    });
    sessionListEl.querySelectorAll<HTMLButtonElement>("[data-spectate]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.spectate;
        if (id) socket.send({ type: "spectate", sessionId: id });
      });
    });
    sessionListEl.querySelectorAll<HTMLButtonElement>("[data-delete]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.delete;
        if (!id || btn.disabled) return;
        const name = btn.dataset.name || id;
        if (!window.confirm(t("ops.deleteConfirm", { name }))) return;
        socket.send({ type: "delete_session", sessionId: id });
      });
    });
  };

  const renderTemplates = (templates: SessionTemplateDto[]) => {
    if (!Array.isArray(templates) || !templates.length) {
      templateListEl.innerHTML = `<div class="alert alert-soft"><span>${t("ops.templatesEmpty")}</span></div>`;
      return;
    }
    templateListEl.innerHTML = templates
      .map((tpl) => {
        const meta = templateMeta(tpl);
        const sessionName = tpl.spec.name
          ? `<div class="text-xs text-base-content/50">${escapeHtml(String(tpl.spec.name))}</div>`
          : "";
        return `<div class="card bg-base-200">
          <div class="card-body gap-3 py-4">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="font-semibold">${escapeHtml(tpl.name)}</div>
                ${sessionName}
                ${meta ? `<div class="text-sm text-base-content/60">${escapeHtml(meta)}</div>` : ""}
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="button" class="btn btn-sm btn-primary" data-spawn-tpl="${escapeHtml(tpl.id)}">${t("ops.spawnSession")}</button>
                <button type="button" class="btn btn-sm btn-ghost" data-edit-tpl="${escapeHtml(tpl.id)}">${t("ops.editTemplate")}</button>
                <button type="button" class="btn btn-sm btn-error btn-outline" data-del-tpl="${escapeHtml(tpl.id)}" data-tpl-name="${escapeHtml(tpl.name)}">${t("ops.deleteTemplate")}</button>
              </div>
            </div>
          </div>
        </div>`;
      })
      .join("");
    bindTemplateActions();
  };

  const renderSessions = (sessions: SessionSummary[]) => {
    if (!sessions.length) {
      sessionListEl.innerHTML = `<div class="alert alert-soft"><span>${t("ops.sessionsEmpty")}</span></div>`;
      return;
    }
    sessionListEl.innerHTML = sessions
      .map((s) => {
        const canStart = s.status !== "running";
        const canStop = s.status === "running";
        const canDelete = s.status !== "running";
        const meta = [
          statusBadge(s.status),
          `${s.players}/${s.maxPlayers} ${t("ops.players")}`,
          `${s.spectators} ${t("ops.guests")}`,
          s.access ?? "public",
          s.worldSize ? `${s.worldSize} m` : null,
          s.placement ?? null,
        ]
          .filter(Boolean)
          .join(" · ");
        const fromTpl =
          s.templateName
            ? `<div class="text-xs text-base-content/50">${escapeHtml(t("ops.fromTemplate", { name: s.templateName }))}</div>`
            : "";
        return `<div class="card bg-base-200">
            <div class="card-body gap-3 py-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="font-semibold">${escapeHtml(s.name)}</div>
                  ${fromTpl}
                  ${s.description ? `<div class="text-sm text-base-content/50">${escapeHtml(s.description)}</div>` : ""}
                  <div class="text-sm text-base-content/60">${meta}</div>
                  <div class="text-xs text-base-content/40 font-mono">${escapeHtml(s.id)}</div>
                </div>
                <div class="flex flex-wrap gap-2">
                  <button type="button" class="btn btn-sm btn-success" data-start="${s.id}" ${canStart ? "" : "disabled"}>${t("ops.start")}</button>
                  <button type="button" class="btn btn-sm btn-warning" data-stop="${s.id}" ${canStop ? "" : "disabled"}>${t("ops.stop")}</button>
                  <button type="button" class="btn btn-sm" data-spectate="${s.id}">${t("ops.spectate")}</button>
                  <button type="button" class="btn btn-sm btn-error btn-outline" data-delete="${s.id}" data-name="${escapeHtml(s.name)}" ${canDelete ? "" : "disabled"}>${t("ops.delete")}</button>
                </div>
              </div>
            </div>
          </div>`;
      })
      .join("");
    bindSessionActions();
  };

  const render = (sessions: SessionSummary[], templates: SessionTemplateDto[]) => {
    lastSessions = sessions;
    lastTemplates = templates;
    renderTemplates(templates);
    renderSessions(sessions);
  };

  onLocaleChange(() => render(lastSessions, lastTemplates));

  return { render };
}