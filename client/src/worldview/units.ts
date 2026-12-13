/** World linear unit is centimetre. Screen scale: CSS px per cm. */

export function pxPerCm(viewH: number, camHeightCm: number): number {
  return viewH / Math.max(1, camHeightCm);
}

export function snapCm(value: number, step: number): number {
  const s = Math.max(1, Math.round(step));
  return Math.max(s, Math.round(value / s) * s);
}
