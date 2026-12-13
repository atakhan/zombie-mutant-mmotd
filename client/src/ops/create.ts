import { getMessages, onLocaleChange, t } from "../i18n";
import type { GameSocket } from "../net";
import type { ModelTemplateDto, PlacementAlgo, SessionSpecPayload, WorldSize } from "../types";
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
    beaconHp: 100,
    beaconRadius: 1000,
    expansionCost: 10,
    expansionRadius: 55,
    towerCost: 25,
    enemiesPerAction: 2,
    enemySpawnGapSec: 0.4,
    enemyHp: 20,
    enemySpeed: 60,
    enemyBeaconDamage: 10,
    towerDamage: 5,
    towerRange: 90,
    towerFireIntervalSec: 0.5,
    cameraHeightMin: 160,
    cameraHeightMax: 12000,
    cameraHeightStart: 720,
    cameraHeightSteps: 5,
    measureStepCm: 10,
    measureMinCm: 10,
    measureMaxCm: 2000,
    humanHeightCm: 170,
    humanWidthCm: 50,
    zombieHeightCm: 170,
    zombieWidthCm: 50,
    beaconHeightCm: 400,
    beaconBodyRadiusCm: 80,
    outbreakHeightCm: 250,
    outbreakRadiusCm: 160,
    humanModelId: "",
    zombieModelId: "",
    beaconModelId: "",
    outbreakModelId: "",
  };
}

const OBJECT_MODEL_KINDS: Record<"human" | "zombie" | "beacon" | "outbreak", readonly string[]> = {
  human: ["worker"],
  zombie: ["zombie"],
  beacon: ["building", "tower"],
  outbreak: ["building", "tower"],
};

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
    beaconHp: String(spec.beaconHp),
    beaconRadius: String(spec.beaconRadius),
    expansionCost: String(spec.expansionCost),
    expansionRadius: String(spec.expansionRadius),
    towerCost: String(spec.towerCost),
    enemiesPerAction: String(spec.enemiesPerAction),
    enemySpawnGapSec: String(spec.enemySpawnGapSec),
    enemyHp: String(spec.enemyHp),
    enemySpeed: String(spec.enemySpeed),
    enemyBeaconDamage: String(spec.enemyBeaconDamage),
    towerDamage: String(spec.towerDamage),
    towerRange: String(spec.towerRange),
    towerFireIntervalSec: String(spec.towerFireIntervalSec),
    cameraHeightMin: String(spec.cameraHeightMin),
    cameraHeightMax: String(spec.cameraHeightMax),
    cameraHeightStart: String(spec.cameraHeightStart),
    cameraHeightSteps: String(spec.cameraHeightSteps),
    measureStepCm: String(spec.measureStepCm),
    measureMinCm: String(spec.measureMinCm),
    measureMaxCm: String(spec.measureMaxCm),
    humanHeightCm: String(spec.humanHeightCm),
    humanWidthCm: String(spec.humanWidthCm),
    zombieHeightCm: String(spec.zombieHeightCm),
    zombieWidthCm: String(spec.zombieWidthCm),
    beaconHeightCm: String(spec.beaconHeightCm),
    beaconBodyRadiusCm: String(spec.beaconBodyRadiusCm),
    outbreakHeightCm: String(spec.outbreakHeightCm),
    outbreakRadiusCm: String(spec.outbreakRadiusCm),
    humanModelId: spec.humanModelId ?? "",
    zombieModelId: spec.zombieModelId ?? "",
    beaconModelId: spec.beaconModelId ?? "",
    outbreakModelId: spec.outbreakModelId ?? "",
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
  setModelTemplates(templates: ModelTemplateDto[]): void;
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
  let modelTemplates: ModelTemplateDto[] = [];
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

    const modelSelect = (field: string, objectKey: keyof typeof OBJECT_MODEL_KINDS, selected: string) => {
      const kinds = OBJECT_MODEL_KINDS[objectKey];
      const opts = modelTemplates.filter((m) => kinds.includes(m.kind));
      const none = `<option value="">${escapeHtml(t("create.modelNone"))}</option>`;
      const missing =
        selected && !opts.some((m) => m.id === selected)
          ? `<option value="${escapeHtml(selected)}" selected>${escapeHtml(selected)}</option>`
          : "";
      const items = opts
        .map(
          (m) =>
            `<option value="${escapeHtml(m.id)}" ${m.id === selected ? "selected" : ""}>${escapeHtml(m.name)}</option>`,
        )
        .join("");
      return `<select name="${field}" class="select select-bordered w-full">${none}${missing}${items}</select>`;
    };

    const sizeOpts = WORLD_SIZES.map(
      (n) => `<option value="${n}" ${n === d.worldSize ? "selected" : ""}>${n}×${n}</option>`,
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
            ${field("beaconHp", L.beaconHp, `<input name="beaconHp" type="number" min="1" value="${d.beaconHp}" class="input input-bordered w-full" />`)}
            ${field("beaconRadius", L.beaconRadius, `<input name="beaconRadius" type="number" min="1" step="10" value="${d.beaconRadius}" class="input input-bordered w-full" />`)}
            ${field("expansionCost", L.expansionCost, `<input name="expansionCost" type="number" min="0" value="${d.expansionCost}" class="input input-bordered w-full" />`)}
            ${field("expansionRadius", L.expansionRadius, `<input name="expansionRadius" type="number" min="1" value="${d.expansionRadius}" class="input input-bordered w-full" />`)}
            ${field("towerCost", L.towerCost, `<input name="towerCost" type="number" min="0" value="${d.towerCost}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "threat",
        t("create.sectionThreat"),
        `${templateBar("threat", templates)}
          <div class="grid gap-3 sm:grid-cols-3">
            ${field("enemiesPerAction", L.enemiesPerAction, `<input name="enemiesPerAction" type="number" min="0" value="${d.enemiesPerAction}" class="input input-bordered w-full" />`)}
            ${field("enemySpawnGapSec", L.enemySpawnGapSec, `<input name="enemySpawnGapSec" type="number" min="0" step="0.1" value="${d.enemySpawnGapSec}" class="input input-bordered w-full" />`)}
            ${field("enemyHp", L.enemyHp, `<input name="enemyHp" type="number" min="1" value="${d.enemyHp}" class="input input-bordered w-full" />`)}
            ${field("enemySpeed", L.enemySpeed, `<input name="enemySpeed" type="number" min="1" value="${d.enemySpeed}" class="input input-bordered w-full" />`)}
            ${field("enemyBeaconDamage", L.enemyBeaconDamage, `<input name="enemyBeaconDamage" type="number" min="0" value="${d.enemyBeaconDamage}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "towers",
        t("create.sectionTowers"),
        `${templateBar("towers", templates)}
          <div class="grid gap-3 sm:grid-cols-3">
            ${field("towerDamage", L.towerDamage, `<input name="towerDamage" type="number" min="0" value="${d.towerDamage}" class="input input-bordered w-full" />`)}
            ${field("towerRange", L.towerRange, `<input name="towerRange" type="number" min="1" value="${d.towerRange}" class="input input-bordered w-full" />`)}
            ${field("towerFireIntervalSec", L.towerFireIntervalSec, `<input name="towerFireIntervalSec" type="number" min="0.05" step="0.05" value="${d.towerFireIntervalSec}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "camera",
        t("create.sectionCamera"),
        `${templateBar("camera", templates)}
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            ${field("cameraHeightMin", L.cameraHeightMin, `<input name="cameraHeightMin" type="number" min="1" step="1" value="${d.cameraHeightMin}" class="input input-bordered w-full" />`)}
            ${field("cameraHeightMax", L.cameraHeightMax, `<input name="cameraHeightMax" type="number" min="2" step="1" value="${d.cameraHeightMax}" class="input input-bordered w-full" />`)}
            ${field("cameraHeightStart", L.cameraHeightStart, `<input name="cameraHeightStart" type="number" min="1" step="1" value="${d.cameraHeightStart}" class="input input-bordered w-full" />`)}
            ${field("cameraHeightSteps", L.cameraHeightSteps, `<input name="cameraHeightSteps" type="number" min="2" max="64" step="1" value="${d.cameraHeightSteps}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "measure",
        t("create.sectionMeasure"),
        `${templateBar("measure", templates)}
          <p class="text-xs text-base-content/50">${t("create.measureNote")}</p>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            ${field("measureStepCm", L.measureStepCm, `<input name="measureStepCm" type="number" min="1" step="1" value="${d.measureStepCm}" class="input input-bordered w-full" />`)}
            ${field("measureMinCm", L.measureMinCm, `<input name="measureMinCm" type="number" min="1" step="1" value="${d.measureMinCm}" class="input input-bordered w-full" />`)}
            ${field("measureMaxCm", L.measureMaxCm, `<input name="measureMaxCm" type="number" min="1" step="1" value="${d.measureMaxCm}" class="input input-bordered w-full" />`)}
            ${field("humanHeightCm", L.humanHeightCm, `<input name="humanHeightCm" type="number" min="1" step="${d.measureStepCm}" value="${d.humanHeightCm}" class="input input-bordered w-full" />`)}
          </div>`,
      )}

      ${collapsibleSection(
        "objects",
        t("create.sectionObjects"),
        `${templateBar("objects", templates)}
          <p class="text-xs text-base-content/50">${t("create.objectsNote")}</p>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="rounded-box border border-base-content/10 bg-base-100/40 p-3">
              <div class="mb-2 text-sm font-medium text-primary">${t("create.objectHuman")}</div>
              <p class="mb-2 text-xs text-base-content/50">${t("create.humanHeightFromMeasure")}</p>
              <div class="grid gap-3 sm:grid-cols-2">
                ${field("humanWidthCm", L.humanWidthCm, `<input name="humanWidthCm" type="number" min="1" step="${d.measureStepCm}" value="${d.humanWidthCm}" class="input input-bordered w-full" />`)}
                ${field("humanModelId", L.humanModelId, modelSelect("humanModelId", "human", d.humanModelId))}
              </div>
            </div>
            <div class="rounded-box border border-base-content/10 bg-base-100/40 p-3">
              <div class="mb-2 text-sm font-medium text-primary">${t("create.objectZombie")}</div>
              <div class="grid gap-3 sm:grid-cols-2">
                ${field("zombieHeightCm", L.zombieHeightCm, `<input name="zombieHeightCm" type="number" min="1" step="${d.measureStepCm}" value="${d.zombieHeightCm}" class="input input-bordered w-full" />`)}
                ${field("zombieWidthCm", L.zombieWidthCm, `<input name="zombieWidthCm" type="number" min="1" step="${d.measureStepCm}" value="${d.zombieWidthCm}" class="input input-bordered w-full" />`)}
                ${field("zombieModelId", L.zombieModelId, modelSelect("zombieModelId", "zombie", d.zombieModelId))}
              </div>
            </div>
            <div class="rounded-box border border-base-content/10 bg-base-100/40 p-3">
              <div class="mb-2 text-sm font-medium text-primary">${t("create.objectBeacon")}</div>
              <div class="grid gap-3 sm:grid-cols-2">
                ${field("beaconHeightCm", L.beaconHeightCm, `<input name="beaconHeightCm" type="number" min="1" step="${d.measureStepCm}" value="${d.beaconHeightCm}" class="input input-bordered w-full" />`)}
                ${field("beaconBodyRadiusCm", L.beaconBodyRadiusCm, `<input name="beaconBodyRadiusCm" type="number" min="1" step="${d.measureStepCm}" value="${d.beaconBodyRadiusCm}" class="input input-bordered w-full" />`)}
                ${field("beaconModelId", L.beaconModelId, modelSelect("beaconModelId", "beacon", d.beaconModelId))}
              </div>
            </div>
            <div class="rounded-box border border-base-content/10 bg-base-100/40 p-3">
              <div class="mb-2 text-sm font-medium text-primary">${t("create.objectOutbreak")}</div>
              <div class="grid gap-3 sm:grid-cols-2">
                ${field("outbreakHeightCm", L.outbreakHeightCm, `<input name="outbreakHeightCm" type="number" min="1" step="${d.measureStepCm}" value="${d.outbreakHeightCm}" class="input input-bordered w-full" />`)}
                ${field("outbreakRadiusCm", L.outbreakRadiusCm, `<input name="outbreakRadiusCm" type="number" min="1" step="${d.measureStepCm}" value="${d.outbreakRadiusCm}" class="input input-bordered w-full" />`)}
                ${field("outbreakModelId", L.outbreakModelId, modelSelect("outbreakModelId", "outbreak", d.outbreakModelId))}
              </div>
            </div>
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
    return {
      worldSize: Number(fd.get("worldSize")) || 32,
      outbreakCount: Number(fd.get("outbreakCount")) || 1,
      maxPlayers: Number(fd.get("maxPlayers")) || 2,
      placement: (String(fd.get("placement")) || "symmetric") as PlacementAlgo,
      seed: seedNum !== null && Number.isFinite(seedNum) ? seedNum : null,
      beaconRadius: Number(fd.get("beaconRadius")) || 1000,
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
        px: layout.mapPx,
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
    const cameraHeightSteps = Number(fd.get("cameraHeightSteps"));
    if (
      !(cameraHeightMin >= 1) ||
      !(cameraHeightMax > cameraHeightMin) ||
      !(cameraHeightStart >= cameraHeightMin && cameraHeightStart <= cameraHeightMax) ||
      !(cameraHeightSteps >= 2)
    ) {
      setError(t("create.cameraInvalid"));
      return null;
    }
    const measureStepCm = Number(fd.get("measureStepCm"));
    const measureMinCm = Number(fd.get("measureMinCm"));
    const measureMaxCm = Number(fd.get("measureMaxCm"));
    const humanHeightCm = Number(fd.get("humanHeightCm"));
    const humanWidthCm = Number(fd.get("humanWidthCm"));
    const zombieHeightCm = Number(fd.get("zombieHeightCm"));
    const zombieWidthCm = Number(fd.get("zombieWidthCm"));
    const beaconHeightCm = Number(fd.get("beaconHeightCm"));
    const beaconBodyRadiusCm = Number(fd.get("beaconBodyRadiusCm"));
    const outbreakHeightCm = Number(fd.get("outbreakHeightCm"));
    const outbreakRadiusCm = Number(fd.get("outbreakRadiusCm"));
    if (
      !(measureStepCm >= 1) ||
      !(measureMinCm >= measureStepCm) ||
      !(measureMaxCm >= measureMinCm) ||
      measureMinCm % measureStepCm !== 0 ||
      measureMaxCm % measureStepCm !== 0
    ) {
      setError(t("create.measureInvalid"));
      return null;
    }
    const cmFields: Array<[string, number]> = [
      ["humanHeightCm", humanHeightCm],
      ["humanWidthCm", humanWidthCm],
      ["zombieHeightCm", zombieHeightCm],
      ["zombieWidthCm", zombieWidthCm],
      ["beaconHeightCm", beaconHeightCm],
      ["beaconBodyRadiusCm", beaconBodyRadiusCm],
      ["outbreakHeightCm", outbreakHeightCm],
      ["outbreakRadiusCm", outbreakRadiusCm],
    ];
    for (const [, val] of cmFields) {
      if (!(val >= measureMinCm && val <= measureMaxCm) || val % measureStepCm !== 0) {
        setError(t("create.measureInvalid"));
        return null;
      }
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
      beaconHp: Number(fd.get("beaconHp")),
      beaconRadius: Number(fd.get("beaconRadius")),
      expansionCost: Number(fd.get("expansionCost")),
      expansionRadius: Number(fd.get("expansionRadius")),
      towerCost: Number(fd.get("towerCost")),
      enemiesPerAction: Number(fd.get("enemiesPerAction")),
      enemySpawnGapSec: Number(fd.get("enemySpawnGapSec")),
      enemyHp: Number(fd.get("enemyHp")),
      enemySpeed: Number(fd.get("enemySpeed")),
      enemyBeaconDamage: Number(fd.get("enemyBeaconDamage")),
      towerDamage: Number(fd.get("towerDamage")),
      towerRange: Number(fd.get("towerRange")),
      towerFireIntervalSec: Number(fd.get("towerFireIntervalSec")),
      cameraHeightMin,
      cameraHeightMax,
      cameraHeightStart,
      cameraHeightSteps,
      measureStepCm,
      measureMinCm,
      measureMaxCm,
      humanHeightCm,
      humanWidthCm,
      zombieHeightCm,
      zombieWidthCm,
      beaconHeightCm,
      beaconBodyRadiusCm,
      outbreakHeightCm,
      outbreakRadiusCm,
      humanModelId: String(fd.get("humanModelId") || ""),
      zombieModelId: String(fd.get("zombieModelId") || ""),
      beaconModelId: String(fd.get("beaconModelId") || ""),
      outbreakModelId: String(fd.get("outbreakModelId") || ""),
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

  const setModelTemplates = (next: ModelTemplateDto[]) => {
    modelTemplates = Array.isArray(next) ? next : [];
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
    socket.send({ type: "list_model_templates" });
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
    setModelTemplates,
    requestTemplates: () => {
      socket.send({ type: "list_section_templates" });
    },
  };
}
