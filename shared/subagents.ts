import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** The provider subagents the daemon knows for these agents. Plugin SDK 0.22.4 has no call for it. */
export const subagentsRpc = defineRpc({
  name: "subagents.list",
  input: z.object({ agentIds: z.array(z.string()) }),
  output: z.object({
    agents: z.record(
      z.string(),
      z.array(z.object({ id: z.string(), label: z.string(), running: z.boolean(), workflow: z.boolean() })),
    ),
    /** The pull requests each agent or one of its subagents opened. */
    created: z.record(z.string(), z.array(z.string())),
  }),
});
