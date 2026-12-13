/** Orthographic camera: look-at (x,y) + height = centimetres visible vertically. */

import { pxPerCm } from "./units";

export interface Camera {
  x: number;
  y: number;
  /** World-space vertical span of the viewport (cm). Higher = farther / more zoomed out. */
  height: number;
}

/** Limits come from SessionSpec; these are fallbacks before first state snapshot. */
export interface CameraLimits {
  min: number;
  max: number;
  start: number;
  /** Discrete zoom levels from min to max (inclusive). */
  steps: number;
}

export const DEFAULT_CAMERA_LIMITS: CameraLimits = {
  min: 160,
  max: 12000,
  start: 720,
  steps: 5,
};

export interface GridLevel {
  step: number;
  /** Height where this level starts fading in. */
  appearAt: number;
  /** Height where this level is fully visible. */
  fullAt: number;
  /** Height where this level starts fading out. */
  fadeAt: number;
  /** Height where this level is gone. */
  goneAt: number;
  /** Peak stroke alpha (0–1). */
  alpha: number;
  lineWidth: number;
}

/** Coarser steps appear as the camera rises. */
export const GRID_LEVELS: GridLevel[] = [
  { step: 16, appearAt: 0, fullAt: 0, fadeAt: 280, goneAt: 520, alpha: 0.22, lineWidth: 1 },
  { step: 64, appearAt: 0, fullAt: 0, fadeAt: 900, goneAt: 1600, alpha: 0.28, lineWidth: 1 },
  { step: 256, appearAt: 200, fullAt: 450, fadeAt: 3200, goneAt: 5200, alpha: 0.34, lineWidth: 1.25 },
  { step: 1024, appearAt: 700, fullAt: 1400, fadeAt: 9000, goneAt: 14000, alpha: 0.4, lineWidth: 1.5 },
  { step: 4096, appearAt: 2500, fullAt: 4500, fadeAt: 20000, goneAt: 30000, alpha: 0.45, lineWidth: 2 },
];

export function normalizeCameraLimits(raw?: Partial<CameraLimits> | null): CameraLimits {
  const min = Math.max(1, Number(raw?.min) || DEFAULT_CAMERA_LIMITS.min);
  let max = Number(raw?.max) || DEFAULT_CAMERA_LIMITS.max;
  if (max <= min) max = min + 1;
  let start = Number(raw?.start) || DEFAULT_CAMERA_LIMITS.start;
  start = Math.min(max, Math.max(min, start));
  const steps = Math.max(2, Math.floor(Number(raw?.steps) || DEFAULT_CAMERA_LIMITS.steps));
  return { min, max, start, steps };
}

/**
 * Closest zoom: 1 world cm ≈ 1 CSS pixel, so visible vertical span = viewport height.
 * Spec `min` is a floor; we never zoom closer than 1:1.
 */
export function limitsForViewport(spec: CameraLimits, viewH: number): CameraLimits {
  const base = normalizeCameraLimits(spec);
  const pixelMin = Math.max(1, Math.round(viewH));
  const min = Math.max(base.min, pixelMin);
  const max = Math.max(base.max, min + 1);
  const start = Math.min(max, Math.max(min, base.start));
  return { min, max, start, steps: base.steps };
}

/** Geometric zoom ladder from min → max (inclusive), `steps` levels. */
export function cameraHeightLadder(limits: CameraLimits): number[] {
  const lim = normalizeCameraLimits(limits);
  const n = lim.steps;
  if (n === 2) return [lim.min, lim.max];
  const ratio = lim.max / lim.min;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) out.push(lim.min);
    else if (i === n - 1) out.push(lim.max);
    else out.push(lim.min * Math.pow(ratio, i / (n - 1)));
  }
  return out;
}

export function nearestHeightStep(height: number, limits: CameraLimits): number {
  const levels = cameraHeightLadder(limits);
  let best = levels[0]!;
  let bestDist = Math.abs(best - height);
  for (let i = 1; i < levels.length; i++) {
    const d = Math.abs(levels[i]! - height);
    if (d < bestDist) {
      bestDist = d;
      best = levels[i]!;
    }
  }
  return best;
}

/** direction +1 = zoom out (higher), -1 = zoom in (lower). */
export function stepCameraHeight(current: number, limits: CameraLimits, direction: 1 | -1): number {
  const levels = cameraHeightLadder(limits);
  let bestIdx = 0;
  let bestDist = Math.abs(levels[0]! - current);
  for (let i = 1; i < levels.length; i++) {
    const d = Math.abs(levels[i]! - current);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  const onRung = bestDist / Math.max(1, current) < 0.02;
  if (!onRung) return levels[bestIdx]!;
  const next = Math.min(levels.length - 1, Math.max(0, bestIdx + direction));
  return levels[next]!;
}

export function createCamera(mapW: number, mapH: number, limits: CameraLimits = DEFAULT_CAMERA_LIMITS): Camera {
  const lim = normalizeCameraLimits(limits);
  return {
    x: mapW / 2,
    y: mapH / 2,
    height: nearestHeightStep(lim.start, lim),
  };
}

export function cameraScale(cam: Camera, viewH: number): number {
  return pxPerCm(viewH, cam.height);
}

export function visibleWorldSize(cam: Camera, viewW: number, viewH: number): { w: number; h: number } {
  const s = cameraScale(cam, viewH);
  return { w: viewW / s, h: cam.height };
}

export function clampCamera(
  cam: Camera,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  limits: CameraLimits = DEFAULT_CAMERA_LIMITS,
): void {
  const lim = normalizeCameraLimits(limits);
  cam.height = Math.min(lim.max, Math.max(lim.min, cam.height));
  const { w: visW, h: visH } = visibleWorldSize(cam, viewW, viewH);
  const halfW = visW / 2;
  const halfH = visH / 2;

  if (mapW <= visW) {
    cam.x = mapW / 2;
  } else {
    cam.x = Math.min(mapW - halfW, Math.max(halfW, cam.x));
  }
  if (mapH <= visH) {
    cam.y = mapH / 2;
  } else {
    cam.y = Math.min(mapH - halfH, Math.max(halfH, cam.y));
  }
}

export function applyCameraTransform(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  viewW: number,
  viewH: number,
  dpr = 1,
): number {
  const s = cameraScale(cam, viewH);
  ctx.setTransform(
    dpr * s,
    0,
    0,
    dpr * s,
    dpr * (viewW / 2 - cam.x * s),
    dpr * (viewH / 2 - cam.y * s),
  );
  return s;
}

export function screenToWorld(
  cam: Camera,
  viewW: number,
  viewH: number,
  screenX: number,
  screenY: number,
): { x: number; y: number } {
  const s = cameraScale(cam, viewH);
  return {
    x: cam.x + (screenX - viewW / 2) / s,
    y: cam.y + (screenY - viewH / 2) / s,
  };
}

/** Zoom toward a screen point: keep that world point under the cursor. */
export function zoomAt(
  cam: Camera,
  viewW: number,
  viewH: number,
  screenX: number,
  screenY: number,
  newHeight: number,
  mapW: number,
  mapH: number,
  limits: CameraLimits = DEFAULT_CAMERA_LIMITS,
): void {
  const before = screenToWorld(cam, viewW, viewH, screenX, screenY);
  cam.height = newHeight;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits);
  const after = screenToWorld(cam, viewW, viewH, screenX, screenY);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits);
}

export function panCamera(
  cam: Camera,
  dxWorld: number,
  dyWorld: number,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  limits: CameraLimits = DEFAULT_CAMERA_LIMITS,
): void {
  cam.x += dxWorld;
  cam.y += dyWorld;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits);
}

export function gridLevelAlpha(level: GridLevel, height: number): number {
  if (height < level.appearAt || height >= level.goneAt) return 0;
  let a = level.alpha;
  if (height < level.fullAt && level.fullAt > level.appearAt) {
    a *= (height - level.appearAt) / (level.fullAt - level.appearAt);
  }
  if (height > level.fadeAt && level.goneAt > level.fadeAt) {
    a *= 1 - (height - level.fadeAt) / (level.goneAt - level.fadeAt);
  }
  return Math.max(0, Math.min(level.alpha, a));
}

export function focusOn(
  cam: Camera,
  x: number,
  y: number,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  limits: CameraLimits = DEFAULT_CAMERA_LIMITS,
): void {
  cam.x = x;
  cam.y = y;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits);
}
