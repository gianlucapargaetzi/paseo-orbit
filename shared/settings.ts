import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** How the orbit looks on this device. */
export const orbitSettings = defineSettings({
  id: "orbit",
  scope: "device",
  version: 1,
  schema: z.object({
    /** Minutes a merged or closed pull request stays; "0" only as long as its animation. */
    keepMerged: z.enum(["0", "2", "15", "60", "240", "1440"]).default("60"),
    hideIdle: z.enum(["0", "2", "5", "10", "15", "30", "60", "240", "1440"]).default("60"),
    tools: z.boolean().default(true),
    /** Each kind is drawn as one small ring instead of in full, at every size. */
    summariseSubagents: z.boolean().default(true),
    summariseTools: z.boolean().default(true),
    summariseWorkflow: z.boolean().default(true),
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
