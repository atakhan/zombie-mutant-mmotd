import { t } from "../i18n";
import type { GameSocket } from "../net";
import type { GameObjectDto, GameObjectRole, ModelTemplateDto } from "../types";
import { coerceRigFromTemplate, drawIdleThumb } from "./objectsPreview";

/** Matches server SIZE_STEP_CM for footprint fields. */
const SIZE_STEP_CM = 10;

const ROLE_I18N: Record<GameObjectRole, string> = {
  worker: "ctor.roleWorker",
  zombie: "ctor.roleZombie",
  beacon: "ctor.roleBeacon",
  outbreak: "ctor.roleOutbreak",
  tower: "ctor.roleTower",
};

export const GAME_OBJECT_ROLES: readonly GameObjectRole[] = [
  "worker",
  "zombie",
  "beacon",
  "outbreak",
  "tower",
];

export const ROLE_MODEL_KINDS: Record<GameObjectRole, readonly string[]> = {
  worker: ["worker"],
  zombie: ["zombie"],
  beacon: ["building", "tower"],
  outbreak: ["building", "tower"],
  tower: ["tower", "building"],
};

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function asRole(v: string): GameObjectRole {
  return GAME_OBJECT_ROLES.includes(v as GameObjectRole) ? (v as GameObjectRole) : "worker";
}

function defaultsForRole(role: GameObjectRole): GameObjectDto {
  const base: GameObjectDto = {
    id: "",
    name: role.charAt(0).toUpperCase() + role.slice(1),
    role,
    modelId: "",
    heightCm: 170,
    widthCm: 50,
  };
  if (role === "beacon") {
    return {
      ...base,
      name: "Beacon",
      heightCm: 400,
      bodyRadiusCm: 80,
      hp: 100,
      territoryRadius: 1000,
      modelId: "mtpl_beacon",
    };
  }
  if (role === "outbreak") {
    return { ...base, name: "Outbreak", heightCm: 250, radiusCm: 160 };
  }
  if (role === "zombie") {
    return { ...base, name: "Zombie", hp: 20, speed: 60, beaconDamage: 10 };
  }
  if (role === "tower") {
    return {
      ...base,
      name: "Tower",
      heightCm: 200,
      widthCm: 40,
      cost: 25,
      damage: 5,
      range: 90,
      fireIntervalSec: 0.5,
    };
  }
  return { ...base, name: "Worker", modelId: "mtpl_worker" };
}

export interface ObjectsUi {
  setObjects(list: GameObjectDto[]): void;
  setModels(list: ModelTemplateDto[]): void;
  noteSaved(id: string, name: string): void;
  show(active: boolean): void;
  render(): void;
  tickPreview(): void;
}

export function createObjectsUi(
  root: HTMLElement,
  socket: GameSocket,
): ObjectsUi {
  const pane = root.querySelector<HTMLElement>("#ctor-objects-pane")!;
  const lobbyEl = root.querySelector<HTMLElement>("#ctor-obj-lobby")!;
  const editorEl = root.querySelector<HTMLElement>("#ctor-obj-editor")!;
  const grid = root.querySelector<HTMLElement>("#ctor-obj-lobby-grid")!;
  const formEl = root.querySelector<HTMLElement>("#ctor-obj-form")!;
  const errorEl = root.querySelector<HTMLElement>("#ctor-obj-error")!;
  const canvas = root.querySelector<HTMLCanvasElement>("#ctor-obj-canvas")!;
  const newRoleSelect = root.querySelector<HTMLSelectElement>("#ctor-obj-new-role")!;

  let objects: GameObjectDto[] = [];
  let models: ModelTemplateDto[] = [];
  let roleFilter: "all" | GameObjectRole = "all";
  let mode: "lobby" | "edit" = "lobby";
  let draft: GameObjectDto = defaultsForRole("worker");
  let editingId: string | null = null;

  const setError = (msg: string | null) => {
    errorEl.classList.toggle("hidden", !msg);
    errorEl.textContent = msg ?? "";
  };

  const showMode = (next: "lobby" | "edit") => {
    mode = next;
    lobbyEl.classList.toggle("hidden", next !== "lobby");
    editorEl.classList.toggle("hidden", next !== "edit");
  };

  const filtered = () => {
    const list =
      roleFilter === "all" ? objects.slice() : objects.filter((o) => o.role === roleFilter);
    list.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return list;
  };

  const renderLobby = () => {
    root.querySelectorAll<HTMLButtonElement>("[data-obj-role-filter]").forEach((b) => {
      b.classList.toggle("btn-primary", b.dataset.objRoleFilter === roleFilter);
    });
    const list = filtered();
    if (!list.length) {
      grid.innerHTML = `<p class="text-sm text-base-content/50">${escapeHtml(t("ctor.objLobbyEmpty"))}</p>`;
      return;
    }
    grid.innerHTML = list
      .map(
        (o) => `<button type="button" class="card bg-base-200 text-left transition hover:bg-base-300" data-obj-open="${escapeHtml(o.id)}">
          <div class="card-body gap-2 p-4">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="font-semibold">${escapeHtml(o.name)}</div>
                <div class="text-xs text-base-content/50">${escapeHtml(o.role)} · ${escapeHtml(o.id)}</div>
              </div>
              <span class="badge badge-sm">${escapeHtml(o.modelId || "glyph")}</span>
            </div>
            <canvas class="h-28 w-full rounded-box bg-base-300" width="240" height="112" data-obj-thumb="${escapeHtml(o.id)}"></canvas>
            <div class="text-xs text-base-content/60">${o.heightCm} cm · ${
              o.widthCm != null ? `${o.widthCm} w` : `${o.bodyRadiusCm ?? o.radiusCm ?? "—"} r`
            }</div>
          </div>
        </button>`,
      )
      .join("");
    grid.querySelectorAll<HTMLButtonElement>("[data-obj-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.objOpen || "";
        const found = objects.find((o) => o.id === id);
        if (!found) return;
        editingId = found.id;
        draft = { ...found };
        setError(null);
        showMode("edit");
        paintForm();
        drawPreview();
      });
    });
  };

  const modelOptions = (role: GameObjectRole, selected: string) => {
    const kinds = ROLE_MODEL_KINDS[role];
    const opts = models.filter((m) => kinds.includes(m.kind));
    const none = `<option value="">${escapeHtml(t("ctor.objModelNone"))}</option>`;
    const missing =
      selected && !opts.some((m) => m.id === selected)
        ? `<option value="${escapeHtml(selected)}" selected>${escapeHtml(selected)}</option>`
        : "";
    const items = opts
      .map(
        (m) =>
          `<option value="${escapeHtml(m.id)}" ${m.id === selected ? "selected" : ""}>${escapeHtml(m.name)}</option>`,
      )
      .join("");
    return `${none}${missing}${items}`;
  };

  const field = (_key: string, label: string, control: string) =>
    `<label class="form-control w-full"><span class="label-text mb-1">${escapeHtml(label)}</span>${control}</label>`;

  const setDraftValue = (key: keyof GameObjectDto, value: string | number) => {
    (draft as unknown as Record<string, unknown>)[key] = value;
  };

  const paintForm = () => {
    const role = asRole(String(draft.role));
    draft.role = role;
    const num = (key: keyof GameObjectDto, label: string, step = 1) =>
      field(
        String(key),
        label,
        `<input class="input input-bordered w-full" data-obj-field="${String(key)}" type="number" step="${step}" value="${draft[key] ?? ""}" />`,
      );
    let stats = "";
    if (role === "zombie") {
      stats = `${num("hp", t("ctor.objHp"))}${num("speed", t("ctor.objSpeed"))}${num("beaconDamage", t("ctor.objBeaconDamage"))}`;
    } else if (role === "beacon") {
      stats = `${num("hp", t("ctor.objHp"))}${num("territoryRadius", t("ctor.objTerritory"), 10)}${num("bodyRadiusCm", t("ctor.objBodyRadius"), SIZE_STEP_CM)}`;
    } else if (role === "outbreak") {
      stats = `${num("radiusCm", t("ctor.objRadius"), SIZE_STEP_CM)}`;
    } else if (role === "tower") {
      stats = `${num("cost", t("ctor.objCost"))}${num("damage", t("ctor.objDamage"))}${num("range", t("ctor.objRange"))}${num("fireIntervalSec", t("ctor.objFireInterval"), 0.05)}${num("widthCm", t("ctor.objWidth"), SIZE_STEP_CM)}`;
    } else {
      stats = `${num("widthCm", t("ctor.objWidth"), SIZE_STEP_CM)}`;
    }
    formEl.innerHTML = `
      <p class="sm:col-span-2 text-xs text-base-content/50">${escapeHtml(t("ctor.objSizeHint"))}</p>
      ${field("name", t("ctor.name"), `<input class="input input-bordered w-full" data-obj-field="name" maxlength="64" value="${escapeHtml(draft.name)}" />`)}
      ${field(
        "role",
        t("ctor.objRole"),
        `<select class="select select-bordered w-full" data-obj-field="role">${GAME_OBJECT_ROLES.map(
          (r) =>
            `<option value="${r}" ${r === role ? "selected" : ""}>${escapeHtml(t(ROLE_I18N[r] as "ctor.roleWorker"))}</option>`,
        ).join("")}</select>`,
      )}
      ${field(
        "modelId",
        t("ctor.objModel"),
        `<select class="select select-bordered w-full" data-obj-field="modelId">${modelOptions(role, draft.modelId || "")}</select>`,
      )}
      ${num("heightCm", t("ctor.objHeight"), SIZE_STEP_CM)}
      ${stats}
    `;
    formEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-obj-field]").forEach((el) => {
      const apply = () => {
        const key = el.dataset.objField as keyof GameObjectDto;
        if (!key) return;
        if (key === "name" || key === "role" || key === "modelId" || key === "id") {
          setDraftValue(key, el.value);
          if (key === "role") {
            const next = asRole(el.value);
            const keepName = draft.name;
            const keepModel = draft.modelId;
            draft = { ...defaultsForRole(next), id: draft.id, name: keepName, modelId: keepModel };
            paintForm();
          }
        } else {
          setDraftValue(key, Number(el.value));
        }
        drawPreview();
      };
      el.addEventListener("change", apply);
      el.addEventListener("input", apply);
    });
  };

  const drawPreview = () => {
    const tpl = models.find((m) => m.id === draft.modelId);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (!tpl) {
      ctx.fillStyle = "#1a1f18";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#6b7a68";
      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#9aa3a0";
      ctx.font = "12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(t("ctor.objModelNone"), canvas.width / 2, canvas.height - 16);
      return;
    }
    drawIdleThumb(canvas, coerceRigFromTemplate(tpl));
  };

  const drawLobbyThumbs = () => {
    grid.querySelectorAll<HTMLCanvasElement>("[data-obj-thumb]").forEach((c) => {
      const id = c.dataset.objThumb || "";
      const obj = objects.find((o) => o.id === id);
      const ctx = c.getContext("2d");
      if (!ctx || !obj) return;
      const tpl = models.find((m) => m.id === obj.modelId);
      if (!tpl) {
        ctx.fillStyle = "#1a1f18";
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.fillStyle = "#4caf7a";
        ctx.beginPath();
        ctx.arc(c.width / 2, c.height / 2, 18, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      drawIdleThumb(c, coerceRigFromTemplate(tpl));
    });
  };

  const readDraftFromDom = () => {
    formEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-obj-field]").forEach((el) => {
      const key = el.dataset.objField as keyof GameObjectDto;
      if (!key) return;
      if (key === "name" || key === "role" || key === "modelId" || key === "id") {
        setDraftValue(key, el.value);
      } else {
        setDraftValue(key, Number(el.value));
      }
    });
  };

  root.querySelector("#ctor-obj-new")?.addEventListener("click", () => {
    const role = asRole(newRoleSelect.value);
    editingId = null;
    draft = defaultsForRole(role);
    setError(null);
    showMode("edit");
    paintForm();
    drawPreview();
  });

  root.querySelector("#ctor-obj-editor-back")?.addEventListener("click", () => {
    showMode("lobby");
    renderLobby();
  });

  root.querySelector("#ctor-obj-save")?.addEventListener("click", () => {
    readDraftFromDom();
    const name = String(draft.name || "").trim();
    if (!name) {
      setError(t("ctor.nameRequired"));
      return;
    }
    setError(null);
    socket.send({
      type: "save_game_object",
      id: editingId ?? undefined,
      object: { ...draft, name, role: asRole(String(draft.role)) },
    });
  });

  root.querySelector("#ctor-obj-delete")?.addEventListener("click", () => {
    if (!editingId) return;
    if (!window.confirm(t("ctor.objDeleteConfirm", { name: draft.name || editingId }))) return;
    socket.send({ type: "delete_game_object", id: editingId });
    showMode("lobby");
  });

  root.querySelectorAll<HTMLButtonElement>("[data-obj-role-filter]").forEach((b) => {
    b.addEventListener("click", () => {
      roleFilter = (b.dataset.objRoleFilter as "all" | GameObjectRole) || "all";
      renderLobby();
    });
  });

  return {
    setObjects(list) {
      objects = Array.isArray(list) ? list : [];
      if (mode === "lobby") renderLobby();
    },
    setModels(list) {
      models = Array.isArray(list) ? list : [];
      if (mode === "edit") {
        paintForm();
        drawPreview();
      } else {
        drawLobbyThumbs();
      }
    },
    noteSaved(id, name) {
      editingId = id;
      draft.id = id;
      draft.name = name;
    },
    show(active) {
      pane.classList.toggle("hidden", !active);
      pane.classList.toggle("flex", active);
      if (active) {
        showMode("lobby");
        renderLobby();
      }
    },
    render() {
      if (mode === "lobby") renderLobby();
      else paintForm();
    },
    tickPreview() {
      if (pane.classList.contains("hidden")) return;
      if (mode === "lobby") drawLobbyThumbs();
      else drawPreview();
    },
  };
}
