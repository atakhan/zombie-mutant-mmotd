/** Mirrors server/mmotd/section_templates.SECTION_FIELDS */

export const SECTION_IDS = [
  "game",
  "identity",
  "slots",
  "world",
  "economy",
  "threat",
  "towers",
  "camera",
  "measure",
  "objects",
] as const;

export type SectionId = (typeof SECTION_IDS)[number];

export const SECTION_FIELDS: Record<SectionId, readonly string[]> = {
  game: ["name", "maxPlayers", "outbreakCount", "worldSize", "placement"],
  identity: ["description"],
  slots: ["access", "joinCode"],
  world: ["seed"],
  economy: [
    "startingGold",
    "incomePerSec",
    "startingWorkers",
    "beaconHp",
    "beaconRadius",
    "expansionCost",
    "expansionRadius",
    "towerCost",
  ],
  threat: [
    "enemiesPerAction",
    "enemySpawnGapSec",
    "enemyHp",
    "enemySpeed",
    "enemyBeaconDamage",
  ],
  towers: ["towerDamage", "towerRange", "towerFireIntervalSec"],
  camera: [
    "cameraHeightMin",
    "cameraHeightMax",
    "cameraHeightStart",
    "cameraHeightSteps",
  ],
  measure: ["measureStepCm", "measureMinCm", "measureMaxCm", "humanHeightCm"],
  objects: [
    "humanWidthCm",
    "humanModelId",
    "zombieHeightCm",
    "zombieWidthCm",
    "zombieModelId",
    "beaconHeightCm",
    "beaconBodyRadiusCm",
    "beaconModelId",
    "outbreakHeightCm",
    "outbreakRadiusCm",
    "outbreakModelId",
  ],
};

export interface SectionTemplate {
  id: string;
  section: SectionId | string;
  name: string;
  values: Record<string, unknown>;
  updatedAt?: number;
}

export type SectionTemplateMap = Record<string, SectionTemplate[]>;

export function emptyTemplateMap(): SectionTemplateMap {
  const out: SectionTemplateMap = {};
  for (const id of SECTION_IDS) out[id] = [];
  return out;
}

function namedControlValue(form: HTMLFormElement, name: string): string | null {
  const el = form.elements.namedItem(name);
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
    return el.value;
  }
  if (el instanceof RadioNodeList) {
    const first = el.item(0) as Element | null;
    if (first instanceof HTMLInputElement || first instanceof HTMLSelectElement) {
      return first.value;
    }
  }
  const fallback = form.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
  return fallback ? fallback.value : null;
}

export function pickSectionValues(
  form: HTMLFormElement,
  section: SectionId,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of SECTION_FIELDS[section]) {
    const raw = namedControlValue(form, key);
    if (raw === null) {
      out[key] = key === "seed" ? null : "";
      continue;
    }
    if (key === "seed" && raw.trim() === "") {
      out[key] = null;
      continue;
    }
    out[key] = raw;
  }
  return out;
}

export function applySectionValues(
  form: HTMLFormElement,
  section: SectionId,
  values: Record<string, unknown>,
): void {
  for (const key of SECTION_FIELDS[section]) {
    if (!(key in values)) continue;
    const el = form.elements.namedItem(key);
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) continue;
    const v = values[key];
    el.value = v === null || v === undefined ? "" : String(v);
  }
}
