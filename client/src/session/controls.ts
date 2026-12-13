import { onLocaleChange, t } from "../i18n";
import type { BuildMode, ClientRole } from "../types";
import { updateBuildHint } from "./hud";

const ICON_EXPAND = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-7">
  <circle cx="12" cy="12" r="3"/>
  <circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/>
  <path d="M12 5v2M12 17v2M5 12h2M17 12h2"/>
</svg>`;

const ICON_TOWER = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-7">
  <path d="M8 21h8M9 21V10l3-5 3 5v11"/>
  <path d="M9 13h6"/>
  <circle cx="12" cy="8" r="1.2" fill="currentColor"/>
</svg>`;

const ICON_CANCEL = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="size-7">
  <path d="M7 7l10 10M17 7L7 17"/>
</svg>`;

export function bindControls(
  root: HTMLElement,
  hintEl: HTMLElement | null,
  getMode: () => BuildMode,
  setMode: (mode: BuildMode) => void,
  getRole: () => ClientRole | null,
  getCosts: () => { expansion: number; tower: number },
): { paint: () => void; setVisible: (v: boolean) => void } {
  const paint = () => {
    const costs = getCosts();
    const mode = getMode();
    root.innerHTML = `
      <div class="build-slot">
        <button type="button" class="btn btn-circle btn-lg ${mode === "expansion" ? "btn-accent btn-active" : ""}" data-mode="expansion" title="${t("controls.expansion")}">
          ${ICON_EXPAND}
        </button>
        <span class="dock-label text-xs text-base-content/70">${costs.expansion}</span>
      </div>
      <div class="build-slot">
        <button type="button" class="btn btn-circle btn-lg ${mode === "tower" ? "btn-primary btn-active" : ""}" data-mode="tower" title="${t("controls.tower")}">
          ${ICON_TOWER}
        </button>
        <span class="dock-label text-xs text-base-content/70">${costs.tower}</span>
      </div>
      <div class="build-slot">
        <button type="button" class="btn btn-circle btn-lg btn-ghost border border-base-content/20 ${mode === null ? "opacity-40" : ""}" data-mode="" title="${t("controls.cancel")}" ${mode === null ? "disabled" : ""}>
          ${ICON_CANCEL}
        </button>
        <span class="dock-label text-xs text-base-content/50">${t("controls.cancelLabel")}</span>
      </div>
    `;
  };

  root.addEventListener("click", (ev) => {
    const btn = (ev.target as HTMLElement).closest("button[data-mode]");
    if (!(btn instanceof HTMLButtonElement) || btn.disabled) return;
    const raw = btn.dataset.mode ?? "";
    const next = (raw || null) as BuildMode;
    if (next === null) {
      setMode(null);
    } else {
      setMode(next === getMode() ? null : next);
    }
    updateBuildHint(hintEl, getMode(), getRole());
    paint();
  });

  paint();
  onLocaleChange(() => {
    paint();
    updateBuildHint(hintEl, getMode(), getRole());
  });

  return {
    paint,
    setVisible: (v: boolean) => {
      root.classList.toggle("hidden", !v);
    },
  };
}
