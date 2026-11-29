import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer } from "http";
import { Server } from "socket.io";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT) || 3001;

// Comma-separated list, e.g. ALLOWED_ORIGINS=https://myapp.com,https://staging.myapp.com
// Leave empty in development to allow any origin.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const MAX_OBJECTS_PER_ROOM = 100;
const PLAYER_MIN_INTERVAL_MS = 25; // client sends every ~50ms
const OBJECT_MIN_INTERVAL_MS = 20;

const PLAYER_COLORS = [
  "#4ecdc4",
  "#ff6b6b",
  "#ffd166",
  "#a78bfa",
  "#34d399",
  "#f472b6",
  "#60a5fa",
  "#fb923c",
];
let colorCounter = 0;

const app = express();
app.get("/health", (_req, res) => res.json({ ok: true }));

// In production, serve the built frontend (npm run build -> ./dist) from this same server.
// App and multiplayer then share one HTTPS origin: one link, no CORS, no VITE_SOCKET_URL.
const distDir = path.join(__dirname, "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method !== "GET") return next();
    res.sendFile(path.join(distDir, "index.html"));
  });
}

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : true,
  },
});

// roomId -> Map<objectId, objectState>
const roomObjects = new Map();

/* ----------------------------- helpers ----------------------------- */

const isNum = (n) => typeof n === "number" && Number.isFinite(n);
const isVec = (arr, len) =>
  Array.isArray(arr) && arr.length === len && arr.every(isNum);
const isValidId = (id) =>
  typeof id === "string" && id.length > 0 && id.length <= 64;

function getRoomObjectMap(roomId) {
  if (!roomObjects.has(roomId)) {
    roomObjects.set(roomId, new Map());
  }
  return roomObjects.get(roomId);
}

// Returns true if enough time has passed since the last event of this kind.
function allow(socket, key, minMs) {
  const now = Date.now();
  const last = socket.data.lastEvent?.[key] || 0;
  if (now - last < minMs) return false;
  socket.data.lastEvent = { ...socket.data.lastEvent, [key]: now };
  return true;
}

// If this socket was holding a detached part, release it for everyone.
function releaseOwnedLocks(roomId, socketId) {
  const objMap = roomObjects.get(roomId);
  if (!objMap) return;
  for (const [objectId, state] of objMap.entries()) {
    if (state.ownerId === socketId && state.detachedPartId) {
      const next = { ...state, detachedPartId: null };
      objMap.set(objectId, next);
      io.to(roomId).emit("object-state", next);
    }
  }
}

function cleanupRoomIfEmpty(roomId) {
  if (!io.sockets.adapter.rooms.has(roomId)) {
    roomObjects.delete(roomId);
    console.log(`Room ${roomId} is empty, state cleared`);
  }
}

function leaveCurrentRoom(socket) {
  const roomId = socket.data.roomId;
  if (!roomId) return;

  socket.leave(roomId);
  socket.data.roomId = null;

  releaseOwnedLocks(roomId, socket.id);
  io.to(roomId).emit("player-left", { id: socket.id });
  cleanupRoomIfEmpty(roomId);
}

/* ---------------------------- connection --------------------------- */

io.on("connection", (socket) => {
  console.log("Connected:", socket.id);
  socket.data.color = PLAYER_COLORS[colorCounter++ % PLAYER_COLORS.length];

  socket.on("join-room", (payload) => {
    const roomId = payload?.roomId;
    if (!isValidId(roomId)) return;
    if (socket.data.roomId === roomId) return;

    leaveCurrentRoom(socket);

    socket.join(roomId);
    socket.data.roomId = roomId;
    console.log(`${socket.id} joined ${roomId}`);

    // Send existing shared object states (including detachedPartId) to the newcomer
    const objMap = roomObjects.get(roomId);
    if (objMap) {
      for (const state of objMap.values()) {
        socket.emit("object-state", state);
      }
    }
  });

  socket.on("player-state", (data) => {
    const roomId = socket.data.roomId;
    if (!roomId || !data || typeof data !== "object") return;
    if (!isVec(data.position, 3) || !isVec(data.quaternion, 4)) return;
    if (!allow(socket, "player", PLAYER_MIN_INTERVAL_MS)) return;

    socket.to(roomId).emit("player-state", {
      id: socket.id,
      position: data.position,
      quaternion: data.quaternion,
      color: socket.data.color, // assigned by the server, not trusted from the client
    });
  });

  socket.on("object-state", (data) => {
    const roomId = socket.data.roomId;
    if (!roomId || !data || typeof data !== "object") return;
    if (!isValidId(data.id)) return;
    if (!allow(socket, "object", OBJECT_MIN_INTERVAL_MS)) return;

    // Only accept known, well-formed fields
    const patch = {};
    if (isVec(data.position, 3)) patch.position = data.position;
    if (isVec(data.quaternion, 4)) patch.quaternion = data.quaternion;

    const touchesPart = "detachedPartId" in data;
    if (touchesPart) {
      if (data.detachedPartId === null) {
        patch.detachedPartId = null;
      } else if (isValidId(data.detachedPartId)) {
        patch.detachedPartId = data.detachedPartId;
      } else {
        return;
      }
    }

    const objMap = getRoomObjectMap(roomId);
    if (!objMap.has(data.id) && objMap.size >= MAX_OBJECTS_PER_ROOM) return;

    const prev = objMap.get(data.id) || { id: data.id };

    // Ownership lock: while someone has a part detached, only they may change the object.
    const lockedByOther =
      prev.detachedPartId && prev.ownerId && prev.ownerId !== socket.id;
    if (lockedByOther) {
      // Send the authoritative state back so the requester's UI reverts.
      socket.emit("object-state", prev);
      return;
    }

    const nextState = { ...prev, ...patch, id: data.id, ownerId: socket.id };
    objMap.set(data.id, nextState);
    socket.to(roomId).emit("object-state", nextState);
  });

  socket.on("disconnect", () => {
    console.log("Disconnected:", socket.id);
    leaveCurrentRoom(socket);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Socket.IO server listening on http://localhost:${PORT}`);
});
