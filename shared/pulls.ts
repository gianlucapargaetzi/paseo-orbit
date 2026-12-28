import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** The pull request of each directory's branch, on this host. */
export const pullsRpc = defineRpc({
  name: "pulls.list",
  input: z.object({ directories: z.array(z.string()) }),
  output: z.object({
    pulls: z.record(
      z.string(),
      z.object({ number: z.number().optional(), title: z.string(), checks: z.string(), state: z.string() }),
    ),
  }),
});
