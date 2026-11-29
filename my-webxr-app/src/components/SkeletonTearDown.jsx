import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Billboard, useGLTF } from "@react-three/drei";
import { useXR } from "@react-three/xr";
import * as THREE from "three";
import { useMultiplayerStore } from "../store/useMultiplayerStore.js";
import { emitSharedObjectUpdate } from "../network/socketClient.js";

// offset = how far the part pops out of the skeleton (root-local space).
// The camera target and the info panel position are computed from each part's
// real bounding box, so they no longer need to be tuned by hand.
const SKELETON_PARTS = [
  {
    id: "skull_head",
    title: "Skull & Head",
    subtitle: "الجمجمة والرأس",
    description: "Cranium and upper head structure.",
    facts: [
      "22 bones: 8 cranial + 14 facial",
      "Protects the brain and sense organs",
      "Mandible is the only movable skull bone",
    ],
    offset: [0, 0.24, 0.45],
  },
  {
    id: "ribcage_spine",
    title: "Ribcage & Spine",
    subtitle: "القفص الصدري والعمود الفقري",
    description: "Thoracic cage, sternum, and spinal column.",
    facts: [
      "12 pairs of ribs plus the sternum",
      "Spine: 33 vertebrae (24 articulating)",
      "Shields the heart and lungs",
    ],
    offset: [0, 0.08, 0.5],
  },
  {
    id: "pelvis",
    title: "Pelvis",
    subtitle: "الحوض",
    description: "Pelvic girdle connecting spine and lower limbs.",
    facts: [
      "Two hip bones, sacrum and coccyx",
      "Each hip bone fuses ilium, ischium, pubis",
      "Transfers body weight to the legs",
    ],
    offset: [0, -0.05, 0.5],
  },
  {
    id: "left_arm",
    title: "Left Arm",
    subtitle: "الذراع الأيسر",
    description: "Left upper arm and forearm bones.",
    facts: [
      "3 bones: humerus, radius, ulna",
      "Humerus is the upper arm bone",
      "Radius and ulna allow forearm rotation",
    ],
    offset: [-0.42, 0.1, 0.42],
  },
  {
    id: "left_hand",
    title: "Left Hand",
    subtitle: "اليد اليسرى",
    description: "Left wrist, palm, and finger bones.",
    facts: [
      "27 bones per hand",
      "8 carpals, 5 metacarpals, 14 phalanges",
      "Thumb has 2 phalanges, fingers have 3",
    ],
    offset: [-0.52, -0.05, 0.48],
  },
  {
    id: "right_arm",
    title: "Right Arm",
    subtitle: "الذراع الأيمن",
    description: "Right upper arm and forearm bones.",
    facts: [
      "3 bones: humerus, radius, ulna",
      "Humerus is the upper arm bone",
      "Radius and ulna allow forearm rotation",
    ],
    offset: [0.42, 0.1, 0.42],
  },
  {
    id: "right_hand",
    title: "Right Hand",
    subtitle: "اليد اليمنى",
    description: "Right wrist, palm, and finger bones.",
    facts: [
      "27 bones per hand",
      "8 carpals, 5 metacarpals, 14 phalanges",
      "Thumb has 2 phalanges, fingers have 3",
    ],
    offset: [0.52, -0.05, 0.48],
  },
  {
    id: "left_leg",
    title: "Left Leg",
    subtitle: "الساق اليسرى",
    description: "Left femur, tibia/fibula, and lower limb.",
    facts: [
      "Femur is the longest bone in the body",
      "Patella, tibia and fibula form the lower leg",
      "Bears body weight and drives walking",
    ],
    offset: [-0.35, -0.15, 0.48],
  },
  {
    id: "right_leg",
    title: "Right Leg",
    subtitle: "الساق اليمنى",
    description: "Right femur, tibia/fibula, and lower limb.",
    facts: [
      "Femur is the longest bone in the body",
      "Patella, tibia and fibula form the lower leg",
      "Bears body weight and drives walking",
    ],
    offset: [0.35, -0.15, 0.48],
  },
];

/* ------------------------------------------------------------------ */
/* Region splitting: intentionally left hardcoded (unchanged).         */
/* ------------------------------------------------------------------ */

function classifyRegion(x, y, z) {
  if (y >= 0.72) return "skull_head";

  if (y >= 0.18) {
    if (x < -0.21) return y < 0.32 && z > 0.12 ? "left_hand" : "left_arm";
    if (x > 0.21) return y < 0.32 && z > 0.12 ? "right_hand" : "right_arm";
    if (x < -0.15) return "left_arm";
    if (x > 0.15) return "right_arm";
    return "ribcage_spine";
  }

  if (y >= -0.22) {
    if (x < -0.18) return "left_hand";
    if (x > 0.18) return "right_hand";
    return "pelvis";
  }

  return x <= 0 ? "left_leg" : "right_leg";
}

function buildSplitGeometryForRegion(sourceMesh, regionId) {
  const geo = sourceMesh.geometry;
  const posAttr = geo?.attributes?.position;
  if (!posAttr) return null;

  const indexAttr = geo.index;
  const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const centroid = new THREE.Vector3();

  const positions = [];
  const normals = [];
  const uvs = [];

  const normAttr = geo.attributes.normal;
  const uvAttr = geo.attributes.uv;

  for (let t = 0; t < triCount; t += 1) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    vA.fromBufferAttribute(posAttr, i0);
    vB.fromBufferAttribute(posAttr, i1);
    vC.fromBufferAttribute(posAttr, i2);

    centroid
      .copy(vA)
      .add(vB)
      .add(vC)
      .multiplyScalar(1 / 3);
    if (classifyRegion(centroid.x, centroid.y, centroid.z) !== regionId) {
      continue;
    }

    for (const idx of [i0, i1, i2]) {
      positions.push(posAttr.getX(idx), posAttr.getY(idx), posAttr.getZ(idx));
      if (normAttr) {
        normals.push(
          normAttr.getX(idx),
          normAttr.getY(idx),
          normAttr.getZ(idx),
        );
      }
      if (uvAttr) {
        uvs.push(uvAttr.getX(idx), uvAttr.getY(idx));
      }
    }
  }

  if (positions.length === 0) return null;

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  if (normals.length === positions.length) {
    outGeo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  } else {
    outGeo.computeVertexNormals();
  }
  if (uvs.length === (positions.length / 3) * 2) {
    outGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  }
  return outGeo;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const DEFAULT_POS = [0, 0.45, -1.15];
const DEFAULT_SCALE = 1.25;

const PANEL_W = 0.64; // info card width (local units, before root scale)
const PANEL_H = 0.4;
const PANEL_GAP = 0.14; // space between the part's edge and the card
const PANEL_ANCHOR_Y = 0.05; // part center height relative to the panel group origin

const MIN_CAM_DIST = 0.8;
const MAX_CAM_DIST = 3.5;

const HOVER_EMISSIVE = new THREE.Color("#00d8ff");
const HOVER_EMISSIVE_INTENSITY = 0.35;
const DIM_OPACITY = 0.2;

const asArray = (value) => (Array.isArray(value) ? value : [value]);

/* ------------------------------------------------------------------ */
/* Material helpers: per-part clones so hover/dim only affect one part  */
/* ------------------------------------------------------------------ */

function cloneMaterial(material) {
  const clone = material.clone();
  clone.userData.baseOpacity = clone.opacity;
  clone.userData.baseTransparent = clone.transparent;
  clone.userData.baseDepthWrite = clone.depthWrite;
  if (clone.emissive) {
    clone.userData.baseEmissive = clone.emissive.clone();
    clone.userData.baseEmissiveIntensity = clone.emissiveIntensity ?? 1;
  }
  return clone;
}

function cloneMaterialOrArray(material) {
  return Array.isArray(material)
    ? material.map(cloneMaterial)
    : cloneMaterial(material);
}

/* ------------------------------------------------------------------ */
/* Camera framing                                                      */
/* ------------------------------------------------------------------ */

// Distance at which both the part and the info panel fit on screen.
function computeFocusDistance(part, fovDeg, aspect) {
  const halfH = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  const halfW = halfH * aspect;
  const s = DEFAULT_SCALE;

  const partNeedH = (part.size.y * s * 0.5 * 1.3) / halfH;
  const partNeedW = (part.size.x * s * 0.5 * 1.3) / halfW;
  const panelNeedH = (0.3 * s * 1.2) / halfH;
  const panelReach = (part.size.x / 2 + PANEL_GAP + PANEL_W) * s * 1.1;
  const panelNeedW = panelReach / halfW;

  return THREE.MathUtils.clamp(
    Math.max(partNeedH, partNeedW, panelNeedH, panelNeedW),
    MIN_CAM_DIST,
    MAX_CAM_DIST,
  );
}

/* ------------------------------------------------------------------ */
/* Canvas textures                                                     */
/* ------------------------------------------------------------------ */

function wrapText(ctx, text, maxWidth) {
  const words = text.split(" ");
  const lines = [];
  let current = "";

  for (const word of words) {
    const testLine = current ? `${current} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = testLine;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function createInfoCardTexture(part, locked) {
  const W = 1024;
  const H = 640;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Card body
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#14213d");
  bg.addColorStop(1, "#0a1020");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(16, 16, W - 32, H - 32, 44);
  ctx.fill();

  ctx.strokeStyle = "rgba(0, 216, 255, 0.55)";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Accent bar next to the title
  ctx.fillStyle = "#00d8ff";
  ctx.beginPath();
  ctx.roundRect(52, 56, 10, 72, 5);
  ctx.fill();

  // Title + Arabic subtitle
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 54px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(part.title, 82, 52);

  ctx.fillStyle = "#38bdf8";
  ctx.font = "bold 38px 'Segoe UI', Tahoma, Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(part.subtitle, 82, 112);

  // Divider
  const divider = ctx.createLinearGradient(52, 0, W - 52, 0);
  divider.addColorStop(0, "rgba(0, 216, 255, 0.7)");
  divider.addColorStop(1, "rgba(0, 216, 255, 0)");
  ctx.strokeStyle = divider;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(52, 176);
  ctx.lineTo(W - 52, 176);
  ctx.stroke();

  // Description
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "32px system-ui, sans-serif";
  ctx.textAlign = "left";
  let y = 200;
  const descLines = wrapText(ctx, part.description, W - 120);
  for (const line of descLines.slice(0, 2)) {
    ctx.fillText(line, 56, y);
    y += 44;
  }

  // Key facts
  y += 14;
  ctx.font = "30px system-ui, sans-serif";
  for (const fact of (part.facts || []).slice(0, 3)) {
    ctx.fillStyle = "#00d8ff";
    ctx.beginPath();
    ctx.arc(70, y + 17, 7, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(fact, 96, y);
    y += 52;
  }

  // Footer hint
  ctx.fillStyle = locked ? "#fbbf24" : "#7c8aa5";
  ctx.font = "26px system-ui, sans-serif";
  ctx.fillText(
    locked
      ? "Another user is exploring this part"
      : "Click the part again to put it back",
    56,
    H - 74,
  );

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function createDoneButtonTexture(hovered) {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 640, 0);
  if (hovered) {
    grad.addColorStop(0, "#ffd166");
    grad.addColorStop(1, "#fbbf24");
  } else {
    grad.addColorStop(0, "#00d8ff");
    grad.addColorStop(1, "#38bdf8");
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(12, 12, canvas.width - 24, canvas.height - 24, 64);
  ctx.fill();

  // Check icon
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 12;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(112, 84);
  ctx.lineTo(134, 106);
  ctx.lineTo(176, 58);
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 38px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Done  |  Reassemble", 208, canvas.height / 2 + 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export function SkeletonTeardown({
  objectId = "skeleton_1",
  modelUrl = "/skeleton.glb",
  controlsRef,
}) {
  const { scene } = useGLTF(modelUrl);
  const { camera } = useThree();
  const xrSession = useXR((s) => s.session);

  const rootRef = useRef(null);
  const partGroupRefs = useRef({});
  const panelGroupRef = useRef(null);
  const hitDotRef = useRef(null);

  // Camera pose before the first focus, so "Done" can fly back to the overview
  const savedView = useRef(null);
  const returning = useRef(false);

  const [hoveredPartId, setHoveredPartId] = useState(null);
  const [doneHovered, setDoneHovered] = useState(false);
  const [followPart, setFollowPart] = useState(false);

  const objState = useMultiplayerStore(
    (state) => state.sharedObjects[objectId],
  );
  const localId = useMultiplayerStore((state) => state.localId);
  const updateSharedObject = useMultiplayerStore(
    (state) => state.updateSharedObject,
  );

  const detachedPartId = objState?.detachedPartId || null;

  // Someone else holds the detached part: we can look, but not change anything.
  const lockedByOther = Boolean(
    detachedPartId &&
    objState?.ownerId &&
    localId &&
    objState.ownerId !== localId,
  );

  const splitParts = useMemo(() => {
    const sourceMeshes = [];
    scene.traverse((obj) => {
      if (obj.isMesh && obj.geometry?.attributes?.position) {
        sourceMeshes.push(obj);
      }
    });

    const partsWithMeshes = [];
    for (const part of SKELETON_PARTS) {
      const entries = [];
      const box = new THREE.Box3();

      for (const srcMesh of sourceMeshes) {
        const subGeo = buildSplitGeometryForRegion(srcMesh, part.id);
        if (subGeo) {
          subGeo.computeBoundingBox();
          box.union(subGeo.boundingBox);
          entries.push({
            key: `${part.id}_${srcMesh.uuid}`,
            geometry: subGeo,
            material: cloneMaterialOrArray(srcMesh.material),
          });
        }
      }

      if (entries.length > 0) {
        // Real center/size of the part (root-local), used for camera + panel placement
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        // Put the card on the outer side of the part so it never covers the body
        const panelSide = center.x < -0.1 ? -1 : 1;
        const panelPos = [
          center.x +
            part.offset[0] +
            panelSide * (size.x / 2 + PANEL_GAP + PANEL_W / 2),
          center.y + part.offset[1] - PANEL_ANCHOR_Y,
          center.z + part.offset[2] + 0.05,
        ];

        partsWithMeshes.push({
          ...part,
          meshes: entries,
          center,
          size,
          panelSide,
          panelPos,
        });
      }
    }
    return partsWithMeshes;
  }, [scene]);

  const activePart = useMemo(
    () => splitParts.find((p) => p.id === detachedPartId) || null,
    [splitParts, detachedPartId],
  );

  const cardTexture = useMemo(() => {
    if (!activePart) return null;
    return createInfoCardTexture(activePart, lockedByOther);
  }, [activePart, lockedByOther]);

  // Created once; hover just swaps between the two instead of redrawing a canvas.
  const doneTextures = useMemo(
    () => ({
      normal: createDoneButtonTexture(false),
      hover: createDoneButtonTexture(true),
    }),
    [],
  );

  useEffect(() => {
    return () => {
      cardTexture?.dispose?.();
    };
  }, [cardTexture]);

  useEffect(() => {
    return () => {
      doneTextures.normal.dispose();
      doneTextures.hover.dispose();
    };
  }, [doneTextures]);

  useEffect(() => {
    return () => {
      document.body.style.cursor = "auto";
      splitParts.forEach((part) => {
        part.meshes.forEach((m) => {
          m.geometry?.dispose?.();
          asArray(m.material).forEach((mat) => mat?.dispose?.());
        });
      });
    };
  }, [splitParts]);

  // Hover glow + fade out every part except the focused one
  useEffect(() => {
    for (const part of splitParts) {
      const hovered = part.id === hoveredPartId;
      const dimmed = Boolean(detachedPartId) && part.id !== detachedPartId;

      for (const entry of part.meshes) {
        for (const mat of asArray(entry.material)) {
          if (!mat) continue;

          if (mat.emissive && mat.userData.baseEmissive) {
            if (hovered) {
              mat.emissive.copy(HOVER_EMISSIVE);
              mat.emissiveIntensity = HOVER_EMISSIVE_INTENSITY;
            } else {
              mat.emissive.copy(mat.userData.baseEmissive);
              mat.emissiveIntensity = mat.userData.baseEmissiveIntensity;
            }
          }

          mat.transparent = dimmed || mat.userData.baseTransparent;
          mat.opacity = dimmed ? DIM_OPACITY : mat.userData.baseOpacity;
          mat.depthWrite = dimmed ? false : mat.userData.baseDepthWrite;
          mat.needsUpdate = true;
        }
      }
    }
  }, [hoveredPartId, detachedPartId, splitParts]);

  useEffect(() => {
    const controls = controlsRef?.current;
    if (!controls) return;
    const onStart = () => {
      setFollowPart(false);
      // User grabbed the camera: cancel any fly-back and forget the saved view
      if (returning.current) {
        returning.current = false;
        savedView.current = null;
      }
    };
    controls.addEventListener("start", onStart);
    return () => {
      controls.removeEventListener("start", onStart);
    };
  }, [controlsRef]);

  useEffect(() => {
    if (!detachedPartId || xrSession || lockedByOther) {
      setFollowPart(false);
    }
    if (!detachedPartId || lockedByOther) {
      setDoneHovered(false);
    }

    if (xrSession) {
      savedView.current = null;
      returning.current = false;
    } else if (!detachedPartId && savedView.current) {
      // Part was put back: fly the camera back to where it was before focusing
      returning.current = true;
    }
  }, [detachedPartId, xrSession, lockedByOther]);

  const desiredPos = useMemo(() => new THREE.Vector3(), []);
  const desiredPanelPos = useMemo(() => new THREE.Vector3(), []);
  const partWorldCenter = useMemo(() => new THREE.Vector3(), []);
  const desiredCamPos = useMemo(() => new THREE.Vector3(), []);
  const frontDir = useMemo(() => new THREE.Vector3(), []);
  const rootWorldQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpLocal = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, delta) => {
    // Frame-rate independent smoothing
    const partK = 1 - Math.exp(-delta * 9);
    const camK = 1 - Math.exp(-delta * 5);

    for (const part of splitParts) {
      const grp = partGroupRefs.current[part.id];
      if (!grp) continue;

      if (detachedPartId === part.id) {
        desiredPos.set(...part.offset);
      } else {
        desiredPos.set(0, 0, 0);
      }
      grp.position.lerp(desiredPos, partK);
    }

    if (panelGroupRef.current && activePart) {
      desiredPanelPos.set(...activePart.panelPos);
      panelGroupRef.current.position.lerp(desiredPanelPos, partK);
      // Pop-in animation
      const s = THREE.MathUtils.lerp(panelGroupRef.current.scale.x, 1, partK);
      panelGroupRef.current.scale.setScalar(s);
    }

    const flyTo = (pos, target) => {
      camera.position.lerp(pos, camK);
      const controls = controlsRef?.current;
      if (controls) {
        controls.target.lerp(target, camK);
        controls.update();
      } else {
        camera.lookAt(target);
      }
    };

    if (
      followPart &&
      detachedPartId &&
      activePart &&
      !xrSession &&
      rootRef.current
    ) {
      // Focus: center the camera on the part's REAL center (not the group origin)
      rootRef.current.updateMatrixWorld(true);
      const activeGroup = partGroupRefs.current[detachedPartId];
      if (activeGroup) {
        activeGroup.updateWorldMatrix(true, false);
        partWorldCenter.copy(activePart.center);
        activeGroup.localToWorld(partWorldCenter);

        // Look at the part from the skeleton's front, at a distance that fits part + card
        rootRef.current.getWorldQuaternion(rootWorldQuat);
        frontDir.set(0, 0, 1).applyQuaternion(rootWorldQuat);

        const dist = computeFocusDistance(
          activePart,
          camera.fov,
          state.size.width / state.size.height,
        );
        desiredCamPos.copy(partWorldCenter).addScaledVector(frontDir, dist);

        flyTo(desiredCamPos, partWorldCenter);
      }
    } else if (returning.current && savedView.current && !xrSession) {
      const { position, target } = savedView.current;
      flyTo(position, target);

      const camClose = camera.position.distanceTo(position) < 0.01;
      const targetClose = controlsRef?.current
        ? controlsRef.current.target.distanceTo(target) < 0.01
        : true;
      if (camClose && targetClose) {
        returning.current = false;
        savedView.current = null;
      }
    }
  });

  const syncDetachedPart = useCallback(
    (nextPartId, shouldFollowPart) => {
      const currentPos = rootRef.current
        ? [
            rootRef.current.position.x,
            rootRef.current.position.y,
            rootRef.current.position.z,
          ]
        : objState?.position || DEFAULT_POS;

      const currentQuat = rootRef.current
        ? [
            rootRef.current.quaternion.x,
            rootRef.current.quaternion.y,
            rootRef.current.quaternion.z,
            rootRef.current.quaternion.w,
          ]
        : objState?.quaternion || [0, 0, 0, 1];

      // Remember the overview camera the first time we focus a part
      if (nextPartId && shouldFollowPart && !xrSession) {
        returning.current = false;
        if (!savedView.current) {
          savedView.current = {
            position: camera.position.clone(),
            target:
              controlsRef?.current?.target?.clone() ??
              new THREE.Vector3(0, 1.1, -1.6),
          };
        }
      }

      const payload = {
        id: objectId,
        position: currentPos,
        quaternion: currentQuat,
        ownerId: localId,
        detachedPartId: nextPartId,
      };

      updateSharedObject(objectId, payload);
      emitSharedObjectUpdate(payload);
      setFollowPart(Boolean(shouldFollowPart && nextPartId && !xrSession));
    },
    [
      camera,
      controlsRef,
      localId,
      objState?.position,
      objState?.quaternion,
      objectId,
      updateSharedObject,
      xrSession,
    ],
  );

  const handleDone = useCallback(
    (e) => {
      e?.stopPropagation?.();
      if (lockedByOther) return;
      setDoneHovered(false);
      document.body.style.cursor = "auto";
      syncDetachedPart(null, false);
    },
    [lockedByOther, syncDetachedPart],
  );

  // Connector line geometry (panel-local space, no negative scales)
  const connectorLen = PANEL_GAP;
  const connectorCenterX = activePart
    ? -activePart.panelSide * (PANEL_W / 2 + PANEL_GAP / 2)
    : 0;
  const connectorAnchorX = activePart
    ? -activePart.panelSide * (PANEL_W / 2 + PANEL_GAP)
    : 0;

  return (
    <group
      ref={rootRef}
      name={objectId}
      position={objState?.position || DEFAULT_POS}
      quaternion={objState?.quaternion || [0, 0, 0, 1]}
      scale={DEFAULT_SCALE}
    >
      {splitParts.map((part) => {
        const isDetached = detachedPartId === part.id;
        return (
          <group
            key={part.id}
            ref={(el) => {
              partGroupRefs.current[part.id] = el;
            }}
            name={part.id}
            onClick={(e) => {
              e.stopPropagation();
              if (lockedByOther) return;
              if (isDetached) {
                syncDetachedPart(null, false);
              } else {
                syncDetachedPart(part.id, true);
              }
            }}
            onPointerMove={(e) => {
              e.stopPropagation();
              const dot = hitDotRef.current;
              if (e.point && rootRef.current && dot) {
                rootRef.current.worldToLocal(tmpLocal.copy(e.point));
                dot.position.copy(tmpLocal);
                dot.visible = true;
              }
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoveredPartId(part.id);
              document.body.style.cursor = lockedByOther
                ? "not-allowed"
                : "pointer";
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              setHoveredPartId((prev) => (prev === part.id ? null : prev));
              if (hitDotRef.current) hitDotRef.current.visible = false;
              document.body.style.cursor = "auto";
            }}
          >
            {part.meshes.map((m) => (
              <mesh key={m.key} geometry={m.geometry} material={m.material} />
            ))}
          </group>
        );
      })}

      {/* Hit marker is moved imperatively, so pointer moves don't re-render React */}
      <mesh ref={hitDotRef} visible={false}>
        <sphereGeometry args={[0.02, 16, 16]} />
        <meshBasicMaterial color="#00ffff" toneMapped={false} />
      </mesh>

      {activePart && cardTexture && (
        <group ref={panelGroupRef} position={activePart.panelPos} scale={0.01}>
          {/* Connector from the card to the edge of the detached part */}
          <mesh position={[connectorCenterX, PANEL_ANCHOR_Y + 0.07, 0]}>
            <boxGeometry args={[connectorLen, 0.004, 0.004]} />
            <meshBasicMaterial color="#00d8ff" toneMapped={false} />
          </mesh>
          <mesh position={[connectorAnchorX, PANEL_ANCHOR_Y + 0.07, 0]}>
            <sphereGeometry args={[0.012, 12, 12]} />
            <meshBasicMaterial color="#00d8ff" toneMapped={false} />
          </mesh>

          {/* Billboard keeps the card facing the viewer (desktop camera or headset) */}
          <Billboard lockX lockZ>
            <mesh position={[0, 0.12, 0]}>
              <planeGeometry args={[PANEL_W, PANEL_H]} />
              <meshBasicMaterial map={cardTexture} transparent />
            </mesh>

            {!lockedByOther && (
              <mesh
                position={[0, -0.16, 0.01]}
                scale={doneHovered ? 1.06 : 1}
                onClick={handleDone}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setDoneHovered(true);
                  document.body.style.cursor = "pointer";
                }}
                onPointerOut={(e) => {
                  e.stopPropagation();
                  setDoneHovered(false);
                  document.body.style.cursor = "auto";
                }}
              >
                <planeGeometry args={[0.42, 0.105]} />
                <meshBasicMaterial
                  map={doneHovered ? doneTextures.hover : doneTextures.normal}
                  transparent
                />
              </mesh>
            )}
          </Billboard>
        </group>
      )}
    </group>
  );
}

useGLTF.preload("/skeleton.glb");
