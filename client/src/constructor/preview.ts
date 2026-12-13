import { evaluateWorld } from "./eval";
import { idleClipOf, type Clip, type ModelRig, type PreviewView, type Primitive } from "./model";

const COLORS = {
  ground: "#1a1f18",
  grid: "#2a3328",
  bone: "#c4a35a",
  boneSel: "#ffe08a",
  outline: "#0b0d0a",
};

function project(view: PreviewView, x: number, y: number, z: number): { u: number; v: number } {
  if (view === "top") return { u: x, v: -y };
  return { u: x, v: -z };
}

function primRadius(p: Primitive): number {
  return Math.max(p.sx, p.sy, p.sz) / 2;
}

export function drawModelPreview(
  canvas: HTMLCanvasElement,
  rig: ModelRig,
  opts: {
    view: PreviewView;
    clip: Clip | null;
    t01: number;
    selectedBoneId: string | null;
    selectedPrimId: string | null;
    showBones: boolean;
    showGrid?: boolean;
  },
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, w, h);

  const world = evaluateWorld(rig, opts.clip, opts.t01);
  let minU = -40;
  let maxU = 40;
  let minV = -20;
  let maxV = 180;
  for (const xf of world.values()) {
    const p = project(opts.view, xf.x, xf.y, xf.z);
    minU = Math.min(minU, p.u - 40);
    maxU = Math.max(maxU, p.u + 40);
    minV = Math.min(minV, p.v - 40);
    maxV = Math.max(maxV, p.v + 40);
  }
  for (const prim of rig.primitives) {
    const xf = world.get(prim.boneId);
    if (!xf) continue;
    const p = project(opts.view, xf.x + prim.x, xf.y + prim.y, xf.z + prim.z);
    const r = primRadius(prim);
    minU = Math.min(minU, p.u - r);
    maxU = Math.max(maxU, p.u + r);
    minV = Math.min(minV, p.v - r);
    maxV = Math.max(maxV, p.v + r);
  }
  const spanU = Math.max(80, maxU - minU);
  const spanV = Math.max(80, maxV - minV);
  const scale = Math.min((w - 32) / spanU, (h - 32) / spanV);
  const ox = w / 2 - ((minU + maxU) / 2) * scale;
  const oy = h / 2 - ((minV + maxV) / 2) * scale;
  const toScreen = (x: number, y: number, z: number) => {
    const p = project(opts.view, x, y, z);
    return { x: ox + p.u * scale, y: oy + p.v * scale };
  };

  if (opts.showGrid !== false) {
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 24) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += 24) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }
  }

  const prims = [...rig.primitives].sort((a, b) => {
    const xa = world.get(a.boneId);
    const xb = world.get(b.boneId);
    const da = xa ? (opts.view === "top" ? xa.z : xa.y) : 0;
    const db = xb ? (opts.view === "top" ? xb.z : xb.y) : 0;
    return da - db;
  });

  for (const prim of prims) {
    const xf = world.get(prim.boneId);
    if (!xf) continue;
    const c = toScreen(xf.x + prim.x, xf.y + prim.y, xf.z + prim.z);
    const wu = prim.sx * scale;
    const hv = (opts.view === "top" ? prim.sy : prim.sz) * scale;
    ctx.fillStyle = prim.color || "#888";
    ctx.strokeStyle = prim.id === opts.selectedPrimId ? "#fff" : COLORS.outline;
    ctx.lineWidth = prim.id === opts.selectedPrimId ? 2 : 1;
    ctx.beginPath();
    if (prim.shape === "sphere") {
      ctx.ellipse(c.x, c.y, Math.max(2, wu / 2), Math.max(2, hv / 2), 0, 0, Math.PI * 2);
    } else if (prim.shape === "cylinder" || prim.shape === "capsule") {
      const r = Math.max(2, wu / 2);
      const hh = Math.max(4, hv);
      ctx.roundRect(c.x - r, c.y - hh / 2, r * 2, hh, r);
    } else {
      ctx.rect(c.x - wu / 2, c.y - hv / 2, wu, hv);
    }
    ctx.fill();
    ctx.stroke();
  }

  if (opts.showBones) {
    for (const bone of rig.bones) {
      const xf = world.get(bone.id);
      if (!xf) continue;
      if (bone.parentId) {
        const p = world.get(bone.parentId);
        if (p) {
          const a = toScreen(p.x, p.y, p.z);
          const b = toScreen(xf.x, xf.y, xf.z);
          ctx.strokeStyle = bone.id === opts.selectedBoneId ? COLORS.boneSel : COLORS.bone;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
      const s = toScreen(xf.x, xf.y, xf.z);
      ctx.fillStyle = bone.id === opts.selectedBoneId ? COLORS.boneSel : COLORS.bone;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Draw a rig in world XY (cm). Current ctx transform is the camera. */
export function drawModelInWorld(
  ctx: CanvasRenderingContext2D,
  rig: ModelRig,
  originX: number,
  originY: number,
  t01: number,
): void {
  const world = evaluateWorld(rig, idleClipOf(rig), t01);
  const prims = [...rig.primitives].sort((a, b) => {
    const za = world.get(a.boneId)?.z ?? 0;
    const zb = world.get(b.boneId)?.z ?? 0;
    return za - zb;
  });
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineWidth = 1;
  for (const prim of prims) {
    const xf = world.get(prim.boneId);
    if (!xf) continue;
    const cx = originX + xf.x + prim.x;
    const cy = originY + xf.y + prim.y;
    const wu = Math.max(2, prim.sx);
    const hv = Math.max(2, prim.sy);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((xf.rz * Math.PI) / 180);
    ctx.fillStyle = prim.color || "#888";
    ctx.strokeStyle = COLORS.outline;
    ctx.beginPath();
    if (prim.shape === "sphere") {
      ctx.ellipse(0, 0, wu / 2, hv / 2, 0, 0, Math.PI * 2);
    } else if (prim.shape === "cylinder" || prim.shape === "capsule") {
      const r = Math.max(1, wu / 2);
      ctx.roundRect(-r, -hv / 2, r * 2, hv, r);
    } else {
      ctx.rect(-wu / 2, -hv / 2, wu, hv);
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
