import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const push = z.object({
  id: z.string(),
  /** `agent`, `terminal`, `plugin` or `other`, as the daemon logs it. */
  kind: z.string(),
  /** `finished`, `permission` and so on; plugins give none. */
  reason: z.string().optional(),
});

/** What this daemon shows of the user's phone. No token or device id leaves the server. */
export const mobileRpc = defineRpc({
  name: "mobile.state",
  input: z.object({}),
  output: z.object({
    /** A phone is registered for push notices and has them switched on. */
    registered: z.boolean(),
    /** The AFK switch; null where this daemon has none or cannot be asked. */
    afk: z.boolean().nullable(),
    /** The pushes of the last few seconds. */
    pushes: z.array(push),
  }),
});
