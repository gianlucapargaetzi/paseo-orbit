// The orbit in the phone app, which has no canvas of its own.
import { openExternalUrl } from "@getpaseo/plugin/client";
import { HtmlFrame, type HtmlFrameHandle } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import type { Scene } from "./engine.web";
import { FRAME_HTML } from "./vendor/frame";

export function OrbitFrame(props: {
  scene: Scene;
  onDrill(key: string): void;
  onOpen(key: string): void;
}) {
  const frame = useRef<HtmlFrameHandle>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (ready) frame.current?.postMessage({ type: "scene", scene: props.scene });
  }, [ready, props.scene]);

  if (!HtmlFrame)
    return <Text style={{ color: "#c9d1e0", padding: 24 }}>Update the Paseo app to see the orbit.</Text>;
  return (
    <>
      {error ? <Text style={{ color: "#ff8a8c", paddingHorizontal: 12 }}>{error}</Text> : null}
      <HtmlFrame
        ref={frame}
        html={FRAME_HTML}
        fill
        scrollEnabled={false}
        onError={(event) => setError(event.message)}
        onMessage={(message: any) => {
          if (message?.type === "ready") setReady(true);
          if (message?.type === "drill") props.onDrill(message.key);
          if (message?.type === "open") props.onOpen(message.key);
          if (message?.type === "pull") void openExternalUrl(String(message.url));
        }}
      />
    </>
  );
}
