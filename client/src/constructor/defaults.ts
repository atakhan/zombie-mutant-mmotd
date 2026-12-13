import type { Clip, ModelKind, ModelRig } from "./model";
import { newId } from "./model";

function idleClip(rootId: string): Clip {
  return {
    id: newId("clip"),
    name: "idle",
    durationMs: 1000,
    loop: true,
    tracks: [
      {
        boneId: rootId,
        keys: [
          { t: 0, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
          { t: 1, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
        ],
      },
    ],
  };
}

export function defaultRig(kind: ModelKind, name = ""): ModelRig {
  const root = newId("bone");
  if (kind === "building") {
    const body = newId("bone");
    const roof = newId("bone");
    return {
      kind,
      name: name || "Building",
      bones: [
        { id: root, name: "root", parentId: null, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
        { id: body, name: "body", parentId: root, x: 0, y: 0, z: 80, rx: 0, ry: 0, rz: 0 },
        { id: roof, name: "roof", parentId: body, x: 0, y: 0, z: 80, rx: 0, ry: 0, rz: 0 },
      ],
      primitives: [
        {
          id: newId("prim"),
          name: "base",
          boneId: root,
          shape: "box",
          x: 0,
          y: 0,
          z: 40,
          sx: 120,
          sy: 120,
          sz: 80,
          color: "#6b7a68",
        },
        {
          id: newId("prim"),
          name: "wall",
          boneId: body,
          shape: "box",
          x: 0,
          y: 0,
          z: 0,
          sx: 100,
          sy: 100,
          sz: 80,
          color: "#8a9a6e",
        },
        {
          id: newId("prim"),
          name: "roof",
          boneId: roof,
          shape: "box",
          x: 0,
          y: 0,
          z: 15,
          sx: 110,
          sy: 110,
          sz: 30,
          color: "#c4a35a",
        },
      ],
      clips: [idleClip(root)],
    };
  }
  if (kind === "tower") {
    const head = newId("bone");
    return {
      kind,
      name: name || "Tower",
      bones: [
        { id: root, name: "base", parentId: null, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
        { id: head, name: "head", parentId: root, x: 0, y: 0, z: 140, rx: 0, ry: 0, rz: 0 },
      ],
      primitives: [
        {
          id: newId("prim"),
          name: "shaft",
          boneId: root,
          shape: "cylinder",
          x: 0,
          y: 0,
          z: 70,
          sx: 36,
          sy: 36,
          sz: 140,
          color: "#5b8fd9",
        },
        {
          id: newId("prim"),
          name: "cap",
          boneId: head,
          shape: "box",
          x: 20,
          y: 0,
          z: 0,
          sx: 70,
          sy: 28,
          sz: 24,
          color: "#c4a35a",
        },
      ],
      clips: [idleClip(root)],
    };
  }
  const hip = newId("bone");
  const chest = newId("bone");
  const head = newId("bone");
  const lArm = newId("bone");
  const rArm = newId("bone");
  const lLeg = newId("bone");
  const rLeg = newId("bone");
  const zombie = kind === "zombie";
  const skin = zombie ? "#e07060" : "#4caf7a";
  return {
    kind,
    name: name || (zombie ? "Zombie" : "Worker"),
    bones: [
      { id: root, name: "root", parentId: null, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 },
      { id: hip, name: "hip", parentId: root, x: 0, y: 0, z: 90, rx: 0, ry: 0, rz: 0 },
      { id: chest, name: "chest", parentId: hip, x: 0, y: 0, z: 35, rx: 0, ry: 0, rz: 0 },
      { id: head, name: "head", parentId: chest, x: 0, y: 0, z: 40, rx: 0, ry: 0, rz: 0 },
      { id: lArm, name: "arm_l", parentId: chest, x: -22, y: 0, z: 20, rx: 0, ry: 0, rz: 0 },
      { id: rArm, name: "arm_r", parentId: chest, x: 22, y: 0, z: 20, rx: 0, ry: 0, rz: 0 },
      { id: lLeg, name: "leg_l", parentId: hip, x: -12, y: 0, z: -45, rx: 0, ry: 0, rz: 0 },
      { id: rLeg, name: "leg_r", parentId: hip, x: 12, y: 0, z: -45, rx: 0, ry: 0, rz: 0 },
    ],
    primitives: [
      { id: newId("prim"), name: "torso", boneId: chest, shape: "box", x: 0, y: 0, z: 0, sx: 28, sy: 16, sz: 40, color: skin },
      { id: newId("prim"), name: "head", boneId: head, shape: "sphere", x: 0, y: 0, z: 12, sx: 22, sy: 22, sz: 22, color: skin },
      { id: newId("prim"), name: "arm_l", boneId: lArm, shape: "capsule", x: 0, y: 0, z: -18, sx: 8, sy: 8, sz: 40, color: skin },
      { id: newId("prim"), name: "arm_r", boneId: rArm, shape: "capsule", x: 0, y: 0, z: -18, sx: 8, sy: 8, sz: 40, color: skin },
      { id: newId("prim"), name: "leg_l", boneId: lLeg, shape: "capsule", x: 0, y: 0, z: 0, sx: 10, sy: 10, sz: 50, color: skin },
      { id: newId("prim"), name: "leg_r", boneId: rLeg, shape: "capsule", x: 0, y: 0, z: 0, sx: 10, sy: 10, sz: 50, color: skin },
    ],
    clips: [idleClip(root)],
  };
}
