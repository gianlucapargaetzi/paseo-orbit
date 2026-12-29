// The night sky behind the orbit: a dark blue gradient and stars that drift and twinkle. In the sidebar
// it fades into the list above and below. Web only, like the view it lies behind.
declare const document: any;
declare const window: any;
declare const ResizeObserver: any;
declare const requestAnimationFrame: (cb: (now: number) => void) => number;
declare const cancelAnimationFrame: (id: number) => void;

const BACKGROUND = [
  "radial-gradient(60% 32% at 68% 38%, #3a2d7638, transparent)",
  "radial-gradient(70% 36% at 28% 66%, #16486b30, transparent)",
  "linear-gradient(180deg, #060a1c, #0b1330 50%, #0a1029)",
].join(",");
const FADE = "linear-gradient(180deg, transparent, #000 36%, #000 calc(100% - 96px), transparent)";
/** Pixels of sky for every star. */
const AREA_PER_STAR = 1100;
const MAX_EARNED = 60;

export function createSky(host: any, fade = true): { destroy(): void; earned(count: number): void } {
  const sky = document.createElement("canvas");
  Object.assign(sky.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    background: BACKGROUND,
    ...(fade ? { maskImage: FADE, webkitMaskImage: FADE } : {}),
  });
  host.appendChild(sky);
  const ctx = sky.getContext("2d");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let width = 0;
  let height = 0;
  let stars: { x: number; y: number; z: number; p: number }[] = [];
  let raf = 0;
  let drawnAt = 0;
  let count = 0;

  /** The day's stars, in small groups of three joined by a faint line. */
  function constellation(now: number) {
    let seed = 41;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let group = { x: 0, y: 0 };
    let last: { x: number; y: number } | null = null;
    for (let i = 0; i < Math.min(count, MAX_EARNED); i++) {
      if (i % 3 === 0) {
        group = { x: (0.1 + random() * 0.8) * width, y: (0.4 + random() * 0.45) * height };
        last = null;
      }
      const at = { x: group.x + (random() - 0.5) * 56, y: group.y + (random() - 0.5) * 40 };
      ctx.globalAlpha = 1;
      if (last) {
        ctx.strokeStyle = "rgba(255,209,102,0.09)";
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(at.x, at.y);
        ctx.stroke();
      }
      const twinkle = still ? 1 : 0.85 + 0.15 * Math.sin(now / 1400 + i);
      for (const [radius, alpha] of [[4.5, 0.1], [1.3, 0.55]] as const) {
        ctx.globalAlpha = alpha * twinkle;
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.arc(at.x, at.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      last = at;
    }
  }

  function draw(now: number) {
    ctx.clearRect(0, 0, width, height);
    const travelled = still ? 0 : now / 1000;
    for (const star of stars) {
      // Near stars are larger and drift faster: that is the whole depth.
      const x = (star.x * width + travelled * (1.2 + star.z * 7)) % width;
      const y = (star.y * height + travelled * (0.3 + star.z * 1.6)) % height;
      const twinkle = still ? 1 : 0.72 + 0.28 * Math.sin(now / 900 + star.p * 3);
      ctx.globalAlpha = (0.2 + star.z * 0.65) * twinkle;
      ctx.fillStyle = star.p > 5.4 ? "#ffd9b0" : star.p < 1.6 ? "#a9c4ff" : "#eef2ff";
      ctx.beginPath();
      ctx.arc(x, y, 0.45 + star.z * 1.05, 0, Math.PI * 2);
      ctx.fill();
    }
    constellation(now);
  }
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    // Always on screen, so it draws half as often.
    if (now - drawnAt < 32) return;
    drawnAt = now;
    draw(now);
  }

  const observer = new ResizeObserver(() => {
    const dpr = window.devicePixelRatio || 1;
    width = sky.clientWidth;
    height = sky.clientHeight;
    sky.width = Math.round(width * dpr);
    sky.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The same seed every time, so a resize does not reshuffle the sky.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    stars = Array.from({ length: Math.round((width * height) / AREA_PER_STAR) }, () => ({
      x: random(),
      y: random(),
      z: random() ** 2,
      p: random() * Math.PI * 2,
    }));
    if (width && height) draw(drawnAt);
  });
  observer.observe(sky);
  if (!still) raf = requestAnimationFrame(frame);

  return {
    earned(next: number) {
      if (next === count) return;
      count = next;
      if (width && height) draw(drawnAt);
    },
    destroy() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      sky.remove();
    },
  };
}
