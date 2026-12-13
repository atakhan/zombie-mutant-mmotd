import { t } from "../i18n";
import type { BuildMode, ClientRole, GameState } from "../types";

function statBadge(label: string, value: string, tone = ""): string {
  return `<div class="badge badge-soft ${tone} gap-1.5 px-2.5 py-3 text-xs sm:text-sm">
    <span class="opacity-60">${label}</span>
    <span class="font-semibold">${value}</span>
  </div>`;
}

function netLabel(netStatus: string): string {
  if (netStatus === "open" || netStatus === "online") return t("net.open");
  if (netStatus === "connecting") return t("net.connecting");
  if (netStatus === "closed" || netStatus === "offline") return t("net.closed");
  return netStatus;
}

export function renderHud(
  el: HTMLElement,
  state: GameState | null,
  selfId: string | null,
  netStatus: string,
  role: ClientRole | null,
): void {
  if (!state) {
    el.innerHTML = statBadge(t("hud.status"), netLabel(netStatus), "badge-warning");
    return;
  }

  if (role === "spectator" || !selfId) {
    el.innerHTML = [
      statBadge(t("hud.mode"), t("hud.guest"), "badge-info"),
      statBadge(t("hud.players"), String(state.players.length)),
      statBadge(t("hud.enemies"), String(state.enemies.length)),
      statBadge(t("hud.threat"), `×${state.actionsTotal}`, "badge-error"),
      statBadge(t("hud.tick"), String(state.tick)),
    ].join("");
    return;
  }

  const me = state.players.find((p) => p.id === selfId);
  if (!me) {
    el.innerHTML = statBadge(t("hud.status"), netLabel(netStatus), "badge-warning");
    return;
  }

  const beacon = me.alive ? `${me.beaconHp.toFixed(0)} HP` : t("hud.down");
  const beaconTone = me.alive ? "badge-success" : "badge-error";

  el.innerHTML = [
    statBadge(t("hud.gold"), me.gold.toFixed(0), "badge-warning"),
    statBadge(t("hud.workers"), String(me.workers)),
    statBadge(t("hud.beacon"), beacon, beaconTone),
    statBadge(t("hud.threat"), `+${state.enemiesPerAction} ×${state.actionsTotal}`, "badge-error"),
    statBadge(t("hud.enemies"), String(state.enemies.length)),
    statBadge(t("hud.players"), String(state.players.length), "badge-info"),
  ].join("");
}

function buildModeHint(mode: BuildMode, role: ClientRole | null): string {
  if (role === "spectator") {
    return `<span class="badge badge-info badge-soft">${t("hud.spectating")}</span>`;
  }
  if (!mode) {
    return `<span class="text-xs text-base-content/45">${t("hud.tapBuild")}</span>`;
  }
  if (mode === "expansion") {
    return `<span class="badge badge-accent badge-soft">${t("hud.placingExpansion")}</span>`;
  }
  return `<span class="badge badge-primary badge-soft">${t("hud.placingTower")}</span>`;
}

export function updateBuildHint(
  centerEl: HTMLElement | null,
  mode: BuildMode,
  role: ClientRole | null,
): void {
  if (centerEl) centerEl.innerHTML = buildModeHint(mode, role);
}
