import type { SessionObjectsSnap } from "../types";

export const WORLD_COLORS = {
  self: "#4caf7a",
  other: "#5b8fd9",
  road: "#6b7a68",
  outbreak: "#d45d4c",
  enemy: "#e07060",
  expansion: "#8a9a6e",
  tower: "#c4a35a",
  flag: "#d4a017",
  worker: "#9bb87a",
  grid: "154, 175, 156",
  void: "#0a0e0a",
};

export const FALLBACK_OBJECTS: SessionObjectsSnap = {
  human: { heightCm: 170, widthCm: 50 },
  zombie: { heightCm: 170, widthCm: 50 },
  beacon: { heightCm: 400, radiusCm: 80 },
  outbreak: { heightCm: 250, radiusCm: 160 },
};

export function resolveObjects(raw?: SessionObjectsSnap | null): SessionObjectsSnap {
  if (!raw) return FALLBACK_OBJECTS;
  return {
    human: { ...FALLBACK_OBJECTS.human, ...raw.human },
    zombie: { ...FALLBACK_OBJECTS.zombie, ...raw.zombie },
    beacon: { ...FALLBACK_OBJECTS.beacon, ...raw.beacon },
    outbreak: { ...FALLBACK_OBJECTS.outbreak, ...raw.outbreak },
  };
}

export function hexAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function ownerColor(ownerId: string | null | undefined, selfId: string | null): string {
  if (!ownerId || !selfId) return WORLD_COLORS.other;
  return ownerId === selfId ? WORLD_COLORS.self : WORLD_COLORS.other;
}

/** Plan footprint: disk from body radius (cm). heightCm is data/LOD only. */
export function drawBeaconDisc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiusCm: number,
  fill: string,
): void {
  const r = Math.max(1, radiusCm);
  ctx.beginPath();
  ctx.fillStyle = fill;
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#e8f0e6";
  ctx.lineWidth = 2;
  ctx.stroke();
}

export function drawOutbreakDisc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radiusCm: number,
): void {
  ctx.beginPath();
  ctx.fillStyle = WORLD_COLORS.outbreak;
  ctx.arc(x, y, Math.max(1, radiusCm), 0, Math.PI * 2);
  ctx.fill();
}

/** Top-down zombie: disk by width on the plan (not height-stretched ellipse). */
export function drawZombieDisc(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  widthCm: number,
): number {
  const r = Math.max(1, widthCm / 2);
  ctx.beginPath();
  ctx.fillStyle = WORLD_COLORS.enemy;
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  return r;
}
