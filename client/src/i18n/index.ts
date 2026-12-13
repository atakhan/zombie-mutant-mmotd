import { en } from "./en";
import { ru } from "./ru";
import type { Locale, Messages } from "./types";

export type { Locale, Messages };

const STORAGE_KEY = "mmotd.locale";
const catalog: Record<Locale, Messages> = { en, ru };

let locale: Locale = detectInitial();
const listeners = new Set<() => void>();

function detectInitial(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "ru") return saved;
  } catch {
    /* ignore */
  }
  const nav = (navigator.language || "").toLowerCase();
  return nav.startsWith("ru") ? "ru" : "en";
}

export function getLocale(): Locale {
  return locale;
}

export function getMessages(): Messages {
  return catalog[locale];
}

export function setLocale(next: Locale): void {
  if (next === locale) return;
  locale = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = next === "ru" ? "ru" : "en";
  for (const cb of listeners) cb();
}

export function onLocaleChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Resolve nested key like "shell.tagline" or "create.labels.name". */
function lookup(path: string): string | undefined {
  const parts = path.split(".");
  let cur: unknown = catalog[locale];
  for (const p of parts) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return typeof cur === "string" ? cur : undefined;
}

export function t(key: string, params?: Record<string, string | number>): string {
  let s = lookup(key) ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.replaceAll(`{${k}}`, String(v));
    }
  }
  return s;
}

/** Apply [data-i18n], [data-i18n-placeholder], [data-i18n-aria], [data-i18n-title] under root. */
export function applyDomI18n(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = t(key);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]").forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    if (key && "placeholder" in el) {
      (el as HTMLInputElement).placeholder = t(key);
    }
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((el) => {
    const key = el.dataset.i18nAria;
    if (key) el.setAttribute("aria-label", t(key));
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const key = el.dataset.i18nTitle;
    if (key) el.title = t(key);
  });
}

export function initI18n(): void {
  document.documentElement.lang = locale === "ru" ? "ru" : "en";
  applyDomI18n();
  syncLangSwitcher();
  onLocaleChange(() => {
    applyDomI18n();
    syncLangSwitcher();
  });
}

export function syncLangSwitcher(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-locale]").forEach((btn) => {
    const active = btn.dataset.locale === locale;
    btn.classList.toggle("btn-primary", active);
    btn.classList.toggle("btn-ghost", !active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

export function bindLangSwitcher(root: ParentNode = document): void {
  root.querySelectorAll<HTMLButtonElement>("[data-locale]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.locale;
      if (next === "en" || next === "ru") setLocale(next);
    });
  });
}
