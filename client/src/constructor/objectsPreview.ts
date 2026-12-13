import type { ModelTemplateDto } from "../types";
import { defaultRig } from "./defaults";
import type { ModelKind, ModelRig } from "./model";
import { MODEL_KINDS, idleClipOf } from "./model";
import { drawModelPreview } from "./preview";

function asKind(v: string | undefined): ModelKind {
  return MODEL_KINDS.includes(v as ModelKind) ? (v as ModelKind) : "worker";
}

export function coerceRigFromTemplate(tpl: ModelTemplateDto): ModelRig {
  const raw = tpl.rig;
  if (!raw || typeof raw !== "object") return defaultRig(asKind(tpl.kind), tpl.name);
  const o = raw as Partial<ModelRig>;
  const kind = asKind(typeof o.kind === "string" ? o.kind : tpl.kind);
  const bones = Array.isArray(o.bones) ? o.bones : [];
  if (!bones.length) return defaultRig(kind, tpl.name);
  return {
    kind,
    name: tpl.name,
    bones: bones as ModelRig["bones"],
    primitives: Array.isArray(o.primitives) ? (o.primitives as ModelRig["primitives"]) : [],
    clips: Array.isArray(o.clips) ? (o.clips as ModelRig["clips"]) : [],
  };
}

export function drawIdleThumb(canvas: HTMLCanvasElement, rig: ModelRig): void {
  const clip = idleClipOf(rig);
  drawModelPreview(canvas, rig, {
    view: "side",
    showBones: false,
    clip,
    t01: 0,
    selectedBoneId: null,
    selectedPrimId: null,
    showGrid: false,
  });
}
