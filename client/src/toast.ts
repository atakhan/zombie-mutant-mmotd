export function showToast(el: HTMLElement, message: string): void {
  const text = el.querySelector("#toast-text") ?? el;
  text.textContent = message;
  el.hidden = false;
  window.clearTimeout((el as HTMLElement & { _t?: number })._t);
  (el as HTMLElement & { _t?: number })._t = window.setTimeout(() => {
    el.hidden = true;
  }, 2800);
}
