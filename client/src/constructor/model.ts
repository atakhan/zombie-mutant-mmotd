export type ModelKind = "worker" | "zombie" | "building" | "tower";
export type PrimShape = "box" | "sphere" | "cylinder" | "capsule";
export type PreviewView = "side" | "top";

export const MODEL_KINDS: ModelKind[] = ["worker", "zombie", "building", "tower"];
export const PRIM_SHAPES: PrimShape[] = ["box", "sphere", "cylinder", "capsule"];

export interface Bone {
  id: string;
  name: string;
  parentId: string | null;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface Primitive {
  id: string;
  name: string;
  boneId: string;
  shape: PrimShape;
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: string;
}

export interface BoneKey {
  t: number;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface Track {
  boneId: string;
  keys: BoneKey[];
}

export interface Clip {
  id: string;
  name: string;
  durationMs: number;
  loop: boolean;
  tracks: Track[];
}

export interface ModelRig {
  kind: ModelKind;
  name: string;
  bones: Bone[];
  primitives: Primitive[];
  clips: Clip[];
}

export interface ModelTemplateDto {
  id: string;
  name: string;
  kind: ModelKind | string;
  rig: ModelRig;
  updatedAt?: number;
}

export interface BonePose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export function newId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function cloneRig(rig: ModelRig): ModelRig {
  return structuredClone(rig);
}

export function parseRig(raw: unknown): ModelRig | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<ModelRig>;
  const kind = MODEL_KINDS.includes(o.kind as ModelKind) ? (o.kind as ModelKind) : "worker";
  const bones = Array.isArray(o.bones) ? (o.bones as Bone[]) : [];
  if (!bones.length) return null;
  return {
    kind,
    name: typeof o.name === "string" ? o.name : "",
    bones,
    primitives: Array.isArray(o.primitives) ? (o.primitives as Primitive[]) : [],
    clips: Array.isArray(o.clips) ? (o.clips as Clip[]) : [],
  };
}

export function idleClipOf(rig: ModelRig): Clip | null {
  const named = rig.clips.find((c) => c.name.toLowerCase() === "idle");
  if (named) return named;
  return rig.clips.find((c) => c.loop) ?? rig.clips[0] ?? null;
}

export function kindLabelKey(kind: ModelKind): string {
  const keys: Record<ModelKind, string> = {
    worker: "ctor.kindWorker",
    zombie: "ctor.kindZombie",
    building: "ctor.kindBuilding",
    tower: "ctor.kindTower",
  };
  return keys[kind];
}
