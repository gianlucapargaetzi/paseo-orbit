// What the daemon's files say of the user's phone. Pure.

/** A push older than this was not just sent. */
const FRESH_MS = 15_000;
const SENDING = "Sending push notification";

/** Whether `push-tokens.json` holds a registration that still counts and has notices on. */
export function registeredPhone(text: string, now: number): boolean {
  try {
    return (JSON.parse(text).subscriptions as any[]).some(
      (s) => Date.parse(s.expiresAt) > now && s.preferences?.enabled !== false,
    );
  } catch {
    return false;
  }
}

/** The pushes in a piece of `daemon.log` that went to at least one phone just now. */
export function pushesIn(log: string, now: number) {
  return log.split("\n").flatMap((line) => {
    if (!line.includes(SENDING)) return [];
    try {
      const { msg, time, tokenCount, kind } = JSON.parse(line);
      const at = typeof time === "number" ? time : Date.parse(time);
      if (msg !== SENDING || !(tokenCount > 0) || !(now - at < FRESH_MS)) return [];
      const name = String(kind?.kind ?? "other");
      const reason = typeof kind?.reason === "string" ? kind.reason : undefined;
      return [{ id: `${at} ${name} ${reason}`, kind: name, ...(reason ? { reason } : {}) }];
    } catch {
      // The first line of the piece is usually cut.
      return [];
    }
  });
}
