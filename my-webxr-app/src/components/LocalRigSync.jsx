import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { emitLocalTransform } from "../network/socketClient.js";

export function LocalRigSync() {
  const { camera } = useThree();
  const posRef = useRef(new THREE.Vector3());
  const quatRef = useRef(new THREE.Quaternion());

  useFrame(() => {
    camera.getWorldPosition(posRef.current);
    camera.getWorldQuaternion(quatRef.current);

    emitLocalTransform(
      [posRef.current.x, posRef.current.y, posRef.current.z],
      [
        quatRef.current.x,
        quatRef.current.y,
        quatRef.current.z,
        quatRef.current.w,
      ],
    );
  });

  return null;
}
