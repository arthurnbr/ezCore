import { ChirpMark } from "@/components/ChirpMark";
import { EZ_EASE } from "@/lib/motion";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type TravelerCameraPreset = "connect" | "hero" | "back" | "dock" | "update";

export interface Traveler3DViewerProps {
  cameraPreset?: TravelerCameraPreset;
  docked?: boolean;
  charging?: boolean;
  ledEnabled?: boolean;
  ledBrightness?: number;
  ledRedActive?: boolean;
  ledGreenActive?: boolean;
  pulsing?: boolean;
  interactive?: boolean;
  className?: string;
}

interface CameraTargetState {
  theta: number;
  phi: number;
  radius: number;
  targetY: number;
}

const MODEL_URL = "/models/ezcore-traveler.glb";
const ASSEMBLY_TILT_X = -114 * (Math.PI / 180);
const NORMALIZED_TAG_MAX_DIM = 2.1;
const DOCK_SLIDE_DISTANCE_M = 0.032;

function getPresetCamera(preset: TravelerCameraPreset, docked: boolean): CameraTargetState {
  switch (preset) {
    case "connect":
      return {
        theta: 0.42,
        phi: 1.32,
        radius: docked ? 4.95 : 4.35,
        targetY: docked ? -0.14 : 0.02,
      };
    case "hero":
      return {
        theta: 0.36,
        phi: 1.36,
        radius: docked ? 4.85 : 4.05,
        targetY: docked ? -0.18 : 0.0,
      };
    case "back":
      return {
        theta: Math.PI + 0.34,
        phi: 1.34,
        radius: docked ? 4.85 : 4.0,
        targetY: docked ? -0.14 : 0.02,
      };
    case "dock":
      return {
        theta: 0.74,
        phi: 1.5,
        radius: 4.45,
        targetY: -0.26,
      };
    case "update":
      return {
        theta: -0.3,
        phi: 1.24,
        radius: docked ? 4.85 : 4.25,
        targetY: docked ? -0.12 : 0.04,
      };
  }
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp(t, 0, 1);
  return 1 - inv * inv * inv;
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of materials) {
        if (!mat) continue;
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) {
            value.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

export function Traveler3DViewer({
  cameraPreset = "hero",
  docked = false,
  charging = false,
  ledEnabled = true,
  ledBrightness = 65,
  ledRedActive = false,
  ledGreenActive = false,
  pulsing = false,
  interactive = true,
  className = "",
}: Traveler3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [isDragging, setIsDragging] = useState(false);

  const propsRef = useRef({
    cameraPreset,
    docked,
    charging,
    ledEnabled,
    ledBrightness,
    ledRedActive,
    ledGreenActive,
    pulsing,
    interactive,
  });

  const orbitResetRef = useRef<(() => void) | null>(null);
  const prevPresetRef = useRef<TravelerCameraPreset>(cameraPreset);

  useEffect(() => {
    propsRef.current = {
      cameraPreset,
      docked,
      charging,
      ledEnabled,
      ledBrightness,
      ledRedActive,
      ledGreenActive,
      pulsing,
      interactive,
    };

    if (prevPresetRef.current !== cameraPreset) {
      prevPresetRef.current = cameraPreset;
      orbitResetRef.current?.();
    }
  }, [
    cameraPreset,
    docked,
    charging,
    ledEnabled,
    ledBrightness,
    ledRedActive,
    ledGreenActive,
    pulsing,
    interactive,
  ]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let rafId = 0;

    // Respect prefers-reduced-motion
    const motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionMedia.matches;
    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
    };
    motionMedia.addEventListener("change", handleMotionChange);

    // Initialize WebGL renderer safely
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setLoadState("error");
      motionMedia.removeEventListener("change", handleMotionChange);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    canvas.style.touchAction = "none";
    container.appendChild(canvas);

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      if (!disposed) {
        setLoadState("error");
      }
    };
    canvas.addEventListener("webglcontextlost", handleContextLost);

    // Scene & Camera
    const scene = new THREE.Scene();
    const initialWidth = Math.max(container.clientWidth, 1);
    const initialHeight = Math.max(container.clientHeight, 1);
    renderer.setSize(initialWidth, initialHeight, false);

    const camera = new THREE.PerspectiveCamera(34, initialWidth / initialHeight, 0.1, 50);

    // Studio environment via PMREM + RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;

    // 3-point dark studio lighting (Apple AirPods / Tesla OS)
    const keyLight = new THREE.DirectionalLight(0xeef2f7, 2.2);
    keyLight.position.set(3.2, 4.2, 3.8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd9b563, 1.35);
    rimLight.position.set(-3.4, 2.1, -3.2);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x8a95a8, 0.55);
    fillLight.position.set(-2.8, -1.8, 2.4);
    scene.add(fillLight);

    // Stage & assembly hierarchy
    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    const assemblyGroup = new THREE.Group();
    assemblyGroup.rotation.x = ASSEMBLY_TILT_X;
    stageGroup.add(assemblyGroup);

    // Dynamic references populated after GLB load
    let dockRoot: THREE.Object3D | null = null;
    const dockRestPos = new THREE.Vector3();
    const dockLocalDownDir = new THREE.Vector3(0, -1, 0);
    const dockMaterials: THREE.MeshStandardMaterial[] = [];

    let ledRedMat: THREE.MeshStandardMaterial | null = null;
    let ledGreenMat: THREE.MeshStandardMaterial | null = null;
    let ledRedLight: THREE.PointLight | null = null;
    let ledGreenLight: THREE.PointLight | null = null;

    // Animation state
    const initialCam = getPresetCamera(propsRef.current.cameraPreset, propsRef.current.docked);
    const currentCam = { ...initialCam };
    const lookTarget = new THREE.Vector3(0, initialCam.targetY, 0);

    let dockProgress = propsRef.current.docked ? 1 : 0;
    let redGlow = 0;
    let greenGlow = 0;
    let autoYawOffset = 0;

    // Interactive inertial orbit state
    let pointerDown = false;
    let activePointerId = -1;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let dragTheta = 0;
    let dragPhi = 0;
    let velTheta = 0;
    let velPhi = 0;

    orbitResetRef.current = () => {
      dragTheta = 0;
      dragPhi = 0;
      velTheta = 0;
      velPhi = 0;
      autoYawOffset = 0;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!propsRef.current.interactive) return;
      if (event.button !== 0 && event.pointerType === "mouse") return;
      pointerDown = true;
      activePointerId = event.pointerId;
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;
      velTheta = 0;
      velPhi = 0;
      setIsDragging(true);
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failure on detached nodes
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!pointerDown || event.pointerId !== activePointerId) return;
      const dx = event.clientX - lastPointerX;
      const dy = event.clientY - lastPointerY;
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;

      const sensitivity = 0.0075;
      const dTheta = -dx * sensitivity;
      const dPhi = -dy * sensitivity;

      dragTheta += dTheta;
      dragPhi = clamp(dragPhi + dPhi, -0.85, 0.85);
      velTheta = dTheta * 0.65;
      velPhi = dPhi * 0.65;
    };

    const endPointer = (event: PointerEvent) => {
      if (!pointerDown || event.pointerId !== activePointerId) return;
      pointerDown = false;
      activePointerId = -1;
      setIsDragging(false);
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);

    // ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return;
      const entry = entries[0];
      if (!entry) return;
      const width = Math.max(Math.floor(entry.contentRect.width), 1);
      const height = Math.max(Math.floor(entry.contentRect.height), 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    });
    resizeObserver.observe(container);

    // Load GLB
    const loader = new GLTFLoader();
    loader.load(
      MODEL_URL,
      (gltf) => {
        if (disposed) {
          disposeObject3D(gltf.scene);
          return;
        }

        const root = gltf.scene;
        const tagRoot = root.getObjectByName("tag_root");
        const foundDockRoot = root.getObjectByName("dock_root");

        // Clone & enhance materials per mesh so tag & dock never share mutable materials
        root.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;

          const baseMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          const mat =
            baseMat instanceof THREE.MeshStandardMaterial
              ? baseMat.clone()
              : new THREE.MeshStandardMaterial({ color: 0x141416 });

          const name = obj.name.toLowerCase();

          if (name.includes("pogo_gold") || name.includes("gold_pogo")) {
            mat.color.set("#C9A54C");
            mat.metalness = 0.96;
            mat.roughness = 0.19;
            mat.envMapIntensity = 1.35;
          } else if (name.includes("magnet") || name.includes("nickel")) {
            mat.color.set("#B8BDC4");
            mat.metalness = 0.94;
            mat.roughness = 0.22;
            mat.envMapIntensity = 1.15;
          } else if (name.includes("tag_shell_front") || name.includes("tag_shell_back")) {
            mat.color.set("#141416");
            mat.metalness = 0.06;
            mat.roughness = 0.44;
            mat.envMapIntensity = 0.85;
          } else if (name.includes("tag_button")) {
            mat.color.set("#111114");
            mat.metalness = 0.04;
            mat.roughness = 0.56;
            mat.envMapIntensity = 0.7;
          } else if (name.includes("dock_socle") || name.includes("dock_fond")) {
            mat.color.set("#161619");
            mat.metalness = 0.05;
            mat.roughness = 0.48;
            mat.envMapIntensity = 0.8;
          } else if (name.includes("pogo_body") || name.includes("polymer_black")) {
            mat.color.set("#0E0E11");
            mat.metalness = 0.05;
            mat.roughness = 0.36;
          } else if (name.includes("led_epoxy")) {
            mat.color.set("#1C1C22");
            mat.metalness = 0.0;
            mat.roughness = 0.12;
            mat.transparent = true;
            mat.opacity = 0.52;
            mat.depthWrite = false;
          } else if (name.includes("led_red")) {
            mat.color.set("#D94C4C");
            mat.emissive.set("#FF3D3D");
            mat.emissiveIntensity = 0;
            mat.metalness = 0.0;
            mat.roughness = 0.2;
            ledRedMat = mat;
          } else if (name.includes("led_green")) {
            mat.color.set("#4FB87A");
            mat.emissive.set("#36E080");
            mat.emissiveIntensity = 0;
            mat.metalness = 0.0;
            mat.roughness = 0.2;
            ledGreenMat = mat;
          }

          obj.material = mat;

          // Track dock materials for smooth fade on slide-in/out
          if (foundDockRoot) {
            let parent: THREE.Object3D | null = obj;
            while (parent) {
              if (parent === foundDockRoot) {
                dockMaterials.push(mat);
                break;
              }
              parent = parent.parent;
            }
          }
        });

        // Attach subtle point lights at the exact LED mesh centers inside tag_root
        if (tagRoot) {
          const redMesh = tagRoot.getObjectByName("tag_led_red");
          if (redMesh instanceof THREE.Mesh) {
            redMesh.geometry.computeBoundingBox();
            const center = new THREE.Vector3();
            redMesh.geometry.boundingBox?.getCenter(center);
            ledRedLight = new THREE.PointLight(0xff4242, 0, 0.85, 2);
            ledRedLight.position.set(center.x, center.y - 0.0022, center.z);
            tagRoot.add(ledRedLight);
          }

          const greenMesh = tagRoot.getObjectByName("tag_led_green");
          if (greenMesh instanceof THREE.Mesh) {
            greenMesh.geometry.computeBoundingBox();
            const center = new THREE.Vector3();
            greenMesh.geometry.boundingBox?.getCenter(center);
            ledGreenLight = new THREE.PointLight(0x3de082, 0, 0.85, 2);
            ledGreenLight.position.set(center.x, center.y - 0.0022, center.z);
            tagRoot.add(ledGreenLight);
          }
        }

        // Preserve exact CAD dock transform & compute local down axis
        if (foundDockRoot) {
          dockRoot = foundDockRoot;
          dockRestPos.copy(foundDockRoot.position);
          dockLocalDownDir.set(0, -1, 0).applyQuaternion(foundDockRoot.quaternion).normalize();
        }

        assemblyGroup.add(root);
        assemblyGroup.updateMatrixWorld(true);

        // Normalize scale & center based strictly on tag_root while preserving dock_root alignment
        const targetBoundsObj = tagRoot ?? root;
        const rawBox = new THREE.Box3().setFromObject(targetBoundsObj);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.0001);
        const scaleFactor = NORMALIZED_TAG_MAX_DIM / maxDim;

        assemblyGroup.scale.setScalar(scaleFactor);
        assemblyGroup.updateMatrixWorld(true);

        const scaledBox = new THREE.Box3().setFromObject(targetBoundsObj);
        const scaledCenter = new THREE.Vector3();
        scaledBox.getCenter(scaledCenter);
        assemblyGroup.position.sub(scaledCenter);
        assemblyGroup.updateMatrixWorld(true);

        // Apply initial dock state immediately without flash
        if (dockRoot) {
          const t = easeOutCubic(dockProgress);
          dockRoot.position
            .copy(dockRestPos)
            .addScaledVector(dockLocalDownDir, (1 - t) * DOCK_SLIDE_DISTANCE_M);
          dockRoot.scale.setScalar(0.92 + 0.08 * t);
          dockRoot.visible = t > 0.01;
          for (const mat of dockMaterials) {
            mat.transparent = t < 0.995;
            mat.opacity = clamp(t * 1.25, 0, 1);
          }
        }

        setLoadState("ready");
      },
      undefined,
      () => {
        if (!disposed) {
          setLoadState("error");
        }
      },
    );

    // Animation loop
    let lastTime = performance.now();
    let elapsed = 0;

    const animate = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);

      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      const props = propsRef.current;
      const dampFast = reducedMotion ? 1 : 1 - Math.exp(-9 * dt);
      const dampSmooth = reducedMotion ? 1 : 1 - Math.exp(-5.5 * dt);

      // Inertial damping for interactive orbit
      if (!pointerDown) {
        dragTheta += velTheta;
        dragPhi = clamp(dragPhi + velPhi, -0.85, 0.85);
        const friction = Math.exp(-7 * dt);
        velTheta *= friction;
        velPhi *= friction;
        if (Math.abs(velTheta) < 0.00005) velTheta = 0;
        if (Math.abs(velPhi) < 0.00005) velPhi = 0;
      }

      // Gentle continuous yaw on connect/update when not actively dragging
      if (!reducedMotion && !pointerDown) {
        if (props.cameraPreset === "connect") {
          autoYawOffset += dt * 0.22;
        } else if (props.cameraPreset === "update") {
          autoYawOffset += dt * 0.14;
        } else {
          autoYawOffset += shortestAngleDelta(autoYawOffset, 0) * dampSmooth;
        }
      }

      // Smoothly interpolate camera spherical coordinates toward preset
      const presetTarget = getPresetCamera(props.cameraPreset, props.docked);
      const desiredTheta = presetTarget.theta + dragTheta + autoYawOffset;
      const desiredPhi = clamp(presetTarget.phi + dragPhi, 0.38, Math.PI - 0.38);

      currentCam.theta += shortestAngleDelta(currentCam.theta, desiredTheta) * dampSmooth;
      currentCam.phi += (desiredPhi - currentCam.phi) * dampSmooth;
      currentCam.radius += (presetTarget.radius - currentCam.radius) * dampSmooth;
      currentCam.targetY += (presetTarget.targetY - currentCam.targetY) * dampSmooth;

      lookTarget.set(0, currentCam.targetY, 0);
      const sinPhi = Math.sin(currentCam.phi);
      camera.position.set(
        lookTarget.x + currentCam.radius * sinPhi * Math.sin(currentCam.theta),
        lookTarget.y + currentCam.radius * Math.cos(currentCam.phi),
        lookTarget.z + currentCam.radius * sinPhi * Math.cos(currentCam.theta),
      );
      camera.lookAt(lookTarget);

      // Subtle levitation + golden rim pulse on connect / update / pulsing
      const isFloating =
        !reducedMotion &&
        (props.pulsing || props.cameraPreset === "connect" || props.cameraPreset === "update");
      const targetFloatY = isFloating
        ? Math.sin(elapsed * (props.pulsing ? 2.1 : 1.4)) * (props.pulsing ? 0.075 : 0.045)
        : 0;
      stageGroup.position.y += (targetFloatY - stageGroup.position.y) * dampSmooth;

      const isRimPulsing = !reducedMotion && (props.pulsing || props.cameraPreset === "update");
      const pulseWave = 0.5 + 0.5 * Math.sin(elapsed * 2.6);
      const targetRimIntensity = isRimPulsing ? 1.35 + pulseWave * 0.9 : 1.35;
      rimLight.intensity += (targetRimIntensity - rimLight.intensity) * dampFast;

      // Smooth magnetic dock slide-in / slide-out
      const targetDock = props.docked ? 1 : 0;
      if (dockRoot && Math.abs(dockProgress - targetDock) > 0.0005) {
        dockProgress += (targetDock - dockProgress) * (reducedMotion ? 1 : 1 - Math.exp(-7 * dt));
        if (Math.abs(dockProgress - targetDock) <= 0.0005) {
          dockProgress = targetDock;
        }
        const t = easeOutCubic(dockProgress);
        dockRoot.position
          .copy(dockRestPos)
          .addScaledVector(dockLocalDownDir, (1 - t) * DOCK_SLIDE_DISTANCE_M);
        dockRoot.scale.setScalar(0.92 + 0.08 * t);
        dockRoot.visible = t > 0.01;
        for (const mat of dockMaterials) {
          mat.transparent = t < 0.995;
          mat.opacity = clamp(t * 1.25, 0, 1);
        }
      }

      // LED emissive & subtle PointLight glow
      const brightnessScale = props.ledEnabled ? clamp(props.ledBrightness, 0, 100) / 100 : 0;
      const chargeWave = reducedMotion ? 0.75 : 0.5 + 0.5 * Math.sin(elapsed * 2.0);
      const chargeAltWave = reducedMotion ? 0.25 : 0.5 + 0.5 * Math.sin(elapsed * 2.0 + Math.PI);

      let targetRed = 0;
      let targetGreen = 0;

      if (brightnessScale > 0) {
        if (props.ledRedActive) {
          targetRed = props.charging ? 0.55 + 0.45 * chargeWave : 1.0;
        } else if (props.charging && !props.ledGreenActive) {
          targetRed = 0.14 + 0.22 * chargeAltWave;
        }

        if (props.ledGreenActive) {
          targetGreen = props.charging ? 0.55 + 0.45 * chargeWave : 1.0;
        } else if (props.charging) {
          targetGreen = 0.35 + 0.65 * chargeWave;
        }
      }

      targetRed *= brightnessScale;
      targetGreen *= brightnessScale;

      redGlow += (targetRed - redGlow) * dampFast;
      greenGlow += (targetGreen - greenGlow) * dampFast;

      if (ledRedMat) {
        ledRedMat.emissiveIntensity = redGlow * 3.4;
      }
      if (ledRedLight) {
        ledRedLight.intensity = redGlow * 0.42;
      }
      if (ledGreenMat) {
        ledGreenMat.emissiveIntensity = greenGlow * 3.4;
      }
      if (ledGreenLight) {
        ledGreenLight.intensity = greenGlow * 0.42;
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      motionMedia.removeEventListener("change", handleMotionChange);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endPointer);
      canvas.removeEventListener("pointercancel", endPointer);

      disposeObject3D(scene);
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();

      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  const showGoldBackdrop = docked || pulsing || cameraPreset === "update";

  return (
    <div
      className={`relative h-full w-full select-none overflow-hidden ${
        interactive ? (isDragging ? "cursor-grabbing" : "cursor-grab") : "cursor-default"
      } ${className}`}
      aria-label="ezCORE Traveler 3D hardware preview"
    >
      {/* Calm dark studio radial frost backdrop glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 66% 60% at 50% 48%, rgba(236, 236, 234, 0.055) 0%, rgba(236, 236, 234, 0.018) 42%, transparent 74%)",
        }}
      />

      {/* Whisper of #C9A54C pogo gold rim glow when docked, pulsing, or updating */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ease-out motion-reduce:transition-none ${
          showGoldBackdrop ? "opacity-100" : "opacity-0"
        }`}
        style={{
          background:
            "radial-gradient(ellipse 64% 58% at 50% 48%, rgba(201, 165, 76, 0.12) 0%, rgba(201, 165, 76, 0.04) 38%, transparent 72%)",
        }}
      />

      {/* WebGL Canvas mount */}
      <div
        ref={containerRef}
        className={`relative h-full w-full transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          loadState === "ready" ? "scale-100 opacity-100" : "scale-[0.985] opacity-0"
        }`}
      />

      {/* Subtle ChirpMark loading veil — present on frame 0, fades smoothly when GLB is ready */}
      <AnimatePresence>
        {loadState === "loading" && (
          <motion.div
            key="traveler-loading"
            initial={{ opacity: 1, scale: 1 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.35, ease: EZ_EASE }}
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute h-40 w-40 rounded-full opacity-70"
              style={{
                background:
                  "radial-gradient(circle, rgba(236, 236, 234, 0.065) 0%, transparent 70%)",
              }}
            />
            <ChirpMark
              mode="loading"
              size={28}
              className="relative text-givre/75"
              label="Chargement du modèle 3D ezCORE Traveler"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clean minimal WebGL / model error fallback */}
      {loadState === "error" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <div className="flex h-28 w-22 flex-col items-center justify-between rounded-[22px] border border-[var(--ez-border-strong)] bg-[var(--ez-graphite)] p-3.5 shadow-2xl">
            <div className="flex items-center gap-1.5">
              <span
                className="h-1.5 w-1.5 rounded-full transition-opacity"
                style={{
                  backgroundColor: "var(--ez-led-red)",
                  opacity: ledEnabled && ledRedActive ? 1 : 0.2,
                }}
              />
              <span
                className="h-1.5 w-1.5 rounded-full transition-opacity"
                style={{
                  backgroundColor: "var(--ez-led-green)",
                  opacity: ledEnabled && (ledGreenActive || charging) ? 1 : 0.2,
                }}
              />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--ez-or-pogo)]/85" />
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--ez-or-pogo)]/85" />
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--ez-or-pogo)]/85" />
            </div>
          </div>
          <p className="font-mono text-[11px] tracking-wide text-[var(--ez-cendre)]">
            ezCORE Traveler
          </p>
        </div>
      )}
    </div>
  );
}
