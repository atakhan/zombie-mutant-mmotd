import { getMessages, onLocaleChange, t } from "../i18n";
import type { GameSocket } from "../net";
import type { GameObjectDto, PlacementAlgo, SessionSpecPayload, WorldSize } from "../types";
import { WORLD_SIZES } from "../types";
import { computePreview, drawMinimap } from "./placementPreview";
import {
  type SectionId,
  type SectionTemplateMap,
  applySectionValues,
  emptyTemplateMap,
  pickSectionValues,
} from "./sectionTemplates";

const PLACEMENT_IDS: PlacementAlgo[] = [
  "symmetric",
  "ring",
  "clustered",
  "spread",
  "seeded_random",
];

const HELP_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="size-3.5"><circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4"/><circle cx="12" cy="17" r="0.6" fill="currentColor"/></svg>`;

const TPL_LOAD_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="size-4" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>`;
const TPL_SAVE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="size-4" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/></svg>`;
const TPL_DELETE_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="size-4" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;

function tplIconButton(
  attr: string,
  labelKey: "create.tplLoad" | "create.tplSave" | "create.tplDelete",
  extraClass: string,
  icon: string,
): string {
  const label = t(labelKey);
  const safe = escapeHtml(label);
  return `<button type="button" class="btn btn-sm btn-square ${extraClass}" ${attr} aria-label="${safe}" title="${safe}">${icon}</button>`;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function field(helpKey: string, label: string, control: string): string {
  const aria = t("create.helpAria", { label });
  return `<label class="form-control w-full">
    <span class="label-text mb-1 flex items-center gap-1.5">
      <span>${label}</span>
      <button type="button" class="btn btn-ghost btn-circle btn-xs text-base-content/50 hover:text-primary" data-help="${helpKey}" aria-label="${aria}" title="${t("create.whatIsThis")}">
        ${HELP_ICON}
      </button>
    </span>
    ${control}
  </label>`;
}

/** Collapsible block (default closed). Section 1 «Game» stays always open. */
function collapsibleSection(sectionKey: string, title: string, body: string): string {
  return `<div class="collapse collapse-arrow rounded-box bg-base-200 border border-base-content/10" data-collapse-section="${sectionKey}">
    <input type="checkbox" class="min-h-0" aria-label="${escapeHtml(title)}" />
    <div class="collapse-title min-h-12 text-lg font-semibold text-primary">${escapeHtml(title)}</div>
    <div class="collapse-content">
      <div class="flex flex-col gap-3 pt-1">${body}</div>
    </div>
  </div>`;
}

function snapshotOpenSections(form: HTMLFormElement): Set<string> {
  const open = new Set<string>();
  form.querySelectorAll<HTMLElement>("[data-collapse-section]").forEach((el) => {
    const cb = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (cb?.checked && el.dataset.collapseSection) open.add(el.dataset.collapseSection);
  });
  return open;
}

function restoreOpenSections(form: HTMLFormElement, open: Set<string>): void {
  form.querySelectorAll<HTMLElement>("[data-collapse-section]").forEach((el) => {
    const key = el.dataset.collapseSection;
    if (!key || !open.has(key)) return;
    const cb = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (cb) cb.checked = true;
  });
}

function templateBar(section: SectionId, templates: SectionTemplateMap): string {
  const list = templates[section] ?? [];
  const opts = list.length
    ? list
        .map(
          (tpl) =>
            `<option value="${escapeHtml(tpl.id)}">${escapeHtml(tpl.name)}</option>`,
        )
        .join("")
    : `<option value="" disabled>${escapeHtml(t("create.tplNone"))}</option>`;
  return `<div class="flex flex-wrap items-center gap-2 border-b border-base-content/10 pb-3" data-tpl-section="${section}">
    <select class="select select-bordered select-sm min-w-[11rem] max-w-full" data-tpl-select aria-label="${escapeHtml(t("create.tplSelect"))}">
      <option value="">${escapeHtml(t("create.tplSelect"))}</option>
      ${opts}
    </select>
    ${tplIconButton("data-tpl-load", "create.tplLoad", "", TPL_LOAD_ICON)}
    ${tplIconButton("data-tpl-save", "create.tplSave", "btn-primary btn-outline", TPL_SAVE_ICON)}
    ${tplIconButton("data-tpl-delete", "create.tplDelete", "btn-error btn-outline", TPL_DELETE_ICON)}
  </div>`;
}

function defaults(): SessionSpecPayload {
  return {
    name: "",
    description: "",
    maxPlayers: 2,
    access: "public",
    joinCode: "",
    worldSize: 32,
    outbreakCount: 1,
    placement: "symmetric",
    seed: null,
    startingGold: 30,
    incomePerSec: 1,
    startingWorkers: 3,
    expansionCost: 10,
    expansionRadius: 55,
    enemiesPerAction: 2,
    enemySpawnGapSec: 0.4,
    cameraHeightMin: 160,
    cameraHeightMax: 12000,
    cameraHeightStart: 720,
    measureStepCm: 10,
    workerObjectId: "gobj_worker",
    zombieObjectId: "gobj_zombie",
    beaconObjectId: "gobj_beacon",
    outbreakObjectId: "gobj_outbreak",
    towerObjectId: "gobj_tower",
  };
}

const OBJECT_ROLES = ["worker", "zombie", "beacon", "outbreak", "tower"] as const;

function snapshotForm(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  const fd = new FormData(form);
  for (const [k, v] of fd.entries()) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

function applySnapshot(form: HTMLFormElement, snap: Record<string, string>): void {
  for (const [name, value] of Object.entries(snap)) {
    const el = form.elements.namedItem(name);
    if (!el) continue;
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
      el.value = value;
    }
  }
}

function specToSnapshot(spec: SessionSpecPayload): Record<string, string> {
  return {
    name: spec.name,
    description: spec.description,
    maxPlayers: String(spec.maxPlayers),
    access: spec.access,
    joinCode: spec.joinCode,
    worldSize: String(spec.worldSize),
    outbreakCount: String(spec.outbreakCount),
    placement: spec.placement,
    seed: spec.seed == null ? "" : String(spec.seed),
    startingGold: String(spec.startingGold),
    incomePerSec: String(spec.incomePerSec),
    startingWorkers: String(spec.startingWorkers),
    expansionCost: String(spec.expansionCost),
    expansionRadius: String(spec.expansionRadius),
    enemiesPerAction: String(spec.enemiesPerAction),
    enemySpawnGapSec: String(spec.enemySpawnGapSec),
    cameraHeightMin: String(spec.cameraHeightMin),
    cameraHeightMax: String(spec.cameraHeightMax),
    cameraHeightStart: String(spec.cameraHeightStart),
    measureStepCm: String(spec.measureStepCm),
    workerObjectId: spec.workerObjectId ?? "gobj_worker",
    zombieObjectId: spec.zombieObjectId ?? "gobj_zombie",
    beaconObjectId: spec.beaconObjectId ?? "gobj_beacon",
    outbreakObjectId: spec.outbreakObjectId ?? "gobj_outbreak",
    towerObjectId: spec.towerObjectId ?? "gobj_tower",
  };
}

function mergeSpec(partial: Partial<SessionSpecPayload>): SessionSpecPayload {
  return { ...defaults(), ...partial, name: partial.name ?? defaults().name };
}

export type CreateOpenMode =
  | { kind: "session" }
  | { kind: "template"; templateId?: string; templateLabel?: string; spec?: Partial<SessionSpecPayload> };

export interface OpsCreateController {
  reset(): void;
  open(mode: CreateOpenMode): void;
  readSpec(): SessionSpecPayload | null;
  setError(msg: string | null): void;
  setTemplates(templates: SectionTemplateMap): void;
  setGameObjects(objects: GameObjectDto[]): void;
  requestTemplates(): void;
}

export function createOpsCreateController(
  root: HTMLElement,
  socket: GameSocket,
  handlers: {
    onBack: () => void;
    onCreated: () => void;
    onTemplateSaved: () => void;
  },
): OpsCreateController {
  const form = root.querySelector<HTMLFormElement>("#ops-create-form")!;
  const errorEl = root.querySelector<HTMLElement>("#ops-create-error")!;
  const helpDialog = root.querySelector<HTMLDialogElement>("#ops-param-help")!;
  const helpTitle = root.querySelector<HTMLElement>("#ops-param-help-title")!;
  const helpBody = root.querySelector<HTMLElement>("#ops-param-help-body")!;
  const titleEl = root.querySelector<HTMLElement>("#ops-create-title")!;
  const subtitleEl = root.querySelector<HTMLElement>("#ops-create-subtitle")!;
  const submitEl = root.querySelector<HTMLButtonElement>("#ops-create-submit")!;

  let createMode: CreateOpenMode = { kind: "session" };
  let templates: SectionTemplateMap = emptyTemplateMap();
  let gameObjects: GameObjectDto[] = [];
  /** Remember selected template id per section across paint. */
  const selectedIds: Partial<Record<SectionId, string>> = {};

  const updateHeader = () => {
    if (createMode.kind === "template") {
      titleEl.textContent =
        createMode.templateId ? t("create.titleTemplateEdit") : t("create.titleTemplate");
      subtitleEl.textContent = t("create.subtitleTemplate");
      submitEl.textContent = t("create.saveTemplate");
    } else {
      titleEl.textContent = t("create.title");
      subtitleEl.textContent = t("create.subtitle");
      submitEl.textContent = t("create.create");
    }
  };

  const paint = (keepValues = false) => {
    const openSections = keepValues ? snapshotOpenSections(form) : new Set<string>();
    const snap = keepValues ? snapshotForm(form) : {};
    const d = defaults();
    const L = getMessages().create.labels;
    const P = getMessages().create.placeholders;
    const A = getMessages().create.access;
    const Pl = getMessages().create.placement;

    const objectSelect = (field: string, role: (typeof OBJECT_ROLES)[number], selected: string) => {
      const opts = gameObjects.filter((o) => o.role === role);
      const missing =
        selected && !opts.some((o) => o.id === selected)
          ? `<option value="${escapeHtml(selected)}" selected>${escapeHtml(selected)}</option>`
          : "";
      const items = opts
        .map(
          (o) =>
            `<option value="${escapeHtml(o.id)}" ${o.id === selected ? "selected" : ""}>${escapeHtml(o.name)}</option>`,
        )
        .join("");
      const empty =
        opts.length === 0 && !missing
          ? `<option value="" disabled>${escapeHtml(t("create.objectsEmpty"))}</option>`
          : "";
      return `<select name="${field}" class="select select-bordered w-full">${missing}${items}${empty}</select>`;
    };

    const sizeOpts = WORLD_SIZES.map(
      (n) =>
        `<option value="${n}" ${n === d.worldSize ? "selected" : ""}>${n}×${n} m</option>`,
    ).join("");
    const placeOpts = PLACEMENT_IDS.map(
      (id) =>
        `<option value="${id}" ${id === d.placement ? "selected" : ""}>${Pl[id]}</option>`,
    ).join("");

    const templateBanner =
      createMode.kind === "template"
        ? `<div class="card bg-base-200">
        <div class="card-body gap-3 py-4">
          <label class="form-control w-full">
            <span class="label-text mb-1">${t("create.templateLabel")}</span>
            <input name="templateLabel" class="input input-bordered w-full" required maxlength="64" value="${escapeHtml(createMode.templateLabel ?? "")}" />
          </label>
        </div>
      </div>`
        : "";

    form.innerHTML = `<div class="flex flex-col gap-4">
      ${templateBanner}
      <div class="card bg-base-200">
        <div class="card-body gap-3">
          <h3 class="font-semibold text-primary">${t("create.sectionGame")}</h3>
          ${templateBar("game", templates)}
          <div class="grid gap-3 sm:grid-cols-2">
            ${field("name", L.name, `<input name="name" class="input input-bordered w-full" required maxlength="48" placeholder="${P.name}" />`)}
            ${field("maxPlayers", L.maxPlayers, `<input name="maxPlayers" type="number" min="2" max="16" value="${d.maxPlayers}" class="input input-bordered w-full" />`)}
            ${field("outbreakCount", L.outbreakCount, `<input name="outbreakCount" type="number" min="1" max="32" value="${d.outbreakCount}" class="input input-bordered w-full" />`)}
            ${field("worldSize", L.worldSize, `<select name="worldSize" class="select select-bordered w-full">${sizeOpts}</select>`)}
            ${field("placement", L.placement, `<select name="placement" class="select select-bordered w-full">${placeOpts}</select>`)}
          </div>
          <div class="mt-1 flex flex-col gap-3 sm:flex-row sm:items-start">
            <canvas id="ops-minimap" width="280" height="280" class="ops-minimap h-[min(70vw,280px)] w-[min(70vw,280px)] shrink-0 rounded-box border border-base-content/10 bg-base-300" role="img" aria-label="${t("create.minimapTitle")}"></canvas>
            <div class="flex min-w-0 flex-1 flex-col gap-2 text-xs text-base-content/70">
              <div>
                <div class="font-medium text-base-content/85">${t("create.minimapTitle")}</div>
                <p class="mt-0.5 text-base-content/50">${t("create.minimapHint")}</p>
              </div>
              <ul class="flex flex-col gap-1.5">
                <li class="flex items-center gap-2"><span class="inline-block size-2.5 rounded-full bg-[#4caf7a]"></span>${t("create.minimapLegendBeacon")}</li>
                <li class="flex items-center gap-2"><span class="inline-block size-2.5 rounded-full bg-[#d45d4c]"></span>${t("create.minimapLegendOutbreak")}</li>
                <li class="flex items-center gap-2"><span class="inline-block h-0.5 w-3 bg-[#6b7a68]"></span>${t("create.minimapLegendRoad")}</li>
                <li class="flex items-center gap-2"><span class="inline-block size-2.5 rounded-full bg-[#4caf7a]/30 ring-1 ring-[#4caf7a]/50"></span>${t("create.minimapLegendTerritory")}</li>
              </ul>
              <p id="ops-minimap-meta" class="font-mono text-[0.7rem] text-base-content/45"></p>
              <p class="text-base-content/50">${t("create.worldNote")}</p>
            </div>
          </div>
        </div>
      </div>

      ${collapsibleSection(
        "identity",
        t("create.sectionIdentity"),
        `${templateBar("identity", templates)}
          <div class="grid gap-3 sm:grid-cols-2">
            ${field("description", L.description, `<input name="description" class="input input-bordered w-full" maxlength="120" placeholder="${P.description}" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "slots",
        t("create.sectionSlots"),
        `${templateBar("slots", templates)}
          <div class="grid gap-3 sm:grid-cols-2">
            ${field("access", L.access, `<select name="access" class="select select-bordered w-full"><option value="public">${A.public}</option><option value="private">${A.private}</option></select>`)}
            ${field("joinCode", L.joinCode, `<input name="joinCode" class="input input-bordered w-full" placeholder="${P.joinCode}" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "world",
        t("create.sectionWorld"),
        `${templateBar("world", templates)}
          <div class="grid gap-3 sm:grid-cols-2">
            ${field("seed", L.seed, `<input name="seed" type="number" class="input input-bordered w-full" placeholder="${P.seed}" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "economy",
        t("create.sectionEconomy"),
        `${templateBar("economy", templates)}
          <div class="grid gap-3 sm:grid-cols-3">
            ${field("startingGold", L.startingGold, `<input name="startingGold" type="number" min="0" value="${d.startingGold}" class="input input-bordered w-full" />`)}
            ${field("incomePerSec", L.incomePerSec, `<input name="incomePerSec" type="number" min="0" step="0.1" value="${d.incomePerSec}" class="input input-bordered w-full" />`)}
            ${field("startingWorkers", L.startingWorkers, `<input name="startingWorkers" type="number" min="0" value="${d.startingWorkers}" class="input input-bordered w-full" />`)}
            ${field("expansionCost", L.expansionCost, `<input name="expansionCost" type="number" min="0" value="${d.expansionCost}" class="input input-bordered w-full" />`)}
            ${field("expansionRadius", L.expansionRadius, `<input name="expansionRadius" type="number" min="1" value="${d.expansionRadius}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "threat",
        t("create.sectionThreat"),
        `${templateBar("threat", templates)}
          <div class="grid gap-3 sm:grid-cols-2">
            ${field("enemiesPerAction", L.enemiesPerAction, `<input name="enemiesPerAction" type="number" min="0" value="${d.enemiesPerAction}" class="input input-bordered w-full" />`)}
            ${field("enemySpawnGapSec", L.enemySpawnGapSec, `<input name="enemySpawnGapSec" type="number" min="0" step="0.1" value="${d.enemySpawnGapSec}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "camera",
        t("create.sectionCamera"),
        `${templateBar("camera", templates)}
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            ${field("cameraHeightMin", L.cameraHeightMin, `<input name="cameraHeightMin" type="number" min="1" step="1" value="${d.cameraHeightMin}" class="input input-bordered w-full" />`)}
            ${field("cameraHeightMax", L.cameraHeightMax, `<input name="cameraHeightMax" type="number" min="2" step="1" value="${d.cameraHeightMax}" class="input input-bordered w-full" />`)}
            ${field("cameraHeightStart", L.cameraHeightStart, `<input name="cameraHeightStart" type="number" min="1" step="1" value="${d.cameraHeightStart}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "measure",
        t("create.sectionMeasure"),
        `${templateBar("measure", templates)}
          <p class="text-xs text-base-content/50">${t("create.measureNote")}</p>
          <div class="grid gap-3 sm:grid-cols-2">
            ${field("measureStepCm", L.measureStepCm, `<input name="measureStepCm" type="number" min="1" step="1" value="${d.measureStepCm}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "objects",
        t("create.sectionObjects"),
        `${templateBar("objects", templates)}
          <p class="text-xs text-base-content/50">${t("create.objectsNote")}</p>
          <div class="grid gap-3 sm:grid-cols-2">
            ${field("workerObjectId", L.workerObjectId, objectSelect("workerObjectId", "worker", d.workerObjectId))}
            ${field("zombieObjectId", L.zombieObjectId, objectSelect("zombieObjectId", "zombie", d.zombieObjectId))}
            ${field("beaconObjectId", L.beaconObjectId, objectSelect("beaconObjectId", "beacon", d.beaconObjectId))}
            ${field("outbreakObjectId", L.outbreakObjectId, objectSelect("outbreakObjectId", "outbreak", d.outbreakObjectId))}
            ${field("towerObjectId", L.towerObjectId, objectSelect("towerObjectId", "tower", d.towerObjectId))}
          </div>`,
      )}
    </div>`;

    if (keepValues) applySnapshot(form, snap);
    if (keepValues) restoreOpenSections(form, openSections);
    restoreTemplateSelections();
    requestAnimationFrame(refreshMinimap);
  };

  const restoreTemplateSelections = () => {
    form.querySelectorAll<HTMLElement>("[data-tpl-section]").forEach((bar) => {
      const section = bar.dataset.tplSection as SectionId;
      const select = bar.querySelector<HTMLSelectElement>("[data-tpl-select]");
      if (!select) return;
      const want = selectedIds[section];
      if (want && [...select.options].some((o) => o.value === want)) {
        select.value = want;
      }
    });
  };

  const readPreviewInput = () => {
    const fd = new FormData(form);
    const seedRaw = String(fd.get("seed") || "").trim();
    const seedNum = seedRaw === "" ? null : Number(seedRaw);
    const beaconId = String(fd.get("beaconObjectId") || "");
    const beacon = gameObjects.find((o) => o.id === beaconId && o.role === "beacon");
    const beaconRadius =
      typeof beacon?.territoryRadius === "number" && Number.isFinite(beacon.territoryRadius)
        ? beacon.territoryRadius
        : 1000;
    return {
      worldSize: Number(fd.get("worldSize")) || 32,
      outbreakCount: Number(fd.get("outbreakCount")) || 1,
      maxPlayers: Number(fd.get("maxPlayers")) || 2,
      placement: (String(fd.get("placement")) || "symmetric") as PlacementAlgo,
      seed: seedNum !== null && Number.isFinite(seedNum) ? seedNum : null,
      beaconRadius,
    };
  };

  const refreshMinimap = () => {
    const canvas = form.querySelector<HTMLCanvasElement>("#ops-minimap");
    const meta = form.querySelector<HTMLElement>("#ops-minimap-meta");
    if (!canvas) return;
    const layout = computePreview(readPreviewInput());
    drawMinimap(canvas, layout);
    if (meta) {
      meta.textContent = t("create.minimapMeta", {
        size: layout.worldSize,
        cm: layout.mapSideCm,
        seed: layout.effectiveSeed,
      });
    }
  };

  const loadSelected = (section: SectionId, bar: HTMLElement) => {
    const select = bar.querySelector<HTMLSelectElement>("[data-tpl-select]");
    const id = select?.value || "";
    if (!id) return;
    selectedIds[section] = id;
    const tpl = (templates[section] ?? []).find((x) => x.id === id);
    if (!tpl) return;
    applySectionValues(form, section, tpl.values);
    refreshMinimap();
  };

  updateHeader();
  paint();
  onLocaleChange(() => {
    updateHeader();
    if (!root.classList.contains("hidden")) paint(true);
  });

  form.addEventListener("input", refreshMinimap);
  form.addEventListener("change", (ev) => {
    const select = (ev.target as HTMLElement).closest<HTMLSelectElement>("[data-tpl-select]");
    if (select) {
      const bar = select.closest<HTMLElement>("[data-tpl-section]");
      const section = bar?.dataset.tplSection as SectionId | undefined;
      if (section) {
        selectedIds[section] = select.value;
        if (select.value) loadSelected(section, bar!);
      }
      return;
    }
    refreshMinimap();
  });
  window.addEventListener("resize", refreshMinimap);

  form.addEventListener("click", (ev) => {
    const helpBtn = (ev.target as HTMLElement).closest<HTMLButtonElement>("button[data-help]");
    if (helpBtn) {
      ev.preventDefault();
      const key = helpBtn.dataset.help || "";
      const help = getMessages().help[key];
      if (!help) return;
      helpTitle.textContent = help.title;
      helpBody.textContent = help.body;
      helpDialog.showModal();
      return;
    }

    const bar = (ev.target as HTMLElement).closest<HTMLElement>("[data-tpl-section]");
    if (!bar) return;
    const section = bar.dataset.tplSection as SectionId;
    const target = ev.target as HTMLElement;

    if (target.closest("[data-tpl-load]")) {
      ev.preventDefault();
      loadSelected(section, bar);
      return;
    }

    if (target.closest("[data-tpl-save]")) {
      ev.preventDefault();
      const select = bar.querySelector<HTMLSelectElement>("[data-tpl-select]");
      const currentId = select?.value || "";
      const current = (templates[section] ?? []).find((x) => x.id === currentId);
      const suggested = current?.name || "";
      const name = window.prompt(t("create.tplSavePrompt"), suggested);
      if (name === null) return;
      const trimmed = name.trim();
      if (!trimmed) return;
      const values = pickSectionValues(form, section);
      const payload: {
        type: "save_section_template";
        section: string;
        name: string;
        values: Record<string, unknown>;
        id?: string;
      } = {
        type: "save_section_template",
        section,
        name: trimmed,
        values,
      };
      // Same name as selected → update that id; else server may overwrite by name.
      if (current && current.name.toLowerCase() === trimmed.toLowerCase()) {
        payload.id = current.id;
      }
      socket.send(payload);
      return;
    }

    if (target.closest("[data-tpl-delete]")) {
      ev.preventDefault();
      const select = bar.querySelector<HTMLSelectElement>("[data-tpl-select]");
      const id = select?.value || "";
      if (!id) return;
      const tpl = (templates[section] ?? []).find((x) => x.id === id);
      const label = tpl?.name || id;
      if (!window.confirm(t("create.tplDeleteConfirm", { name: label }))) return;
      socket.send({ type: "delete_section_template", section, id });
      delete selectedIds[section];
    }
  });

  const readSpec = (): SessionSpecPayload | null => {
    const fd = new FormData(form);
    const name = String(fd.get("name") || "").trim();
    if (!name) {
      setError(t("create.nameRequired"));
      return null;
    }
    const access = String(fd.get("access") || "public") as "public" | "private";
    const joinCode = String(fd.get("joinCode") || "").trim();
    if (access === "private" && !joinCode) {
      setError(t("create.joinCodeRequired"));
      return null;
    }
    const worldSize = Number(fd.get("worldSize")) as WorldSize;
    const seedRaw = String(fd.get("seed") || "").trim();
    const seed = seedRaw === "" ? null : Number(seedRaw);
    const cameraHeightMin = Number(fd.get("cameraHeightMin"));
    const cameraHeightMax = Number(fd.get("cameraHeightMax"));
    const cameraHeightStart = Number(fd.get("cameraHeightStart"));
    if (
      !(cameraHeightMin >= 1) ||
      !(cameraHeightMax > cameraHeightMin) ||
      !(cameraHeightStart >= cameraHeightMin && cameraHeightStart <= cameraHeightMax)
    ) {
      setError(t("create.cameraInvalid"));
      return null;
    }
    const measureStepCm = Number(fd.get("measureStepCm"));
    if (!(measureStepCm >= 1)) {
      setError(t("create.measureInvalid"));
      return null;
    }
    const workerObjectId = String(fd.get("workerObjectId") || "").trim();
    const zombieObjectId = String(fd.get("zombieObjectId") || "").trim();
    const beaconObjectId = String(fd.get("beaconObjectId") || "").trim();
    const outbreakObjectId = String(fd.get("outbreakObjectId") || "").trim();
    const towerObjectId = String(fd.get("towerObjectId") || "").trim();
    if (
      !workerObjectId ||
      !zombieObjectId ||
      !beaconObjectId ||
      !outbreakObjectId ||
      !towerObjectId
    ) {
      setError(t("create.objectsRequired"));
      return null;
    }
    setError(null);
    return {
      name,
      description: String(fd.get("description") || ""),
      maxPlayers: Number(fd.get("maxPlayers")),
      access,
      joinCode,
      worldSize,
      outbreakCount: Number(fd.get("outbreakCount")),
      placement: String(fd.get("placement")) as PlacementAlgo,
      seed: seed !== null && Number.isFinite(seed) ? seed : null,
      startingGold: Number(fd.get("startingGold")),
      incomePerSec: Number(fd.get("incomePerSec")),
      startingWorkers: Number(fd.get("startingWorkers")),
      expansionCost: Number(fd.get("expansionCost")),
      expansionRadius: Number(fd.get("expansionRadius")),
      enemiesPerAction: Number(fd.get("enemiesPerAction")),
      enemySpawnGapSec: Number(fd.get("enemySpawnGapSec")),
      cameraHeightMin,
      cameraHeightMax,
      cameraHeightStart,
      measureStepCm,
      workerObjectId,
      zombieObjectId,
      beaconObjectId,
      outbreakObjectId,
      towerObjectId,
    };
  };

  function setError(msg: string | null): void {
    if (!msg) {
      errorEl.classList.add("hidden");
      errorEl.textContent = "";
      return;
    }
    errorEl.textContent = msg;
    errorEl.classList.remove("hidden");
  }

  const setTemplates = (next: SectionTemplateMap) => {
    if (!next || typeof next !== "object" || Array.isArray(next)) {
      templates = emptyTemplateMap();
    } else {
      templates = { ...emptyTemplateMap(), ...next };
    }
    if (!root.classList.contains("hidden")) paint(true);
  };

  const setGameObjects = (next: GameObjectDto[]) => {
    gameObjects = Array.isArray(next) ? next : [];
    if (!root.classList.contains("hidden")) paint(true);
  };

  root.querySelector("#ops-create-back")?.addEventListener("click", handlers.onBack);
  root.querySelector("#ops-create-cancel")?.addEventListener("click", handlers.onBack);
  root.querySelector("#ops-create-submit")?.addEventListener("click", () => {
    const spec = readSpec();
    if (!spec) return;
    if (createMode.kind === "template") {
      const label = String(new FormData(form).get("templateLabel") || "").trim();
      if (!label) {
        setError(t("create.templateLabelRequired"));
        return;
      }
      socket.send({
        type: "save_session_template",
        id: createMode.templateId,
        name: label,
        spec,
      });
      handlers.onTemplateSaved();
      return;
    }
    socket.send({ type: "create_session", spec });
    handlers.onCreated();
  });

  const open = (mode: CreateOpenMode) => {
    createMode = mode;
    setError(null);
    updateHeader();
    paint(false);
    socket.send({ type: "list_section_templates" });
    socket.send({ type: "list_game_objects" });
    if (mode.kind === "template") {
      const base = mergeSpec(mode.spec ?? {});
      if (!String(mode.spec?.name || "").trim()) {
        base.name = t("create.defaultSessionName");
      }
      applySnapshot(form, specToSnapshot(base));
      const labelEl = form.elements.namedItem("templateLabel");
      if (labelEl instanceof HTMLInputElement) {
        const suggested =
          mode.templateLabel?.trim() || t("create.defaultTemplateLabel");
        if (!labelEl.value.trim()) labelEl.value = suggested;
      }
    }
    requestAnimationFrame(refreshMinimap);
  };

  return {
    reset: () => open({ kind: "session" }),
    open,
    readSpec,
    setError,
    setTemplates,
    setGameObjects,
    requestTemplates: () => {
      socket.send({ type: "list_section_templates" });
      socket.send({ type: "list_game_objects" });
    },
  };
}
