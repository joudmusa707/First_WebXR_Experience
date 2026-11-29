import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useMultiplayerStore } from "../store/useMultiplayerStore.js";
import { emitSharedObjectUpdate } from "../network/socketClient.js";

export function SharedInteractiveObject({ objectId = "cube_1" }) {
  const meshRef = useRef(null);
  const [hovered, setHovered] = useState(false);

  const objState = useMultiplayerStore(
    (state) => state.sharedObjects[objectId],
  );
  const localId = useMultiplayerStore((state) => state.localId);
  const updateSharedObject = useMultiplayerStore(
    (state) => state.updateSharedObject,
  );

  const targetPos = useRef(new THREE.Vector3());
  const targetQuat = useRef(new THREE.Quaternion());

  useFrame((_, delta) => {
    if (!meshRef.current || !objState) return;
    if (!Array.isArray(objState.position) || objState.position.length !== 3) {
      return;
    }
    if (
      !Array.isArray(objState.quaternion) ||
      objState.quaternion.length !== 4
    ) {
      return;
    }

    if (objState.ownerId && objState.ownerId !== localId) {
      const alpha = Math.min(1, delta * 12);
      targetPos.current.set(...objState.position);
      targetQuat.current.set(...objState.quaternion);
      meshRef.current.position.lerp(targetPos.current, alpha);
      meshRef.current.quaternion.slerp(targetQuat.current, alpha);
    }
  });

  const handleToggleMove = (e) => {
    e.stopPropagation();
    if (!meshRef.current) return;

    const nextPos = [
      meshRef.current.position.x + 0.08,
      meshRef.current.position.y,
      meshRef.current.position.z,
    ];
    const nextQuat = [
      meshRef.current.quaternion.x,
      meshRef.current.quaternion.y,
      meshRef.current.quaternion.z,
      meshRef.current.quaternion.w,
    ];

    const payload = {
      id: objectId,
      position: nextPos,
      quaternion: nextQuat,
      ownerId: localId,
    };

    updateSharedObject(objectId, payload);
    emitSharedObjectUpdate(payload);
  };

  return (
    <mesh
      ref={meshRef}
      position={objState?.position || [0, 1.4, -1.5]}
      quaternion={objState?.quaternion || [0, 0, 0, 1]}
      onClick={handleToggleMove}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        setHovered(false);
      }}
    >
      <boxGeometry args={[0.35, 0.35, 0.35]} />
      <meshStandardMaterial color={hovered ? "#ffd166" : "#00d8ff"} />
    </mesh>
  );
}
