import { onLocaleChange, t } from "../i18n";
import type { GameSocket } from "../net";
import type { BuildMode, ClientRole, GameState, SessionObjectRigs } from "../types";
import {
  type Camera,
  type CameraLimits,
  type CameraPanBounds,
  DEFAULT_CAMERA_LIMITS,
  clampCamera,
  createCamera,
  focusOn,
  limitsForViewport,
  panCamera,
  screenToWorld,
  stepCameraHeight,
  territoryCameraFocus,
  zoomCentered,
  renderWorld,
} from "../worldview";
import { bindControls } from "./controls";
import { renderHud, updateBuildHint } from "./hud";

export type SessionReturnTo = "lobby" | "ops";

export interface SessionController {
  mount(opts: { role: ClientRole; selfId: string | null; returnTo: SessionReturnTo }): void;
  unmount(): void;
  setObjectRigs(models: SessionObjectRigs): void;
  onState(state: GameState): void;
  tickFrame(netStatus: string): void;
  get active(): boolean;
  get returnTo(): SessionReturnTo;
}

const PAN_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

export function createSessionController(
  root: HTMLElement,
  socket: GameSocket,
  onLeave: () => void,
): SessionController {
  const canvas = root.querySelector<HTMLCanvasElement>("#session-canvas")!;
  const ctx = canvas.getContext("2d")!;
  const hudEl = root.querySelector<HTMLElement>("#session-hud")!;
  const hintEl = root.querySelector<HTMLElement>("#session-hud-center");
  const controlsEl = root.querySelector<HTMLElement>("#session-controls")!;
  const subtitleEl = root.querySelector<HTMLElement>("#session-subtitle")!;
  const leaveBtn = root.querySelector<HTMLButtonElement>("#session-leave")!;

  let active = false;
  let state: GameState | null = null;
  let selfId: string | null = null;
  let role: ClientRole | null = null;
  let buildMode: BuildMode = null;
  let hover: { x: number; y: number } | null = null;
  let returnTo: SessionReturnTo = "lobby";
  let camLimits: CameraLimits = { ...DEFAULT_CAMERA_LIMITS };
  let cam: Camera = createCamera(800, 600, camLimits);
  let viewW = 800;
  let viewH = 600;
  let viewDpr = 1;
  let cameraReady = false;
  let focusedSelf = false;

  let panning = false;
  let panPointerId: number | null = null;
  let lastPanX = 0;
  let lastPanY = 0;
  const keysDown = new Set<string>();
  let lastFrameTs = performance.now();
  let objectRigs: SessionObjectRigs = {};

  const controls = bindControls(
    controlsEl,
    hintEl,
    () => buildMode,
    (mode) => {
      buildMode = mode;
      updateBuildHint(hintEl, mode, role);
      canvas.style.cursor = mode ? "crosshair" : "grab";
    },
    () => role,
    () => state?.costs ?? { expansion: 10, tower: 25 },
  );
  controls.setVisible(false);

  function mapSize(): { w: number; h: number } {
    return {
      w: state?.map.width ?? 800,
      h: state?.map.height ?? 600,
    };
  }

  function selfTerritoryFocus(): {
    center: { x: number; y: number };
    bounds: CameraPanBounds;
  } | null {
    if (!state || !selfId) return null;
    const me = state.players.find((p) => p.id === selfId);
    return territoryCameraFocus(me?.territory);
  }

  function panBoundsOrNull(): CameraPanBounds | null {
    return selfTerritoryFocus()?.bounds ?? null;
  }

  function syncViewport(): void {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(1, Math.floor(rect.width));
    const cssH = Math.max(1, Math.floor(rect.height));
    viewW = cssW;
    viewH = cssH;
    viewDpr = dpr;
    const bw = Math.floor(cssW * dpr);
    const bh = Math.floor(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const { w, h } = mapSize();
    syncCameraLimitsFromState();
    clampCamera(cam, w, h, viewW, viewH, camLimits, panBoundsOrNull());
  }

  function pointerToScreen(ev: PointerEvent | MouseEvent | WheelEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top,
    };
  }

  function worldFromEvent(ev: PointerEvent | MouseEvent): { x: number; y: number } {
    const s = pointerToScreen(ev);
    return screenToWorld(cam, viewW, viewH, s.x, s.y);
  }

  function syncCameraLimitsFromState(): void {
    const { w, h } = mapSize();
    camLimits = limitsForViewport(state?.camera ?? DEFAULT_CAMERA_LIMITS, viewW, viewH, w, h);
  }

  function ensureCameraForMap(): void {
    const { w, h } = mapSize();
    syncCameraLimitsFromState();
    if (!cameraReady) {
      cam = createCamera(w, h, camLimits);
      cameraReady = true;
    }
    clampCamera(cam, w, h, viewW, viewH, camLimits, panBoundsOrNull());
  }

  function tryFocusSelfBeacon(): void {
    if (focusedSelf || !state || !selfId) return;
    const focus = selfTerritoryFocus();
    if (!focus) return;
    const { w, h } = mapSize();
    focusOn(cam, focus.center.x, focus.center.y, w, h, viewW, viewH, camLimits, focus.bounds);
    focusedSelf = true;
  }

  function tickPan(dt: number): void {
    if (!active || keysDown.size === 0) return;
    const speed = cam.height * 0.9; // world units / sec
    let dx = 0;
    let dy = 0;
    if (keysDown.has("KeyW") || keysDown.has("ArrowUp")) dy -= 1;
    if (keysDown.has("KeyS") || keysDown.has("ArrowDown")) dy += 1;
    if (keysDown.has("KeyA") || keysDown.has("ArrowLeft")) dx -= 1;
    if (keysDown.has("KeyD") || keysDown.has("ArrowRight")) dx += 1;
    if (!dx && !dy) return;
    const len = Math.hypot(dx, dy) || 1;
    const { w, h } = mapSize();
    panCamera(
      cam,
      (dx / len) * speed * dt,
      (dy / len) * speed * dt,
      w,
      h,
      viewW,
      viewH,
      camLimits,
      panBoundsOrNull(),
    );
  }

  const onResize = () => {
    if (!active) return;
    syncViewport();
  };

  canvas.addEventListener("wheel", (ev) => {
    if (!active) return;
    ev.preventDefault();
    const { w, h } = mapSize();
    const direction: 1 | -1 = ev.deltaY > 0 ? 1 : -1;
    const next = stepCameraHeight(cam.height, camLimits, direction);
    const focus = selfTerritoryFocus();
    const anchorX = focus?.center.x ?? cam.x;
    const anchorY = focus?.center.y ?? cam.y;
    zoomCentered(
      cam,
      viewW,
      viewH,
      next,
      anchorX,
      anchorY,
      w,
      h,
      camLimits,
      focus?.bounds ?? null,
    );
  }, { passive: false });

  canvas.addEventListener("pointerdown", (ev) => {
    if (!active) return;
    // Middle / right always pan; left pans when not in build mode.
    if (ev.button === 1 || ev.button === 2) {
      ev.preventDefault();
      panning = true;
      panPointerId = ev.pointerId;
      lastPanX = ev.clientX;
      lastPanY = ev.clientY;
      canvas.setPointerCapture(ev.pointerId);
      canvas.style.cursor = "grabbing";
      return;
    }
    if (ev.button === 0 && !buildMode) {
      panning = true;
      panPointerId = ev.pointerId;
      lastPanX = ev.clientX;
      lastPanY = ev.clientY;
      canvas.setPointerCapture(ev.pointerId);
      canvas.style.cursor = "grabbing";
    }
  });

  canvas.addEventListener("pointermove", (ev) => {
    if (!active) return;
    hover = worldFromEvent(ev);
    if (!panning || panPointerId !== ev.pointerId) return;
    const { w, h } = mapSize();
    const scale = viewH / cam.height;
    const dx = (ev.clientX - lastPanX) / scale;
    const dy = (ev.clientY - lastPanY) / scale;
    lastPanX = ev.clientX;
    lastPanY = ev.clientY;
    // Drag map with the pointer (grab content).
    panCamera(cam, -dx, -dy, w, h, viewW, viewH, camLimits, panBoundsOrNull());
  });

  const endPan = (ev: PointerEvent) => {
    if (panPointerId !== ev.pointerId) return;
    panning = false;
    panPointerId = null;
    canvas.style.cursor = buildMode ? "crosshair" : "grab";
    try {
      canvas.releasePointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
  };
  canvas.addEventListener("pointerup", endPan);
  canvas.addEventListener("pointercancel", endPan);

  canvas.addEventListener("contextmenu", (ev) => {
    if (active) ev.preventDefault();
  });

  canvas.addEventListener("click", (ev) => {
    if (!active || role !== "player" || !buildMode || ev.button !== 0) return;
    const { x, y } = worldFromEvent(ev);
    socket.send({ type: "build", kind: buildMode, x, y });
  });

  canvas.addEventListener("mouseleave", () => {
    if (!panning) hover = null;
  });

  window.addEventListener("keydown", (ev) => {
    if (!active) return;
    if (PAN_KEYS.has(ev.code)) {
      keysDown.add(ev.code);
      ev.preventDefault();
    }
  });
  window.addEventListener("keyup", (ev) => {
    keysDown.delete(ev.code);
  });
  window.addEventListener("blur", () => {
    keysDown.clear();
  });
  window.addEventListener("resize", onResize);

  leaveBtn.addEventListener("click", () => {
    if (!active) return;
    socket.send({ type: "leave_session" });
    onLeave();
  });

  const paintSubtitle = () => {
    if (!active) return;
    if (state?.sessionName) {
      subtitleEl.textContent =
        role === "spectator"
          ? t("session.spectatingNamed", { name: state.sessionName })
          : state.sessionName;
      return;
    }
    subtitleEl.textContent =
      role === "spectator" ? t("session.spectating") : t("session.session");
  };

  onLocaleChange(paintSubtitle);

  return {
    get active() {
      return active;
    },
    get returnTo() {
      return returnTo;
    },
    mount({ role: nextRole, selfId: nextSelfId, returnTo: nextReturn }) {
      active = true;
      role = nextRole;
      selfId = nextSelfId;
      returnTo = nextReturn;
      buildMode = null;
      cameraReady = false;
      focusedSelf = false;
      camLimits = { ...DEFAULT_CAMERA_LIMITS };
      keysDown.clear();
      panning = false;
      controls.setVisible(nextRole === "player");
      updateBuildHint(hintEl, null, nextRole);
      canvas.style.cursor = "grab";
      syncViewport();
      paintSubtitle();
    },
    unmount() {
      active = false;
      selfId = null;
      role = null;
      state = null;
      objectRigs = {};
      buildMode = null;
      hover = null;
      cameraReady = false;
      focusedSelf = false;
      camLimits = { ...DEFAULT_CAMERA_LIMITS };
      keysDown.clear();
      panning = false;
      controls.setVisible(false);
      canvas.style.cursor = "";
    },
    setObjectRigs(models) {
      objectRigs = models ?? {};
    },
    onState(next) {
      state = next;
      if (!active) return;
      ensureCameraForMap();
      tryFocusSelfBeacon();
      paintSubtitle();
    },
    tickFrame(netStatus: string) {
      if (!active) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastFrameTs) / 1000);
      lastFrameTs = now;
      syncViewport();
      tickPan(dt);
      renderHud(hudEl, state, selfId, netStatus, role);
      updateBuildHint(hintEl, buildMode, role);
      renderWorld(
        ctx,
        state,
        selfId,
        role === "player" ? buildMode : null,
        hover,
        cam,
        viewW,
        viewH,
        viewDpr,
        objectRigs,
        now,
      );
    },
  };
}
