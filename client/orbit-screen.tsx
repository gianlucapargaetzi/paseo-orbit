import { openExternalUrl, type PluginScreenProps } from "@getpaseo/plugin/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { AgentCard, EmptyCard } from "./agent-card";
import { createEngine, type Engine } from "./engine.web";
import { OrbitFrame } from "./orbit-frame";
import { mailOf } from "./mail";
import { mobileOf } from "./mobile";
import { useBottomGap } from "./phone";
import {
  buildTree,
  countStates,
  dropFinished,
  dropDonePulls, dropIdle,
  dropMerged,
  type Node,
  onlyActive,
  pathTo,
  seenWorking,
  type Target,
  needingYou,
} from "./model";
import { withFates } from "./opened";
import { useOrbitSettings } from "./settings";
import { useHostData } from "./useHostData";
import { starsToday } from "./day";

export function OrbitScreen({ navigation, host, params, theme, layout }: PluginScreenProps) {
  return (
    <Orbit navigation={navigation} screenHost={host.id} params={params} theme={theme} compact={layout.compact} />
  );
}

function Chip(props: { title: string; active?: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: props.active ? "#7fdcff" : "#2a3350",
      }}
    >
      <Text numberOfLines={1} style={{ color: "#c9d1e0", fontSize: 12, maxWidth: 240 }}>
        {props.title}
      </Text>
    </Pressable>
  );
}

function Orbit({
  navigation,
  screenHost,
  params,
  theme,
  compact,
}: {
  navigation: PluginScreenProps["navigation"];
  screenHost: string;
  /** From the sidebar view: `focus` a node, or `open` one. */
  params: PluginScreenProps["params"];
  theme: PluginScreenProps["theme"];
  compact: boolean;
}) {
  const { hosts, unreachable, mobile } = useHostData(screenHost);
  const settings = useOrbitSettings();
  /** undefined until the user picks: everything. */
  const [focus, setFocus] = useState<string | null | undefined>(undefined);
  const [showInactive, setShowInactive] = useState(true);
  const view = useRef<View>(null);
  const engine = useRef<Engine | null>(null);
  const area = useRef<View>(null);
  const { gap, measure } = useBottomGap(area);
  const nav = useRef(navigation);
  nav.current = navigation;

  /** How long a merged pull request stays, in milliseconds. */
  const keep = (Number(settings.keepMerged) || 3) * 60_000;
  const all = useMemo(
    () => withFates((fates) => dropMerged(dropFinished(buildTree(hosts, screenHost), seenWorking, Date.now()), fates, { pulls: settings.pullRequests })),
    [hosts, screenHost, settings.pullRequests],
  );
  const fresh = useMemo(
    () => dropIdle(dropDonePulls(all, keep, Date.now(), settings.pullRequests), Number(settings.hideIdle) * 60_000, Date.now()),
    [all, settings.hideIdle, settings.keepMerged, settings.pullRequests],
  );
  const tree = useMemo(() => (showInactive ? fresh : onlyActive(fresh)), [fresh, showInactive]);
  const path = pathTo(tree, focus ?? null);
  const center = path[path.length - 1] ?? null;
  // Today's constellation, counted from the whole tree like in the sidebar.
  const stars = useMemo(() => starsToday(buildTree(hosts, screenHost)), [hosts, screenHost]);
  const scene = useMemo(() => {
    const bodies = center ? center.children : tree;
    return {
      bodies,
      center,
      settings,
      stars,
      // From the whole tree: a lead not drawn just has no end to fly to.
      mail: mailOf(all),
      mobile: mobileOf(mobile, needingYou(all).filter((node) => node.state === "waiting").length),
      busy: center
        ? center.state === "working"
        : bodies.some((b) => b.state === "working"),
    };
  }, [all, tree, center, settings, stars, mobile]);

  const openTarget = ({ serverId, agentId, workspaceId }: Target) => {
    if (agentId) nav.current?.openAgent({ agentId, serverId });
    else if (workspaceId) nav.current?.openWorkspace({ workspaceId, serverId });
  };
  /** On a phone a tap shows a card to talk to the agent, instead of opening its chat. */
  const [pickedKey, setPicked] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [cardHeight, setCardHeight] = useState(0);
  const [room, setRoom] = useState(600);
  const open = (node: Node) => {
    // Nothing to talk to: say so, instead of jumping away to the workspace.
    if ((framed || compact) && (node.open.agentId || !node.children.length)) {
      setClosing(false);
      setPicked(node.key);
    } else openTarget(node.open);
  };
  // The engine keeps the handler it was made with, so it reads the current one.
  const opener = useRef(open);
  opener.current = open;
  const picked = pickedKey ? (pathTo(all, pickedKey).pop() ?? null) : null;
  /** What the card covers (negative: at the top); the orbit glides out of its way. */
  const inset = picked && !closing ? cardHeight : 0;
  const shown = useMemo(() => ({ ...scene, inset }), [scene, inset]);
  /** The phone app draws inside a frame; desktop and web draw on the page. */
  const framed = Platform.OS !== "web";

  useEffect(() => {
    // On web a View ref is its DOM element.
    if (framed) return;
    engine.current = createEngine(view.current, {
      onDrill: setFocus,
      onPull: (url) => void openExternalUrl(url),
      onOpen: (node) => opener.current(node),
      onBackground: () => setClosing(true),
      tapOpens: compact,
    });
    return () => engine.current?.destroy();
  }, [compact]);
  useEffect(() => engine.current?.set(shown), [shown, compact]);

  useEffect(() => {
    if (params.focus) setFocus(params.focus);
  }, [params.focus]);
  // The sidebar cannot navigate to a session itself, so it asks this screen to.
  const opened = useRef<string | null>(null);
  useEffect(() => {
    const request = `${params.open} ${params.at}`;
    if (!params.open || opened.current === request) return;
    const node = pathTo(all, params.open).pop();
    if (!node) return;
    opened.current = request;
    open(node);
  }, [params.open, params.at, all]);

  const counts = countStates(tree);
  const summary = [
    counts.waiting ? `${counts.waiting} need you` : "",
    counts.error ? `${counts.error} failed` : "",
    `${counts.working} working`,
    `${counts.idle} idle`,
    counts.inactive ? `${counts.inactive} not active` : "",
    countStates(all).idle + countStates(all).inactive > countStates(fresh).idle + countStates(fresh).inactive
      ? `${countStates(all).idle + countStates(all).inactive - countStates(fresh).idle - countStates(fresh).inactive} long idle hidden`
      : "",
    unreachable.length ? `unreachable: ${unreachable.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <View style={{ flex: 1, backgroundColor: "#060a1c" }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 12, alignItems: "center" }}>
        <Chip title="All" active={!center} onPress={() => setFocus(null)} />
        {path.map((node) => (
          <Chip
            key={node.key}
            title={node.name}
            active={node === center}
            onPress={() => setFocus(node.key)}
          />
        ))}
        {center ? <Chip title="Open ↗" onPress={() => open(center)} /> : null}
        <Chip
          title={showInactive ? "Hide inactive" : "Show inactive"}
          onPress={() => setShowInactive((value) => !value)}
        />
        <Text style={{ color: "#949ca8", fontSize: 12 }}>{summary}</Text>
      </View>
      {/* The inner view reaches down over Paseo's strip under the screen. */}
      <View
        ref={area}
        collapsable={false}
        style={{ flex: 1 }}
        onLayout={(event) => {
          setRoom(event.nativeEvent.layout.height);
          measure();
        }}
      >
      <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: -gap }}>
      {framed ? (
        <OrbitFrame
          scene={shown}
          onDrill={setFocus}
          onOpen={(key) => {
            const node = pathTo(all, key).pop();
            if (node) open(node);
          }}
        />
      ) : (
        <View ref={view} style={{ flex: 1 }} />
      )}
      {picked?.open.agentId ? (
        <AgentCard
          key={picked.key}
          picked={{
            serverId: picked.open.serverId,
            agentId: picked.open.agentId,
            name: picked.name,
            state: picked.reason ?? picked.state,
            waiting: picked.state === "waiting",
          }}
          screenHost={screenHost}
          theme={theme}
          room={room}
          closing={closing}
          onHeight={setCardHeight}
          onClose={() => setClosing(true)}
          onGone={() => {
            setPicked(null);
            setClosing(false);
            setCardHeight(0);
          }}
          onOpenChat={() => openTarget(picked.open)}
        />
      ) : picked ? (
        <EmptyCard
          key={picked.key}
          name={picked.name}
          theme={theme}
          closing={closing}
          onHeight={setCardHeight}
          onClose={() => setClosing(true)}
          onGone={() => {
            setPicked(null);
            setClosing(false);
            setCardHeight(0);
          }}
          onOpen={() => openTarget(picked.open)}
        />
      ) : null}
      </View>
      </View>
    </View>
  );
}
