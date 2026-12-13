import { onLocaleChange, t } from "../i18n";
import type { GameSocket } from "../net";
import type { ShellMode } from "../types";

export interface ShellController {
  setNetStatus(status: "connecting" | "open" | "closed"): void;
  setError(msg: string | null): void;
  clearAwaitingAdmin(): void;
  get awaitingAdmin(): boolean;
  get displayName(): string;
  get mode(): ShellMode;
}

export function createShellController(
  root: HTMLElement,
  socket: GameSocket,
  initialName: string,
  handlers: {
    onPlayerContinue: (name: string) => void;
    onAdminAuthStart: () => void;
  },
): ShellController {
  const nameInput = root.querySelector<HTMLInputElement>("#shell-name")!;
  const passwordInput = root.querySelector<HTMLInputElement>("#shell-password")!;
  const passwordWrap = root.querySelector<HTMLElement>("#shell-password-wrap")!;
  const continueBtn = root.querySelector<HTMLButtonElement>("#shell-continue")!;
  const errorEl = root.querySelector<HTMLElement>("#shell-error")!;
  const statusEl = root.querySelector<HTMLElement>("#shell-status")!;

  nameInput.value = initialName;
  let mode: ShellMode = "player";
  let awaitingAdmin = false;
  let displayName = initialName;
  let netStatus: "connecting" | "open" | "closed" = "connecting";

  const refreshRoleUi = () => {
    const checked = root.querySelector<HTMLInputElement>('input[name="role"]:checked');
    mode = checked?.value === "admin" ? "admin" : "player";
    passwordWrap.classList.toggle("hidden", mode !== "admin");
  };

  const paintStatus = () => {
    statusEl.textContent =
      netStatus === "open"
        ? t("shell.connected")
        : netStatus === "connecting"
          ? t("shell.connecting")
          : t("shell.disconnected");
    continueBtn.disabled = netStatus !== "open";
  };

  root.querySelectorAll<HTMLInputElement>('input[name="role"]').forEach((el) => {
    el.addEventListener("change", refreshRoleUi);
  });
  refreshRoleUi();
  onLocaleChange(paintStatus);

  continueBtn.addEventListener("click", () => {
    displayName = nameInput.value.trim() || displayName;
    setError(null);
    if (mode === "admin") {
      awaitingAdmin = true;
      handlers.onAdminAuthStart();
      socket.send({ type: "auth_admin", password: passwordInput.value });
      return;
    }
    handlers.onPlayerContinue(displayName);
  });

  function setError(msg: string | null): void {
    if (!msg) {
      errorEl.classList.add("hidden");
      errorEl.textContent = "";
      return;
    }
    errorEl.textContent = msg;
    errorEl.classList.remove("hidden");
  }

  return {
    get awaitingAdmin() {
      return awaitingAdmin;
    },
    get displayName() {
      return displayName;
    },
    get mode() {
      return mode;
    },
    setNetStatus(status) {
      netStatus = status;
      paintStatus();
    },
    setError,
    clearAwaitingAdmin() {
      awaitingAdmin = false;
    },
  };
}
