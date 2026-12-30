// The page the phone app runs inside Paseo's HtmlFrame: the same engine as desktop, told what to
// draw by messages. Built into ./vendor/frame.js by scripts/frame.mjs.
import { createEngine } from "./engine.web";

declare const document: any;
declare const window: any;

const send = (message: unknown) => window.parent.postMessage(message, "*");

const engine = createEngine(document.getElementById("orbit"), {
  onDrill: (key) => send({ type: "drill", key }),
  onOpen: (node) => send({ type: "open", key: node.key }),
  onPull: (url) => send({ type: "pull", url }),
  // The phone answers a tap with a card, not by moving into the session.
  tapOpens: true,
});
window.addEventListener("message", (event: any) => {
  if (event.data?.type === "scene") engine.set(event.data.scene);
});
send({ type: "ready" });
