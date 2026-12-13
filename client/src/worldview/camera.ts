/** Orthographic camera: look-at (x,y) + height = centimetres visible vertically. */

import type { TerritoryDisk } from "../types";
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
}

export const DEFAULT_CAMERA_LIMITS: CameraLimits = {
  min: 160,
  max: 12000,
  start: 720,
};

/** Look-at clamp region around the player's construction territory. */
export interface CameraPanBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerX: number;
  centerY: number;
}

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
  return { min, max, start };
}

/** Height that fits the whole map in the viewport (exact frame). */
export function heightToFitMap(mapW: number, mapH: number, viewW: number, viewH: number): number {
  const vw = Math.max(1, viewW);
  const vh = Math.max(1, viewH);
  return Math.max(mapH, mapW * (vh / vw));
}

/**
 * Closest zoom: 1 world cm ≈ 1 CSS pixel, so visible vertical span = viewport height.
 * Spec `min` is a floor; we never zoom closer than 1:1.
 * Farthest zoom is always high enough to frame the whole map.
 */
export function limitsForViewport(
  spec: CameraLimits,
  viewW: number,
  viewH: number,
  mapW = 0,
  mapH = 0,
): CameraLimits {
  const base = normalizeCameraLimits(spec);
  const pixelMin = Math.max(1, Math.round(viewH));
  const min = Math.max(base.min, pixelMin);
  // Farthest rung: frame the whole map. Spec max is only a fallback before map size is known.
  let max = Math.max(base.max, min + 1);
  if (mapW > 0 && mapH > 0) {
    max = Math.max(min + 1, heightToFitMap(mapW, mapH, viewW, viewH));
  }
  const start = Math.min(max, Math.max(min, base.start));
  return { min, max, start };
}

/**
 * Zoom ladder: min (step 0), then ×2 each step until the full map fits.
 * Last rung is exactly `max` when it is not a pure power-of-two multiple of min.
 */
export function cameraHeightLadder(limits: CameraLimits): number[] {
  const lim = normalizeCameraLimits(limits);
  const out: number[] = [lim.min];
  let h = lim.min;
  while (h * 2 < lim.max - 1e-6) {
    h *= 2;
    out.push(h);
  }
  if (out[out.length - 1]! < lim.max - 1e-6) {
    out.push(lim.max);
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

/**
 * Area-weighted center of construction disks + AABB expanded so buffer area = half the AABB area
 * (total allowed area = 1.5× AABB).
 */
export function territoryCameraFocus(
  disks: readonly TerritoryDisk[] | null | undefined,
): { center: { x: number; y: number }; bounds: CameraPanBounds } | null {
  if (!disks || disks.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let weight = 0;
  let cx = 0;
  let cy = 0;
  for (const d of disks) {
    const r = Math.max(0, d.radius);
    const w = r * r;
    weight += w;
    cx += d.x * w;
    cy += d.y * w;
    minX = Math.min(minX, d.x - r);
    maxX = Math.max(maxX, d.x + r);
    minY = Math.min(minY, d.y - r);
    maxY = Math.max(maxY, d.y + r);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  if (weight > 0) {
    cx /= weight;
    cy /= weight;
  } else {
    cx = (minX + maxX) / 2;
    cy = (minY + maxY) / 2;
  }
  let boxW = maxX - minX;
  let boxH = maxY - minY;
  if (boxW <= 0) boxW = 1;
  if (boxH <= 0) boxH = 1;
  // area' = area * 1.5 ⇒ linear scale √1.5 around AABB center
  const scale = Math.sqrt(1.5);
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const halfW = (boxW / 2) * scale;
  const halfH = (boxH / 2) * scale;
  return {
    center: { x: cx, y: cy },
    bounds: {
      minX: midX - halfW,
      maxX: midX + halfW,
      minY: midY - halfH,
      maxY: midY + halfH,
      centerX: cx,
      centerY: cy,
    },
  };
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

function clampLookAtToMap(
  cam: Camera,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
): void {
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

function clampLookAtToBounds(cam: Camera, bounds: CameraPanBounds, mapW: number, mapH: number): void {
  const loX = Math.max(0, bounds.minX);
  const hiX = Math.min(mapW, bounds.maxX);
  const loY = Math.max(0, bounds.minY);
  const hiY = Math.min(mapH, bounds.maxY);
  if (loX <= hiX) {
    cam.x = Math.min(hiX, Math.max(loX, cam.x));
  } else {
    cam.x = Math.min(mapW, Math.max(0, bounds.centerX));
  }
  if (loY <= hiY) {
    cam.y = Math.min(hiY, Math.max(loY, cam.y));
  } else {
    cam.y = Math.min(mapH, Math.max(0, bounds.centerY));
  }
}

export function clampCamera(
  cam: Camera,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  limits: CameraLimits = DEFAULT_CAMERA_LIMITS,
  panBounds: CameraPanBounds | null = null,
): void {
  const lim = normalizeCameraLimits(limits);
  cam.height = Math.min(lim.max, Math.max(lim.min, cam.height));
  if (panBounds) {
    clampLookAtToBounds(cam, panBounds, mapW, mapH);
  } else {
    clampLookAtToMap(cam, mapW, mapH, viewW, viewH);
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

/** Zoom while keeping a world anchor fixed at the viewport center. */
export function zoomCentered(
  cam: Camera,
  viewW: number,
  viewH: number,
  newHeight: number,
  anchorX: number,
  anchorY: number,
  mapW: number,
  mapH: number,
  limits: CameraLimits = DEFAULT_CAMERA_LIMITS,
  panBounds: CameraPanBounds | null = null,
): void {
  cam.height = newHeight;
  cam.x = anchorX;
  cam.y = anchorY;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits, panBounds);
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
  panBounds: CameraPanBounds | null = null,
): void {
  const before = screenToWorld(cam, viewW, viewH, screenX, screenY);
  cam.height = newHeight;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits, panBounds);
  const after = screenToWorld(cam, viewW, viewH, screenX, screenY);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits, panBounds);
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
  panBounds: CameraPanBounds | null = null,
): void {
  cam.x += dxWorld;
  cam.y += dyWorld;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits, panBounds);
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
  panBounds: CameraPanBounds | null = null,
): void {
  cam.x = x;
  cam.y = y;
  clampCamera(cam, mapW, mapH, viewW, viewH, limits, panBounds);
}
