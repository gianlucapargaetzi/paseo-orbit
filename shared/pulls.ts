import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

const pull = z.object({
  repo: z.string(),
  number: z.number(),
  title: z.string(),
  /** `open`, `draft`, `merged` or `closed`. */
  state: z.string(),
  /** `success`, `failure`, `pending` or `none`. */
  checks: z.string(),
  url: z.string(),
  branch: z.string(),
  /** The issues of its repository it closes, as GitHub links them. */
  closes: z.array(z.number()).optional(),
  /** When it was merged or closed. */
  doneAt: z.number().optional(),
});
export type RepoPull = z.infer<typeof pull>;

/**
 * The pull requests of every GitHub repository in or directly under these directories, asked on
 * this host: open ones, and those merged or closed in the last day.
 */
export const pullsRpc = defineRpc({
  name: "pulls.list",
  /** `merged`: addresses of those the app knows to be merged, so an older list is not relied on. */
  input: z.object({ directories: z.array(z.string()), merged: z.array(z.string()).optional() }),
  output: z.object({
    pulls: z.array(pull),
    /** The latest merged and closed ones, however old: no titles or checks. */
    ended: z.array(pull),
    /** What is checked out in a directory that is itself a repository. */
    checkouts: z.record(z.string(), z.object({ repo: z.string(), branch: z.string() })),
  }),
});
