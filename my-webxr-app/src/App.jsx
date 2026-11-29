import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { XR, createXRStore, useXR } from "@react-three/xr";
import { OrbitControls, Environment } from "@react-three/drei";
import { connectMultiplayer } from "./network/socketClient.js";
import { LocalRigSync } from "./components/LocalRigSync.jsx";
import { RemoteAvatars } from "./components/RemoteAvatars.jsx";
import { SkeletonTeardown } from "./components/SkeletonTearDown.jsx";
import { useMultiplayerStore } from "./store/useMultiplayerStore.js";

const store = createXRStore({
  hand: true,
  controller: true,
});

// Must live inside <XR> so it can read the session. The headset drives the camera
// in VR, so the desktop orbit controls are switched off while a session is active.
function SceneControls({ controlsRef }) {
  const session = useXR((s) => s.session);
  return (
    <OrbitControls
      ref={controlsRef}
      target={[0, 1.1, -1.6]}
      enabled={!session}
    />
  );
}

export default function App() {
  const connected = useMultiplayerStore((state) => state.connected);
  const enteringRef = useRef(false);
  const controlsRef = useRef(null);
  // null = still checking, true/false = result of the WebXR support check
  const [vrSupported, setVrSupported] = useState(null);

  useEffect(() => {
    connectMultiplayer("xr-room-1");
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!navigator.xr?.isSessionSupported) {
      setVrSupported(false);
      return undefined;
    }

    navigator.xr
      .isSessionSupported("immersive-vr")
      .then((ok) => {
        if (!cancelled) setVrSupported(Boolean(ok));
      })
      .catch(() => {
        if (!cancelled) setVrSupported(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleEnterVR = async () => {
    if (enteringRef.current || vrSupported !== true) return;
    enteringRef.current = true;

    try {
      await store.enterVR();
    } catch (err) {
      console.error("Failed to enter VR:", err);
    } finally {
      enteringRef.current = false;
    }
  };

  const vrLabel =
    vrSupported === null
      ? "Checking VR..."
      : vrSupported
        ? "Enter VR"
        : "VR not supported";

  return (
    <div style={{ width: "100vw", height: "100vh", position: "relative" }}>
      <div
        style={{
          position: "absolute",
          top: "20px",
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 10,
          display: "flex",
          alignItems: "center",
          gap: "12px",
        }}
      >
        <button
          type="button"
          onClick={handleEnterVR}
          disabled={vrSupported !== true}
          style={{
            ...buttonStyle,
            ...(vrSupported !== true ? buttonDisabledStyle : null),
          }}
        >
          {vrLabel}
        </button>
        <span style={badgeStyle}>
          {connected ? "Multiplayer: Connected" : "Multiplayer: Offline"}
        </span>
      </div>

      <Canvas camera={{ position: [0, 1.6, 2.6], fov: 60 }}>
        <XR store={store}>
          <ambientLight intensity={0.6} />
          <directionalLight position={[5, 10, 5]} intensity={1.2} />
          <Environment preset="city" />

          <LocalRigSync />
          <RemoteAvatars />

          <Suspense fallback={null}>
            <SkeletonTeardown
              objectId="skeleton_1"
              modelUrl="/skeleton.glb"
              controlsRef={controlsRef}
            />
          </Suspense>

          <SceneControls controlsRef={controlsRef} />
        </XR>
      </Canvas>
    </div>
  );
}

const buttonStyle = {
  padding: "10px 18px",
  fontSize: "15px",
  fontWeight: "bold",
  borderRadius: "8px",
  border: "none",
  cursor: "pointer",
  backgroundColor: "#111",
  color: "#fff",
};

const buttonDisabledStyle = {
  cursor: "not-allowed",
  opacity: 0.55,
};

const badgeStyle = {
  padding: "8px 12px",
  fontSize: "13px",
  borderRadius: "8px",
  backgroundColor: "rgba(17, 17, 17, 0.85)",
  color: "#fff",
};
