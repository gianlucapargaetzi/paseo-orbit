import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** How the orbit looks on this device. */
export const orbitSettings = defineSettings({
  id: "orbit",
  scope: "device",
  version: 1,
  schema: z.object({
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
