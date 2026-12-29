// How browsers in a room find and talk to each other: PeerJS, whose free service only
// introduces them. What they say afterwards goes straight between them, encrypted.

const SOURCE = "https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js";
const INTEGRITY = "sha384-x0YgkOr/3UOZP2CRDxGW9e0Q+2Qjyr3uJrm4xU32Y7ZCNAo7Cc7bjhrZMi/dwczu";
const PATIENCE = 12000;

let loading = null;
function loadPeer() {
  loading ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    Object.assign(script, { src: SOURCE, integrity: INTEGRITY, crossOrigin: "anonymous" });
    script.onload = () => resolve(window.Peer);
    script.onerror = () => { loading = null; script.remove(); reject(new Error("Couldn't load what rooms need. Check your connection.")); };
    document.head.append(script);
  });
  return loading;
}

const address = (code) => `the-vinyl-room-${code}`;
const problem = (error) => Object.assign(new Error(error?.message || "The room can't be reached."), { kind: error?.type === "peer-unavailable" ? "nobody" : error?.type || "network" });

/** Opens this browser's own line to the introductions service. */
async function open(id) {
  const Peer = await loadPeer();
  const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
  await new Promise((resolve, reject) => {
    const late = setTimeout(() => { peer.destroy(); reject(problem()); }, PATIENCE);
    peer.once("open", () => { clearTimeout(late); resolve(); });
    peer.once("error", (error) => { clearTimeout(late); peer.destroy(); reject(problem(error)); });
  });
  // Those already in the room stay connected without it, but newcomers can't get in.
  peer.on("disconnected", () => { if (!peer.destroyed) setTimeout(() => { if (!peer.destroyed && peer.disconnected) peer.reconnect(); }, 2000); });
  addEventListener("pagehide", () => peer.destroy(), { once: true });
  return peer;
}

function wrap(connection, onEnd = () => {}) {
  let ended = false;
  const endings = [];
  const end = () => { if (ended) return; ended = true; onEnd(); endings.forEach((f) => f()); };
  connection.on("close", end);
  connection.on("error", end);
  return {
    send: (message) => { if (connection.open) connection.send(message); },
    onMessage: (listen) => connection.on("data", listen),
    onClose: (listen) => endings.push(listen),
    close: () => { setTimeout(() => connection.close(), 60); end(); } // let a last word get out
  };
}

export const network = {
  async join(code) {
    const peer = await open();
    try {
      const connection = peer.connect(address(code), { reliable: true, serialization: "json" });
      await new Promise((resolve, reject) => {
        const late = setTimeout(() => reject(problem()), PATIENCE);
        connection.once("open", () => { clearTimeout(late); resolve(); });
        peer.on("error", (error) => { clearTimeout(late); reject(problem(error)); });
      });
      return wrap(connection, () => setTimeout(() => peer.destroy(), 200));
    } catch (error) {
      peer.destroy();
      throw error;
    }
  },
  async host(code) {
    const peer = await open(address(code));
    const endings = [];
    peer.on("close", () => endings.forEach((f) => f()));
    return {
      onGuest: (greet) => peer.on("connection", (connection) => connection.once("open", () => greet(wrap(connection)))),
      onClose: (listen) => endings.push(listen),
      close: () => { endings.length = 0; setTimeout(() => peer.destroy(), 150); }
    };
  }
};
