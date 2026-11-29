import { create } from "zustand";

const DEFAULT_PLAYER_POSE = {
  position: [0, 1.4, 0],
  quaternion: [0, 0, 0, 1],
  color: "#4ecdc4",
};

const DEFAULT_OBJECT_STATE = {
  position: [0, 0.2, -1.6],
  quaternion: [0, 0, 0, 1],
  ownerId: null,
  detachedPartId: null,
};

// Drop keys whose value is undefined so a partial update never overwrites
// existing state (e.g. a missing color or detachedPartId). null is kept on purpose.
function omitUndefined(obj) {
  const out = {};
  for (const [key, value] of Object.entries(obj || {})) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export const useMultiplayerStore = create((set) => ({
  connected: false,
  localId: null,
  // { [playerId]: { position: [x, y, z], quaternion: [x, y, z, w], color: string } }
  remotePlayers: {},
  // { [objectId]: { position, quaternion, ownerId, detachedPartId } }
  sharedObjects: {
    cube_1: {
      position: [0, 1.4, -1.5],
      quaternion: [0, 0, 0, 1],
      ownerId: null,
      detachedPartId: null,
    },
    skeleton_1: { ...DEFAULT_OBJECT_STATE },
  },

  setConnection: (connected, localId = null) => set({ connected, localId }),

  upsertRemotePlayer: (id, data) =>
    set((state) => {
      const prev = state.remotePlayers[id] || DEFAULT_PLAYER_POSE;
      return {
        remotePlayers: {
          ...state.remotePlayers,
          [id]: {
            ...prev,
            ...omitUndefined(data),
            position:
              Array.isArray(data?.position) && data.position.length === 3
                ? data.position
                : prev.position,
            quaternion:
              Array.isArray(data?.quaternion) && data.quaternion.length === 4
                ? data.quaternion
                : prev.quaternion,
          },
        },
      };
    }),

  removeRemotePlayer: (id) =>
    set((state) => {
      const next = { ...state.remotePlayers };
      delete next[id];
      return { remotePlayers: next };
    }),

  clearRemotePlayers: () => set({ remotePlayers: {} }),

  updateSharedObject: (id, data) =>
    set((state) => {
      const prev = state.sharedObjects[id] || DEFAULT_OBJECT_STATE;
      return {
        sharedObjects: {
          ...state.sharedObjects,
          [id]: {
            ...prev,
            ...omitUndefined(data),
            position:
              Array.isArray(data?.position) && data.position.length === 3
                ? data.position
                : prev.position,
            quaternion:
              Array.isArray(data?.quaternion) && data.quaternion.length === 4
                ? data.quaternion
                : prev.quaternion,
          },
        },
      };
    }),
}));
