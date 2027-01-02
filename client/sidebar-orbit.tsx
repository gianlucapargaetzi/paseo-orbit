import { openExternalUrl, type PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, Platform, View } from "react-native";
import { createEngine, type Engine } from "./engine.web";
import { clampHeight, saveHeight, savedHeight } from "./height";
import { mailOf } from "./mail";
import { mobileOf } from "./mobile";
import { buildTree, dropFinished, dropMerged, needingYou, seenWorking, sidebarShapes } from "./model";
import { withFates } from "./opened";
import { useOrbitSettings } from "./settings";
import { createSky } from "./sky.web";
import { starsToday } from "./day";
import { useHostData } from "./useHostData";

/** The orbit, always in the sidebar: what is active now. */
export function SidebarOrbit({ host, currentScreen, openScreen }: PluginSidebarItemProps) {
  // The full screen shows the same, so the small one steps aside.
  if (Platform.OS !== "web" || currentScreen?.screenId === "orbit") return null;
  return <Mini screenHost={host.id} openScreen={openScreen} />;
}

function Mini({
  screenHost,
  openScreen,
}: {
  screenHost: string;
  openScreen: PluginSidebarItemProps["openScreen"];
}) {
  const { hosts, mobile } = useHostData(screenHost);
  const settings = useOrbitSettings();
  const view = useRef<View>(null);
  const sky = useRef<View>(null);
  const night = useRef<ReturnType<typeof createSky> | null>(null);
  const engine = useRef<Engine | null>(null);
  const go = useRef(openScreen);
  go.current = openScreen;
  const [height, setHeight] = useState(savedHeight);
  const latest = useRef(height);
  latest.current = height;
  // The view sits at the bottom, so dragging its top edge up makes it taller.
  const drag = useMemo(() => {
    let from = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        from = latest.current;
      },
      onPanResponderMove: (_, gesture) => setHeight(clampHeight(from - gesture.dy)),
      onPanResponderRelease: () => saveHeight(latest.current),
      onPanResponderTerminationRequest: () => false,
    });
  }, []);

  /** How long a merged pull request stays, in milliseconds. */
  const keep = (Number(settings.keepMerged) || 3) * 60_000;
  const all = useMemo(
    () => withFates((fates) => dropMerged(dropFinished(buildTree(hosts, screenHost), seenWorking, Date.now()), fates, { pulls: settings.pullRequests })),
    [hosts, screenHost, settings.pullRequests],
  );
  const scene = useMemo(() => {
    const { bodies, center } = sidebarShapes(all, keep, Number(settings.hideIdle) * 60_000, Date.now(), settings.pullRequests);
    return {
      bodies,
      center,
      settings,
      // From the whole tree, as on the full screen.
      mail: mailOf(all),
      mobile: mobileOf(mobile, needingYou(all).filter((node) => node.state === "waiting").length),
      busy: (center ? [center] : bodies).some((node) => node.state === "working"),
    };
  }, [all, settings, mobile]);

  useEffect(() => {
    const show = (params?: Record<string, string>) =>
      go.current({
        screenId: "orbit",
        // `at` tells a second click on the same session from the first.
        ...(params ? { params: { ...params, at: String(Date.now()) } } : {}),
      });
    engine.current = createEngine(
      view.current,
      {
        onDrill: (focus) => show({ focus }),
        onOpen: (node) => show({ open: node.key }),
        onBackground: () => show(),
        onPull: (url) => void openExternalUrl(url),
      },
      true,
    );
    return () => engine.current?.destroy();
  }, []);
  useEffect(() => engine.current?.set(scene), [scene]);
  useEffect(() => {
    night.current = createSky(sky.current);
    return () => night.current?.destroy();
  }, []);
  // The whole tree, so what finishes while hidden from the orbit counts too.
  useEffect(() => night.current?.earned(starsToday(buildTree(hosts, screenHost))), [hosts, screenHost]);

  return (
    // Out to the sidebar's edges, so the sky has no border at the sides.
    <View style={{ marginHorizontal: -8 }}>
      {/* Starts above the view: the fade lies under the end of the list. */}
      <View ref={sky} pointerEvents="none" style={{ position: "absolute", top: -56, bottom: -8, left: 0, right: 0 }} />
      <View
        {...drag.panHandlers}
        accessibilityLabel="Drag to resize the orbit"
        style={{ height: 14, alignItems: "center", justifyContent: "center", cursor: "ns-resize" } as any}
      >
        <View style={{ width: 44, height: 4, borderRadius: 2, backgroundColor: "#8b93a5" }} />
      </View>
      <View ref={view} style={{ height }} />
    </View>
  );
}
