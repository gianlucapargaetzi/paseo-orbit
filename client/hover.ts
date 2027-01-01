// The lines of a hover card that the settings choose.
import type { OrbitSettings } from "../shared/settings";
import type { Node } from "./model";

export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.floor(minutes / 1440)} days`;
}

export function details(node: Node, show: OrbitSettings, now = Date.now()): string[] {
  const info = node.info;
  if (!info) return [];
  const lines: string[] = [];
  if (show.hoverModel && info.model) lines.push(info.model.replace(/^claude-/, ""));
  if (show.hoverContext && info.contextUsed && info.contextMax)
    lines.push(
      `context ${Math.round(info.contextUsed / 1000)}k · ${Math.round((info.contextUsed / info.contextMax) * 100)}%`,
    );
  if (show.hoverAge && info.createdAt) lines.push(`started ${ago(info.createdAt, now)} ago`);
  if (show.hoverLastMessage && info.lastUserAt) lines.push(`your last message ${ago(info.lastUserAt, now)} ago`);
  if (show.hoverCost && info.cost) lines.push(`$${info.cost.toFixed(2)}`);
  for (const pull of node.pulls ?? []) lines.push(`PR #${pull.number ?? "?"} ${pull.state} · checks ${pull.checks}${pull.building ? " · workflow running" : ""}`);
  return lines;
}
