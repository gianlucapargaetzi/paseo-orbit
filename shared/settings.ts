import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** How the orbit looks on this device. */
export const orbitSettings = defineSettings({
  id: "orbit",
  scope: "device",
  version: 2,
  // Version 1 summarised all three unless switched off, and stored that with any other change.
  // The host runs this once per device and saves the result, so a switch turned on later stays on.
  migrate: (values) => ({ ...(values as object), summariseSubagents: false, summariseTools: false, summariseWorkflow: false }),
  schema: z.object({
    /** Minutes a merged or closed pull request stays; "0" only as long as its animation. */
    keepMerged: z.enum(["0", "2", "15", "60", "240", "1440"]).default("60"),
    hideIdle: z.enum(["0", "2", "5", "10", "15", "30", "60", "240", "1440"]).default("60"),
    tools: z.boolean().default(true),
    /** Each kind, switched on, is drawn as one small ring instead of in full, at every size. */
    summariseSubagents: z.boolean().default(false),
    summariseTools: z.boolean().default(false),
    summariseWorkflow: z.boolean().default(false),
    perMachine: z.boolean().default(false),
    sparks: z.boolean().default(true),
    flicker: z.boolean().default(true),
    pullRequests: z.boolean().default(true),
    hoverModel: z.boolean().default(true),
    hoverContext: z.boolean().default(true),
    hoverAge: z.boolean().default(true),
    hoverLastMessage: z.boolean().default(false),
    hoverCost: z.boolean().default(false),
  }),
});
export type OrbitSettings = typeof orbitSettings.schema._output;
export const DEFAULT_SETTINGS: OrbitSettings = orbitSettings.schema.parse({});
