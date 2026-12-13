import type { Bone, BoneKey, BonePose, Clip, ModelRig } from "./model";

function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

function sampleKeys(keys: BoneKey[], t: number, rest: Bone): BonePose {
  if (!keys.length) {
    return { x: rest.x, y: rest.y, z: rest.z, rx: rest.rx, ry: rest.ry, rz: rest.rz };
  }
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  if (t <= sorted[0]!.t) {
    const k = sorted[0]!;
    return { x: k.x, y: k.y, z: k.z, rx: k.rx, ry: k.ry, rz: k.rz };
  }
  const last = sorted[sorted.length - 1]!;
  if (t >= last.t) {
    return { x: last.x, y: last.y, z: last.z, rx: last.rx, ry: last.ry, rz: last.rz };
  }
  let i = 0;
  while (i < sorted.length - 1 && sorted[i + 1]!.t < t) i += 1;
  const a = sorted[i]!;
  const b = sorted[i + 1]!;
  const span = b.t - a.t || 1;
  const u = (t - a.t) / span;
  return {
    x: lerp(a.x, b.x, u),
    y: lerp(a.y, b.y, u),
    z: lerp(a.z, b.z, u),
    rx: lerp(a.rx, b.rx, u),
    ry: lerp(a.ry, b.ry, u),
    rz: lerp(a.rz, b.rz, u),
  };
}

function rotZ(x: number, y: number, deg: number): { x: number; y: number } {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
}

function rotX(y: number, z: number, deg: number): { y: number; z: number } {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { y: y * c - z * s, z: y * s + z * c };
}

export interface WorldXform {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

/** Forward kinematics. Local rest pose + clip sample, parent chain. */
export function evaluateWorld(
  rig: ModelRig,
  clip: Clip | null,
  t01: number,
): Map<string, WorldXform> {
  const byId = new Map(rig.bones.map((b) => [b.id, b]));
  const tracks = new Map((clip?.tracks ?? []).map((tr) => [tr.boneId, tr.keys]));
  const out = new Map<string, WorldXform>();

  const visit = (bone: Bone): WorldXform => {
    const cached = out.get(bone.id);
    if (cached) return cached;
    const sample = sampleKeys(tracks.get(bone.id) ?? [], t01, bone);
    const local: WorldXform = {
      x: bone.x + sample.x,
      y: bone.y + sample.y,
      z: bone.z + sample.z,
      rx: bone.rx + sample.rx,
      ry: bone.ry + sample.ry,
      rz: bone.rz + sample.rz,
    };
    if (!bone.parentId || !byId.has(bone.parentId)) {
      out.set(bone.id, local);
      return local;
    }
    const p = visit(byId.get(bone.parentId)!);
    const xy = rotZ(local.x, local.y, p.rz);
    const yz = rotX(xy.y, local.z, p.rx);
    const world: WorldXform = {
      x: p.x + xy.x,
      y: p.y + yz.y,
      z: p.z + yz.z,
      rx: p.rx + local.rx,
      ry: p.ry + local.ry,
      rz: p.rz + local.rz,
    };
    out.set(bone.id, world);
    return world;
  };

  for (const b of rig.bones) visit(b);
  return out;
}
