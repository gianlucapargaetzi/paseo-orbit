import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { DEFAULT_SETTINGS, type OrbitSettings, orbitSettings } from "../shared/settings";

/** The stored settings, or the defaults until they are read. */
export function useOrbitSettings(): OrbitSettings {
  const state = useSettings(orbitSettings);
  return state.status === "ready" ? state.values : DEFAULT_SETTINGS;
}

type Switch = Exclude<keyof OrbitSettings, "hideIdle" | "keepMerged">;
const KEEP_MERGED: { label: string; value: OrbitSettings["keepMerged"] }[] = [
  { label: "Only the animation", value: "0" },
  { label: "2 minutes", value: "2" },
  { label: "15 minutes", value: "15" },
  { label: "1 hour", value: "60" },
  { label: "4 hours", value: "240" },
  { label: "1 day", value: "1440" },
];
const HIDE_IDLE: { label: string; value: OrbitSettings["hideIdle"] }[] = [
  { label: "Never", value: "0" },
  { label: "2 minutes", value: "2" },
  { label: "5 minutes", value: "5" },
  { label: "10 minutes", value: "10" },
  { label: "15 minutes", value: "15" },
  { label: "30 minutes", value: "30" },
  { label: "1 hour", value: "60" },
  { label: "4 hours", value: "240" },
  { label: "1 day", value: "1440" },
];

const SECTIONS: { title: string; rows: [Switch, string, string?][] }[] = [
  {
    title: "View",
    rows: [
      ["tools", "External tools", "A satellite beside a session while it calls a connector or MCP server."],
      ["perMachine", "One orbit per machine", "Off: everything circles in one orbit."],
      ["sparks", "Event sparks", "Work sent, finished, needs you, arrivals and departures."],
      ["flicker", "Activity flicker", "A soft flash when a session does something."],
      ["pullRequests", "Pull requests", "A diamond for each open, merged or closed pull request in the repositories of this host's workspaces."],
    ],
  },
  {
    title: "Summarise",
    rows: [
      ["summariseSubagents", "Subagents", "One small ring with a dot each, instead of a shape for each. Also for background tasks."],
      ["summariseTools", "Tool usage", "One small ring with a dot each, instead of a satellite for each."],
      ["summariseWorkflow", "Workflow subagents", "One small ring with an arc for each step, instead of a circle of diamonds."],
    ],
  },
  {
    title: "Shown on hover",
    rows: [
      ["hoverModel", "Model"],
      ["hoverContext", "Context used"],
      ["hoverAge", "Time since it started"],
      ["hoverLastMessage", "Time since your last message"],
      ["hoverCost", "Cost", "Only where the provider reports it."],
    ],
  },
];

export function OrbitSettingsScreen({ theme }: PluginSurfaceProps) {
  const state = useSettings(orbitSettings);
  if (state.status !== "ready")
    return (
      <Text style={{ color: theme.colors.foregroundMuted, padding: 16 }}>
        {state.status === "loading" ? "Loading…" : state.error}
      </Text>
    );
  const { values } = state;
  return (
    <>
      <SettingsSection title="Idle sessions">
        <SettingsCard>
          <SettingsSelect
            label="Hide when idle for"
            hint="A session comes back once it works again. Unread and waiting ones stay."
            value={values.hideIdle}
            options={HIDE_IDLE}
            onValueChange={(hideIdle) => void state.save({ ...values, hideIdle }, state.revision)}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="Pull requests">
        <SettingsCard>
          <SettingsSelect
            label="Keep merged pull requests for"
            hint="Then its diamond dissolves. Also for closed ones."
            value={values.keepMerged}
            options={KEEP_MERGED}
            onValueChange={(keepMerged) => void state.save({ ...values, keepMerged }, state.revision)}
          />
        </SettingsCard>
      </SettingsSection>
      {SECTIONS.map((section) => (
        <SettingsSection key={section.title} title={section.title}>
          <SettingsCard>
            {section.rows.map(([key, label, hint]) => (
              <SettingsSwitch
                key={key}
                label={label}
                hint={hint}
                value={values[key]}
                onValueChange={(value) => void state.save({ ...values, [key]: value }, state.revision)}
              />
            ))}
          </SettingsCard>
        </SettingsSection>
      ))}
    </>
  );
}
