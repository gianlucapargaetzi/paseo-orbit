// Pull requests that belong to no session swirl about freely. They keep off every shape, the
// figure and each other, so none looks as if it belonged to one. Pure: scene coordinates.

export type Mote = { x: number; y: number; vx: number; vy: number };
export type Disc = { x: number; y: number; r: number };
/** `reach` is what a mote takes up, label included; `speed` is per second. */
export type Room = { halfWidth: number; halfHeight: number; obstacles: readonly Disc[]; reach: number; speed: number };

const hash = (key: string) => [...key].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 100_003, 7);

/** Moves every mote on by `dt` seconds. New ones appear, gone ones are forgotten; `held` stands still. */
export function drift(motes: Map<string, Mote>, keys: readonly string[], room: Room, now: number, dt: number, held?: string | null): void {
  const wide = Math.max(1, room.halfWidth - room.reach);
  const high = Math.max(1, room.halfHeight - room.reach);
  for (const key of motes.keys()) if (!keys.includes(key)) motes.delete(key);
  for (const key of keys) {
    const seed = hash(key);
    let mote = motes.get(key);
    if (!mote) {
      const a = (seed % 628) / 100;
      motes.set(key, (mote = { x: Math.cos(a) * wide * 0.8, y: Math.sin(a) * high * 0.8, vx: 0, vy: 0 }));
    }
    if (key === held) continue;
    // A heading that wanders on two beats which never line up, plus a pull round the figure.
    const t = now / 1000;
    const heading = Math.sin(t * 0.9 + seed) * 2.6 + Math.sin(t * 0.37 + seed * 3) * 3.4 + seed;
    const around = Math.atan2(mote.y, mote.x) + (seed % 2 ? 1 : -1) * (Math.PI / 2);
    let wantX = (Math.cos(heading) + Math.cos(around) * 0.7) * room.speed;
    let wantY = (Math.sin(heading) + Math.sin(around) * 0.7) * room.speed;
    // Turns away before it gets there.
    for (const disc of room.obstacles) {
      const dx = mote.x - disc.x;
      const dy = mote.y - disc.y;
      const d = Math.hypot(dx, dy) || 1;
      const near = disc.r + room.reach * 2.2;
      if (d >= near) continue;
      const push = (1 - d / near) * room.speed * 4;
      wantX += (dx / d) * push;
      wantY += (dy / d) * push;
    }
    const ease = 1 - Math.exp(-dt * 3);
    mote.vx += (wantX - mote.vx) * ease;
    mote.vy += (wantY - mote.vy) * ease;
    mote.x += mote.vx * dt;
    mote.y += mote.vy * dt;
  }
  // Whatever steering missed is set right: out of every disc, and inside the view.
  const all = [...motes];
  for (let pass = 0; pass < 3; pass++)
    for (const [key, mote] of all) {
      if (key === held) continue;
      const others = all.filter(([other]) => other !== key).map(([, o]) => ({ x: o.x, y: o.y, r: room.reach }));
      for (const disc of [...others, ...room.obstacles]) {
        const dx = mote.x - disc.x;
        const dy = mote.y - disc.y;
        const d = Math.hypot(dx, dy) || 1;
        const least = disc.r + room.reach;
        if (d >= least) continue;
        mote.x = disc.x + (dx / d) * least;
        mote.y = disc.y + (dy / d) * least;
      }
      if (Math.abs(mote.x) > wide) mote.vx *= -1;
      if (Math.abs(mote.y) > high) mote.vy *= -1;
      mote.x = Math.max(-wide, Math.min(wide, mote.x));
      mote.y = Math.max(-high, Math.min(high, mote.y));
    }
}
