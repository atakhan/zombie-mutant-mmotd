import type { PlacementAlgo } from "../types";

/** worldSize is metres; sim units are centimetres. */
const CM_PER_METER = 100;
const MARGIN = 0.12;

export interface PreviewInput {
  worldSize: number;
  outbreakCount: number;
  maxPlayers: number;
  placement: PlacementAlgo;
  seed: number | null;
  beaconRadius: number;
}

export interface Pt {
  x: number;
  y: number;
}

export interface PreviewLayout {
  worldSize: number;
  /** Map side in centimetres (= worldSize × 100). */
  mapSideCm: number;
  beacons: Pt[];
  outbreaks: Pt[];
  roads: [Pt, Pt][];
  /** Territory radius in normalized [0,1] map units. */
  territoryR: number;
  effectiveSeed: number;
}

/** Mulberry32 — small deterministic PRNG. */
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return Math.min(1 - MARGIN, Math.max(MARGIN, v));
}

function dist(a: Pt, b: Pt): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function onCircle(n: number, radius: number, cx = 0.5, cy = 0.5, phase = -Math.PI / 2): Pt[] {
  if (n <= 0) return [];
  if (n === 1) return [{ x: cx, y: cy }];
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * Math.PI * 2;
    out.push({ x: clamp01(cx + Math.cos(a) * radius), y: clamp01(cy + Math.sin(a) * radius) });
  }
  return out;
}

function farthestPointSample(
  count: number,
  existing: Pt[],
  rand: () => number,
  attempts = 40,
): Pt[] {
  const pts = [...existing];
  const added: Pt[] = [];
  for (let i = 0; i < count; i++) {
    let best: Pt | null = null;
    let bestScore = -1;
    for (let k = 0; k < attempts; k++) {
      const cand = {
        x: MARGIN + rand() * (1 - 2 * MARGIN),
        y: MARGIN + rand() * (1 - 2 * MARGIN),
      };
      let minD = Infinity;
      for (const p of pts) minD = Math.min(minD, dist(cand, p));
      if (minD > bestScore) {
        bestScore = minD;
        best = cand;
      }
    }
    if (!best) best = { x: 0.5, y: 0.5 };
    pts.push(best);
    added.push(best);
  }
  return added;
}

function placeSymmetric(beaconsN: number, outbreaksN: number): { beacons: Pt[]; outbreaks: Pt[] } {
  const beacons = onCircle(beaconsN, 0.38);
  const outbreaks =
    outbreaksN === 1
      ? [{ x: 0.5, y: 0.5 }]
      : onCircle(outbreaksN, outbreaksN <= 3 ? 0.16 : 0.22, 0.5, 0.5, -Math.PI / 2 + Math.PI / outbreaksN);
  return { beacons, outbreaks };
}

function placeRing(beaconsN: number, outbreaksN: number): { beacons: Pt[]; outbreaks: Pt[] } {
  const outbreaks = onCircle(outbreaksN, 0.28);
  const phase = -Math.PI / 2 + (outbreaksN > 0 ? Math.PI / Math.max(outbreaksN, beaconsN) : 0);
  const beacons = onCircle(beaconsN, 0.4, 0.5, 0.5, phase);
  return { beacons, outbreaks };
}

function placeClustered(
  beaconsN: number,
  outbreaksN: number,
  rand: () => number,
): { beacons: Pt[]; outbreaks: Pt[] } {
  const cx = 0.28 + rand() * 0.2;
  const cy = 0.28 + rand() * 0.2;
  const outbreaks: Pt[] = [];
  for (let i = 0; i < outbreaksN; i++) {
    const a = rand() * Math.PI * 2;
    const r = 0.04 + rand() * 0.1;
    outbreaks.push({ x: clamp01(cx + Math.cos(a) * r), y: clamp01(cy + Math.sin(a) * r) });
  }
  const bx = 1 - cx;
  const by = 1 - cy;
  const beacons = onCircle(beaconsN, 0.18, bx, by, rand() * Math.PI * 2);
  return { beacons, outbreaks };
}

function placeSpread(
  beaconsN: number,
  outbreaksN: number,
  rand: () => number,
): { beacons: Pt[]; outbreaks: Pt[] } {
  const pts = farthestPointSample(outbreaksN + beaconsN, [], rand, 55);
  return {
    outbreaks: pts.slice(0, outbreaksN),
    beacons: pts.slice(outbreaksN),
  };
}

function placeSeededRandom(
  beaconsN: number,
  outbreaksN: number,
  rand: () => number,
): { beacons: Pt[]; outbreaks: Pt[] } {
  const outbreaks = farthestPointSample(outbreaksN, [], rand, 45);
  const beacons = farthestPointSample(beaconsN, outbreaks, rand, 45);
  return { beacons, outbreaks };
}

function buildRoads(beacons: Pt[], outbreaks: Pt[]): [Pt, Pt][] {
  const roads: [Pt, Pt][] = [];
  if (!beacons.length || !outbreaks.length) return roads;

  // Hub near outbreak centroid — approximate road network.
  let hx = 0;
  let hy = 0;
  for (const o of outbreaks) {
    hx += o.x;
    hy += o.y;
  }
  hx /= outbreaks.length;
  hy /= outbreaks.length;
  // Pull hub slightly toward map center for nicer forks.
  const hub: Pt = { x: hx * 0.55 + 0.5 * 0.45, y: hy * 0.55 + 0.5 * 0.45 };

  for (const o of outbreaks) roads.push([o, hub]);
  for (const b of beacons) roads.push([hub, b]);
  return roads;
}

export function mapSideCmForWorld(worldSizeM: number): number {
  return Math.max(1, worldSizeM) * CM_PER_METER;
}

export function computePreview(input: PreviewInput): PreviewLayout {
  const worldSize = Math.max(1, input.worldSize || 32);
  const mapSideCm = mapSideCmForWorld(worldSize);
  const beaconsN = Math.min(16, Math.max(2, Math.floor(input.maxPlayers) || 2));
  const outbreaksN = Math.min(32, Math.max(1, Math.floor(input.outbreakCount) || 1));
  const effectiveSeed =
    input.seed != null && Number.isFinite(input.seed) ? Math.floor(input.seed) : 42;
  const rand = mulberry32(effectiveSeed >>> 0);

  let placed: { beacons: Pt[]; outbreaks: Pt[] };
  switch (input.placement) {
    case "ring":
      placed = placeRing(beaconsN, outbreaksN);
      break;
    case "clustered":
      placed = placeClustered(beaconsN, outbreaksN, rand);
      break;
    case "spread":
      placed = placeSpread(beaconsN, outbreaksN, rand);
      break;
    case "seeded_random":
      placed = placeSeededRandom(beaconsN, outbreaksN, rand);
      break;
    case "symmetric":
    default:
      placed = placeSymmetric(beaconsN, outbreaksN);
      break;
  }

  const territoryR = Math.min(
    0.45,
    Math.max(0.04, (input.beaconRadius || 1000) / mapSideCm),
  );

  return {
    worldSize,
    mapSideCm,
    beacons: placed.beacons,
    outbreaks: placed.outbreaks,
    roads: buildRoads(placed.beacons, placed.outbreaks),
    territoryR,
    effectiveSeed,
  };
}

const COLORS = {
  bg0: "#182018",
  bg1: "#101410",
  grid: "#1c241e",
  road: "#6b7a68",
  roadHi: "#8a9a88",
  outbreak: "#d45d4c",
  beacon: "#4caf7a",
  territory: "rgba(76, 175, 122, 0.16)",
  territoryStroke: "rgba(76, 175, 122, 0.4)",
  frame: "rgba(154, 175, 156, 0.25)",
};

export function drawMinimap(canvas: HTMLCanvasElement, layout: PreviewLayout): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const css = canvas.clientWidth || 280;
  const size = Math.max(120, css);
  if (canvas.width !== Math.floor(size * dpr) || canvas.height !== Math.floor(size * dpr)) {
    canvas.width = Math.floor(size * dpr);
    canvas.height = Math.floor(size * dpr);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = size;
  const h = size;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, COLORS.bg0);
  grad.addColorStop(1, COLORS.bg1);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Grid density hints at world size (more cells → finer grid).
  const cells = Math.min(32, Math.max(4, Math.round(Math.log2(layout.worldSize) * 2)));
  const step = w / cells;
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= cells; i++) {
    const p = i * step + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(w, p);
    ctx.stroke();
  }

  const toX = (p: Pt) => p.x * w;
  const toY = (p: Pt) => p.y * h;

  // Territory disks
  for (const b of layout.beacons) {
    const r = layout.territoryR * w;
    ctx.beginPath();
    ctx.fillStyle = COLORS.territory;
    ctx.arc(toX(b), toY(b), r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.territoryStroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Roads
  ctx.lineCap = "round";
  ctx.strokeStyle = COLORS.road;
  ctx.lineWidth = 3.5;
  for (const [a, b] of layout.roads) {
    ctx.beginPath();
    ctx.moveTo(toX(a), toY(a));
    ctx.lineTo(toX(b), toY(b));
    ctx.stroke();
  }
  ctx.strokeStyle = COLORS.roadHi;
  ctx.lineWidth = 1.25;
  for (const [a, b] of layout.roads) {
    ctx.beginPath();
    ctx.moveTo(toX(a), toY(a));
    ctx.lineTo(toX(b), toY(b));
    ctx.stroke();
  }

  // Outbreaks
  for (const o of layout.outbreaks) {
    ctx.beginPath();
    ctx.fillStyle = COLORS.outbreak;
    ctx.arc(toX(o), toY(o), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.strokeStyle = "rgba(212, 93, 76, 0.45)";
    ctx.lineWidth = 2;
    ctx.arc(toX(o), toY(o), 11, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Beacons
  for (const b of layout.beacons) {
    ctx.beginPath();
    ctx.fillStyle = COLORS.beacon;
    ctx.arc(toX(b), toY(b), 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.strokeStyle = COLORS.frame;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
}
