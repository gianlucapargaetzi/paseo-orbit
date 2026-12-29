// Sparks between the figure and its bodies, and the soft flash of activity. Times are
// performance.now(), positions scene coordinates around the middle of the view.
const SPARK_MS = 800;
const APPEAR_MS = 500;
const DISSOLVE_MS = 900;
const FLICKER_MS = 220;

type Kind = "send" | "back" | "burst" | "flicker";
type Spot = { x: number; y: number; size: number };

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const clamp = (k: number) => Math.max(0, Math.min(1, k));

export function createEffects() {
  let effects: { kind: Kind; id: string; t: number }[] = [];
  let ghosts: { frame: any; t: number; home?: string }[] = [];
  const born = new Map<string, number>();
  const last = new Map<string, any>();

  let edge = { width: Infinity, height: Infinity };

  function glow(ctx: any, x: number, y: number, wide: number, rgb: string, alpha: number) {
    // Never past the edge, where it would be cut off.
    const r = Math.min(wide, x, y, edge.width - x, edge.height - y);
    if (alpha <= 0 || r <= 0) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  /** A head with a thinning tail that fades in at the start and out on arrival. */
  function comet(ctx: any, from: Spot, to: Spot, k: number, rgb: string) {
    // Sampled closely, so the tail reads as one streak and not as beads.
    for (let i = 0; i < 36; i++) {
      const at = ease(clamp(k * 1.25 - i * 0.006));
      const fade = Math.sin(Math.PI * clamp(k)) * (1 - i / 36) ** 2;
      glow(ctx, from.x + (to.x - from.x) * at, from.y + (to.y - from.y) * at, 5.5 - i * 0.11, rgb, fade * 0.55);
    }
  }

  const add = (kind: Kind, id: string, t: number) => effects.push({ kind, id, t });
  /** 0..1: how much of an arriving body has appeared. */
  const shown = (id: string, now: number) => {
    const t = born.get(id);
    return t === undefined ? 1 : ease(clamp((now - t) / APPEAR_MS));
  };

  return {
    shown,
    send: (id: string, t: number) => add("send", id, t),
    back: (id: string, t: number) => add("back", id, t),
    burst: (id: string, t: number) => add("burst", id, t),
    flicker: (id: string, t: number) => add("flicker", id, t),
    arrive(id: string, t: number) {
      add("send", id, t);
      born.set(id, t + SPARK_MS * 0.7);
    },
    /** `home` is the body it belonged to: its remains fly there, not to the middle. */
    leave(id: string, t: number, home?: string) {
      const frame = last.get(id);
      if (frame) ghosts.push({ frame, t, home });
      born.delete(id);
      last.delete(id);
    },
    /** Remembers where a body is drawn. */
    seen(id: string, frame: any) {
      last.set(id, { ...frame, trail: [] });
    },
    /** The shapes that left, shrinking and fading where they were. */
    ghosts(now: number) {
      ghosts = ghosts.filter((g) => now - g.t < DISSOLVE_MS);
      return ghosts.map(({ frame, t }) => {
        const left = 1 - ease(clamp((now - t) / (DISSOLVE_MS * 0.6)));
        return { ...frame, alpha: frame.alpha * left, size: frame.size * (0.4 + 0.6 * left) };
      });
    },
    draw(ctx: any, middle: { x: number; y: number }, now: number) {
      edge = { width: middle.x * 2, height: middle.y * 2 };
      const center = { x: middle.x, y: middle.y, size: 0 };
      const spot = (frame: any) => ({ x: middle.x + frame.x, y: middle.y + frame.y, size: frame.size });
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      // Motes of what left drift home.
      for (const { frame, t, home } of ghosts) {
        const from = spot(frame);
        const parent = home === undefined ? undefined : last.get(home);
        const to = parent ? spot(parent) : center;
        for (let i = 0; i < 6; i++) {
          const k = clamp((now - t - i * 40) / (DISSOLVE_MS - 240));
          const spread = { x: from.x + Math.cos(i * 1.05) * from.size, y: from.y + Math.sin(i * 1.05) * from.size, size: 0 };
          comet(ctx, spread, to, k, "127,220,255");
        }
      }
      effects = effects.filter((e) => now - e.t < (e.kind === "flicker" ? FLICKER_MS : SPARK_MS * 1.5));
      for (const { kind, id, t } of effects) {
        const frame = last.get(id);
        if (!frame) continue;
        const at = spot(frame);
        const k = (now - t) / SPARK_MS;
        if (kind === "flicker") {
          // On at once and gone fast: a flash, not a swell.
          glow(ctx, at.x, at.y, at.size * 0.75, "255,240,215", 0.9 * (1 - clamp((now - t) / FLICKER_MS)) ** 0.6);
        } else if (kind === "burst") {
          for (let i = 0; i < 10; i++) {
            const r = at.size + ease(clamp(k)) * 34;
            glow(ctx, at.x + Math.cos(i * 0.63) * r, at.y + Math.sin(i * 0.63) * r, 4, "255,77,79", 1 - clamp(k));
          }
        } else {
          const rgb = kind === "send" ? "127,220,255" : "74,222,128";
          const to = kind === "send" ? at : center;
          comet(ctx, kind === "send" ? center : at, to, k, rgb);
          // A soft landing.
          const after = clamp((k - 0.7) / 0.7);
          if (k > 0.7) glow(ctx, to.x, to.y, 8 + after * 18, rgb, 0.35 * (1 - after));
        }
      }
      ctx.restore();
    },
  };
}
