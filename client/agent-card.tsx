// The phone's answer to a tap: talk to the agent without leaving the orbit. It sits at the
// top, so the keyboard never reaches it.
import { getPaseoClient, type PluginScreenProps, usePaseo } from "@getpaseo/plugin/client";
import { Icon, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, Pressable, Text, TextInput, View } from "react-native";
import { RequestView } from "./request";

const SLIDE_MS = 240;
const NATIVE = Platform.OS !== "web";
const ease = Easing.out(Easing.cubic);
const POLL_MS = 1500;
/** The name line and a one-line input, with their spacing. */
const BASE_HEIGHT = 104;
const DOTS: Record<string, string> = { waiting: "#ff6b6e", error: "#ff6b6e", working: "#7fdcff" };
/** What was typed and not sent, kept while the card is closed. */
const drafts = new Map<string, string>();

export type Picked = { serverId: string; agentId: string; name: string; state: string; waiting: boolean };

/** The text of the agent's latest answer. */
export function lastAnswer(items: { type: string; text?: string }[]): string {
  const parts: string[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.type === "assistant_message") parts.unshift(item.text ?? "");
    else if (parts.length) break;
  }
  return parts.join("").trim();
}

function Round(props: { icon: string; label: string; color: string; bg: string; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: props.bg }}
    >
      <Icon name={props.icon as any} size={18} color={props.color} />
    </Pressable>
  );
}

/** Fades and rises in; fades and sinks out once `gone`, then says so. */
function Rise(props: { gone: boolean; onGone?(): void; style?: object; children: ReactNode }) {
  const shown = useRef(new Animated.Value(0)).current;
  const done = useRef(props.onGone);
  done.current = props.onGone;
  useEffect(() => {
    const run = Animated.timing(shown, {
      toValue: props.gone ? 0 : 1,
      duration: SLIDE_MS,
      easing: ease,
      useNativeDriver: NATIVE,
    });
    run.start(({ finished }) => {
      if (finished && props.gone) done.current?.();
    });
    return () => run.stop();
  }, [props.gone, shown]);
  return (
    <Animated.View
      style={[
        props.style,
        { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }] },
      ]}
    >
      {props.children}
    </Animated.View>
  );
}

/** Unfolds to the height of what is in it, and folds away again. */
function Unfold(props: { open: boolean; onFolded(): void; children: ReactNode }) {
  const [content, setContent] = useState(0);
  const height = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const folded = useRef(props.onFolded);
  folded.current = props.onFolded;
  useEffect(() => {
    const to = { duration: SLIDE_MS, easing: ease, useNativeDriver: false };
    const run = Animated.parallel([
      Animated.timing(height, { toValue: props.open ? content : 0, ...to }),
      Animated.timing(opacity, { toValue: props.open ? 1 : 0, ...to }),
    ]);
    run.start(({ finished }) => {
      if (finished && !props.open) folded.current();
    });
    return () => run.stop();
  }, [props.open, content, height, opacity]);
  return (
    <Animated.View style={{ height, opacity, overflow: "hidden" }}>
      {/* Taken out of the flow, so it has its full height while the fold is still closed. */}
      <View style={{ position: "absolute", left: 0, right: 0, top: 0 }} onLayout={(event) => setContent(event.nativeEvent.layout.height)}>
        {props.children}
      </View>
    </Animated.View>
  );
}

export function AgentCard({
  picked,
  screenHost,
  theme,
  room,
  closing,
  onHeight,
  onClose,
  onGone,
  onOpenChat,
}: {
  picked: Picked;
  screenHost: string;
  theme: PluginScreenProps["theme"];
  /** Height of the area the card lies over, so the orbit always keeps a part of it. */
  room: number;
  closing: boolean;
  /** How much of the orbit is covered, as a negative number: it is at the top. */
  onHeight(height: number): void;
  onClose(): void;
  onGone(): void;
  onOpenChat(): void;
}) {
  const paseo = usePaseo();
  const agent = () =>
    (picked.serverId === screenHost ? paseo : getPaseoClient(picked.serverId)).agents.ref(picked.agentId);
  const key = `${picked.serverId}/${picked.agentId}`;
  const [draft, setDraft] = useState(drafts.get(key) ?? "");
  const [fieldHeight, setFieldHeight] = useState(36);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [requests, setRequests] = useState<any[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  /** The text stays while it fades out. */
  const [folding, setFolding] = useState(false);
  /** Height of what is shown besides the name and the input; typing does not change it. */
  const [extras, setExtras] = useState(0);
  const poll = useRef<() => Promise<void>>(async () => {});
  poll.current = async () => {
    const ref = agent();
    await ref.refresh();
    setRequests([...(ref.pendingPermissions ?? [])]);
  };
  useEffect(() => {
    const run = () => void poll.current().catch(() => {});
    run();
    const timer = setInterval(run, POLL_MS);
    return () => clearInterval(timer);
  }, [key]);
  useEffect(() => onHeight(-(BASE_HEIGHT + extras)), [extras]);

  const type = (text: string) => {
    drafts.set(key, text);
    setDraft(text);
    setNote("");
    if (!text) setFieldHeight(36);
  };
  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      // A running agent gets it after its turn, without being interrupted.
      await agent().send(text, { activeTurnBehavior: "queue" });
      type("");
      setNote(picked.state === "working" ? "Queued" : "Sent");
    } catch (error) {
      setNote(`Not sent: ${error instanceof Error ? error.message : String(error)}`);
    }
    setBusy(false);
  };
  const respond = async (requestId: string, response: any) => {
    setBusy(true);
    try {
      await agent().respondToPermission({ requestId, response });
      setRequests((all) => all.filter((r) => r.id !== requestId));
      setNote("");
    } catch (error) {
      setNote(`Answer not sent: ${error instanceof Error ? error.message : String(error)}`);
    }
    setBusy(false);
  };
  const toggle = async () => {
    if (message === "") return setMessage(null);
    if (message !== null && !folding) return setFolding(true);
    setFolding(false);
    // Empty while loading; it unfolds once, when the text is there.
    setMessage("");
    const text = await agent()
      .timeline.refetch({ direction: "tail", limit: 60 })
      .then(
        (page: any) => lastAnswer((page.entries ?? []).map((e: any) => e.item)) || "No answer yet.",
        () => "The message could not be read.",
      );
    // Closed again while it was loading.
    setMessage((current) => (current === null ? null : text));
  };

  const { foreground, foregroundMuted, surface0, surface1 } = theme.colors;
  const request = requests[0];
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, top: 0 }}>
      <Rise gone={closing} onGone={onGone} style={{ paddingHorizontal: 10, paddingTop: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open chat"
            onPress={onOpenChat}
            style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, backgroundColor: surface1, borderRadius: 15, paddingHorizontal: 11, paddingVertical: 6 }}
          >
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: DOTS[picked.state] ?? (picked.waiting ? DOTS.waiting! : foregroundMuted) }} />
            <Text numberOfLines={1} style={{ color: foreground, fontSize: 12, flexShrink: 1 }}>{picked.name}</Text>
          </Pressable>
          <View style={{ flex: 1 }} />
          <Round icon="MessageSquareText" label="Last message" bg={message !== null && !folding ? (theme.colors.surface2 ?? surface0) : surface1} color={foreground} onPress={() => void toggle()} />
          <Round icon="X" label="Close" bg={surface1} color={foreground} onPress={onClose} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-end", backgroundColor: surface1, borderRadius: 23, padding: 5 }}>
          <TextInput
            value={draft}
            onChangeText={type}
            multiline
            placeholder={picked.state === "working" ? "Queue a message…" : "Message…"}
            placeholderTextColor={foregroundMuted}
            onContentSizeChange={(event) => setFieldHeight(Math.min(120, Math.max(36, event.nativeEvent.contentSize.height)))}
            style={{
              flex: 1,
              color: foreground,
              fontSize: 16,
              lineHeight: 20,
              paddingHorizontal: 10,
              paddingTop: 8,
              paddingBottom: 8,
              minHeight: 36,
              maxHeight: 120,
              // The browser's text area does not grow by itself.
              ...(Platform.OS === "web" ? { height: fieldHeight, outlineStyle: "none" as any } : {}),
            }}
          />
          {draft.trim() ? (
            <Round icon="ArrowUp" label="Send" bg="#20744a" color="#fafafa" onPress={() => void send()} />
          ) : null}
        </View>
        {/* Outside the flow, so that what unfolds is measured apart from the input. */}
        <View onLayout={(event) => setExtras(event.nativeEvent.layout.height)}>
          {note ? <Text style={{ color: foregroundMuted, fontSize: 12, paddingHorizontal: 12, paddingTop: 4 }}>{note}</Text> : null}
          {request ? (
            <View style={{ marginTop: 6, borderRadius: 18, overflow: "hidden", backgroundColor: surface1 }}>
              <ScrollView style={{ maxHeight: Math.max(160, room * 0.5) }} contentContainerStyle={{ padding: 12 }} keyboardShouldPersistTaps="handled">
                <RequestView key={request.id} request={request} theme={theme} busy={busy} respond={(response) => void respond(request.id, response)} />
              </ScrollView>
            </View>
          ) : null}
          {message !== null ? (
            <Unfold
              open={message !== "" && !folding}
              onFolded={() => {
                if (!folding) return;
                setMessage(null);
                setFolding(false);
              }}
            >
              {message ? (
                <View style={{ marginTop: 6, borderRadius: 16, overflow: "hidden", backgroundColor: surface0 }}>
                  <ScrollView style={{ maxHeight: Math.min(220, Math.max(80, room * 0.22)) }} contentContainerStyle={{ padding: 12 }}>
                    <Markdown>{message}</Markdown>
                  </ScrollView>
                </View>
              ) : null}
            </Unfold>
          ) : null}
        </View>
      </Rise>
    </View>
  );
}

/** A workspace with nothing to talk to yet. */
export function EmptyCard({ name, theme, closing, onHeight, onClose, onGone, onOpen }: {
  name: string;
  theme: PluginScreenProps["theme"];
  closing: boolean;
  onHeight(height: number): void;
  onClose(): void;
  onGone(): void;
  onOpen(): void;
}) {
  const { foreground, foregroundMuted, surface1 } = theme.colors;
  useEffect(() => onHeight(-BASE_HEIGHT), []);
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, top: 0 }}>
      <Rise gone={closing} onGone={onGone} style={{ paddingHorizontal: 10, paddingTop: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: surface1, borderRadius: 23, paddingVertical: 5, paddingLeft: 16, paddingRight: 5 }}>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: foreground, fontSize: 14 }}>{name}</Text>
            <Text style={{ color: foregroundMuted, fontSize: 12 }}>No session yet</Text>
          </View>
          <Round icon="SquareArrowOutUpRight" label="Open workspace" bg="transparent" color={foreground} onPress={onOpen} />
          <Round icon="X" label="Close" bg="transparent" color={foreground} onPress={onClose} />
        </View>
      </Rise>
    </View>
  );
}
