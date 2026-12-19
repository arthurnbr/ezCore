import { ChirpMark } from "@/components/ChirpMark";
import {
  type FirmwareSnapshot,
  type LogLevel,
  type PowerMode,
  type QuickGestureId,
  SW1_THRESHOLDS_MS,
  applyClicks,
  applyHoldMilestone,
  applyHoldRelease,
  applyPowerMode,
  createInitialFirmwareSnapshot,
  evaluateLedOutput,
  getActiveLink,
  getStateLabel,
  tickFirmware,
  toggleLowBattery,
  triggerQuickGesture,
} from "@/lib/firmwareSim";
import { soundEngine } from "@/lib/sound";
import {
  BatteryLow,
  Bluetooth,
  Cable,
  PlugZap,
  Radio,
  RotateCcw,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

type PlaygroundCameraPreset = "hero" | "back" | "dock";

interface CameraTargetState {
  theta: number;
  phi: number;
  radius: number;
  targetY: number;
}

const MODEL_URL = "/models/ezcore-traveler.glb";
const FALLBACK_STILL_URL = "/media/stills/hero_control.webp";
const ASSEMBLY_TILT_X = -114 * (Math.PI / 180);
const NORMALIZED_TAG_MAX_DIM = 2.1;
const DOCK_SLIDE_DISTANCE_M = 0.032;
const HOLD_BAR_MAX_MS = 15_500;

function getPresetCamera(preset: PlaygroundCameraPreset, docked: boolean): CameraTargetState {
  switch (preset) {
    case "hero":
      return {
        theta: 0.36,
        phi: 1.36,
        radius: docked ? 4.85 : 4.05,
        targetY: docked ? -0.18 : 0.0,
      };
    case "back":
      return {
        theta: Math.PI + 0.28,
        phi: 1.42,
        radius: docked ? 4.35 : 3.65,
        targetY: docked ? -0.14 : -0.05,
      };
    case "dock":
      return {
        theta: 0.74,
        phi: 1.5,
        radius: 4.45,
        targetY: -0.26,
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

interface Playground3DCanvasProps {
  cameraPreset: PlaygroundCameraPreset;
  resetOrbitTick: number;
  docked: boolean;
  charging: boolean;
  ledRedActive: boolean;
  ledGreenActive: boolean;
  pulsing: boolean;
  ledDescription: string;
}

function Playground3DCanvas({
  cameraPreset,
  resetOrbitTick,
  docked,
  charging,
  ledRedActive,
  ledGreenActive,
  pulsing,
  ledDescription,
}: Playground3DCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [hasEnteredViewport, setHasEnteredViewport] = useState(false);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [isDragging, setIsDragging] = useState(false);

  const isVisibleRef = useRef(false);
  const restartLoopRef = useRef<(() => void) | null>(null);
  const orbitOffsetRef = useRef({ theta: 0, phi: 0 });

  const propsRef = useRef({
    cameraPreset,
    docked,
    charging,
    ledRedActive,
    ledGreenActive,
    pulsing,
  });

  useEffect(() => {
    propsRef.current = {
      cameraPreset,
      docked,
      charging,
      ledRedActive,
      ledGreenActive,
      pulsing,
    };
  }, [cameraPreset, docked, charging, ledRedActive, ledGreenActive, pulsing]);

  // Reset user drag offset when preset changes or reset is requested
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional ref reset on preset/tick change
  useEffect(() => {
    orbitOffsetRef.current.theta = 0;
    orbitOffsetRef.current.phi = 0;
  }, [cameraPreset, resetOrbitTick]);

  // Observe visibility: lazy-init Three.js and pause RAF when offscreen
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const visible = entry.isIntersecting;
        isVisibleRef.current = visible;
        if (visible) {
          setHasEnteredViewport(true);
          restartLoopRef.current?.();
        }
      },
      { rootMargin: "220px 0px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!hasEnteredViewport) return;
    const container = canvasHostRef.current;
    if (!container) return;

    setLoadState("loading");

    let disposed = false;
    let rafId = 0;
    let loopRunning = false;

    const motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = motionMedia.matches;
    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
    };
    motionMedia.addEventListener("change", handleMotionChange);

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

    const scene = new THREE.Scene();
    const initialWidth = Math.max(container.clientWidth, 1);
    const initialHeight = Math.max(container.clientHeight, 1);
    renderer.setSize(initialWidth, initialHeight, false);

    const camera = new THREE.PerspectiveCamera(34, initialWidth / initialHeight, 0.1, 50);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;

    const keyLight = new THREE.DirectionalLight(0xeef2f7, 2.2);
    keyLight.position.set(3.2, 4.2, 3.8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd9b563, 1.35);
    rimLight.position.set(-3.4, 2.1, -3.2);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x8a95a8, 0.55);
    fillLight.position.set(-2.8, -1.8, 2.4);
    scene.add(fillLight);

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    const assemblyGroup = new THREE.Group();
    assemblyGroup.rotation.x = ASSEMBLY_TILT_X;
    stageGroup.add(assemblyGroup);

    let dockRoot: THREE.Object3D | null = null;
    const dockRestPos = new THREE.Vector3();
    const dockLocalDownDir = new THREE.Vector3(0, -1, 0);
    const dockMaterials: THREE.MeshStandardMaterial[] = [];

    let ledRedMat: THREE.MeshStandardMaterial | null = null;
    let ledGreenMat: THREE.MeshStandardMaterial | null = null;
    let ledRedLight: THREE.PointLight | null = null;
    let ledGreenLight: THREE.PointLight | null = null;

    const initialCam = getPresetCamera(propsRef.current.cameraPreset, propsRef.current.docked);
    const currentCam = { ...initialCam };
    const lookTarget = new THREE.Vector3(0, initialCam.targetY, 0);

    let dockProgress = propsRef.current.docked ? 1 : 0;
    let redGlow = 0;
    let greenGlow = 0;

    // Interactive orbit drag + subtle hover parallax
    let activePointerId: number | null = null;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let targetHoverYaw = 0;
    let targetHoverPitch = 0;
    let hoverYaw = 0;
    let hoverPitch = 0;

    const onPointerDown = (event: PointerEvent) => {
      activePointerId = event.pointerId;
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;
      setIsDragging(true);
      try {
        container.setPointerCapture(event.pointerId);
      } catch {
        // Ignore if capture is unavailable
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (activePointerId === event.pointerId) {
        const dx = event.clientX - lastPointerX;
        const dy = event.clientY - lastPointerY;
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
        orbitOffsetRef.current.theta -= dx * 0.0085;
        orbitOffsetRef.current.phi = clamp(orbitOffsetRef.current.phi - dy * 0.0065, -0.85, 0.85);
        return;
      }

      if (reducedMotion) {
        targetHoverYaw = 0;
        targetHoverPitch = 0;
        return;
      }
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      const ny = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      targetHoverYaw = nx * 0.14;
      targetHoverPitch = -ny * 0.09;
    };

    const onPointerUp = (event: PointerEvent) => {
      if (activePointerId !== event.pointerId) return;
      activePointerId = null;
      setIsDragging(false);
      try {
        container.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore if not captured
      }
    };

    const onPointerLeave = () => {
      if (activePointerId === null) {
        targetHoverYaw = 0;
        targetHoverPitch = 0;
      }
    };

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerUp);
    container.addEventListener("pointerleave", onPointerLeave);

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

        if (foundDockRoot) {
          dockRoot = foundDockRoot;
          dockRestPos.copy(foundDockRoot.position);
          dockLocalDownDir.set(0, -1, 0).applyQuaternion(foundDockRoot.quaternion).normalize();
        }

        assemblyGroup.add(root);
        assemblyGroup.updateMatrixWorld(true);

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

    let lastTime = performance.now();
    let elapsed = 0;

    const animate = (now: number) => {
      if (disposed) {
        loopRunning = false;
        return;
      }

      if (!isVisibleRef.current) {
        loopRunning = false;
        return;
      }

      rafId = requestAnimationFrame(animate);

      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      const props = propsRef.current;
      const dampFast = reducedMotion ? 1 : 1 - Math.exp(-10 * dt);
      const dampSmooth = reducedMotion ? 1 : 1 - Math.exp(-6.5 * dt);

      if (reducedMotion || activePointerId !== null) {
        targetHoverYaw = 0;
        targetHoverPitch = 0;
      }
      hoverYaw += (targetHoverYaw - hoverYaw) * dampSmooth;
      hoverPitch += (targetHoverPitch - hoverPitch) * dampSmooth;

      const presetTarget = getPresetCamera(props.cameraPreset, props.docked);
      const desiredTheta = presetTarget.theta + orbitOffsetRef.current.theta + hoverYaw;
      const desiredPhi = clamp(
        presetTarget.phi + orbitOffsetRef.current.phi + hoverPitch,
        0.38,
        Math.PI - 0.38,
      );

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

      const targetFloatY = reducedMotion ? 0 : Math.sin(elapsed * 1.1) * 0.025;
      stageGroup.position.y += (targetFloatY - stageGroup.position.y) * dampSmooth;

      const isRimPulsing = !reducedMotion && props.pulsing;
      const pulseWave = 0.5 + 0.5 * Math.sin(elapsed * 2.8);
      const targetRimIntensity = isRimPulsing ? 1.35 + pulseWave * 0.95 : 1.35;
      rimLight.intensity += (targetRimIntensity - rimLight.intensity) * dampFast;

      // Magnetic 24° dock slide-in / slide-out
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

      // LED emissive & PointLight glow
      const chargeWave = reducedMotion ? 0.65 : 0.5 + 0.5 * Math.sin(elapsed * 1.9);
      let targetRed = 0;
      let targetGreen = 0;

      if (props.ledRedActive) {
        targetRed = 1.0;
      } else if (props.charging && !props.ledGreenActive) {
        targetRed = 0.14 + 0.28 * chargeWave;
      }

      if (props.ledGreenActive) {
        targetGreen = props.pulsing ? 0.55 + 0.45 * pulseWave : 1.0;
      }

      redGlow += (targetRed - redGlow) * dampFast;
      greenGlow += (targetGreen - greenGlow) * dampFast;

      if (ledRedMat) {
        ledRedMat.emissiveIntensity = redGlow * 3.6;
      }
      if (ledRedLight) {
        ledRedLight.intensity = redGlow * 0.48;
      }
      if (ledGreenMat) {
        ledGreenMat.emissiveIntensity = greenGlow * 3.6;
      }
      if (ledGreenLight) {
        ledGreenLight.intensity = greenGlow * 0.48;
      }

      renderer.render(scene, camera);
    };

    const startLoop = () => {
      if (disposed || loopRunning || !isVisibleRef.current) return;
      loopRunning = true;
      lastTime = performance.now();
      rafId = requestAnimationFrame(animate);
    };

    restartLoopRef.current = startLoop;
    startLoop();

    return () => {
      disposed = true;
      loopRunning = false;
      restartLoopRef.current = null;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      motionMedia.removeEventListener("change", handleMotionChange);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerUp);
      container.removeEventListener("pointerleave", onPointerLeave);

      disposeObject3D(scene);
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();

      if (canvas.parentNode === container) {
        container.removeChild(canvas);
      }
    };
  }, [hasEnteredViewport]);

  const showGoldBackdrop = docked || pulsing;

  return (
    <div
      ref={wrapperRef}
      className="relative flex min-h-[420px] w-full flex-col justify-between overflow-hidden rounded-2xl border border-ardoise bg-carbone lg:min-h-[580px]"
    >
      {/* Studio radial frost backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 68% 60% at 50% 48%, rgba(236, 236, 234, 0.055) 0%, rgba(236, 236, 234, 0.015) 44%, transparent 74%)",
        }}
      />

      {/* Or pogo #C9A54C rim aura when docked or pulsing */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ${
          showGoldBackdrop ? "opacity-100" : "opacity-0"
        }`}
        style={{
          background:
            "radial-gradient(ellipse 64% 58% at 50% 52%, rgba(201, 165, 76, 0.13) 0%, rgba(201, 165, 76, 0.035) 42%, transparent 72%)",
        }}
      />

      {/* WebGL Canvas mount */}
      <div
        ref={canvasHostRef}
        className={`absolute inset-0 transition-opacity duration-500 ${
          isDragging ? "cursor-grabbing" : "cursor-grab"
        } ${loadState === "ready" ? "opacity-100" : "opacity-0"}`}
        aria-label="Modèle 3D interactif ezCORE Traveler"
      />

      {/* Loading veil */}
      {(loadState === "idle" || loadState === "loading") && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3">
          <ChirpMark mode="loop" className="h-9 w-9 text-givre/80" />
          <span className="font-mono text-[11px] tracking-widest text-cendre uppercase">
            Initialisation scène 3D…
          </span>
        </div>
      )}

      {/* Clean WebGL fallback */}
      {loadState === "error" && (
        <div className="absolute inset-0 flex items-center justify-center bg-carbone">
          <img
            src={FALLBACK_STILL_URL}
            alt="ezCORE Traveler — Vue studio"
            className="h-full w-full object-cover opacity-90"
          />
          <div className="absolute inset-x-4 bottom-14 rounded-lg border border-ardoise bg-carbone/85 px-3 py-2 text-center font-mono text-[11px] text-cendre backdrop-blur-sm">
            WebGL indisponible — aperçu studio actif (LEDs simulées ci-contre)
          </div>
        </div>
      )}

      {/* Top HUD: live LED indicator + drag hint */}
      <div className="pointer-events-none relative z-10 flex items-center justify-between p-4">
        <div className="inline-flex items-center gap-2.5 rounded-full border border-ardoise/80 bg-carbone/75 px-3 py-1.5 backdrop-blur-md">
          <span className="flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full transition-all duration-150"
              style={{
                backgroundColor: "#D93025",
                opacity: ledRedActive ? 1 : charging ? 0.5 : 0.2,
                boxShadow: ledRedActive ? "0 0 10px rgba(217, 48, 37, 0.9)" : "none",
              }}
            />
            <span
              className="h-2 w-2 rounded-full transition-all duration-150"
              style={{
                backgroundColor: "#22C55E",
                opacity: ledGreenActive ? 1 : 0.2,
                boxShadow: ledGreenActive ? "0 0 10px rgba(34, 197, 94, 0.9)" : "none",
              }}
            />
          </span>
          <span className="font-mono text-[11px] text-givre/90">{ledDescription}</span>
        </div>

        <span className="hidden rounded-full border border-ardoise/70 bg-carbone/70 px-2.5 py-1 font-mono text-[10px] tracking-wider text-cendre uppercase backdrop-blur-md sm:inline-block">
          Glisser pour orbiter
        </span>
      </div>

      {/* Bottom spacer handled by parent overlay controls */}
      <div className="pointer-events-none h-12" />
    </div>
  );
}

const CAMERA_PRESETS: ReadonlyArray<{
  id: PlaygroundCameraPreset;
  label: string;
}> = [
  { id: "hero", label: "Héros" },
  { id: "back", label: "Dos / Pogo" },
  { id: "dock", label: "Dock 24°" },
];

const QUICK_GESTURES: ReadonlyArray<{
  id: QuickGestureId;
  label: string;
  offLabel?: string;
}> = [
  { id: "click_1", label: "1 clic · État", offLabel: "1 clic · Allumer" },
  { id: "click_2", label: "2 clics · Advert" },
  { id: "click_3", label: "3 clics · BLE" },
  { id: "hold_2s", label: "2 s · Appairage" },
  { id: "hold_3_5s", label: "3,5 s · Veille" },
  { id: "hold_9s", label: "9 s · DFU" },
];

const HOLD_MARKERS = [
  { label: "2s", ms: SW1_THRESHOLDS_MS.PAIRING_HOLD },
  { label: "3.5s", ms: SW1_THRESHOLDS_MS.POWER_OFF_HOLD },
  { label: "9s", ms: SW1_THRESHOLDS_MS.DFU_HOLD },
  { label: "15s", ms: SW1_THRESHOLDS_MS.STUCK_SAFETY },
] as const;

function logLevelColor(level: LogLevel): string {
  switch (level) {
    case "radio":
      return "text-led-green";
    case "usb":
      return "text-pogo";
    case "warn":
      return "text-led-red";
    case "power":
      return "text-givre";
    case "info":
      return "text-cendre";
  }
}

export function HardwarePlaygroundSection() {
  const [firmware, setFirmware] = useState<FirmwareSnapshot>(() =>
    createInitialFirmwareSnapshot(Date.now()),
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [cameraPreset, setCameraPreset] = useState<PlaygroundCameraPreset>("hero");
  const [resetOrbitTick, setResetOrbitTick] = useState(0);

  // Physical SW1 hold & multi-click state
  const [isPressed, setIsPressed] = useState(false);
  const [holdElapsedMs, setHoldElapsedMs] = useState(0);

  const pressStartRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef({
    pairing: false,
    powerOffArm: false,
    dfu: false,
    stuck: false,
  });
  const clickCountRef = useRef(0);
  const clickTimerRef = useRef<number | null>(null);

  // Tick firmware clock at ~16 Hz for smooth LED patterns, pairing countdown & hold bar
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      setFirmware((prev) => tickFirmware(prev, t));

      if (pressStartRef.current !== null) {
        const elapsed = t - pressStartRef.current;
        setHoldElapsedMs(elapsed);

        if (elapsed >= SW1_THRESHOLDS_MS.PAIRING_HOLD && !holdTriggeredRef.current.pairing) {
          holdTriggeredRef.current.pairing = true;
          setFirmware((prev) => applyHoldMilestone(prev, "pairing", t));
        }

        if (elapsed >= SW1_THRESHOLDS_MS.POWER_OFF_HOLD && !holdTriggeredRef.current.powerOffArm) {
          holdTriggeredRef.current.powerOffArm = true;
          setFirmware((prev) => applyHoldMilestone(prev, "power_off_arm", t));
        }

        if (elapsed >= SW1_THRESHOLDS_MS.DFU_HOLD && !holdTriggeredRef.current.dfu) {
          holdTriggeredRef.current.dfu = true;
          setFirmware((prev) => applyHoldMilestone(prev, "dfu", t));
        }

        if (elapsed >= SW1_THRESHOLDS_MS.STUCK_SAFETY && !holdTriggeredRef.current.stuck) {
          holdTriggeredRef.current.stuck = true;
          setFirmware((prev) => applyHoldMilestone(prev, "stuck", t));
        }
      }
    }, 60);

    return () => {
      window.clearInterval(intervalId);
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  const commitPendingClicks = useCallback(() => {
    const count = clickCountRef.current;
    clickCountRef.current = 0;
    clickTimerRef.current = null;
    if (count <= 0) return;
    const clampedCount = Math.min(count, 3) as 1 | 2 | 3;
    const t = Date.now();
    if (clampedCount === 2) {
      soundEngine.playChirp(0.08);
    }
    setFirmware((prev) => applyClicks(prev, clampedCount, t));
  }, []);

  const handleSw1Press = useCallback(() => {
    if (pressStartRef.current !== null) return;
    soundEngine.playButtonClick(false);
    pressStartRef.current = Date.now();
    holdTriggeredRef.current = {
      pairing: false,
      powerOffArm: false,
      dfu: false,
      stuck: false,
    };
    setIsPressed(true);
    setHoldElapsedMs(0);

    if (clickTimerRef.current !== null) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
  }, []);

  const handleSw1Release = useCallback(() => {
    if (pressStartRef.current === null) return;
    const t = Date.now();
    const duration = t - pressStartRef.current;
    pressStartRef.current = null;
    setIsPressed(false);
    setHoldElapsedMs(0);
    soundEngine.playButtonClick(true);

    const anyHoldTriggered =
      holdTriggeredRef.current.pairing ||
      holdTriggeredRef.current.powerOffArm ||
      holdTriggeredRef.current.dfu ||
      holdTriggeredRef.current.stuck;

    if (anyHoldTriggered) {
      clickCountRef.current = 0;
      setFirmware((prev) => applyHoldRelease(prev, t));
      return;
    }

    if (duration >= SW1_THRESHOLDS_MS.DEBOUNCE) {
      clickCountRef.current += 1;
      if (clickCountRef.current >= 3) {
        commitPendingClicks();
      } else {
        clickTimerRef.current = window.setTimeout(
          commitPendingClicks,
          SW1_THRESHOLDS_MS.MULTI_CLICK_WINDOW,
        );
      }
    }
  }, [commitPendingClicks]);

  const handleQuickGesture = useCallback((gesture: QuickGestureId) => {
    soundEngine.playButtonClick(false);
    if (gesture === "click_2") {
      soundEngine.playChirp(0.08);
    }
    const t = Date.now();
    setNowMs(t);
    setFirmware((prev) => triggerQuickGesture(prev, gesture, t));
  }, []);

  const handlePowerModeChange = useCallback((mode: PowerMode) => {
    if (mode === "dock_usb") {
      soundEngine.playDockClack();
    } else {
      soundEngine.playButtonClick(true);
    }
    const t = Date.now();
    setNowMs(t);
    setFirmware((prev) => applyPowerMode(prev, mode, t));
  }, []);

  const handleToggleBattery = useCallback(() => {
    const t = Date.now();
    setNowMs(t);
    setFirmware((prev) => toggleLowBattery(prev, t));
  }, []);

  const ledOutput = useMemo(() => evaluateLedOutput(firmware, nowMs), [firmware, nowMs]);
  const activeLink = getActiveLink(firmware);
  const isDocked = firmware.powerMode === "dock_usb";
  const isOffOrChargeOnly = firmware.state === "system_off" || firmware.state === "charge_only";
  const pairingSecondsLeft =
    firmware.state === "pairing" && firmware.pairingExpiresAt !== null
      ? Math.max(0, Math.ceil((firmware.pairingExpiresAt - nowMs) / 1000))
      : null;

  const holdPct = clamp((holdElapsedMs / HOLD_BAR_MAX_MS) * 100, 0, 100);
  const holdBarColor =
    holdElapsedMs >= SW1_THRESHOLDS_MS.STUCK_SAFETY
      ? "bg-pogo"
      : holdElapsedMs >= SW1_THRESHOLDS_MS.DFU_HOLD
        ? "bg-led-red"
        : holdElapsedMs >= SW1_THRESHOLDS_MS.POWER_OFF_HOLD
          ? "bg-led-red"
          : holdElapsedMs >= SW1_THRESHOLDS_MS.PAIRING_HOLD
            ? "bg-led-green"
            : "bg-givre";

  const recentLogs = firmware.logs.slice(0, 5);

  return (
    <section id="playground" className="relative border-t border-ardoise bg-carbone py-24 sm:py-32">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="mb-12 max-w-3xl">
          <p className="font-mono text-xs tracking-[0.22em] text-pogo uppercase">
            04 / PLAYGROUND HARDWARE 3D
          </p>
          <h2 className="font-display mt-3 text-3xl leading-[1.05] text-givre sm:text-5xl">
            UN BOUTON. DEUX LED. ZÉRO BRUIT.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-cendre sm:text-lg">
            Testez en direct la machine à états réelle du firmware{" "}
            <span className="font-mono text-sm text-givre">ezcore_v5</span> : clics courts, maintien
            prolongé sur <span className="font-mono text-sm text-givre">SW1</span>, priorité{" "}
            <span className="font-mono text-sm text-pogo">USB &gt; BLE</span> au dock magnétique 24°
            et sécurité bouton coincé.
          </p>
        </div>

        {/* Main 2-column Playground */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
          {/* Left: 3D Hardware Stage */}
          <div className="relative lg:col-span-7">
            <Playground3DCanvas
              cameraPreset={cameraPreset}
              resetOrbitTick={resetOrbitTick}
              docked={isDocked}
              charging={ledOutput.charging}
              ledRedActive={ledOutput.ledRedActive}
              ledGreenActive={ledOutput.ledGreenActive}
              pulsing={ledOutput.pulsing}
              ledDescription={ledOutput.description}
            />

            {/* Camera preset bar floating at bottom of 3D stage */}
            <div className="absolute inset-x-4 bottom-4 z-10 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 rounded-full border border-ardoise bg-carbone/85 p-1 backdrop-blur-md">
                {CAMERA_PRESETS.map((preset) => {
                  const active = cameraPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setCameraPreset(preset.id);
                        setResetOrbitTick((n) => n + 1);
                      }}
                      className={`rounded-full px-3 py-1 font-mono text-[11px] transition-colors ${
                        active
                          ? "bg-givre text-carbone font-medium"
                          : "text-cendre hover:text-givre"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setResetOrbitTick((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-full border border-ardoise bg-carbone/85 px-3 py-1.5 font-mono text-[11px] text-cendre backdrop-blur-md transition-colors hover:border-givre/40 hover:text-givre"
                title="Réinitialiser l'angle de caméra"
              >
                <RotateCcw className="h-3 w-3" />
                Recentrer
              </button>
            </div>
          </div>

          {/* Right: Hardware Control Panel */}
          <div className="surface-card flex flex-col justify-between gap-5 rounded-2xl p-5 sm:p-6 lg:col-span-5">
            {/* 1. Physical SW1 Button + Hold Progress */}
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] tracking-[0.16em] text-cendre uppercase">
                  Bouton tactile · SW1 (P0.02)
                </span>
                <button
                  type="button"
                  onClick={handleToggleBattery}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                    firmware.batteryPct < 15
                      ? "border-led-red/50 bg-led-red/10 text-led-red"
                      : "border-ardoise bg-carbone/70 text-cendre hover:text-givre"
                  }`}
                  title="Basculer entre batterie nominale (86 %) et batterie critique (11 %)"
                >
                  <BatteryLow className="h-3.5 w-3.5" />
                  {firmware.batteryPct}%
                </button>
              </div>

              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.focus();
                  handleSw1Press();
                }}
                onPointerUp={handleSw1Release}
                onPointerCancel={handleSw1Release}
                onPointerLeave={() => {
                  if (isPressed) handleSw1Release();
                }}
                onKeyDown={(e) => {
                  if (e.code === "Space" && !e.repeat) {
                    e.preventDefault();
                    handleSw1Press();
                  }
                }}
                onKeyUp={(e) => {
                  if (e.code === "Space") {
                    e.preventDefault();
                    handleSw1Release();
                  }
                }}
                className={`mt-3 flex w-full select-none items-center justify-between rounded-xl border px-4 py-4 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-pogo ${
                  isPressed
                    ? "translate-y-[1px] border-pogo/70 bg-carbone shadow-inner"
                    : "border-ardoise bg-carbone/85 hover:border-givre/35"
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <span
                    className={`flex h-11 w-11 items-center justify-center rounded-full border transition-all ${
                      isPressed
                        ? "scale-95 border-pogo bg-pogo/15 text-pogo"
                        : "border-ardoise bg-graphite text-givre"
                    }`}
                  >
                    <Radio className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="font-display-tight text-sm text-givre">
                      {isPressed ? "MAINTIEN SW1 EN COURS…" : "APPUYER / MAINTENIR SW1"}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-cendre">
                      Clic 1×/2×/3× ou barre Espace (maintien jusqu’à 15 s)
                    </div>
                  </div>
                </div>

                <span className="font-mono text-xs tabular-nums text-givre">
                  {isPressed ? `${(holdElapsedMs / 1000).toFixed(1)}s` : "IDLE"}
                </span>
              </button>

              {/* Real-time hold duration bar with markers at 2s, 3.5s, 9s, 15s */}
              <div className="mt-3">
                <div className="relative h-2 w-full overflow-hidden rounded-full bg-carbone border border-ardoise/80">
                  <div
                    className={`h-full transition-[width] duration-75 ${holdBarColor}`}
                    style={{ width: `${holdPct}%` }}
                  />
                  {HOLD_MARKERS.map((marker) => (
                    <span
                      key={marker.label}
                      aria-hidden="true"
                      className="absolute top-0 bottom-0 w-px bg-givre/35"
                      style={{
                        left: `${(marker.ms / HOLD_BAR_MAX_MS) * 100}%`,
                      }}
                    />
                  ))}
                </div>
                <div className="relative mt-1.5 h-4 font-mono text-[10px] text-cendre">
                  {HOLD_MARKERS.map((marker) => {
                    const reached = holdElapsedMs >= marker.ms;
                    return (
                      <span
                        key={marker.label}
                        className={`absolute -translate-x-1/2 transition-colors ${
                          reached ? "text-givre font-medium" : "text-cendre/80"
                        }`}
                        style={{
                          left: `${(marker.ms / HOLD_BAR_MAX_MS) * 100}%`,
                        }}
                      >
                        {marker.label}
                      </span>
                    );
                  })}
                </div>
              </div>

              {firmware.pocketStuckIgnored && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-pogo/40 bg-pogo/10 px-3 py-1.5 font-mono text-[11px] text-pogo">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>Easter egg sécurité poche (&gt; 15 s) : relâchez SW1 pour réarmer.</span>
                </div>
              )}
            </div>

            {/* 2. Quick-trigger gesture pills */}
            <div className="hairline-t pt-4">
              <div className="mb-2.5 font-mono text-[11px] tracking-[0.16em] text-cendre uppercase">
                Gestes rapides
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {QUICK_GESTURES.map((gesture) => (
                  <button
                    key={gesture.id}
                    type="button"
                    onClick={() => handleQuickGesture(gesture.id)}
                    className="rounded-lg border border-ardoise bg-carbone/70 px-2.5 py-2 text-left font-mono text-[11px] text-givre/90 transition-colors hover:border-pogo/50 hover:bg-carbone hover:text-givre"
                  >
                    {isOffOrChargeOnly && gesture.offLabel ? gesture.offLabel : gesture.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Dock & Alimentation selector */}
            <div className="hairline-t pt-4">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="font-mono text-[11px] tracking-[0.16em] text-cendre uppercase">
                  Dock &amp; Alimentation
                </span>
                {activeLink === "USB" && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-pogo/50 bg-pogo/15 px-2 py-0.5 font-mono text-[10px] font-medium text-pogo">
                    <Cable className="h-3 w-3" />
                    USB &gt; BLE · Or pogo
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: "free" as const,
                      label: "En poche (BLE)",
                      icon: Smartphone,
                    },
                    {
                      id: "dock_usb" as const,
                      label: "Dock USB (PC)",
                      icon: Cable,
                    },
                    {
                      id: "wall_charger" as const,
                      label: "Chargeur mural",
                      icon: PlugZap,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = firmware.powerMode === item.id;
                  const isUsbActive = active && item.id === "dock_usb";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handlePowerModeChange(item.id)}
                      className={`flex flex-col items-start gap-1.5 rounded-xl border p-2.5 text-left transition-colors ${
                        isUsbActive
                          ? "border-pogo bg-pogo/12 text-pogo"
                          : active
                            ? "border-givre/50 bg-carbone text-givre"
                            : "border-ardoise bg-carbone/50 text-cendre hover:border-givre/30 hover:text-givre"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="font-mono text-[11px] leading-tight">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Journal Firmware (IBM Plex Mono) */}
            <div className="hairline-t pt-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono text-[11px] tracking-[0.16em] text-cendre uppercase">
                  Journal Firmware
                </span>
                {pairingSecondsLeft !== null && (
                  <span className="font-mono text-[11px] text-led-green tabular-nums">
                    PAIRING {pairingSecondsLeft}s
                  </span>
                )}
              </div>

              {/* Register & Transport status strip */}
              <div className="grid grid-cols-3 gap-2 rounded-t-xl border border-ardoise bg-carbone px-3 py-2 font-mono text-[11px]">
                <div>
                  <div className="text-[9px] tracking-wider text-cendre uppercase">state</div>
                  <div className="mt-0.5 truncate text-givre">{getStateLabel(firmware.state)}</div>
                </div>
                <div>
                  <div className="text-[9px] tracking-wider text-cendre uppercase">activeLink</div>
                  <div
                    className={`mt-0.5 inline-flex items-center gap-1 font-medium ${
                      activeLink === "USB"
                        ? "text-pogo"
                        : activeLink === "BLE"
                          ? "text-led-green"
                          : "text-cendre"
                    }`}
                  >
                    {activeLink === "BLE" && <Bluetooth className="h-3 w-3" />}
                    {activeLink === "USB" && <Cable className="h-3 w-3" />}
                    {activeLink}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] tracking-wider text-cendre uppercase">GPREGRET</div>
                  <div className="mt-0.5 truncate text-givre/90">{firmware.gpregret}</div>
                </div>
              </div>

              {/* Last 5 firmware events */}
              <div className="rounded-b-xl border-x border-b border-ardoise bg-[#070708] p-3 font-mono text-[11px] leading-relaxed">
                <ul className="space-y-1.5">
                  {recentLogs.map((entry) => (
                    <li key={entry.id} className="flex items-start gap-2 overflow-hidden">
                      <span className="shrink-0 text-cendre/60 tabular-nums">{entry.ts}</span>
                      <span className={`min-w-0 break-words ${logLevelColor(entry.level)}`}>
                        {entry.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
