import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useMultiplayerStore } from "../store/useMultiplayerStore.js";

function RemoteAvatarMesh({ player }) {
  const groupRef = useRef(null);
  const targetPos = useRef(new THREE.Vector3());
  const targetQuat = useRef(new THREE.Quaternion());

  const avatarColor = player?.color || "#4ecdc4";
  const initialPos =
    Array.isArray(player?.position) && player.position.length === 3
      ? player.position
      : [0, 1.4, 0];
  const initialQuat =
    Array.isArray(player?.quaternion) && player.quaternion.length === 4
      ? player.quaternion
      : [0, 0, 0, 1];

  useFrame((_, delta) => {
    if (!groupRef.current || !player) return;
    if (!Array.isArray(player.position) || player.position.length !== 3) return;
    if (!Array.isArray(player.quaternion) || player.quaternion.length !== 4) {
      return;
    }

    const alpha = Math.min(1, delta * 12);
    targetPos.current.set(...player.position);
    targetQuat.current.set(...player.quaternion);

    groupRef.current.position.lerp(targetPos.current, alpha);
    groupRef.current.quaternion.slerp(targetQuat.current, alpha);
  });

  return (
    <group ref={groupRef} position={initialPos} quaternion={initialQuat}>
      {/* Head */}
      <mesh position={[0, 0, 0]}>
        <sphereGeometry args={[0.13, 24, 24]} />
        <meshStandardMaterial
          color={avatarColor}
          roughness={0.4}
          metalness={0.1}
        />
      </mesh>

      {/* Visor facing forward (-Z) so looking direction is obvious */}
      <mesh position={[0, 0.015, -0.105]}>
        <boxGeometry args={[0.18, 0.065, 0.05]} />
        <meshStandardMaterial
          color="#111827"
          roughness={0.15}
          metalness={0.7}
        />
      </mesh>

      {/* Subtle ear/side nodes */}
      <mesh position={[-0.135, 0, 0]}>
        <cylinderGeometry args={[0.035, 0.035, 0.04, 16]} />
        <meshStandardMaterial color={avatarColor} />
      </mesh>
      <mesh position={[0.135, 0, 0]}>
        <cylinderGeometry args={[0.035, 0.035, 0.04, 16]} />
        <meshStandardMaterial color={avatarColor} />
      </mesh>

      {/* Neck & torso/shoulder bar below the head */}
      <mesh position={[0, -0.17, 0]}>
        <cylinderGeometry args={[0.045, 0.055, 0.08, 16]} />
        <meshStandardMaterial color="#334155" />
      </mesh>
      <mesh position={[0, -0.28, 0]}>
        <capsuleGeometry args={[0.09, 0.16, 8, 16]} />
        <meshStandardMaterial color={avatarColor} roughness={0.5} />
      </mesh>
    </group>
  );
}

export function RemoteAvatars() {
  const remotePlayers = useMultiplayerStore((state) => state.remotePlayers);
  const playerIds = Object.keys(remotePlayers);

  return (
    <group name="remote-avatars">
      {playerIds.map((id) => (
        <RemoteAvatarMesh key={id} player={remotePlayers[id]} />
      ))}
    </group>
  );
}
