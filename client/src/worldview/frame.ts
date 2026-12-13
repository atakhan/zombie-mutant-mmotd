import { drawModelInWorld } from "../constructor/preview";
import { idleClipOf, parseRig, type ModelRig } from "../constructor/model";
import type { BuildMode, GameState, SessionObjectRigs, SessionObjectSlot } from "../types";
import {
  type Camera,
  GRID_LEVELS,
  applyCameraTransform,
  gridLevelAlpha,
  visibleWorldSize,
} from "./camera";
import {
  WORLD_COLORS,
  drawBeaconDisc,
  drawOutbreakDisc,
  drawZombieDisc,
  hexAlpha,
  ownerColor,
  resolveObjects,
} from "./glyphs";
function drawLayerGround(
  ctx: CanvasRenderingContext2D,
  cam: Camera,
  mapW: number,
  mapH: number,
  viewW: number,
  viewH: number,
  stepCm: number,
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, mapH);
  grad.addColorStop(0, "#182018");
  grad.addColorStop(1, "#101410");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, mapW, mapH);

  const { w: visW, h: visH } = visibleWorldSize(cam, viewW, viewH);
  const pad = Math.max(visW, visH) * 0.05;
  const left = Math.max(0, cam.x - visW / 2 - pad);
  const right = Math.min(mapW, cam.x + visW / 2 + pad);
  const top = Math.max(0, cam.y - visH / 2 - pad);
  const bottom = Math.min(mapH, cam.y + visH / 2 + pad);

  for (const level of GRID_LEVELS) {
    const alpha = gridLevelAlpha(level, cam.height);
    if (alpha < 0.01) continue;
    const step = Math.max(1, stepCm) * (level.step / 16);
    const screenStep = step * (viewH / cam.height);
    if (screenStep < 6) continue;

    ctx.strokeStyle = `rgba(${WORLD_COLORS.grid}, ${alpha})`;
    ctx.lineWidth = Math.max(level.lineWidth * (cam.height / viewH), level.lineWidth * 0.4);

    const x0 = Math.floor(left / step) * step;
    const y0 = Math.floor(top / step) * step;

    ctx.beginPath();
    for (let x = x0; x <= right; x += step) {
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
    }
    for (let y = y0; y <= bottom; y += step) {
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = `rgba(${WORLD_COLORS.grid}, 0.55)`;
  ctx.lineWidth = Math.max(2, cam.height / 400);
  ctx.strokeRect(0, 0, mapW, mapH);
}

function drawLayerRoads(ctx: CanvasRenderingContext2D, state: GameState): void {
  ctx.strokeStyle = WORLD_COLORS.road;
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  for (const road of state.roads) {
    ctx.beginPath();
    ctx.moveTo(road.a.x, road.a.y);
    ctx.lineTo(road.b.x, road.b.y);
    ctx.stroke();
  }
  ctx.strokeStyle = "#8a9a88";
  ctx.lineWidth = 2;
  for (const road of state.roads) {
    ctx.beginPath();
    ctx.moveTo(road.a.x, road.a.y);
    ctx.lineTo(road.b.x, road.b.y);
    ctx.stroke();
  }
}

function drawLayerZones(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  selfId: string | null,
  cam: Camera,
  buildMode: BuildMode,
  hover: { x: number; y: number } | null,
): void {
  for (const p of state.players) {
    const color = ownerColor(p.id, selfId);
    for (const d of p.territory) {
      ctx.beginPath();
      ctx.fillStyle = hexAlpha(color, 0.3);
      ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexAlpha(color, 0.45);
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  if (cam.height < 2000) {
    for (const t of state.towers) {
      if (t.ownerId !== selfId) continue;
      const color = ownerColor(t.ownerId, selfId);
      ctx.beginPath();
      ctx.strokeStyle = hexAlpha(color, 0.25);
      ctx.arc(t.x, t.y, 90, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  if (buildMode === "expansion" && hover) {
    ctx.beginPath();
    ctx.strokeStyle = WORLD_COLORS.expansion;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.arc(hover.x, hover.y, 55, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function clipT(rig: ModelRig, nowMs: number, salt: number): number {
  const clip = idleClipOf(rig);
  const dur = clip?.durationMs ?? 2400;
  return ((nowMs / dur + salt / 97) % 1 + 1) % 1;
}

function drawLayerActors(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  selfId: string | null,
  cam: Camera,
  buildMode: BuildMode,
  hover: { x: number; y: number } | null,
  objectRigs: Partial<Record<SessionObjectSlot, ModelRig | null>>,
  nowMs: number,
): void {
  const sizes = resolveObjects(state.objects);
  const outbreakR = sizes.outbreak.radiusCm ?? 16;
  const beaconR = sizes.beacon.radiusCm ?? 18;
  const zombieW = sizes.zombie.widthCm ?? 50;
  const outbreaks = state.outbreaks?.length ? state.outbreaks : [state.outbreak];
  const showLabels = cam.height < 1400;
  const outbreakRig = objectRigs.outbreak ?? null;
  const beaconRig = objectRigs.beacon ?? null;
  const zombieRig = objectRigs.zombie ?? null;
  const humanRig = objectRigs.human ?? null;

  for (const o of outbreaks) {
    if (outbreakRig) {
      drawModelInWorld(ctx, outbreakRig, o.x, o.y, clipT(outbreakRig, nowMs, o.x + o.y));
    } else {
      drawOutbreakDisc(ctx, o.x, o.y, outbreakR);
    }
    if (showLabels) {
      ctx.fillStyle = "#ffd0c8";
      ctx.font = "11px sans-serif";
      ctx.fillText("Outbreak", o.x - 24, o.y - 22);
    }
  }

  for (const b of state.buildings) {
    if (b.kind !== "expansion") continue;
    ctx.fillStyle = WORLD_COLORS.expansion;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 8, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const site of state.buildSites ?? []) {
    const color = ownerColor(site.ownerId, selfId);
    // Flag pole + pennant
    ctx.strokeStyle = "#3a3a3a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(site.x, site.y + 10);
    ctx.lineTo(site.x, site.y - 18);
    ctx.stroke();
    ctx.fillStyle = WORLD_COLORS.flag;
    ctx.beginPath();
    ctx.moveTo(site.x, site.y - 18);
    ctx.lineTo(site.x + 14, site.y - 12);
    ctx.lineTo(site.x, site.y - 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const need = site.laborRequired > 0 ? site.laborRequired : 1;
    const ratio = Math.max(0, Math.min(1, site.labor / need));
    const barW = 28;
    ctx.fillStyle = "#222";
    ctx.fillRect(site.x - barW / 2, site.y + 14, barW, 4);
    ctx.fillStyle = WORLD_COLORS.tower;
    ctx.fillRect(site.x - barW / 2, site.y + 14, barW * ratio, 4);
    if (showLabels) {
      ctx.fillStyle = "#cfd9cc";
      ctx.font = "10px sans-serif";
      ctx.fillText("Tower", site.x - 14, site.y - 22);
    }
  }

  for (const t of state.towers) {
    const color = ownerColor(t.ownerId, selfId);
    ctx.fillStyle = color;
    ctx.fillRect(t.x - 8, t.y - 8, 16, 16);
    ctx.strokeStyle = WORLD_COLORS.tower;
    ctx.lineWidth = 2;
    ctx.strokeRect(t.x - 8, t.y - 8, 16, 16);
  }

  for (const beacon of state.beacons) {
    const color = ownerColor(beacon.ownerId, selfId);
    if (beaconRig) {
      drawModelInWorld(ctx, beaconRig, beacon.x, beacon.y, clipT(beaconRig, nowMs, beacon.slot * 13));
    } else {
      drawBeaconDisc(ctx, beacon.x, beacon.y, beaconR, beacon.alive ? color : "#555");
    }
    if (showLabels) {
      const r = Math.max(1, beaconR);
      const barW = 36;
      const ratio = beacon.maxHp > 0 ? beacon.hp / beacon.maxHp : 0;
      ctx.fillStyle = "#222";
      ctx.fillRect(beacon.x - barW / 2, beacon.y + r + 6, barW, 5);
      ctx.fillStyle = beacon.alive ? "#4caf7a" : "#d45d4c";
      ctx.fillRect(beacon.x - barW / 2, beacon.y + r + 6, barW * ratio, 5);
      ctx.fillStyle = "#cfd9cc";
      ctx.font = "11px sans-serif";
      ctx.fillText(`Beacon ${beacon.slot + 1}`, beacon.x - 28, beacon.y - r - 8);
    }
  }

  const workerList = state.workers ?? [];
  const humanW = sizes.human.widthCm ?? 50;
  for (let i = 0; i < workerList.length; i += 1) {
    const w = workerList[i]!;
    const color = ownerColor(w.ownerId, selfId);
    if (humanRig) {
      drawModelInWorld(ctx, humanRig, w.x, w.y, clipT(humanRig, nowMs, i * 19));
    } else {
      const r = Math.max(6, humanW / 4);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(w.x, w.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = WORLD_COLORS.worker;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  for (const e of state.enemies) {
    let r = zombieW / 2;
    if (zombieRig) {
      drawModelInWorld(ctx, zombieRig, e.x, e.y, clipT(zombieRig, nowMs, e.x + e.y));
    } else {
      r = drawZombieDisc(ctx, e.x, e.y, zombieW);
    }
    if (cam.height < 1100) {
      const ratio = e.maxHp > 0 ? e.hp / e.maxHp : 0;
      const barW = Math.max(16, r * 2);
      ctx.fillStyle = "#222";
      ctx.fillRect(e.x - barW / 2, e.y - r - 8, barW, 3);
      ctx.fillStyle = "#ff8877";
      ctx.fillRect(e.x - barW / 2, e.y - r - 8, barW * ratio, 3);
    }
  }

  if (buildMode === "tower" && hover) {
    ctx.beginPath();
    ctx.strokeStyle = WORLD_COLORS.tower;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.strokeRect(hover.x - 8, hover.y - 8, 16, 16);
    ctx.setLineDash([]);
  }
}

export function renderWorld(
  ctx: CanvasRenderingContext2D,
  state: GameState | null,
  selfId: string | null,
  buildMode: BuildMode,
  hover: { x: number; y: number } | null,
  cam: Camera,
  viewW: number,
  viewH: number,
  dpr = 1,
  objectRigs: SessionObjectRigs = {},
  nowMs = 0,
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewW, viewH);
  ctx.fillStyle = WORLD_COLORS.void;
  ctx.fillRect(0, 0, viewW, viewH);

  const mapW = state?.map.width ?? 800;
  const mapH = state?.map.height ?? 600;

  applyCameraTransform(ctx, cam, viewW, viewH, dpr);

  const stepCm = state?.measure?.stepCm ?? 10;
  drawLayerGround(ctx, cam, mapW, mapH, viewW, viewH, stepCm);

  if (!state) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#9aaf9c";
    ctx.font = "16px sans-serif";
    ctx.fillText("Connecting…", 24, 48);
    return;
  }

  drawLayerRoads(ctx, state);
  drawLayerZones(ctx, state, selfId, cam, buildMode, hover);
  const parsed: Partial<Record<SessionObjectSlot, ModelRig | null>> = {};
  for (const key of ["human", "zombie", "beacon", "outbreak"] as const) {
    parsed[key] = parseRig(objectRigs[key] ?? null);
  }
  drawLayerActors(ctx, state, selfId, cam, buildMode, hover, parsed, nowMs);
}

/** @deprecated use renderWorld */
export const renderFrame = renderWorld;
