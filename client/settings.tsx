import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { DEFAULT_SETTINGS, type OrbitSettings, orbitSettings } from "../shared/settings";

/** The stored settings, or the defaults until they are read. */
export function useOrbitSettings(): OrbitSettings {
  const state = useSettings(orbitSettings);
  return state.status === "ready" ? state.values : DEFAULT_SETTINGS;
}

const SECTIONS: { title: string; rows: [keyof OrbitSettings, string, string?][] }[] = [
  {
    title: "View",
    rows: [
      ["perMachine", "One orbit per machine", "Off: everything circles in one orbit."],
      ["sparks", "Event sparks", "Work sent, finished, needs you, arrivals and departures."],
      ["flicker", "Activity flicker", "A soft flash when a session does something."],
      ["pullRequests", "Pull requests", "A diamond beside a workspace with a pull request. This host only."],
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
