// The sidebar's night sky: a dark blue gradient that fades into the sidebar above and below, and stars
// that drift and twinkle. Web only, like the view it lies behind.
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

export function createSky(host: any): () => void {
  const sky = document.createElement("canvas");
  Object.assign(sky.style, {
    position: "absolute",
    inset: "0",
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    background: BACKGROUND,
    maskImage: FADE,
    webkitMaskImage: FADE,
  });
  host.appendChild(sky);
  const ctx = sky.getContext("2d");
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let width = 0;
  let height = 0;
  let stars: { x: number; y: number; z: number; p: number }[] = [];
  let raf = 0;
  let drawnAt = 0;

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

  return () => {
    cancelAnimationFrame(raf);
    observer.disconnect();
    sky.remove();
  };
}
