import type { PluginComposerPillItemProps } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { Platform, View } from "react-native";
import { mark } from "./current";

/** Draws nothing: tells the orbit which chat this is. */
export function ChatMarker({ host, agentId }: PluginComposerPillItemProps) {
  const element = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== "web" || !element.current) return;
    return mark(element.current, `${host.id}:${agentId}`);
  }, [host.id, agentId]);
  return <View ref={element} style={{ width: 0, height: 0 }} />;
}
