import { applyDomI18n, onLocaleChange, t } from "../i18n";
import type { GameSocket } from "../net";
import type { GameObjectDto, ModelTemplateDto } from "../types";
import { defaultRig } from "./defaults";
import type { Bone, Clip, ModelKind, ModelRig, PreviewView, Primitive } from "./model";
import { MODEL_KINDS, PRIM_SHAPES, idleClipOf, kindLabelKey, newId } from "./model";
import { createObjectsUi } from "./objectsUi";
import { drawModelPreview } from "./preview";

type CtorMode = "lobby" | "edit";
type SortKey = "name" | "kind" | "updated";
type TopTab = "models" | "objects";

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function asKind(v: string | undefined): ModelKind {
  return MODEL_KINDS.includes(v as ModelKind) ? (v as ModelKind) : "worker";
}

function coerceRig(raw: unknown, fallbackKind: ModelKind): ModelRig {
  if (!raw || typeof raw !== "object") return defaultRig(fallbackKind);
  const o = raw as Partial<ModelRig>;
  const kind = asKind(typeof o.kind === "string" ? o.kind : fallbackKind);
  const bones = Array.isArray(o.bones) ? (o.bones as Bone[]) : [];
  if (!bones.length) return defaultRig(kind, typeof o.name === "string" ? o.name : "");
  return {
    kind,
    name: typeof o.name === "string" ? o.name : "",
    bones,
    primitives: Array.isArray(o.primitives) ? (o.primitives as Primitive[]) : [],
    clips: Array.isArray(o.clips) ? (o.clips as Clip[]) : [],
  };
}

export interface ConstructorController {
  setTemplates(list: ModelTemplateDto[]): void;
  setGameObjects(list: GameObjectDto[]): void;
  noteSaved(id: string, name: string): void;
  noteObjectSaved(id: string, name: string): void;
  mount(): void;
  tickFrame(): void;
}

export function createConstructorController(
  root: HTMLElement,
  socket: GameSocket,
  handlers: { onBack: () => void },
): ConstructorController {
  const canvas = root.querySelector<HTMLCanvasElement>("#ctor-canvas")!;
  const modelsPane = root.querySelector<HTMLElement>("#ctor-models-pane")!;
  const lobbyEl = root.querySelector<HTMLElement>("#ctor-lobby")!;
  const editorEl = root.querySelector<HTMLElement>("#ctor-editor")!;
  const lobbyGrid = root.querySelector<HTMLElement>("#ctor-lobby-grid")!;
  const sortSelect = root.querySelector<HTMLSelectElement>("#ctor-sort")!;
  const lobbyKindSelect = root.querySelector<HTMLSelectElement>("#ctor-lobby-kind")!;
  const boneListEl = root.querySelector<HTMLElement>("#ctor-bone-list")!;
  const primListEl = root.querySelector<HTMLElement>("#ctor-prim-list")!;
  const inspectorEl = root.querySelector<HTMLElement>("#ctor-inspector")!;
  const errorEl = root.querySelector<HTMLElement>("#ctor-error")!;
  const nameInput = root.querySelector<HTMLInputElement>("#ctor-name")!;
  const kindSelect = root.querySelector<HTMLSelectElement>("#ctor-kind")!;
  const tRange = root.querySelector<HTMLInputElement>("#ctor-t")!;
  const playBtn = root.querySelector<HTMLButtonElement>("#ctor-play")!;
  const objectsUi = createObjectsUi(root, socket);

  let templates: ModelTemplateDto[] = [];
  let lobbyRigs = new Map<string, ModelRig>();
  let topTab: TopTab = "models";
  let mode: CtorMode = "lobby";
  let kindFilter: "all" | ModelKind = "all";
  let sortKey: SortKey = "name";
  let editingId: string | null = null;
  let rig = defaultRig("worker");
  let view: PreviewView = "side";
  let showBones = true;
  let selectedBoneId: string | null = rig.bones[0]?.id ?? null;
  let selectedPrimId: string | null = rig.primitives[0]?.id ?? null;
  let clipId: string | null = rig.clips[0]?.id ?? null;
  let t01 = 0;
  let playing = false;
  let lastMs = 0;
  let panel: "bones" | "prims" | "anim" = "bones";

  const clip = (): Clip | null => rig.clips.find((c) => c.id === clipId) ?? rig.clips[0] ?? null;

  const setError = (msg: string | null) => {
    errorEl.classList.toggle("hidden", !msg);
    errorEl.textContent = msg ?? "";
  };

  const syncHeader = () => {
    nameInput.value = rig.name;
    kindSelect.value = rig.kind;
    tRange.value = String(Math.round(t01 * 100));
    playBtn.textContent = playing ? t("ctor.pause") : t("ctor.play");
    root.querySelectorAll<HTMLButtonElement>("[data-ctor-view]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.ctorView === view);
    });
    root.querySelectorAll<HTMLButtonElement>("[data-ctor-panel]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.ctorPanel === panel);
    });
    root.querySelector("#ctor-bones-wrap")?.classList.toggle("hidden", panel !== "bones");
    root.querySelector("#ctor-prims-wrap")?.classList.toggle("hidden", panel !== "prims");
    root.querySelector("#ctor-anim-wrap")?.classList.toggle("hidden", panel !== "anim");
  };

  const showMode = (next: CtorMode) => {
    mode = next;
    lobbyEl.classList.toggle("hidden", next !== "lobby");
    editorEl.classList.toggle("hidden", next !== "edit");
  };

  const showTab = (tab: TopTab) => {
    topTab = tab;
    root.querySelectorAll<HTMLButtonElement>("[data-ctor-tab]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.ctorTab === tab);
    });
    modelsPane.classList.toggle("hidden", tab !== "models");
    objectsUi.show(tab === "objects");
  };

  const rebuildLobbyRigs = () => {
    lobbyRigs = new Map();
    for (const tpl of templates) {
      const r = coerceRig(tpl.rig, asKind(tpl.kind));
      r.name = tpl.name;
      lobbyRigs.set(tpl.id, r);
    }
  };

  const sortedTemplates = (): ModelTemplateDto[] => {
    const list = templates.filter((x) => kindFilter === "all" || x.kind === kindFilter);
    const copy = [...list];
    copy.sort((a, b) => {
      if (sortKey === "kind") {
        const k = a.kind.localeCompare(b.kind);
        return k !== 0 ? k : a.name.localeCompare(b.name);
      }
      if (sortKey === "updated") {
        return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
      }
      return a.name.localeCompare(b.name);
    });
    return copy;
  };

  const drawEditor = () => {
    const rect = canvas.parentElement?.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect?.width ?? 640));
    const h = Math.max(280, Math.floor(rect?.height ?? 400));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    drawModelPreview(canvas, rig, {
      view,
      clip: clip(),
      t01,
      selectedBoneId,
      selectedPrimId,
      showBones,
    });
  };

  const drawLobbyThumbs = () => {
    const now = performance.now();
    lobbyGrid.querySelectorAll<HTMLCanvasElement>("canvas[data-lobby-id]").forEach((thumb) => {
      const id = thumb.dataset.lobbyId;
      if (!id) return;
      const r = lobbyRigs.get(id);
      if (!r) return;
      const idle = idleClipOf(r);
      const dur = idle?.durationMs ?? 2400;
      const hash = id.split("").reduce((s, c) => s + c.charCodeAt(0), 0);
      const tIdle = ((now / dur + hash / 97) % 1 + 1) % 1;
      const w = Math.max(160, thumb.clientWidth || 280);
      const h = Math.max(120, thumb.clientHeight || 160);
      if (thumb.width !== w || thumb.height !== h) {
        thumb.width = w;
        thumb.height = h;
      }
      drawModelPreview(thumb, r, {
        view: "side",
        clip: idle,
        t01: tIdle,
        selectedBoneId: null,
        selectedPrimId: null,
        showBones: false,
        showGrid: false,
      });
    });
  };

  const openEditor = (tpl: ModelTemplateDto | null, kind?: ModelKind) => {
    if (tpl) {
      editingId = tpl.id;
      rig = coerceRig(tpl.rig, asKind(tpl.kind));
      rig.name = tpl.name;
    } else {
      editingId = null;
      rig = defaultRig(kind ?? asKind(lobbyKindSelect.value));
    }
    selectedBoneId = rig.bones[0]?.id ?? null;
    selectedPrimId = rig.primitives[0]?.id ?? null;
    const idle = idleClipOf(rig);
    clipId = idle?.id ?? rig.clips[0]?.id ?? null;
    t01 = 0;
    playing = true;
    lastMs = performance.now();
    setError(null);
    showMode("edit");
    renderAll();
  };

  const renderLobby = () => {
    root.querySelectorAll<HTMLButtonElement>("[data-kind-filter]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.kindFilter === kindFilter);
    });
    sortSelect.value = sortKey;
    const list = sortedTemplates();
    if (!list.length) {
      lobbyGrid.innerHTML = `<p class="text-sm text-base-content/60 sm:col-span-2 xl:col-span-3">${escapeHtml(t("ctor.lobbyEmpty"))}</p>`;
      return;
    }
    lobbyGrid.innerHTML = list
      .map((tpl) => {
        const kind = asKind(tpl.kind);
        return `<article class="card card-border bg-base-200 cursor-pointer transition hover:border-primary" data-open-mtpl="${escapeHtml(tpl.id)}">
          <figure class="h-40 bg-base-300">
            <canvas class="h-full w-full" width="280" height="160" data-lobby-id="${escapeHtml(tpl.id)}"></canvas>
          </figure>
          <div class="card-body gap-1 p-4">
            <h3 class="card-title text-base">${escapeHtml(tpl.name)}</h3>
            <p class="text-xs text-base-content/60">${escapeHtml(t(kindLabelKey(kind)))}</p>
            <div class="card-actions justify-end">
              <button class="btn btn-ghost btn-xs" type="button" data-del-mtpl="${escapeHtml(tpl.id)}">${escapeHtml(t("ctor.delete"))}</button>
            </div>
          </div>
        </article>`;
      })
      .join("");
    lobbyGrid.querySelectorAll<HTMLElement>("[data-open-mtpl]").forEach((card) => {
      card.addEventListener("click", (ev) => {
        if ((ev.target as HTMLElement).closest("[data-del-mtpl]")) return;
        const id = card.dataset.openMtpl;
        const tpl = templates.find((x) => x.id === id);
        if (tpl) openEditor(tpl);
      });
    });
    lobbyGrid.querySelectorAll<HTMLButtonElement>("[data-del-mtpl]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const id = btn.dataset.delMtpl;
        const tpl = templates.find((x) => x.id === id);
        if (!id || !tpl) return;
        if (!window.confirm(t("ctor.deleteConfirm", { name: tpl.name }))) return;
        socket.send({ type: "delete_model_template", id });
      });
    });
  };

  const renderBones = () => {
    boneListEl.innerHTML = rig.bones
      .map((b) => {
        const sel = b.id === selectedBoneId ? "btn-primary" : "btn-ghost";
        return `<button class="btn btn-sm ${sel} justify-start" type="button" data-bone="${escapeHtml(b.id)}">${escapeHtml(b.name)}</button>`;
      })
      .join("");
    boneListEl.querySelectorAll<HTMLButtonElement>("[data-bone]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedBoneId = btn.dataset.bone ?? null;
        renderInspector();
        syncHeader();
        renderBones();
      });
    });
  };

  const renderPrims = () => {
    primListEl.innerHTML = rig.primitives
      .map((p) => {
        const sel = p.id === selectedPrimId ? "btn-primary" : "btn-ghost";
        return `<button class="btn btn-sm ${sel} justify-start" type="button" data-prim="${escapeHtml(p.id)}">${escapeHtml(p.name)} · ${escapeHtml(p.shape)}</button>`;
      })
      .join("");
    primListEl.querySelectorAll<HTMLButtonElement>("[data-prim]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedPrimId = btn.dataset.prim ?? null;
        renderInspector();
        renderPrims();
      });
    });
  };

  const numField = (label: string, value: number, attr: string, step = 1): string =>
    `<label class="form-control">
      <span class="label-text text-xs">${escapeHtml(label)}</span>
      <input class="input input-bordered input-sm" type="number" step="${step}" data-f="${escapeHtml(attr)}" value="${value}" />
    </label>`;

  const renderInspector = () => {
    if (panel === "bones") {
      const bone = rig.bones.find((b) => b.id === selectedBoneId);
      if (!bone) {
        inspectorEl.innerHTML = `<p class="text-sm text-base-content/60">${escapeHtml(t("ctor.pickBone"))}</p>`;
        return;
      }
      const parents = rig.bones
        .filter((b) => b.id !== bone.id)
        .map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === (bone.parentId ?? "") ? "selected" : ""}>${escapeHtml(b.name)}</option>`)
        .join("");
      inspectorEl.innerHTML = `
        <label class="form-control">
          <span class="label-text text-xs">${escapeHtml(t("ctor.name"))}</span>
          <input class="input input-bordered input-sm" data-f="name" value="${escapeHtml(bone.name)}" />
        </label>
        <label class="form-control">
          <span class="label-text text-xs">${escapeHtml(t("ctor.parent"))}</span>
          <select class="select select-bordered select-sm" data-f="parentId">
            <option value="">${escapeHtml(t("ctor.root"))}</option>
            ${parents}
          </select>
        </label>
        <div class="grid grid-cols-3 gap-2">
          ${numField("X cm", bone.x, "x")}
          ${numField("Y cm", bone.y, "y")}
          ${numField("Z cm", bone.z, "z")}
          ${numField("RX°", bone.rx, "rx")}
          ${numField("RY°", bone.ry, "ry")}
          ${numField("RZ°", bone.rz, "rz")}
        </div>
        <button class="btn btn-sm btn-ghost" type="button" id="ctor-del-bone">${escapeHtml(t("ctor.removeBone"))}</button>`;
      inspectorEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-f]").forEach((el) => {
        el.addEventListener("change", () => {
          const f = el.dataset.f!;
          if (f === "name") bone.name = el.value.slice(0, 48);
          else if (f === "parentId") bone.parentId = el.value || null;
          else (bone as unknown as Record<string, number>)[f] = Number(el.value) || 0;
          renderBones();
        });
      });
      inspectorEl.querySelector("#ctor-del-bone")?.addEventListener("click", () => {
        if (rig.bones.length <= 1) return;
        const id = bone.id;
        rig.bones = rig.bones.filter((b) => b.id !== id);
        for (const b of rig.bones) {
          if (b.parentId === id) b.parentId = bone.parentId;
        }
        rig.primitives = rig.primitives.filter((p) => p.boneId !== id);
        for (const c of rig.clips) c.tracks = c.tracks.filter((tr) => tr.boneId !== id);
        selectedBoneId = rig.bones[0]?.id ?? null;
        renderAll();
      });
      return;
    }
    if (panel === "prims") {
      const prim = rig.primitives.find((p) => p.id === selectedPrimId);
      if (!prim) {
        inspectorEl.innerHTML = `<p class="text-sm text-base-content/60">${escapeHtml(t("ctor.pickPrim"))}</p>`;
        return;
      }
      const bones = rig.bones
        .map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === prim.boneId ? "selected" : ""}>${escapeHtml(b.name)}</option>`)
        .join("");
      const shapes = PRIM_SHAPES.map(
        (s) => `<option value="${s}" ${s === prim.shape ? "selected" : ""}>${s}</option>`,
      ).join("");
      inspectorEl.innerHTML = `
        <label class="form-control">
          <span class="label-text text-xs">${escapeHtml(t("ctor.name"))}</span>
          <input class="input input-bordered input-sm" data-f="name" value="${escapeHtml(prim.name)}" />
        </label>
        <label class="form-control">
          <span class="label-text text-xs">${escapeHtml(t("ctor.bone"))}</span>
          <select class="select select-bordered select-sm" data-f="boneId">${bones}</select>
        </label>
        <label class="form-control">
          <span class="label-text text-xs">${escapeHtml(t("ctor.shape"))}</span>
          <select class="select select-bordered select-sm" data-f="shape">${shapes}</select>
        </label>
        <label class="form-control">
          <span class="label-text text-xs">${escapeHtml(t("ctor.color"))}</span>
          <input class="input input-bordered input-sm" type="color" data-f="color" value="${escapeHtml(prim.color)}" />
        </label>
        <div class="grid grid-cols-3 gap-2">
          ${numField("X cm", prim.x, "x")}
          ${numField("Y cm", prim.y, "y")}
          ${numField("Z cm", prim.z, "z")}
          ${numField("SX cm", prim.sx, "sx")}
          ${numField("SY cm", prim.sy, "sy")}
          ${numField("SZ cm", prim.sz, "sz")}
        </div>
        <button class="btn btn-sm btn-ghost" type="button" id="ctor-del-prim">${escapeHtml(t("ctor.removePrim"))}</button>`;
      inspectorEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-f]").forEach((el) => {
        el.addEventListener("change", () => {
          const f = el.dataset.f!;
          if (f === "name") prim.name = el.value.slice(0, 48);
          else if (f === "boneId") prim.boneId = el.value;
          else if (f === "shape" && PRIM_SHAPES.includes(el.value as Primitive["shape"])) {
            prim.shape = el.value as Primitive["shape"];
          } else if (f === "color") prim.color = el.value;
          else if (f !== "shape") (prim as unknown as Record<string, number>)[f] = Number(el.value) || 0;
          renderPrims();
        });
      });
      inspectorEl.querySelector("#ctor-del-prim")?.addEventListener("click", () => {
        rig.primitives = rig.primitives.filter((p) => p.id !== prim.id);
        selectedPrimId = rig.primitives[0]?.id ?? null;
        renderAll();
      });
      return;
    }
    const c = clip();
    if (!c) {
      inspectorEl.innerHTML = `<p class="text-sm text-base-content/60">${escapeHtml(t("ctor.noClip"))}</p>`;
      return;
    }
    const clipsOpts = rig.clips
      .map((x) => `<option value="${escapeHtml(x.id)}" ${x.id === c.id ? "selected" : ""}>${escapeHtml(x.name)}</option>`)
      .join("");
    const bone = rig.bones.find((b) => b.id === selectedBoneId) ?? rig.bones[0];
    let track = c.tracks.find((tr) => tr.boneId === bone?.id);
    if (!track && bone) {
      track = { boneId: bone.id, keys: [] };
      c.tracks.push(track);
    }
    const keysHtml = (track?.keys ?? [])
      .map(
        (k, i) =>
          `<button class="btn btn-xs" type="button" data-key="${i}">t=${k.t.toFixed(2)}</button>`,
      )
      .join(" ");
    inspectorEl.innerHTML = `
      <label class="form-control">
        <span class="label-text text-xs">${escapeHtml(t("ctor.clip"))}</span>
        <select class="select select-bordered select-sm" id="ctor-clip-sel">${clipsOpts}</select>
      </label>
      <label class="form-control">
        <span class="label-text text-xs">${escapeHtml(t("ctor.clipName"))}</span>
        <input class="input input-bordered input-sm" id="ctor-clip-name" value="${escapeHtml(c.name)}" />
      </label>
      ${numField(t("ctor.durationMs"), c.durationMs, "durationMs", 50)}
      <label class="label cursor-pointer justify-start gap-2">
        <input class="checkbox checkbox-sm" type="checkbox" id="ctor-clip-loop" ${c.loop ? "checked" : ""} />
        <span class="label-text">${escapeHtml(t("ctor.loop"))}</span>
      </label>
      <p class="text-xs text-base-content/60">${escapeHtml(t("ctor.keysFor", { bone: bone?.name ?? "—" }))}</p>
      <div class="flex flex-wrap gap-1">${keysHtml || `<span class="text-xs opacity-60">${escapeHtml(t("ctor.noKeys"))}</span>`}</div>
      <div class="flex flex-wrap gap-2">
        <button class="btn btn-sm" type="button" id="ctor-add-key">${escapeHtml(t("ctor.addKey"))}</button>
        <button class="btn btn-sm" type="button" id="ctor-add-clip">${escapeHtml(t("ctor.addClip"))}</button>
      </div>
      ${
        track?.keys.length
          ? `<div class="grid grid-cols-3 gap-2" id="ctor-key-edit"></div>`
          : ""
      }`;
    inspectorEl.querySelector("#ctor-clip-sel")?.addEventListener("change", (e) => {
      clipId = (e.target as HTMLSelectElement).value;
      renderInspector();
    });
    inspectorEl.querySelector("#ctor-clip-name")?.addEventListener("change", (e) => {
      c.name = (e.target as HTMLInputElement).value.slice(0, 48);
    });
    inspectorEl.querySelector("[data-f=durationMs]")?.addEventListener("change", (e) => {
      c.durationMs = Math.max(100, Number((e.target as HTMLInputElement).value) || 800);
    });
    inspectorEl.querySelector("#ctor-clip-loop")?.addEventListener("change", (e) => {
      c.loop = (e.target as HTMLInputElement).checked;
    });
    inspectorEl.querySelector("#ctor-add-clip")?.addEventListener("click", () => {
      const n: Clip = {
        id: newId("clip"),
        name: "clip",
        durationMs: 800,
        loop: true,
        tracks: [],
      };
      rig.clips.push(n);
      clipId = n.id;
      renderInspector();
    });
    inspectorEl.querySelector("#ctor-add-key")?.addEventListener("click", () => {
      if (!track || !bone) return;
      const existing = track.keys.find((k) => Math.abs(k.t - t01) < 0.02);
      if (existing) {
        t01 = existing.t;
      } else {
        track.keys.push({ t: t01, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
        track.keys.sort((a, b) => a.t - b.t);
      }
      renderInspector();
    });
    const keyEdit = inspectorEl.querySelector("#ctor-key-edit");
    const nearest = track?.keys.reduce(
      (best, k) => (Math.abs(k.t - t01) < Math.abs(best.t - t01) ? k : best),
      track.keys[0],
    );
    if (keyEdit && nearest) {
      keyEdit.innerHTML =
        numField("ΔX", nearest.x, "kx") +
        numField("ΔY", nearest.y, "ky") +
        numField("ΔZ", nearest.z, "kz") +
        numField("ΔRX", nearest.rx, "krx") +
        numField("ΔRY", nearest.ry, "kry") +
        numField("ΔRZ", nearest.rz, "krz");
      keyEdit.querySelectorAll<HTMLInputElement>("[data-f]").forEach((el) => {
        el.addEventListener("change", () => {
          const map: Record<string, keyof typeof nearest> = {
            kx: "x",
            ky: "y",
            kz: "z",
            krx: "rx",
            kry: "ry",
            krz: "rz",
          };
          const k = map[el.dataset.f ?? ""];
          if (k && k !== "t") nearest[k] = Number(el.value) || 0;
        });
      });
    }
    inspectorEl.querySelectorAll<HTMLButtonElement>("[data-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.key);
        const k = track?.keys[i];
        if (!k) return;
        t01 = k.t;
        tRange.value = String(Math.round(t01 * 100));
        renderInspector();
      });
    });
  };

  const renderAll = () => {
    applyDomI18n(root);
    if (mode === "lobby") {
      renderLobby();
      return;
    }
    syncHeader();
    renderBones();
    renderPrims();
    renderInspector();
  };

  const newModel = (kind: ModelKind) => {
    openEditor(null, kind);
  };

  kindSelect.addEventListener("change", () => {
    const next = asKind(kindSelect.value);
    if (next === rig.kind) return;
    if (!window.confirm(t("ctor.resetKindConfirm"))) {
      kindSelect.value = rig.kind;
      return;
    }
    newModel(next);
  });
  nameInput.addEventListener("change", () => {
    rig.name = nameInput.value.slice(0, 64);
  });
  tRange.addEventListener("input", () => {
    t01 = Number(tRange.value) / 100;
    playing = false;
    playBtn.textContent = t("ctor.play");
  });
  playBtn.addEventListener("click", () => {
    playing = !playing;
    lastMs = performance.now();
    playBtn.textContent = playing ? t("ctor.pause") : t("ctor.play");
  });
  root.querySelectorAll<HTMLButtonElement>("[data-ctor-view]").forEach((b) => {
    b.addEventListener("click", () => {
      view = b.dataset.ctorView === "top" ? "top" : "side";
      syncHeader();
    });
  });
  root.querySelectorAll<HTMLButtonElement>("[data-ctor-panel]").forEach((b) => {
    b.addEventListener("click", () => {
      const p = b.dataset.ctorPanel;
      if (p === "bones" || p === "prims" || p === "anim") panel = p;
      renderAll();
    });
  });
  root.querySelector("#ctor-show-bones")?.addEventListener("change", (e) => {
    showBones = (e.target as HTMLInputElement).checked;
  });
  root.querySelector("#ctor-top-back")?.addEventListener("click", handlers.onBack);
  root.querySelectorAll<HTMLButtonElement>("[data-ctor-tab]").forEach((b) => {
    b.addEventListener("click", () => {
      const tab = (b.dataset.ctorTab as TopTab) || "models";
      showTab(tab);
      if (tab === "models" && mode === "lobby") renderLobby();
    });
  });
  root.querySelector("#ctor-editor-back")?.addEventListener("click", () => {
    playing = false;
    showMode("lobby");
    renderLobby();
  });
  root.querySelector("#ctor-lobby-new")?.addEventListener("click", () => {
    newModel(asKind(lobbyKindSelect.value));
  });
  sortSelect.addEventListener("change", () => {
    const v = sortSelect.value;
    sortKey = v === "kind" || v === "updated" ? v : "name";
    renderLobby();
  });
  root.querySelectorAll<HTMLButtonElement>("[data-kind-filter]").forEach((b) => {
    b.addEventListener("click", () => {
      const v = b.dataset.kindFilter;
      kindFilter = v && MODEL_KINDS.includes(v as ModelKind) ? (v as ModelKind) : "all";
      if (kindFilter !== "all") lobbyKindSelect.value = kindFilter;
      renderLobby();
    });
  });
  root.querySelector("#ctor-add-bone")?.addEventListener("click", () => {
    const id = newId("bone");
    const parent = selectedBoneId ?? rig.bones[0]?.id ?? null;
    rig.bones.push({
      id,
      name: "bone",
      parentId: parent,
      x: 0,
      y: 0,
      z: 20,
      rx: 0,
      ry: 0,
      rz: 0,
    });
    selectedBoneId = id;
    renderAll();
  });
  root.querySelector("#ctor-add-prim")?.addEventListener("click", () => {
    const id = newId("prim");
    const boneId = selectedBoneId ?? rig.bones[0]?.id ?? "";
    if (!boneId) return;
    rig.primitives.push({
      id,
      name: "part",
      boneId,
      shape: "box",
      x: 0,
      y: 0,
      z: 0,
      sx: 20,
      sy: 20,
      sz: 20,
      color: "#8a9a6e",
    });
    selectedPrimId = id;
    panel = "prims";
    renderAll();
  });
  root.querySelector("#ctor-save")?.addEventListener("click", () => {
    const name = nameInput.value.trim() || rig.name.trim();
    if (!name) {
      setError(t("ctor.nameRequired"));
      return;
    }
    rig.name = name;
    setError(null);
    socket.send({
      type: "save_model_template",
      name,
      rig,
      id: editingId ?? undefined,
    });
  });

  onLocaleChange(() => {
    renderAll();
    objectsUi.render();
  });

  return {
    setTemplates(list) {
      templates = list;
      rebuildLobbyRigs();
      objectsUi.setModels(list);
      if (topTab === "models" && mode === "lobby") renderLobby();
    },
    setGameObjects(list) {
      objectsUi.setObjects(list);
    },
    noteSaved(id, name) {
      editingId = id;
      rig.name = name;
      nameInput.value = name;
    },
    noteObjectSaved(id, name) {
      objectsUi.noteSaved(id, name);
    },
    mount() {
      applyDomI18n(root);
      socket.send({ type: "list_model_templates" });
      socket.send({ type: "list_game_objects" });
      showTab("models");
      showMode("lobby");
      renderLobby();
    },
    tickFrame() {
      if (topTab === "objects") {
        objectsUi.tickPreview();
        return;
      }
      if (mode === "lobby") {
        drawLobbyThumbs();
        return;
      }
      if (playing) {
        const now = performance.now();
        const dt = now - lastMs;
        lastMs = now;
        const c = clip();
        const dur = c?.durationMs ?? 800;
        t01 += dt / dur;
        if (t01 > 1) t01 = c?.loop ? t01 % 1 : 1;
        if (!c?.loop && t01 >= 1) playing = false;
        tRange.value = String(Math.round(t01 * 100));
        playBtn.textContent = playing ? t("ctor.pause") : t("ctor.play");
      }
      drawEditor();
    },
  };
}
