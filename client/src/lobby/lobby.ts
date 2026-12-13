import { onLocaleChange, t } from "../i18n";
import type { GameSocket } from "../net";
import type { SessionSummary } from "../types";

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

export interface LobbyController {
  render(sessions: SessionSummary[]): void;
}

export function createLobbyController(
  root: HTMLElement,
  socket: GameSocket,
  getDisplayName: () => string,
  onBack: () => void,
): LobbyController {
  const listEl = root.querySelector<HTMLElement>("#lobby-session-list")!;
  let last: SessionSummary[] = [];

  root.querySelector("#lobby-back")?.addEventListener("click", onBack);

  const render = (sessions: SessionSummary[]) => {
    last = sessions;
    if (!sessions.length) {
      listEl.innerHTML = `<div class="alert"><span>${t("lobby.empty")}</span></div>`;
      return;
    }
    listEl.innerHTML = sessions
      .map((s) => {
        const full = s.openSlots <= 0;
        const priv = s.access === "private";
        return `<div class="card bg-base-200">
            <div class="card-body gap-3 py-4">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div class="font-semibold">${escapeHtml(s.name)}</div>
                  <div class="text-sm text-base-content/60">${s.players}/${s.maxPlayers} ${t("lobby.players")} · ${statusBadge(s.status)}${priv ? ` · ${t("lobby.private")}` : ""}</div>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-join="${s.id}" ${full ? "disabled" : ""}>
                  ${full ? t("lobby.full") : t("lobby.join")}
                </button>
              </div>
              ${priv ? `<input data-code-for="${s.id}" class="input input-bordered input-sm w-full max-w-xs" placeholder="${t("lobby.joinCodePh")}" />` : ""}
            </div>
          </div>`;
      })
      .join("");

    listEl.querySelectorAll<HTMLButtonElement>("[data-join]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.join;
        if (!id) return;
        const codeInput = listEl.querySelector<HTMLInputElement>(`[data-code-for="${id}"]`);
        socket.send({
          type: "join",
          sessionId: id,
          name: getDisplayName(),
          joinCode: codeInput?.value.trim() || "",
        });
      });
    });
  };

  onLocaleChange(() => render(last));

  return { render };
}
