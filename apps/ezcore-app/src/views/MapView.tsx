import { ChirpMark } from "@/components/ChirpMark";
import { formatRelativeSec, truncatePubKey } from "@/lib/bridge";
import { EZ_EASE, EZ_SPRING, EZ_SPRING_SNAPPY, EZ_TRANSITION_FAST } from "@/lib/motion";
import type { Contact, DeviceSnapshot } from "@/lib/types";
import { Button, Card, Separator } from "@heroui/react";
import {
  Clock,
  Crosshair,
  Layers,
  MessageSquare,
  Minus,
  Plus,
  Radio,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import {
  type GeoJSONSource,
  Map as MapLibreMap,
  Marker,
  type StyleSpecification,
} from "maplibre-gl";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface MapViewProps {
  snapshot: DeviceSnapshot;
  onOpenConversation: (contactId: string) => void;
  onRefreshNetwork: () => Promise<void> | void;
  refreshingNetwork: boolean;
}

type NodeFilter = "all" | "companion" | "repeater";
type MapStyleId = "dark" | "satellite" | "relief";

interface GpsContact extends Contact {
  lat: number;
  lon: number;
}

const DEFAULT_CENTER: [number, number] = [5.7245, 45.1885];
const DEFAULT_ZOOM = 11.2;

function hasValidCoords(lat?: number, lon?: number): lat is number {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    !(lat === 0 && lon === 0)
  );
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistance(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(1)} km`;
}

function nodeTypeLabel(nodeType: Contact["nodeType"]): string {
  switch (nodeType) {
    case "companion":
      return "Compagnon";
    case "repeater":
      return "Relais";
    case "room":
      return "Salon";
  }
}

function createCircleRing(
  lon: number,
  lat: number,
  radiusKm: number,
  steps = 48,
): [number, number][] {
  const ring: [number, number][] = [];
  const latRadians = (lat * Math.PI) / 180;
  const degLat = radiusKm / 111.32;
  const degLon = radiusKm / (111.32 * Math.max(Math.cos(latRadians), 0.15));

  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * 2 * Math.PI;
    ring.push([lon + degLon * Math.cos(theta), lat + degLat * Math.sin(theta)]);
  }
  return ring;
}

const OPENFREEMAP_DARK_STYLE = "https://tiles.openfreemap.org/styles/dark";

const MAP_STYLE_OPTIONS: { id: MapStyleId; label: string }[] = [
  { id: "dark", label: "Sombre" },
  { id: "satellite", label: "Satellite" },
  { id: "relief", label: "Relief" },
];

function createSatelliteMapStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      "esri-world-imagery": {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
        maxzoom: 18,
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": "#0A0A0B",
        },
      },
      {
        id: "esri-world-imagery-layer",
        type: "raster",
        source: "esri-world-imagery",
        paint: {
          "raster-brightness-max": 0.88,
        },
      },
    ],
  };
}

function createReliefMapStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      opentopomap: {
        type: "raster",
        tiles: [
          "https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
          "https://b.tile.opentopomap.org/{z}/{x}/{y}.png",
          "https://c.tile.opentopomap.org/{z}/{x}/{y}.png",
        ],
        tileSize: 256,
        maxzoom: 17,
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": "#0A0A0B",
        },
      },
      {
        id: "opentopomap-layer",
        type: "raster",
        source: "opentopomap",
        paint: {
          "raster-brightness-max": 0.78,
          "raster-contrast": 0.15,
          "raster-saturation": -0.25,
        },
      },
    ],
  };
}

function resolveMapStyle(styleId: MapStyleId): string | StyleSpecification {
  switch (styleId) {
    case "satellite":
      return createSatelliteMapStyle();
    case "relief":
      return createReliefMapStyle();
    case "dark":
      return OPENFREEMAP_DARK_STYLE;
  }
}

function addMeshOverlayLayers(map: MapLibreMap): void {
  if (!map.getSource("mesh-halos")) {
    map.addSource("mesh-halos", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!map.getSource("mesh-links")) {
    map.addSource("mesh-links", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  }
  if (!map.getLayer("mesh-halos-fill")) {
    map.addLayer({
      id: "mesh-halos-fill",
      type: "fill",
      source: "mesh-halos",
      paint: {
        "fill-color": ["match", ["get", "kind"], "self", "#C9A54C", "#ECECEA"],
        "fill-opacity": ["match", ["get", "kind"], "self", 0.08, 0.045],
      },
    });
  }
  if (!map.getLayer("mesh-halos-stroke")) {
    map.addLayer({
      id: "mesh-halos-stroke",
      type: "line",
      source: "mesh-halos",
      paint: {
        "line-color": ["match", ["get", "kind"], "self", "#C9A54C", "#8E8D89"],
        "line-opacity": ["match", ["get", "kind"], "self", 0.36, 0.22],
        "line-width": 1,
        "line-dasharray": [2, 3],
      },
    });
  }
  if (!map.getLayer("mesh-links-direct")) {
    map.addLayer({
      id: "mesh-links-direct",
      type: "line",
      source: "mesh-links",
      filter: ["==", ["get", "direct"], true],
      paint: {
        "line-color": ["case", ["==", ["get", "selected"], true], "#C9A54C", "#ECECEA"],
        "line-opacity": ["case", ["==", ["get", "selected"], true], 0.92, 0.45],
        "line-width": ["case", ["==", ["get", "selected"], true], 2.2, 1.35],
      },
    });
  }
  if (!map.getLayer("mesh-links-multihop")) {
    map.addLayer({
      id: "mesh-links-multihop",
      type: "line",
      source: "mesh-links",
      filter: ["==", ["get", "direct"], false],
      paint: {
        "line-color": ["case", ["==", ["get", "selected"], true], "#ECECEA", "#8E8D89"],
        "line-opacity": ["case", ["==", ["get", "selected"], true], 0.85, 0.4],
        "line-width": ["case", ["==", ["get", "selected"], true], 1.85, 1.2],
        "line-dasharray": [4, 4],
      },
    });
  }
}

function createOfflineDarkMapStyle(): StyleSpecification {
  return {
    version: 8,
    sources: {
      "mesh-halos": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      "mesh-links": {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": "#0A0A0B",
          "background-opacity": 0,
        },
      },
    ],
  };
}

function createSelfMarkerElement(name: string, onSelect: () => void): HTMLButtonElement {
  const root = document.createElement("button");
  root.type = "button";
  root.setAttribute("aria-label", `${name} (ta position)`);
  root.className =
    "group relative flex items-center justify-center cursor-pointer border-0 bg-transparent p-0 focus:outline-none";

  const pulse = document.createElement("span");
  pulse.className =
    "pointer-events-none absolute h-8 w-8 rounded-full bg-pogo/30 animate-ping motion-reduce:animate-none";
  root.appendChild(pulse);

  const halo = document.createElement("span");
  halo.className =
    "pointer-events-none absolute h-6 w-6 rounded-full border border-pogo/45 bg-pogo/15";
  root.appendChild(halo);

  const dot = document.createElement("span");
  dot.className =
    "relative h-3.5 w-3.5 rounded-full bg-pogo border-2 border-carbone shadow-[0_0_16px_rgba(201,165,76,0.65)] transition-transform duration-150 group-hover:scale-115";
  root.appendChild(dot);

  const label = document.createElement("span");
  label.textContent = name;
  label.className =
    "pointer-events-none absolute top-full mt-2 whitespace-nowrap rounded-lg border border-ardoise/90 bg-graphite/95 px-2 py-0.5 text-[11px] font-medium text-givre opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100";
  root.appendChild(label);

  root.addEventListener("click", (event) => {
    event.stopPropagation();
    onSelect();
  });

  return root;
}

function createContactMarkerElement(
  contact: GpsContact,
  isSelected: boolean,
  onSelect: () => void,
): HTMLButtonElement {
  const root = document.createElement("button");
  root.type = "button";
  root.setAttribute("aria-label", `${contact.name} (${nodeTypeLabel(contact.nodeType)})`);
  root.className =
    "group relative flex items-center justify-center cursor-pointer border-0 bg-transparent p-0 focus:outline-none";

  if (contact.nodeType === "repeater") {
    const outerRing = document.createElement("span");
    outerRing.className = isSelected
      ? "pointer-events-none absolute h-9 w-9 rounded-full border border-pogo/60 bg-pogo/10"
      : "pointer-events-none absolute h-8 w-8 rounded-full border border-givre/25 bg-givre/5 transition-colors duration-150 group-hover:border-givre/50";
    root.appendChild(outerRing);

    const diamond = document.createElement("span");
    diamond.className = isSelected
      ? "relative h-3.5 w-3.5 rotate-45 rounded-[3px] border-2 border-carbone bg-pogo shadow-[0_0_14px_rgba(201,165,76,0.55)] transition-transform duration-150 scale-110"
      : "relative h-3.5 w-3.5 rotate-45 rounded-[3px] border-2 border-carbone bg-givre shadow-[0_2px_10px_rgba(0,0,0,0.7)] transition-transform duration-150 group-hover:scale-115";
    root.appendChild(diamond);
  } else if (contact.nodeType === "room") {
    if (isSelected) {
      const activeRing = document.createElement("span");
      activeRing.className =
        "pointer-events-none absolute h-7 w-7 rounded-lg border border-pogo/60 bg-pogo/10";
      root.appendChild(activeRing);
    }

    const square = document.createElement("span");
    square.className = isSelected
      ? "relative h-3.5 w-3.5 rounded-[4px] border-2 border-carbone bg-pogo shadow-[0_0_14px_rgba(201,165,76,0.55)] transition-transform duration-150 scale-110"
      : "relative h-3.5 w-3.5 rounded-[4px] border-2 border-carbone bg-givre shadow-[0_2px_10px_rgba(0,0,0,0.7)] transition-transform duration-150 group-hover:scale-115";
    root.appendChild(square);
  } else {
    if (isSelected) {
      const activeRing = document.createElement("span");
      activeRing.className =
        "pointer-events-none absolute h-7 w-7 rounded-full border border-pogo/60 bg-pogo/10";
      root.appendChild(activeRing);
    }

    const circle = document.createElement("span");
    circle.className = isSelected
      ? "relative h-3.5 w-3.5 rounded-full border-2 border-carbone bg-pogo shadow-[0_0_14px_rgba(201,165,76,0.55)] transition-transform duration-150 scale-110"
      : "relative h-3 w-3 rounded-full border-2 border-carbone bg-givre shadow-[0_2px_10px_rgba(0,0,0,0.7)] transition-transform duration-150 group-hover:scale-120";
    root.appendChild(circle);
  }

  const label = document.createElement("span");
  label.textContent = contact.name;
  label.className = isSelected
    ? "pointer-events-none absolute top-full mt-2 whitespace-nowrap rounded-lg border border-ardoise bg-graphite/95 px-2 py-0.5 text-[11px] font-medium text-givre opacity-100 shadow-lg backdrop-blur-md"
    : "pointer-events-none absolute top-full mt-2 whitespace-nowrap rounded-lg border border-ardoise/90 bg-graphite/95 px-2 py-0.5 text-[11px] font-medium text-givre opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100";
  root.appendChild(label);

  root.addEventListener("click", (event) => {
    event.stopPropagation();
    onSelect();
  });

  return root;
}

const FILTER_OPTIONS: { id: NodeFilter; label: string }[] = [
  { id: "all", label: "Tous" },
  { id: "companion", label: "Compagnons" },
  { id: "repeater", label: "Relais" },
];

export function MapView({
  snapshot,
  onOpenConversation,
  onRefreshNetwork,
  refreshingNetwork,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const settingsContainerRef = useRef<HTMLDivElement | null>(null);
  const appliedStyleRef = useRef<MapStyleId>("dark");

  const [mapReady, setMapReady] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<NodeFilter>("all");
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);

  const [mapStyle, setMapStyle] = useState<MapStyleId>("dark");
  const [showHalos, setShowHalos] = useState(true);
  const [showLinks, setShowLinks] = useState(true);
  const [tilted3d, setTilted3d] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const selfCoords = useMemo<[number, number] | null>(() => {
    if (hasValidCoords(snapshot.node.lat, snapshot.node.lon)) {
      return [snapshot.node.lon as number, snapshot.node.lat];
    }
    return null;
  }, [snapshot.node.lat, snapshot.node.lon]);

  const initialCenterRef = useRef<[number, number]>(selfCoords ?? DEFAULT_CENTER);

  const contactsWithGps = useMemo<GpsContact[]>(() => {
    return snapshot.contacts.filter((contact): contact is GpsContact =>
      hasValidCoords(contact.lat, contact.lon),
    );
  }, [snapshot.contacts]);

  const filteredContacts = useMemo<GpsContact[]>(() => {
    const query = search.trim().toLowerCase();
    return contactsWithGps.filter((contact) => {
      if (filter === "companion" && contact.nodeType !== "companion") return false;
      if (filter === "repeater" && contact.nodeType !== "repeater") return false;
      if (query.length > 0 && !contact.name.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [contactsWithGps, filter, search]);

  const selectedContact = useMemo<GpsContact | null>(() => {
    if (!selectedContactId) return null;
    return contactsWithGps.find((contact) => contact.id === selectedContactId) ?? null;
  }, [contactsWithGps, selectedContactId]);

  const selectedDistanceLabel = useMemo(() => {
    if (!selectedContact || !selfCoords) return "—";
    const [selfLon, selfLat] = selfCoords;
    return formatDistance(haversineKm(selfLat, selfLon, selectedContact.lat, selectedContact.lon));
  }, [selectedContact, selfCoords]);

  const easeToCoords = useCallback((coords: [number, number], minZoom?: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      center: coords,
      zoom: minZoom ? Math.max(map.getZoom(), minZoom) : map.getZoom(),
      duration: 520,
    });
  }, []);

  // Initialize MapLibre GL map
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let fellBackOffline = false;
    const map = new MapLibreMap({
      container,
      style: OPENFREEMAP_DARK_STYLE,
      center: initialCenterRef.current,
      zoom: DEFAULT_ZOOM,
      minZoom: 3,
      maxZoom: 18,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: true,
      touchPitch: false,
    });

    mapRef.current = map;

    const handleLoad = () => {
      addMeshOverlayLayers(map);
      setMapReady(true);
    };

    const handleMapClick = () => {
      setSelectedContactId(null);
      setSettingsOpen(false);
    };

    const handleError = () => {
      if (!fellBackOffline && !map.isStyleLoaded()) {
        fellBackOffline = true;
        map.setStyle(createOfflineDarkMapStyle());
        map.once("style.load", () => {
          addMeshOverlayLayers(map);
          syncGeoJsonRef.current();
          setMapReady(true);
        });
      }
    };

    map.on("load", handleLoad);
    map.on("click", handleMapClick);
    map.on("error", handleError);

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      map.off("load", handleLoad);
      map.off("click", handleMapClick);
      map.off("error", handleError);

      for (const marker of markersRef.current) {
        marker.remove();
      }
      markersRef.current = [];

      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Update GeoJSON mesh links, LoRa range halos, and layer visibility
  const syncGeoJson = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const linksSource = map.getSource("mesh-links") as GeoJSONSource | undefined;
    const halosSource = map.getSource("mesh-halos") as GeoJSONSource | undefined;

    if (linksSource) {
      const linkFeatures = selfCoords
        ? filteredContacts.map((contact) => ({
            type: "Feature" as const,
            properties: {
              id: contact.id,
              direct: contact.hops === 0,
              selected: contact.id === selectedContactId,
            },
            geometry: {
              type: "LineString" as const,
              coordinates: [selfCoords, [contact.lon, contact.lat]],
            },
          }))
        : [];

      linksSource.setData({
        type: "FeatureCollection",
        features: linkFeatures,
      });
    }

    if (halosSource) {
      const haloFeatures: GeoJSON.Feature<GeoJSON.Polygon>[] = [];

      if (selfCoords) {
        const [selfLon, selfLat] = selfCoords;
        haloFeatures.push({
          type: "Feature",
          properties: { kind: "self" },
          geometry: {
            type: "Polygon",
            coordinates: [createCircleRing(selfLon, selfLat, 2.2)],
          },
        });
      }

      for (const contact of filteredContacts) {
        if (contact.nodeType === "repeater") {
          haloFeatures.push({
            type: "Feature",
            properties: { kind: "repeater" },
            geometry: {
              type: "Polygon",
              coordinates: [createCircleRing(contact.lon, contact.lat, 4.5)],
            },
          });
        }
      }

      halosSource.setData({
        type: "FeatureCollection",
        features: haloFeatures,
      });
    }

    const haloVisibility = showHalos ? "visible" : "none";
    const linkVisibility = showLinks ? "visible" : "none";

    if (map.getLayer("mesh-halos-fill")) {
      map.setLayoutProperty("mesh-halos-fill", "visibility", haloVisibility);
    }
    if (map.getLayer("mesh-halos-stroke")) {
      map.setLayoutProperty("mesh-halos-stroke", "visibility", haloVisibility);
    }
    if (map.getLayer("mesh-links-direct")) {
      map.setLayoutProperty("mesh-links-direct", "visibility", linkVisibility);
    }
    if (map.getLayer("mesh-links-multihop")) {
      map.setLayoutProperty("mesh-links-multihop", "visibility", linkVisibility);
    }
  }, [filteredContacts, selectedContactId, selfCoords, showHalos, showLinks]);

  const syncGeoJsonRef = useRef(syncGeoJson);
  useEffect(() => {
    syncGeoJsonRef.current = syncGeoJson;
  }, [syncGeoJson]);

  useEffect(() => {
    if (!mapReady) return;
    syncGeoJson();
  }, [mapReady, syncGeoJson]);

  // Switch basemap style and re-attach GeoJSON overlay layers cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (appliedStyleRef.current === mapStyle) return;

    appliedStyleRef.current = mapStyle;

    const handleStyleLoad = () => {
      addMeshOverlayLayers(map);
      syncGeoJsonRef.current();
    };

    map.once("style.load", handleStyleLoad);
    map.setStyle(resolveMapStyle(mapStyle));

    return () => {
      map.off("style.load", handleStyleLoad);
    };
  }, [mapReady, mapStyle]);

  // Close map settings dropdown on outside click or Escape
  useEffect(() => {
    if (!settingsOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const container = settingsContainerRef.current;
      if (container && !container.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSettingsOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [settingsOpen]);

  // Sync custom DOM markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const marker of markersRef.current) {
      marker.remove();
    }
    markersRef.current = [];

    const nextMarkers: Marker[] = [];

    for (const contact of filteredContacts) {
      const isSelected = contact.id === selectedContactId;
      const el = createContactMarkerElement(contact, isSelected, () => {
        setSelectedContactId(contact.id);
        easeToCoords([contact.lon, contact.lat], 12.2);
      });

      const marker = new Marker({ element: el, anchor: "center" })
        .setLngLat([contact.lon, contact.lat])
        .addTo(map);
      nextMarkers.push(marker);
    }

    if (selfCoords) {
      const selfEl = createSelfMarkerElement(snapshot.node.name, () => {
        setSelectedContactId(null);
        easeToCoords(selfCoords, DEFAULT_ZOOM);
      });
      const selfMarker = new Marker({ element: selfEl, anchor: "center" })
        .setLngLat(selfCoords)
        .addTo(map);
      nextMarkers.push(selfMarker);
    }

    markersRef.current = nextMarkers;

    return () => {
      for (const marker of nextMarkers) {
        marker.remove();
      }
    };
  }, [easeToCoords, filteredContacts, selectedContactId, selfCoords, snapshot.node.name]);

  const handleZoomIn = () => {
    mapRef.current?.zoomIn({ duration: 240 });
  };

  const handleZoomOut = () => {
    mapRef.current?.zoomOut({ duration: 240 });
  };

  const handleRecenter = () => {
    const target = selfCoords ?? DEFAULT_CENTER;
    mapRef.current?.easeTo({
      center: target,
      zoom: DEFAULT_ZOOM,
      duration: 520,
    });
  };

  const handleRefresh = () => {
    void onRefreshNetwork();
  };

  const handleToggleTilted3d = () => {
    const next = !tilted3d;
    setTilted3d(next);
    const map = mapRef.current;
    if (!map) return;

    if (next) {
      map.dragRotate.enable();
      map.touchPitch.enable();
      map.easeTo({ pitch: 48, duration: 500 });
    } else {
      map.dragRotate.disable();
      map.touchPitch.disable();
      map.easeTo({ pitch: 0, bearing: 0, duration: 500 });
    }
  };

  const visibleCount = filteredContacts.length;
  const countLabel =
    visibleCount <= 1 ? `${visibleCount} nœud sur la carte` : `${visibleCount} nœuds sur la carte`;

  return (
    <div className="relative h-full w-full overflow-hidden bg-carbone">
      {/* Subtle offline dot-grid visible seamlessly when map tiles are unavailable */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(circle, rgba(142, 141, 137, 0.18) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
      />

      {/* Full-bleed MapLibre GL canvas */}
      <div ref={containerRef} className="relative h-full w-full" />

      {/* Full-bleed Map Loading Overlay */}
      <AnimatePresence>
        {!mapReady && (
          <motion.div
            key="map-loading-overlay"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.32, ease: EZ_EASE } }}
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-carbone/95 backdrop-blur-sm"
          >
            <ChirpMark
              mode="loading"
              size={32}
              className="text-givre"
              label="Chargement de la carte"
            />
            <span className="font-mono text-xs tracking-wide text-cendre">
              Chargement de la carte…
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top-left floating HUD bar */}
      <motion.div
        initial={{ opacity: 0, y: -10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ ...EZ_SPRING, delay: 0.04 }}
        className="pointer-events-none absolute left-4 top-4 z-10 flex flex-col gap-2"
      >
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-ardoise/90 bg-graphite/90 px-2.5 py-2 shadow-2xl backdrop-blur-xl">
          {/* Compact search input */}
          <div className="relative flex items-center">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-cendre"
            />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher un nœud…"
              aria-label="Rechercher un nœud sur la carte"
              className="h-8 w-44 rounded-xl border border-ardoise/80 bg-carbone/80 pl-8 pr-7 text-xs text-givre placeholder:text-cendre focus:border-givre/40 focus:outline-none"
            />
            {search.length > 0 && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Effacer la recherche"
                className="absolute right-2 rounded p-0.5 text-cendre transition-colors hover:text-givre"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <Separator orientation="vertical" className="h-5 bg-ardoise/90" />

          {/* Segmented filter pills */}
          <div
            role="tablist"
            aria-label="Filtrer les nœuds"
            className="flex items-center gap-0.5 rounded-xl bg-carbone/75 p-0.5"
          >
            {FILTER_OPTIONS.map((option) => {
              const active = filter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(option.id)}
                  className={`relative rounded-lg px-2.5 py-1 text-xs transition-colors ${
                    active ? "font-medium text-carbone" : "text-cendre hover:text-givre"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="map-filter-pill"
                      transition={EZ_SPRING_SNAPPY}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-givre"
                    />
                  )}
                  <span className="relative z-10">{option.label}</span>
                </button>
              );
            })}
          </div>

          <Separator orientation="vertical" className="hidden h-5 bg-ardoise/90 sm:block" />

          {/* Subtle node count */}
          <span className="px-1 font-mono text-[11px] text-cendre">{countLabel}</span>
        </div>
      </motion.div>

      {/* Top-right floating map settings & controls */}
      <motion.div
        ref={settingsContainerRef}
        initial={{ opacity: 0, y: -10, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ ...EZ_SPRING, delay: 0.08 }}
        className="absolute right-4 top-4 z-10 flex flex-col items-end"
      >
        <div className="relative flex flex-col items-center gap-0.5 rounded-2xl border border-ardoise/90 bg-graphite/90 p-1 shadow-2xl backdrop-blur-xl">
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="Paramètres de la carte"
            aria-expanded={settingsOpen}
            onPress={() => setSettingsOpen((prev) => !prev)}
            className={
              settingsOpen
                ? "bg-ardoise/80 text-pogo hover:bg-ardoise"
                : "text-givre hover:bg-ardoise/70"
            }
          >
            <Layers className="h-4 w-4" />
          </Button>
          <Separator className="my-0.5 w-5 bg-ardoise/90" />
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="Zoomer"
            onPress={handleZoomIn}
            className="text-givre hover:bg-ardoise/70"
          >
            <Plus className="h-4 w-4" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="Dézoomer"
            onPress={handleZoomOut}
            className="text-givre hover:bg-ardoise/70"
          >
            <Minus className="h-4 w-4" />
          </Button>
          <Separator className="my-0.5 w-5 bg-ardoise/90" />
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label={`Recentrer sur ${snapshot.node.name}`}
            onPress={handleRecenter}
            className="text-pogo hover:bg-ardoise/70"
          >
            <Crosshair className="h-4 w-4" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label="Actualiser le réseau"
            isDisabled={refreshingNetwork}
            onPress={handleRefresh}
            className="text-givre hover:bg-ardoise/70"
          >
            <RefreshCw className={`h-4 w-4 ${refreshingNetwork ? "animate-spin" : ""}`} />
          </Button>

          {/* Animated Map Settings Popover */}
          <AnimatePresence>
            {settingsOpen && (
              <motion.section
                key="map-settings-popover"
                aria-label="Paramètres de la carte"
                initial={{ opacity: 0, x: 8, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1, transition: EZ_SPRING_SNAPPY }}
                exit={{ opacity: 0, x: 6, scale: 0.97, transition: EZ_TRANSITION_FAST }}
                className="absolute right-[calc(100%+0.625rem)] top-0 w-64 max-w-[calc(100vw-5.5rem)] rounded-2xl border border-ardoise/90 bg-graphite/95 p-3.5 shadow-2xl backdrop-blur-xl"
              >
                <div className="flex flex-col gap-2">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-cendre">
                    Fond de carte
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-carbone/80 p-1">
                    {MAP_STYLE_OPTIONS.map((option) => {
                      const active = mapStyle === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setMapStyle(option.id)}
                          className={`rounded-lg px-2 py-1.5 text-xs transition-colors ${
                            active
                              ? "bg-givre font-medium text-carbone shadow-sm"
                              : "text-cendre hover:text-givre"
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <Separator className="my-3 bg-ardoise/90" />

                <div className="flex flex-col gap-2">
                  <span className="text-[10px] font-medium uppercase tracking-wider text-cendre">
                    Calques
                  </span>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={showHalos}
                    onClick={() => setShowHalos((prev) => !prev)}
                    className="flex items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs text-givre transition-colors hover:bg-ardoise/50"
                  >
                    <span>Halos LoRa</span>
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                        showHalos ? "bg-pogo justify-end" : "bg-ardoise justify-start"
                      }`}
                    >
                      <span className="h-3 w-3 rounded-full bg-carbone shadow-sm" />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={showLinks}
                    onClick={() => setShowLinks((prev) => !prev)}
                    className="flex items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs text-givre transition-colors hover:bg-ardoise/50"
                  >
                    <span>Liens mesh</span>
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                        showLinks ? "bg-pogo justify-end" : "bg-ardoise justify-start"
                      }`}
                    >
                      <span className="h-3 w-3 rounded-full bg-carbone shadow-sm" />
                    </span>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={tilted3d}
                    onClick={handleToggleTilted3d}
                    className="flex items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs text-givre transition-colors hover:bg-ardoise/50"
                  >
                    <span>Vue 3D inclinée</span>
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                        tilted3d ? "bg-pogo justify-end" : "bg-ardoise justify-start"
                      }`}
                    >
                      <span className="h-3 w-3 rounded-full bg-carbone shadow-sm" />
                    </span>
                  </button>
                </div>
              </motion.section>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      {/* Bottom-left Floating Node Inspector Card */}
      <AnimatePresence mode="wait">
        {selectedContact && (
          <motion.div
            key={selectedContact.id}
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: EZ_SPRING_SNAPPY }}
            exit={{ opacity: 0, y: 10, scale: 0.98, transition: EZ_TRANSITION_FAST }}
            className="absolute bottom-4 left-4 z-10 w-[320px] max-w-[calc(100vw-6rem)]"
          >
            <Card className="rounded-2xl border border-ardoise/90 bg-graphite/95 p-4 shadow-2xl backdrop-blur-xl">
              <Card.Header className="flex flex-row items-start justify-between gap-3 p-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Card.Title className="truncate text-sm font-semibold text-givre">
                      {selectedContact.name}
                    </Card.Title>
                    <span className="shrink-0 rounded-md border border-ardoise bg-carbone/80 px-1.5 py-0.5 text-[10px] font-medium text-cendre">
                      {nodeTypeLabel(selectedContact.nodeType)}
                    </span>
                  </div>
                  <Card.Description className="mt-1 font-mono text-[11px] text-cendre">
                    {truncatePubKey(selectedContact.publicKeyHex)}
                  </Card.Description>
                </div>

                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label="Fermer l'inspecteur"
                  onPress={() => setSelectedContactId(null)}
                  className="-mr-1 -mt-1 shrink-0 text-cendre hover:bg-ardoise/70 hover:text-givre"
                >
                  <X className="h-4 w-4" />
                </Button>
              </Card.Header>

              <Separator className="my-3 bg-ardoise/90" />

              <Card.Content className="flex flex-col gap-3 p-0">
                {/* 3-column metrics strip */}
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-ardoise/70 bg-carbone/70 px-3 py-2.5">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase tracking-wider text-cendre">
                      Distance
                    </span>
                    <span className="font-mono text-xs font-medium text-givre">
                      {selectedDistanceLabel}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase tracking-wider text-cendre">Sauts</span>
                    <span className="font-mono text-xs font-medium text-givre">
                      {selectedContact.hops === 0
                        ? "Direct"
                        : `${selectedContact.hops} saut${selectedContact.hops > 1 ? "s" : ""}`}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] uppercase tracking-wider text-cendre">Signal</span>
                    <span className="font-mono text-xs font-medium text-givre">
                      {typeof selectedContact.rssi === "number"
                        ? `${selectedContact.rssi} dBm`
                        : "—"}
                    </span>
                    {typeof selectedContact.snr === "number" && (
                      <span className="font-mono text-[10px] text-cendre">
                        SNR{" "}
                        {selectedContact.snr >= 0 ? `+${selectedContact.snr}` : selectedContact.snr}{" "}
                        dB
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-cendre">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    Vu {formatRelativeSec(selectedContact.lastSeenSec)}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                    <Radio className="h-3 w-3" />
                    {selectedContact.lat.toFixed(4)}, {selectedContact.lon.toFixed(4)}
                  </span>
                </div>
              </Card.Content>

              <Card.Footer className="mt-3 p-0">
                <Button
                  variant="primary"
                  size="sm"
                  fullWidth
                  onPress={() => onOpenConversation(selectedContact.id)}
                  className="bg-givre font-medium text-carbone hover:bg-givre/90"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Envoyer un message
                </Button>
              </Card.Footer>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Non-intrusive bottom-center empty GPS pill */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center">
        <AnimatePresence>
          {contactsWithGps.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: EZ_SPRING }}
              exit={{ opacity: 0, y: 8, scale: 0.97, transition: EZ_TRANSITION_FAST }}
              className="rounded-full border border-ardoise/90 bg-graphite/90 px-4 py-2 text-xs text-cendre shadow-xl backdrop-blur-xl"
            >
              Aucune position reçue — les nœuds apparaîtront dès réception d&apos;un advert avec
              GPS.
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
