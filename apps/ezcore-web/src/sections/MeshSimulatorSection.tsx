import {
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Radio,
  Reply,
  RotateCcw,
  Signal,
  SignalZero,
  Terminal,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { soundEngine } from "../lib/sound";

type NodeKind = "source" | "relay" | "peer-ezcore" | "peer-legacy";

interface MeshNode {
  id: string;
  label: string;
  sublabel: string;
  kind: NodeKind;
  /** Normalized terrain coordinates [0..1] */
  x: number;
  y: number;
  elevation: string;
  active: boolean;
}

interface CellTower {
  id: string;
  label: string;
  x: number;
  y: number;
}

interface SimMessage {
  id: string;
  msgId32: number;
  sender: string;
  text: string;
  timestamp: string;
  reactions: string[];
  replyToId?: string;
  replyToPreview?: string;
  deliveredLeo: boolean;
  deliveredCamille: boolean;
}

type ActionKind = "text" | "reaction" | "reply";

interface Ezr1Frame {
  kind: "REACTION_ADD" | "REPLY_LINK";
  verKind: number;
  targetId32: number;
  payloadBytes: number[];
  payloadLabel: string;
  transport: string;
  totalBytes: number;
  rawHex: string[];
}

interface ActiveTransmission {
  id: number;
  action: ActionKind;
  startedAt: number;
  /** Ordered hop segments: stage 0 = from source to first hop(s), stage 1 = from relays to destinations */
  stages: Array<{
    fromId: string;
    toId: string;
    startMs: number;
    durationMs: number;
  }>;
  reachedPeers: string[];
  ackAtMs: number;
  endMs: number;
}

interface TelemetrySnapshot {
  rssi: number | null;
  snr: number | null;
  hops: number;
  airtimeMs: number;
  frequency: string;
  routeLabel: string;
  reachableLeo: boolean;
  reachableCamille: boolean;
}

const INITIAL_NODES: MeshNode[] = [
  {
    id: "you",
    label: "Toi · ezCORE",
    sublabel: "Source · _extra1=0x455A",
    kind: "source",
    x: 0.16,
    y: 0.66,
    elevation: "1320m",
    active: true,
  },
  {
    id: "relay-north",
    label: "Relais Crête Nord",
    sublabel: "Répéteur MeshCore",
    kind: "relay",
    x: 0.46,
    y: 0.25,
    elevation: "2110m",
    active: true,
  },
  {
    id: "relay-col",
    label: "Relais Col 1840m",
    sublabel: "Répéteur MeshCore",
    kind: "relay",
    x: 0.54,
    y: 0.68,
    elevation: "1840m",
    active: true,
  },
  {
    id: "leo",
    label: "Léo · ezCORE",
    sublabel: "_extra1=0x455A · EZR1",
    kind: "peer-ezcore",
    x: 0.84,
    y: 0.34,
    elevation: "1760m",
    active: true,
  },
  {
    id: "camille",
    label: "Camille · MeshCore",
    sublabel: "Client standard",
    kind: "peer-legacy",
    x: 0.83,
    y: 0.72,
    elevation: "1490m",
    active: true,
  },
];

const CELL_TOWERS: CellTower[] = [
  { id: "cell-vallee", label: "Antenne 4G Vallée", x: 0.26, y: 0.24 },
  { id: "cell-bourg", label: "Antenne 4G Bourg", x: 0.66, y: 0.84 },
];

const INITIAL_TEXT = "On arrive au refuge dans 20 min";
const REPLY_TEXT = "Parfait, je garde du thé chaud";

/** Maximum direct LoRa link range in normalized map units (~11 km terrain) */
const MAX_HOP_DIST = 0.56;

function crc32(input: string): number {
  let crc = 0xffffffff;
  const bytes = new TextEncoder().encode(input);
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u32ToLeBytes(val: number): number[] {
  return [val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) & 0xff];
}

function toHexByte(n: number): string {
  return n.toString(16).toUpperCase().padStart(2, "0");
}

function formatHex32(val: number): string {
  return `0x${val.toString(16).toUpperCase().padStart(8, "0")}`;
}

function buildEzr1Frame(
  kind: "REACTION_ADD" | "REPLY_LINK",
  targetId32: number,
  replyId32?: number,
): Ezr1Frame {
  const verKind = kind === "REACTION_ADD" ? 0x11 : 0x13;
  const payloadBytes =
    kind === "REACTION_ADD"
      ? Array.from(new TextEncoder().encode("⚡"))
      : u32ToLeBytes(replyId32 ?? 0x91c408f2);

  const bytes = [
    0x45,
    0x5a,
    verKind,
    ...u32ToLeBytes(targetId32),
    payloadBytes.length,
    ...payloadBytes,
  ];

  return {
    kind,
    verKind,
    targetId32,
    payloadBytes,
    payloadLabel:
      kind === "REACTION_ADD"
        ? `UTF-8 "⚡" (${payloadBytes.map(toHexByte).join(" ")})`
        : `reply_msg_id_32 = ${formatHex32(replyId32 ?? 0x91c408f2)} (LE)`,
    transport: "PAYLOAD_TYPE_GRP_DATA (0x06)",
    totalBytes: bytes.length,
    rawHex: bytes.map(toHexByte),
  };
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

interface RouteGraph {
  edges: Array<{ from: string; to: string; stage: number; distance: number }>;
  reached: Set<string>;
  maxHops: number;
  avgDistance: number;
}

function computeRoutes(nodes: MeshNode[]): RouteGraph {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const source = byId.get("you");
  if (!source) {
    return { edges: [], reached: new Set(), maxHops: 0, avgDistance: 0 };
  }

  const relays = nodes.filter((n) => n.kind === "relay" && n.active);
  const peers = nodes.filter((n) => n.kind === "peer-ezcore" || n.kind === "peer-legacy");

  const edges: Array<{ from: string; to: string; stage: number; distance: number }> = [];
  const reached = new Set<string>();
  const reachedRelays: MeshNode[] = [];

  // Stage 0: source -> active relays in range
  for (const relay of relays) {
    const d = dist(source, relay);
    if (d <= MAX_HOP_DIST) {
      edges.push({ from: source.id, to: relay.id, stage: 0, distance: d });
      reachedRelays.push(relay);
    }
  }

  // Stage 0 direct: source -> peers if close enough directly
  const directPeers = new Set<string>();
  for (const peer of peers) {
    const d = dist(source, peer);
    if (d <= MAX_HOP_DIST) {
      edges.push({ from: source.id, to: peer.id, stage: 0, distance: d });
      reached.add(peer.id);
      directPeers.add(peer.id);
    }
  }

  // Stage 1: reached relays -> peers in range (if not already direct, or via relay redundancy)
  for (const relay of reachedRelays) {
    for (const peer of peers) {
      if (directPeers.has(peer.id)) continue;
      const d = dist(relay, peer);
      if (d <= MAX_HOP_DIST) {
        edges.push({ from: relay.id, to: peer.id, stage: 1, distance: d });
        reached.add(peer.id);
      }
    }
  }

  const hasStage1 = edges.some((e) => e.stage === 1);
  const maxHops = reached.size === 0 ? 0 : hasStage1 ? 2 : 1;
  const avgDistance =
    edges.length > 0 ? edges.reduce((acc, e) => acc + e.distance, 0) / edges.length : 0;

  return { edges, reached, maxHops, avgDistance };
}

function nowTimeLabel(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function MeshSimulatorSection({
  simulatedOffline,
  onToggleOffline,
}: {
  simulatedOffline: boolean;
  onToggleOffline: () => void;
}) {
  const [nodes, setNodes] = useState<MeshNode[]>(INITIAL_NODES);
  const [messages, setMessages] = useState<SimMessage[]>(() => {
    const seedId = crc32(`you|seed|${INITIAL_TEXT}`);
    return [
      {
        id: "msg-seed",
        msgId32: seedId,
        sender: "Toi",
        text: INITIAL_TEXT,
        timestamp: "18:42",
        reactions: [],
        deliveredLeo: true,
        deliveredCamille: true,
      },
    ];
  });
  const [lastFrame, setLastFrame] = useState<Ezr1Frame>(() => {
    const seedId = crc32(`you|seed|${INITIAL_TEXT}`);
    const replyId = crc32(`you|reply|${REPLY_TEXT}`);
    return buildEzr1Frame("REPLY_LINK", seedId, replyId);
  });
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [lastActionNote, setLastActionNote] = useState<string>(
    "Prêt à transmettre sur 869.618 MHz (LoRa EU868).",
  );
  const [lastAirtime, setLastAirtime] = useState<number>(118);
  const [draggingSource, setDraggingSource] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasSizeRef = useRef<{ width: number; height: number }>({ width: 960, height: 420 });
  const txRef = useRef<ActiveTransmission | null>(null);
  const txCounterRef = useRef(1);
  const nodesRef = useRef<MeshNode[]>(nodes);
  const offlineRef = useRef<boolean>(simulatedOffline);
  const hoveredRef = useRef<string | null>(hoveredNodeId);
  const draggingRef = useRef<boolean>(draggingSource);
  const rafRef = useRef<number | null>(null);

  nodesRef.current = nodes;
  offlineRef.current = simulatedOffline;
  hoveredRef.current = hoveredNodeId;
  draggingRef.current = draggingSource;

  const routeGraph = useMemo(() => computeRoutes(nodes), [nodes]);

  const telemetry = useMemo<TelemetrySnapshot>(() => {
    const reachableLeo = routeGraph.reached.has("leo");
    const reachableCamille = routeGraph.reached.has("camille");
    const hasLink = reachableLeo || reachableCamille;

    const rssi = hasLink ? Math.round(-74 - routeGraph.avgDistance * 58) : null;
    const snr = hasLink ? Number((10.5 - routeGraph.avgDistance * 13.2).toFixed(1)) : null;

    let routeLabel = "Hors portée";
    if (hasLink) {
      routeLabel =
        routeGraph.maxHops === 1
          ? "Direct LoRa (1 saut)"
          : `Via relais MeshCore (${routeGraph.maxHops} sauts)`;
    }

    return {
      rssi,
      snr,
      hops: routeGraph.maxHops,
      airtimeMs: lastAirtime,
      frequency: "869.618 MHz",
      routeLabel,
      reachableLeo,
      reachableCamille,
    };
  }, [routeGraph, lastAirtime]);

  const drawCanvas = useCallback((now: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { width: w, height: h } = canvasSizeRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Background (Carbone #0A0A0B)
    ctx.fillStyle = "#0A0A0B";
    ctx.fillRect(0, 0, w, h);

    // 2. Subtle tactical grid
    ctx.strokeStyle = "rgba(43, 43, 46, 0.35)";
    ctx.lineWidth = 1;
    const gridStep = 48;
    ctx.beginPath();
    for (let gx = gridStep; gx < w; gx += gridStep) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
    }
    for (let gy = gridStep; gy < h; gy += gridStep) {
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
    }
    ctx.stroke();

    // 3. Minimalist IGN-style topographic contour rings in Ardoise #2B2B2E
    const peaks = [
      {
        cx: w * 0.46,
        cy: h * 0.25,
        rx: w * 0.23,
        ry: h * 0.32,
        rings: 5,
        rot: -0.18,
        elev: "2110m",
      },
      { cx: w * 0.55, cy: h * 0.72, rx: w * 0.2, ry: h * 0.26, rings: 4, rot: 0.24, elev: "1840m" },
      {
        cx: w * 0.84,
        cy: h * 0.36,
        rx: w * 0.16,
        ry: h * 0.24,
        rings: 3,
        rot: -0.32,
        elev: "1760m",
      },
      {
        cx: w * 0.15,
        cy: h * 0.68,
        rx: w * 0.15,
        ry: h * 0.22,
        rings: 3,
        rot: 0.15,
        elev: "1320m",
      },
    ];

    for (const p of peaks) {
      for (let r = 1; r <= p.rings; r++) {
        const scale = r / p.rings;
        ctx.save();
        ctx.translate(p.cx, p.cy);
        ctx.rotate(p.rot);
        ctx.beginPath();
        const steps = 48;
        for (let i = 0; i <= steps; i++) {
          const angle = (i / steps) * Math.PI * 2;
          const wobble = 1 + 0.08 * Math.sin(angle * 3 + r) + 0.05 * Math.cos(angle * 2 - r);
          const px = Math.cos(angle) * p.rx * scale * wobble;
          const py = Math.sin(angle) * p.ry * scale * wobble;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = r === 1 ? "rgba(43, 43, 46, 0.95)" : "rgba(43, 43, 46, 0.65)";
        ctx.lineWidth = r === 1 ? 1.2 : 0.9;
        ctx.stroke();
        ctx.restore();
      }

      // Contour elevation label
      ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = "rgba(142, 141, 137, 0.42)";
      ctx.textAlign = "left";
      ctx.fillText(p.elev, p.cx + p.rx * 0.22, p.cy - p.ry * 0.22);
    }

    const currentNodes = nodesRef.current;
    const isOffline = offlineRef.current;
    const currentRoutes = computeRoutes(currentNodes);
    const byId = new Map(currentNodes.map((n) => [n.id, n]));
    const tx = txRef.current;
    const elapsed = tx ? now - tx.startedAt : -1;
    const txActive = tx !== null && elapsed >= 0 && elapsed <= tx.endMs;

    // 4. Cell Towers (Antenne 4G Vallée & Bourg)
    for (const tower of CELL_TOWERS) {
      const txPos = tower.x * w;
      const tyPos = tower.y * h;

      // Subtle 4G coverage ring when online
      if (!isOffline) {
        ctx.beginPath();
        ctx.arc(txPos, tyPos, 28, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(142, 141, 137, 0.16)";
        ctx.setLineDash([3, 4]);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Tower mast icon
      ctx.save();
      ctx.translate(txPos, tyPos);
      ctx.strokeStyle = isOffline ? "rgba(142, 141, 137, 0.35)" : "rgba(142, 141, 137, 0.78)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(-6, 8);
      ctx.moveTo(0, -10);
      ctx.lineTo(6, 8);
      ctx.moveTo(-4, 2);
      ctx.lineTo(4, 2);
      ctx.stroke();

      // Tower emitter dot
      ctx.beginPath();
      ctx.arc(0, -11, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = isOffline ? "#2B2B2E" : "#8E8D89";
      ctx.fill();

      // Cross-out slash when offline
      if (isOffline) {
        ctx.strokeStyle = "#D93025";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-11, -11);
        ctx.lineTo(11, 11);
        ctx.stroke();
      }
      ctx.restore();

      // Label
      ctx.font = '500 10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = isOffline ? "rgba(142, 141, 137, 0.42)" : "rgba(142, 141, 137, 0.8)";
      ctx.fillText(tower.label, txPos, tyPos + 22);
      if (isOffline) {
        ctx.fillStyle = "rgba(217, 48, 37, 0.82)";
        ctx.fillText("HORS SERVICE", txPos, tyPos + 34);
      }
    }

    // 5. Passive Mesh links (subtle Ardoise dashed)
    for (const edge of currentRoutes.edges) {
      const a = byId.get(edge.from);
      const b = byId.get(edge.to);
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
      ctx.strokeStyle = "rgba(142, 141, 137, 0.24)";
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 6. Active LoRa Transmission Ripples & Lit Links
    if (txActive && tx) {
      // Expanding ripples from source at t=0
      const sourceNode = byId.get("you");
      if (sourceNode && elapsed < 780) {
        const p = elapsed / 780;
        ctx.beginPath();
        ctx.arc(sourceNode.x * w, sourceNode.y * h, 14 + p * Math.min(w, h) * 0.34, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(236, 236, 234, ${(1 - p) * 0.55})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Stage links & relay ripples
      const relayRippled = new Set<string>();
      for (const seg of tx.stages) {
        const fromNode = byId.get(seg.fromId);
        const toNode = byId.get(seg.toId);
        if (!fromNode || !toNode) continue;

        const segElapsed = elapsed - seg.startMs;
        if (segElapsed < 0) continue;

        const progress = Math.min(1, segElapsed / seg.durationMs);
        const x1 = fromNode.x * w;
        const y1 = fromNode.y * h;
        const x2 = toNode.x * w;
        const y2 = toNode.y * h;
        const cx = x1 + (x2 - x1) * progress;
        const cy = y1 + (y2 - y1) * progress;

        // Lit link in Givre #ECECEA, shifting to brief Or pogo #C9A54C on ACK
        const inAck = elapsed >= tx.ackAtMs && elapsed <= tx.ackAtMs + 420;
        const ackAlpha = inAck ? 1 - (elapsed - tx.ackAtMs) / 420 : 0;

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(cx, cy);
        ctx.strokeStyle =
          ackAlpha > 0.05
            ? `rgba(201, 165, 76, ${0.45 + ackAlpha * 0.55})`
            : "rgba(236, 236, 234, 0.88)";
        ctx.lineWidth = ackAlpha > 0.05 ? 2.2 : 1.8;
        ctx.stroke();

        // Moving packet pulse dot
        if (progress < 1) {
          ctx.beginPath();
          ctx.arc(cx, cy, 4, 0, Math.PI * 2);
          ctx.fillStyle = "#ECECEA";
          ctx.fill();
        }

        // Relay rebroadcast ripple
        if (seg.startMs > 0 && !relayRippled.has(seg.fromId) && segElapsed < 720) {
          relayRippled.add(seg.fromId);
          const rp = segElapsed / 720;
          ctx.beginPath();
          ctx.arc(x1, y1, 12 + rp * Math.min(w, h) * 0.28, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(236, 236, 234, ${(1 - rp) * 0.45})`;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      // Or pogo (#C9A54C) ACK ring on delivered destination peers
      if (elapsed >= tx.ackAtMs && elapsed <= tx.endMs) {
        const ackP = Math.min(1, (elapsed - tx.ackAtMs) / (tx.endMs - tx.ackAtMs));
        for (const peerId of tx.reachedPeers) {
          const peer = byId.get(peerId);
          if (!peer) continue;
          ctx.beginPath();
          ctx.arc(peer.x * w, peer.y * h, 14 + ackP * 28, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(201, 165, 76, ${(1 - ackP) * 0.9})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }

    // 7. Draw 5 Mesh Nodes
    for (const node of currentNodes) {
      const nx = node.x * w;
      const ny = node.y * h;
      const isHovered = hoveredRef.current === node.id;
      const isSource = node.kind === "source";
      const isRelay = node.kind === "relay";
      const isPeer = node.kind === "peer-ezcore" || node.kind === "peer-legacy";
      const isReachablePeer = isPeer && currentRoutes.reached.has(node.id);

      const inAck =
        txActive &&
        tx !== null &&
        elapsed >= tx.ackAtMs &&
        elapsed <= tx.ackAtMs + 480 &&
        tx.reachedPeers.includes(node.id);

      // Subtle range halo when dragging source
      if (isSource && draggingRef.current) {
        ctx.beginPath();
        ctx.arc(nx, ny, MAX_HOP_DIST * Math.min(w, h) * 0.72, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(236, 236, 234, 0.14)";
        ctx.setLineDash([4, 6]);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Outer ring
      const radius = isSource ? 12 : isRelay ? 10 : 10;
      ctx.beginPath();
      ctx.arc(nx, ny, radius + (isHovered ? 3 : 0), 0, Math.PI * 2);
      ctx.fillStyle = "#151517";
      ctx.fill();

      if (inAck) {
        ctx.strokeStyle = "#C9A54C";
        ctx.lineWidth = 2.2;
      } else if (isSource) {
        ctx.strokeStyle = "#ECECEA";
        ctx.lineWidth = 2;
      } else if (isRelay) {
        ctx.strokeStyle = node.active ? "#ECECEA" : "#2B2B2E";
        ctx.lineWidth = 1.6;
      } else {
        ctx.strokeStyle = isReachablePeer ? "#ECECEA" : "#2B2B2E";
        ctx.lineWidth = 1.6;
      }
      ctx.stroke();

      // Inner core dot / glyph
      ctx.beginPath();
      if (isRelay) {
        // Diamond for repeaters
        ctx.moveTo(nx, ny - 4.5);
        ctx.lineTo(nx + 4.5, ny);
        ctx.lineTo(nx, ny + 4.5);
        ctx.lineTo(nx - 4.5, ny);
        ctx.closePath();
        ctx.fillStyle = node.active ? "#ECECEA" : "#2B2B2E";
        ctx.fill();
      } else {
        ctx.arc(nx, ny, isSource ? 4.5 : 3.5, 0, Math.PI * 2);
        if (inAck) {
          ctx.fillStyle = "#C9A54C";
        } else if (isSource) {
          ctx.fillStyle = "#C9A54C";
        } else if (isReachablePeer) {
          ctx.fillStyle = "#ECECEA";
        } else {
          ctx.fillStyle = "#2B2B2E";
        }
        ctx.fill();
      }

      // Node labels
      const labelY = ny - radius - 10;
      ctx.font = '600 11px "Archivo", system-ui, sans-serif';
      ctx.textAlign = "center";
      ctx.fillStyle = !node.active || (isPeer && !isReachablePeer) ? "#8E8D89" : "#ECECEA";
      ctx.fillText(node.label, nx, labelY);

      ctx.font = '400 10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = !node.active ? "rgba(217, 48, 37, 0.85)" : "#8E8D89";
      const subText = isRelay
        ? node.active
          ? `${node.elevation} · Actif (clic)`
          : "Relais coupé (clic)"
        : isSource
          ? "Glisser pour déplacer"
          : isReachablePeer
            ? node.sublabel
            : "Hors portée";
      ctx.fillText(subText, nx, ny + radius + 15);
    }

    ctx.restore();
  }, []);

  // Animation loop controller
  const scheduleFrame = useCallback(() => {
    if (rafRef.current !== null) return;
    const tick = (now: number) => {
      drawCanvas(now);
      const tx = txRef.current;
      const keepRunning = tx !== null && now - tx.startedAt <= tx.endMs;
      if (keepRunning) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        if (tx !== null && now - tx.startedAt > tx.endMs) {
          txRef.current = null;
          drawCanvas(now);
        }
      }
    };
    rafRef.current = window.requestAnimationFrame(tick);
  }, [drawCanvas]);

  // Redraw whenever reactive state changes
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional redraw trigger on reactive canvas state
  useEffect(() => {
    scheduleFrame();
  }, [nodes, simulatedOffline, hoveredNodeId, draggingSource, scheduleFrame]);

  // ResizeObserver for crisp responsive DPR canvas
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(300, Math.round(rect.width));
      const height = Math.max(260, Math.round(rect.height));
      canvasSizeRef.current = { width, height };
      scheduleFrame();
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);
    return () => {
      ro.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleFrame]);

  // Pointer interactions: drag `Toi · ezCORE`, click relays to toggle on/off
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, nx: 0, ny: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    return {
      x,
      y,
      nx: Math.min(0.94, Math.max(0.06, x / rect.width)),
      ny: Math.min(0.9, Math.max(0.1, y / rect.height)),
    };
  };

  const findHitNode = (x: number, y: number): MeshNode | null => {
    const { width: w, height: h } = canvasSizeRef.current;
    for (const node of nodesRef.current) {
      const d = Math.hypot(node.x * w - x, node.y * h - y);
      if (d <= 24) return node;
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);
    const hit = findHitNode(pt.x, pt.y);
    if (!hit) return;

    if (hit.kind === "source") {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraggingSource(true);
    } else if (hit.kind === "relay") {
      soundEngine.playButtonClick();
      setNodes((prev) => prev.map((n) => (n.id === hit.id ? { ...n, active: !n.active } : n)));
      setLastActionNote(
        hit.active
          ? `${hit.label} coupé — le mesh recalcule la route.`
          : `${hit.label} réactivé sur 869.618 MHz.`,
      );
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);
    if (draggingRef.current) {
      setNodes((prev) => prev.map((n) => (n.id === "you" ? { ...n, x: pt.nx, y: pt.ny } : n)));
      return;
    }
    const hit = findHitNode(pt.x, pt.y);
    const nextHover = hit && (hit.kind === "source" || hit.kind === "relay") ? hit.id : null;
    if (nextHover !== hoveredRef.current) {
      setHoveredNodeId(nextHover);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingRef.current) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDraggingSource(false);
    }
  };

  const triggerTransmission = useCallback(
    (action: ActionKind) => {
      soundEngine.playChirp(0.08);
      const currentRoutes = computeRoutes(nodesRef.current);
      const reachedLeo = currentRoutes.reached.has("leo");
      const reachedCamille = currentRoutes.reached.has("camille");

      const prefersReduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const stageDuration = prefersReduced ? 60 : 420;
      const stages = currentRoutes.edges.map((edge) => ({
        fromId: edge.from,
        toId: edge.to,
        startMs: edge.stage === 0 ? 0 : stageDuration,
        durationMs: stageDuration,
      }));

      const hasStage1 = stages.some((s) => s.startMs > 0);
      const ackAtMs = stages.length === 0 ? 120 : hasStage1 ? stageDuration * 2 : stageDuration;
      const endMs = ackAtMs + (prefersReduced ? 120 : 620);

      txRef.current = {
        id: txCounterRef.current++,
        action,
        startedAt: performance.now(),
        stages,
        reachedPeers: Array.from(currentRoutes.reached),
        ackAtMs,
        endMs,
      };
      scheduleFrame();

      const ts = nowTimeLabel();
      const targetMsg = messages[messages.length - 1];

      if (action === "text") {
        setLastAirtime(118);
        const idStr = `msg-${Date.now()}`;
        const msgId32 = crc32(`you|${idStr}|${INITIAL_TEXT}`);
        setMessages((prev) => [
          ...prev.slice(-3),
          {
            id: idStr,
            msgId32,
            sender: "Toi",
            text: INITIAL_TEXT,
            timestamp: ts,
            reactions: [],
            deliveredLeo: reachedLeo,
            deliveredCamille: reachedCamille,
          },
        ]);
        setLastActionNote(
          reachedLeo || reachedCamille
            ? "Trame GRP_TXT transmise sur LoRa 869.618 MHz."
            : "Aucun relais ou pair à portée : rapproche ton nœud ou réactive un relais.",
        );
      } else if (action === "reaction") {
        setLastAirtime(62);
        const targetId32 = targetMsg ? targetMsg.msgId32 : crc32(`you|seed|${INITIAL_TEXT}`);
        const frame = buildEzr1Frame("REACTION_ADD", targetId32);
        setLastFrame(frame);

        if (reachedLeo && targetMsg) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === targetMsg.id
                ? {
                    ...m,
                    reactions: m.reactions.includes("⚡") ? m.reactions : [...m.reactions, "⚡"],
                  }
                : m,
            ),
          );
        }
        setLastActionNote(
          reachedLeo
            ? `Trame EZR1 (${frame.totalBytes} octets) reçue par Léo, ignorée proprement par Camille.`
            : "Léo (ezCORE) est hors portée pour recevoir la réaction EZR1.",
        );
      } else {
        setLastAirtime(180);
        const targetId32 = targetMsg ? targetMsg.msgId32 : crc32(`you|seed|${INITIAL_TEXT}`);
        const idStr = `reply-${Date.now()}`;
        const replyId32 = crc32(`you|${idStr}|${REPLY_TEXT}`);
        const frame = buildEzr1Frame("REPLY_LINK", targetId32, replyId32);
        setLastFrame(frame);

        setMessages((prev) => [
          ...prev.slice(-3),
          {
            id: idStr,
            msgId32: replyId32,
            sender: "Toi",
            text: REPLY_TEXT,
            timestamp: ts,
            reactions: [],
            replyToId: targetMsg?.id,
            replyToPreview: targetMsg?.text ?? INITIAL_TEXT,
            deliveredLeo: reachedLeo,
            deliveredCamille: reachedCamille,
          },
        ]);
        setLastActionNote(
          reachedLeo || reachedCamille
            ? "Réponse GRP_TXT + lien EZR1 (12 octets) envoyés sur le mesh."
            : "Aucun relais ou pair à portée : rapproche ton nœud ou réactive un relais.",
        );
      }
    },
    [messages, scheduleFrame],
  );

  const handleReset = () => {
    soundEngine.playButtonClick();
    setNodes(INITIAL_NODES);
    const seedId = crc32(`you|seed|${INITIAL_TEXT}`);
    setMessages([
      {
        id: "msg-seed",
        msgId32: seedId,
        sender: "Toi",
        text: INITIAL_TEXT,
        timestamp: "18:42",
        reactions: [],
        deliveredLeo: true,
        deliveredCamille: true,
      },
    ]);
    setLastActionNote("Topologie et conversation réinitialisées.");
  };

  const cursorClass = draggingSource
    ? "cursor-grabbing"
    : hoveredNodeId === "you"
      ? "cursor-grab"
      : hoveredNodeId
        ? "cursor-pointer"
        : "cursor-default";

  const leoMessages = messages.filter((m) => m.deliveredLeo);
  const camilleMessages = messages.filter((m) => m.deliveredCamille);

  return (
    <section
      id="mesh"
      className="relative bg-carbone py-24 md:py-32 hairline-t"
      aria-labelledby="mesh-simulator-heading"
    >
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        {/* Header */}
        <div className="mb-10 max-w-2xl">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-cendre">
            03 / HORS RÉSEAU
          </p>
          <h2
            id="mesh-simulator-heading"
            className="font-display mt-3 text-3xl leading-[1.06] text-givre sm:text-4xl md:text-5xl"
          >
            COUPE LA 4G. ÉCRIS QUAND MÊME.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-cendre sm:text-lg">
            Coupe les antennes mobiles, déplace ton nœud ou éteins un relais. Tes messages sautent
            de crête en crête en LoRa 869 MHz, compatibles avec tous les répéteurs MeshCore.
          </p>
        </div>

        {/* Interactive Control Bar */}
        <div className="surface-card rounded-xl p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            {/* Offline Toggle + Radio Status */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playButtonClick();
                  onToggleOffline();
                }}
                aria-pressed={simulatedOffline}
                className={`inline-flex items-center gap-2.5 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors ${
                  simulatedOffline
                    ? "border-led-red/60 bg-carbone text-givre"
                    : "border-ardoise bg-carbone text-givre hover:border-cendre/60"
                }`}
              >
                {simulatedOffline ? (
                  <SignalZero className="h-4 w-4 text-led-red" />
                ) : (
                  <Signal className="h-4 w-4 text-givre" />
                )}
                <span>
                  {simulatedOffline ? "Rétablir le réseau 4G/5G" : "Couper le réseau 4G/5G"}
                </span>
              </button>

              {/* Cell signal readout */}
              <div className="flex items-center gap-2 rounded-lg border border-ardoise bg-carbone px-3 py-2 font-mono text-xs">
                <div className="flex items-end gap-0.5" aria-hidden="true">
                  {[6, 9, 12, 15].map((barH, idx) => (
                    <span
                      key={barH}
                      style={{ height: `${barH}px` }}
                      className={`w-1 rounded-xs transition-colors ${
                        simulatedOffline ? "bg-ardoise" : idx < 3 ? "bg-givre" : "bg-cendre/50"
                      }`}
                    />
                  ))}
                </div>
                <span className={simulatedOffline ? "text-led-red" : "text-cendre"}>
                  {simulatedOffline ? "0 / AUCUN SERVICE" : "4G · 3/4"}
                </span>
              </div>

              {/* LoRa always-on readout */}
              <div className="flex items-center gap-2 rounded-lg border border-ardoise bg-carbone px-3 py-2 font-mono text-xs text-givre">
                <span className="h-2 w-2 rounded-full bg-pogo" aria-hidden="true" />
                <span>869.618 MHz · SF8 · +22 dBm</span>
              </div>
            </div>

            {/* 3 Message-send test buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => triggerTransmission("text")}
                className="inline-flex items-center gap-2 rounded-lg border border-givre/25 bg-givre px-3.5 py-2 text-xs font-semibold text-carbone transition-opacity hover:opacity-90 active:scale-[0.99]"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Envoyer un message</span>
              </button>

              <button
                type="button"
                onClick={() => triggerTransmission("reaction")}
                className="inline-flex items-center gap-2 rounded-lg border border-ardoise bg-carbone px-3.5 py-2 text-xs font-medium text-givre transition-colors hover:border-cendre/60 active:scale-[0.99]"
              >
                <Zap className="h-3.5 w-3.5 text-pogo" />
                <span>Envoyer une réaction ⚡</span>
              </button>

              <button
                type="button"
                onClick={() => triggerTransmission("reply")}
                className="inline-flex items-center gap-2 rounded-lg border border-ardoise bg-carbone px-3.5 py-2 text-xs font-medium text-givre transition-colors hover:border-cendre/60 active:scale-[0.99]"
              >
                <Reply className="h-3.5 w-3.5 text-cendre" />
                <span>Réponse citée</span>
              </button>

              <button
                type="button"
                onClick={handleReset}
                title="Réinitialiser la carte"
                aria-label="Réinitialiser la carte"
                className="inline-flex items-center justify-center rounded-lg border border-ardoise bg-carbone p-2 text-cendre transition-colors hover:border-cendre/60 hover:text-givre"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Topographic Canvas 2D */}
        <div className="mt-4 overflow-hidden rounded-xl border border-ardoise bg-carbone">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ardoise bg-graphite/70 px-4 py-2.5 font-mono text-[11px] text-cendre">
            <div className="flex items-center gap-2">
              <Radio className="h-3.5 w-3.5 text-pogo" />
              <span className="text-givre">CARTE TOPOGRAPHIQUE LORA</span>
              <span className="hidden sm:inline">
                · Glisse « Toi · ezCORE » ou clique un relais
              </span>
            </div>
            <span className="text-cendre">{telemetry.routeLabel}</span>
          </div>

          <div
            ref={containerRef}
            className="relative h-[320px] w-full touch-none select-none sm:h-[410px]"
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={() => {
                if (!draggingRef.current) setHoveredNodeId(null);
              }}
              className={`block h-full w-full ${cursorClass}`}
              aria-label="Simulateur topographique du réseau mesh LoRa ezCORE"
            />
          </div>

          {/* Live Telemetry Readout */}
          <div className="grid grid-cols-2 gap-px border-t border-ardoise bg-ardoise sm:grid-cols-5">
            <div className="bg-graphite px-4 py-2.5 font-mono">
              <div className="text-[10px] uppercase tracking-wider text-cendre">RSSI</div>
              <div className="mt-0.5 text-sm text-givre">
                {telemetry.rssi !== null ? `${telemetry.rssi} dBm` : "—"}
              </div>
            </div>
            <div className="bg-graphite px-4 py-2.5 font-mono">
              <div className="text-[10px] uppercase tracking-wider text-cendre">SNR</div>
              <div className="mt-0.5 text-sm text-givre">
                {telemetry.snr !== null
                  ? `${telemetry.snr >= 0 ? "+" : ""}${telemetry.snr} dB`
                  : "—"}
              </div>
            </div>
            <div className="bg-graphite px-4 py-2.5 font-mono">
              <div className="text-[10px] uppercase tracking-wider text-cendre">HOPS</div>
              <div className="mt-0.5 text-sm text-givre">{telemetry.hops}</div>
            </div>
            <div className="bg-graphite px-4 py-2.5 font-mono">
              <div className="text-[10px] uppercase tracking-wider text-cendre">AIRTIME</div>
              <div className="mt-0.5 text-sm text-givre">{telemetry.airtimeMs} ms</div>
            </div>
            <div className="col-span-2 bg-graphite px-4 py-2.5 font-mono sm:col-span-1">
              <div className="text-[10px] uppercase tracking-wider text-cendre">FRÉQUENCE</div>
              <div className="mt-0.5 text-sm text-givre">{telemetry.frequency}</div>
            </div>
          </div>
        </div>

        {/* Status ticker */}
        <p className="mt-3 font-mono text-xs text-cendre">{lastActionNote}</p>

        {/* Split-screen Rétrocompatibilité MeshCore */}
        <div className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Left Card: Écran Léo (ezCORE) */}
          <div className="surface-card flex flex-col rounded-xl">
            <div className="flex items-center justify-between border-b border-ardoise px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-givre">Écran Léo (ezCORE)</h3>
                <p className="font-mono text-[11px] text-cendre">
                  ADVERT _extra1=0x455A · _extra2=0x1103
                </p>
              </div>
              <span
                className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                  telemetry.reachableLeo ? "border-pogo/50 text-pogo" : "border-ardoise text-cendre"
                }`}
              >
                {telemetry.reachableLeo ? "EZR1 actif" : "Hors portée"}
              </span>
            </div>

            <div className="flex flex-1 flex-col gap-3 p-5">
              {leoMessages.length === 0 ? (
                <p className="font-mono text-xs text-cendre">Aucun message reçu.</p>
              ) : (
                leoMessages.map((msg) => (
                  <div key={msg.id} className="rounded-lg border border-ardoise bg-carbone p-3.5">
                    <div className="flex items-center justify-between font-mono text-[11px] text-cendre">
                      <span>{msg.sender} · #Refuge</span>
                      <span>{msg.timestamp}</span>
                    </div>

                    {msg.replyToPreview && (
                      <div className="mt-2 rounded border-l-2 border-pogo bg-graphite/80 px-2.5 py-1.5 text-xs text-cendre">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-cendre">
                          Réponse citée (EZR1)
                        </span>
                        <p className="mt-0.5 truncate text-givre/80">{msg.replyToPreview}</p>
                      </div>
                    )}

                    <p className="mt-2 text-sm text-givre">{msg.text}</p>

                    {msg.reactions.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {msg.reactions.map((emoji) => (
                          <span
                            key={emoji}
                            className="inline-flex items-center gap-1 rounded-full border border-pogo/40 bg-graphite px-2.5 py-0.5 font-mono text-xs text-givre"
                          >
                            <span>{emoji}</span>
                            <span className="text-cendre">1</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-ardoise px-5 py-3 font-mono text-[11px] text-cendre">
              Décode les paquets compagnons <span className="text-givre">EZR1</span> (réactions et
              citations) via <span className="text-givre">GRP_DATA</span>.
            </div>
          </div>

          {/* Right Card: Écran Camille (MeshCore classique) */}
          <div className="surface-card flex flex-col rounded-xl">
            <div className="flex items-center justify-between border-b border-ardoise px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-givre">
                  Écran Camille (MeshCore classique)
                </h3>
                <p className="font-mono text-[11px] text-cendre">
                  Client standard · sans signature 0x455A
                </p>
              </div>
              <span className="rounded-md border border-ardoise px-2 py-0.5 font-mono text-[11px] text-cendre">
                {telemetry.reachableCamille ? "Texte pur" : "Hors portée"}
              </span>
            </div>

            <div className="flex flex-1 flex-col gap-3 p-5">
              {camilleMessages.length === 0 ? (
                <p className="font-mono text-xs text-cendre">Aucun message reçu.</p>
              ) : (
                camilleMessages.map((msg) => (
                  <div key={msg.id} className="rounded-lg border border-ardoise bg-carbone p-3.5">
                    <div className="flex items-center justify-between font-mono text-[11px] text-cendre">
                      <span>{msg.sender} · #Refuge</span>
                      <span>{msg.timestamp}</span>
                    </div>
                    <p className="mt-2 text-sm text-givre">{msg.text}</p>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-ardoise px-5 py-3 font-mono text-[11px] text-cendre">
              Zéro tag parasite ni unicode cassé : les trames{" "}
              <span className="text-givre">EZR1</span> sont relayées par les répéteurs et ignorées
              silencieusement par les clients classiques.
            </div>
          </div>
        </div>

        {/* Collapsible Inspecteur trame EZR1 (12 octets) */}
        <div className="mt-4 overflow-hidden rounded-xl border border-ardoise bg-graphite">
          <button
            type="button"
            onClick={() => {
              soundEngine.playButtonClick();
              setInspectorOpen((prev) => !prev);
            }}
            aria-expanded={inspectorOpen}
            className="flex w-full items-center justify-between px-5 py-3.5 text-left transition-colors hover:bg-carbone/40"
          >
            <div className="flex items-center gap-2.5 font-mono text-xs">
              <Terminal className="h-4 w-4 text-cendre" />
              <span className="text-givre">
                Inspecteur trame EZR1 ({lastFrame.totalBytes} octets)
              </span>
              <span className="hidden text-cendre sm:inline">
                · {lastFrame.kind} · {lastFrame.transport}
              </span>
            </div>
            {inspectorOpen ? (
              <ChevronUp className="h-4 w-4 text-cendre" />
            ) : (
              <ChevronDown className="h-4 w-4 text-cendre" />
            )}
          </button>

          {inspectorOpen && (
            <div className="border-t border-ardoise bg-carbone px-5 py-4 font-mono text-xs">
              {/* Raw hex strip */}
              <div className="flex flex-wrap gap-1.5">
                {lastFrame.rawHex.map((byte, idx) => {
                  const isMagic = idx < 2;
                  const isVerKind = idx === 2;
                  const isTarget = idx >= 3 && idx <= 6;
                  const isLen = idx === 7;
                  return (
                    <span
                      key={`${idx}-${byte}`}
                      className={`rounded border px-2 py-1 ${
                        isMagic
                          ? "border-pogo/50 bg-graphite text-pogo"
                          : isVerKind || isLen
                            ? "border-ardoise bg-graphite text-givre"
                            : isTarget
                              ? "border-ardoise bg-graphite text-cendre"
                              : "border-givre/30 bg-graphite text-givre"
                      }`}
                    >
                      0x{byte}
                    </span>
                  );
                })}
              </div>

              {/* Decoded fields table */}
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-ardoise bg-graphite p-3">
                  <div className="text-[10px] uppercase tracking-wider text-cendre">
                    magic (0..1)
                  </div>
                  <div className="mt-1 text-pogo">0x45 0x5A (&quot;EZ&quot;)</div>
                </div>
                <div className="rounded-lg border border-ardoise bg-graphite p-3">
                  <div className="text-[10px] uppercase tracking-wider text-cendre">
                    ver_kind (2)
                  </div>
                  <div className="mt-1 text-givre">
                    0x{toHexByte(lastFrame.verKind)} (v1 · {lastFrame.kind})
                  </div>
                </div>
                <div className="rounded-lg border border-ardoise bg-graphite p-3">
                  <div className="text-[10px] uppercase tracking-wider text-cendre">
                    target_id / msg_id_32 (3..6)
                  </div>
                  <div className="mt-1 text-givre">{formatHex32(lastFrame.targetId32)}</div>
                </div>
                <div className="rounded-lg border border-ardoise bg-graphite p-3">
                  <div className="text-[10px] uppercase tracking-wider text-cendre">
                    payload (8..{lastFrame.totalBytes - 1})
                  </div>
                  <div className="mt-1 break-all text-givre">{lastFrame.payloadLabel}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
