import type { PluginServerContext } from "@getpaseo/plugin/server";
import { closeSubagents, listPulls, listSubagents } from "./server/subagents";
import { pullsRpc } from "./shared/pulls";
import { subagentsRpc } from "./shared/subagents";

export default function contribute(server: PluginServerContext) {
  server.handle(subagentsRpc, listSubagents);
  server.handle(pullsRpc, listPulls);
  return () => closeSubagents();
}
