import { io } from "socket.io-client";
import { useMultiplayerStore } from "../store/useMultiplayerStore.js";

// By default the client connects to the same origin as the page, and the Vite dev
// server proxies /socket.io to the Node server (see vite.config.js).
// In production, set VITE_SOCKET_URL to your server's https:// URL.
const SERVER_URL = import.meta.env.VITE_SOCKET_URL || undefined;

let socket = null;
let lastSentTime = 0;
const SEND_INTERVAL_MS = 50; // ~20 updates/sec to keep bandwidth & overhead predictable

export function connectMultiplayer(roomId = "default-room") {
  if (socket) return socket;

  const options = { transports: ["websocket"] };
  socket = SERVER_URL ? io(SERVER_URL, options) : io(options);

  socket.on("connect", () => {
    useMultiplayerStore.getState().setConnection(true, socket.id);
    socket.emit("join-room", { roomId });
  });

  socket.on("disconnect", () => {
    const store = useMultiplayerStore.getState();
    store.setConnection(false, null);
    store.clearRemotePlayers();
  });

  socket.on("player-state", ({ id, position, quaternion, color }) => {
    if (!id || id === socket.id) return;
    useMultiplayerStore
      .getState()
      .upsertRemotePlayer(id, { position, quaternion, color });
  });

  socket.on("player-left", ({ id }) => {
    if (!id) return;
    useMultiplayerStore.getState().removeRemotePlayer(id);
  });

  // Pass through only the fields that were actually sent. The store ignores
  // undefined values, so a partial update can no longer wipe detachedPartId.
  socket.on("object-state", (state) => {
    const { id, ...fields } = state || {};
    if (!id) return;
    useMultiplayerStore.getState().updateSharedObject(id, fields);
  });

  return socket;
}

export function emitLocalTransform(position, quaternion) {
  if (!socket || !socket.connected) return;
  if (!Array.isArray(position) || position.length !== 3) return;
  if (!Array.isArray(quaternion) || quaternion.length !== 4) return;

  const now = performance.now();
  if (now - lastSentTime < SEND_INTERVAL_MS) return;
  lastSentTime = now;

  socket.emit("player-state", {
    position,
    quaternion,
  });
}

export function emitSharedObjectUpdate(payload) {
  if (!socket || !socket.connected || !payload?.id) return;
  socket.emit("object-state", payload);
}
