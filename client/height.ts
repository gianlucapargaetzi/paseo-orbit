// The sidebar view's height, kept for the next start. Web only, like the view.
declare const window: any;

const KEY = "paseo-orbit.sidebar-height";
export const HEIGHT = { min: 200, max: 520, initial: 340 };

export const clampHeight = (value: number) =>
  Math.round(Math.min(HEIGHT.max, Math.max(HEIGHT.min, value)));

export function savedHeight(): number {
  const value = Number(window.localStorage?.getItem(KEY));
  return value ? clampHeight(value) : HEIGHT.initial;
}

export function saveHeight(value: number): void {
  window.localStorage?.setItem(KEY, String(value));
}
