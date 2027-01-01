// What a plugin can read about the user's phone: the daemon's push registrations, its log of
// pushes and, where the daemon has one, its AFK switch. The SDK reports none of the three.
import { open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pushesIn, registeredPhone } from "../shared/push-log";
import { askDaemon } from "./subagents";

/** How much of the end of the log is read; far more than is written between two looks. */
const TAIL = 256 * 1024;
async function tail(file: string): Promise<string> {
  const handle = await open(file).catch(() => null);
  if (!handle) return "";
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, TAIL);
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await handle.close();
  }
}

export async function mobileState() {
  const home = process.env.PASEO_HOME ?? path.join(homedir(), ".paseo");
  const now = Date.now();
  const [tokens, log, afk] = await Promise.all([
    readFile(path.join(home, "push-tokens.json"), "utf8").catch(() => ""),
    tail(path.join(home, "daemon.log")),
    // Asked of the daemon, not read from `afk.json`: a daemon without AFK mode leaves that file behind.
    askDaemon((client) => client.getDaemonConfig()).then(
      ({ config }: any) => (typeof config.afk === "boolean" ? (config.afk as boolean) : null),
      () => null,
    ),
  ]);
  return { registered: registeredPhone(tokens, now), afk, pushes: pushesIn(log, now) };
}
