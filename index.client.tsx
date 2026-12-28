import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { ChatMarker } from "./client/chat-marker";
import { OrbitScreen } from "./client/orbit-screen";
import { OrbitSettingsScreen } from "./client/settings";
import { SidebarOrbit } from "./client/sidebar-orbit";

function OrbitItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Orbit"
      active={currentScreen?.screenId === "orbit"}
      onPress={() => openScreen({ screenId: "orbit" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "orbit", title: "Orbit", Component: OrbitScreen });
  client.addSidebarHeaderItem({ id: "orbit", title: "Orbit", Component: OrbitItem });
  client.addSidebarFooterItem({ id: "overview", title: "Orbit overview", Component: SidebarOrbit });
  client.addComposerPillItem({ id: "marker", title: "Orbit: mark open chat", Component: ChatMarker });
  client.addSettingsScreen({ id: "settings", title: "Orbit", icon: "Orbit", Component: OrbitSettingsScreen });
  return () => {};
}
