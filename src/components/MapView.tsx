import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  type MapMouseEvent,
} from '@vis.gl/react-google-maps';
import { Bike, CloudRain, Crosshair, Droplets, Layers, MapPinPlus, X } from 'lucide-react';
import { projectPointOntoPath } from '@/lib/route-scoring';
import { BANDUNG_CENTER } from '@/lib/storage';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type {
  EvaluatedRoute,
  FloodHotspot,
  LatLngPoint,
  PetaBencanaReport,
  SavedPlace,
} from '@/types/commute';

export type MapClickMode = 'none' | 'add_flood' | 'set_home' | 'set_office' | 'add_via';

interface MapViewProps {
  home: SavedPlace | null;
  office: SavedPlace | null;
  origin: LatLngPoint | null;
  destination: LatLngPoint | null;
  viaWaypoints: LatLngPoint[];
  routes: EvaluatedRoute[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  hotspots: FloodHotspot[];
  petaBencanaEnabled: boolean;
  onTogglePetaBencana: (next: boolean) => void;
  petaBencanaReports: PetaBencanaReport[];
  clickMode: MapClickMode;
  onChangeClickMode: (mode: MapClickMode) => void;
  onMapPick: (point: LatLngPoint) => void;
  onRemoveViaWaypoint: (idx: number) => void;
  onDragAddVia: (point: LatLngPoint) => void;
  onDragMoveVia: (idx: number, point: LatLngPoint) => void;
  onSelectHotspot: (hotspot: FloodHotspot) => void;
  simulatedPosition?: LatLngPoint | null;
  liveGpsPosition?: LatLngPoint | null;
  focusRequest?: { point: LatLngPoint; seq: number } | null;
  fitBoundsSeq: number;
}

const SPEED_COLORS: Record<string, string> = {
  NORMAL: '#16a34a',
  SLOW: '#f59e0b',
  TRAFFIC_JAM: '#dc2626',
  UNKNOWN: '#2563eb',
};

function RouteOverlays({
  routes,
  selectedRouteId,
  onSelectRoute,
  hotspots,
  focusRequest,
  fitBoundsSeq,
  enableRouteDrag,
  onRouteHoverPoint,
  onRouteHoverLeave,
  dragPreviewPath,
}: {
  routes: EvaluatedRoute[];
  selectedRouteId: string | null;
  onSelectRoute: (id: string) => void;
  hotspots: FloodHotspot[];
  focusRequest?: { point: LatLngPoint; seq: number } | null;
  fitBoundsSeq: number;
  enableRouteDrag: boolean;
  onRouteHoverPoint: (point: LatLngPoint) => void;
  onRouteHoverLeave: () => void;
  dragPreviewPath: LatLngPoint[] | null;
}) {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const circlesRef = useRef<google.maps.Circle[]>([]);
  const previewLineRef = useRef<google.maps.Polyline | null>(null);
  const lastFittedSeqRef = useRef<number>(0);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null,
    [routes, selectedRouteId]
  );

  // Draw route polylines preserving Google Maps' original traffic speed colors + wide drag hit-target
  useEffect(() => {
    for (const p of polylinesRef.current) p.setMap(null);
    polylinesRef.current = [];

    if (!map || routes.length === 0) return;

    const created: google.maps.Polyline[] = [];

    // 1. Alternative routes (clickable muted slate so selected route's traffic stands out)
    for (const route of routes) {
      if (selectedRoute && route.id === selectedRoute.id) continue;
      if (route.path.length < 2) continue;

      const altLine = new google.maps.Polyline({
        path: route.path,
        geodesic: true,
        strokeColor: '#64748b',
        strokeOpacity: 0.55,
        strokeWeight: 5,
        zIndex: 10,
        clickable: true,
        map,
      });
      altLine.addListener('click', () => onSelectRoute(route.id));
      created.push(altLine);
    }

    // 2. Selected route with dark casing + authentic Google Maps traffic speed colors
    if (selectedRoute && selectedRoute.path.length >= 2) {
      const casing = new google.maps.Polyline({
        path: selectedRoute.path,
        geodesic: true,
        strokeColor: '#0f172a',
        strokeOpacity: 0.4,
        strokeWeight: 9,
        zIndex: 19,
        clickable: false,
        map,
      });
      created.push(casing);

      if (selectedRoute.speedSegments.length > 0) {
        for (const seg of selectedRoute.speedSegments) {
          if (seg.path.length < 2) continue;
          const color = SPEED_COLORS[seg.speed] ?? SPEED_COLORS.UNKNOWN;

          const segLine = new google.maps.Polyline({
            path: seg.path,
            geodesic: true,
            strokeColor: color,
            strokeOpacity: 0.98,
            strokeWeight: 6,
            zIndex: 25,
            clickable: false,
            map,
          });
          created.push(segLine);
        }
      } else {
        const solidLine = new google.maps.Polyline({
          path: selectedRoute.path,
          geodesic: true,
          strokeColor: '#2563eb',
          strokeOpacity: 0.95,
          strokeWeight: 6,
          zIndex: 25,
          clickable: false,
          map,
        });
        created.push(solidLine);
      }

      // 3. Invisible wide hit-target polyline for smooth hover/tap Drag-to-Reroute
      if (enableRouteDrag) {
        const hitLine = new google.maps.Polyline({
          path: selectedRoute.path,
          geodesic: true,
          strokeColor: '#000000',
          strokeOpacity: 0.001,
          strokeWeight: 22,
          zIndex: 28,
          clickable: true,
          map,
        });

        const snapFromEvent = (ev: google.maps.PolyMouseEvent) => {
          if (!ev.latLng) return;
          const { snappedPoint } = projectPointOntoPath(
            { lat: ev.latLng.lat(), lng: ev.latLng.lng() },
            selectedRoute.path
          );
          onRouteHoverPoint(snappedPoint);
        };

        hitLine.addListener('mousemove', snapFromEvent);
        hitLine.addListener('click', snapFromEvent);
        hitLine.addListener('mouseout', onRouteHoverLeave);
        created.push(hitLine);
      }
    }

    polylinesRef.current = created;

    return () => {
      for (const p of created) p.setMap(null);
      polylinesRef.current = [];
    };
  }, [
    map,
    routes,
    selectedRoute,
    onSelectRoute,
    enableRouteDrag,
    onRouteHoverPoint,
    onRouteHoverLeave,
  ]);

  // Draw dashed rubber-band preview line while user is dragging the route or a Via marker
  useEffect(() => {
    if (previewLineRef.current) {
      previewLineRef.current.setMap(null);
      previewLineRef.current = null;
    }
    if (!map || !dragPreviewPath || dragPreviewPath.length < 2) return;

    const preview = new google.maps.Polyline({
      path: dragPreviewPath,
      geodesic: true,
      strokeOpacity: 0,
      icons: [
        {
          icon: {
            path: 'M 0,-1 0,1',
            strokeOpacity: 0.95,
            strokeColor: '#2563eb',
            scale: 3.5,
          },
          offset: '0',
          repeat: '14px',
        },
      ],
      zIndex: 48,
      clickable: false,
      map,
    });

    previewLineRef.current = preview;
    return () => {
      preview.setMap(null);
      previewLineRef.current = null;
    };
  }, [map, dragPreviewPath]);

  // Fit bounds only on explicit new route searches (preserve zoom/pan during drag-reroute)
  useEffect(() => {
    if (!map || routes.length === 0 || fitBoundsSeq === lastFittedSeqRef.current) return;
    lastFittedSeqRef.current = fitBoundsSeq;

    const bounds = new google.maps.LatLngBounds();
    let hasPoint = false;
    for (const r of routes) {
      for (const pt of r.path) {
        bounds.extend(pt);
        hasPoint = true;
      }
    }
    if (hasPoint) {
      map.fitBounds(bounds, { top: 72, right: 32, bottom: 160, left: 32 });
    }
  }, [map, routes, fitBoundsSeq]);

  // Pan to requested bottleneck/focus point
  useEffect(() => {
    if (!map || !focusRequest) return;
    map.panTo(focusRequest.point);
    const currentZoom = map.getZoom() ?? 13;
    if (currentZoom < 15) {
      map.setZoom(15);
    }
  }, [map, focusRequest]);

  // Draw flood hotspot radius circles
  useEffect(() => {
    for (const c of circlesRef.current) c.setMap(null);
    circlesRef.current = [];
    if (!map) return;

    const matchedIds = new Set(
      (selectedRoute?.matchedHotspots ?? []).filter((m) => m.triggeredByRain).map((m) => m.hotspot.id)
    );

    const created = hotspots.map((h) => {
      const isTriggered = matchedIds.has(h.id) || h.sensitivity === 'always';
      return new google.maps.Circle({
        center: h.location,
        radius: h.radiusMeters,
        strokeColor: isTriggered ? '#dc2626' : '#d97706',
        strokeOpacity: 0.85,
        strokeWeight: 1.5,
        fillColor: isTriggered ? '#ef4444' : '#f59e0b',
        fillOpacity: isTriggered ? 0.24 : 0.14,
        clickable: false,
        map,
      });
    });

    circlesRef.current = created;
    return () => {
      for (const c of created) c.setMap(null);
      circlesRef.current = [];
    };
  }, [map, hotspots, selectedRoute]);

  return null;
}

const CLICK_MODE_HINT: Record<Exclude<MapClickMode, 'none'>, string> = {
  add_flood: 'Tap / klik ruas jalan di peta untuk menandai titik rawan banjir',
  set_home: 'Tap / klik lokasi Rumah Anda di peta',
  set_office: 'Tap / klik lokasi Kantor Anda di peta',
  add_via: 'Tap / klik jalan aman di peta sebagai titik lewat (Via)',
};

interface DragPreviewState {
  anchorStart: LatLngPoint;
  anchorEnd: LatLngPoint;
  current: LatLngPoint;
}

export function MapView({
  home,
  office,
  origin,
  destination,
  viaWaypoints,
  routes,
  selectedRouteId,
  onSelectRoute,
  hotspots,
  petaBencanaEnabled,
  onTogglePetaBencana,
  petaBencanaReports,
  clickMode,
  onChangeClickMode,
  onMapPick,
  onRemoveViaWaypoint,
  onDragAddVia,
  onDragMoveVia,
  onSelectHotspot,
  simulatedPosition,
  liveGpsPosition,
  focusRequest,
  fitBoundsSeq,
}: MapViewProps) {
  const map = useMap();
  const [activeReport, setActiveReport] = useState<PetaBencanaReport | null>(null);
  const [locating, setLocating] = useState(false);

  const [hoverHandlePoint, setHoverHandlePoint] = useState<LatLngPoint | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreviewState | null>(null);
  const isDraggingRef = useRef(false);
  const hideHandleTimerRef = useRef<number | null>(null);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null,
    [routes, selectedRouteId]
  );

  useEffect(() => {
    setHoverHandlePoint(null);
    setDragPreview(null);
    isDraggingRef.current = false;
  }, [selectedRoute?.id, clickMode]);

  const cancelHideHandle = () => {
    if (hideHandleTimerRef.current !== null) {
      window.clearTimeout(hideHandleTimerRef.current);
      hideHandleTimerRef.current = null;
    }
  };

  const handleRouteHoverPoint = (pt: LatLngPoint) => {
    if (isDraggingRef.current) return;
    cancelHideHandle();
    setHoverHandlePoint(pt);
  };

  const handleRouteHoverLeave = () => {
    if (isDraggingRef.current) return;
    cancelHideHandle();
    hideHandleTimerRef.current = window.setTimeout(() => {
      if (!isDraggingRef.current) {
        setHoverHandlePoint(null);
      }
    }, 180);
  };

  const findAnchorsAroundPoint = (point: LatLngPoint, excludeViaIdx?: number): { start: LatLngPoint; end: LatLngPoint } => {
    const fallbackStart = origin ?? selectedRoute?.path[0] ?? point;
    const fallbackEnd = destination ?? selectedRoute?.path[selectedRoute.path.length - 1] ?? point;
    if (!selectedRoute || selectedRoute.path.length < 2) {
      return { start: fallbackStart, end: fallbackEnd };
    }

    const targetProg = projectPointOntoPath(point, selectedRoute.path).progressMeters;
    const anchors = [
      { pt: fallbackStart, prog: 0 },
      ...viaWaypoints
        .map((wp, idx) => ({
          idx,
          pt: wp,
          prog: projectPointOntoPath(wp, selectedRoute.path).progressMeters,
        }))
        .filter((item) => item.idx !== excludeViaIdx),
      { pt: fallbackEnd, prog: Number.MAX_SAFE_INTEGER },
    ].sort((a, b) => a.prog - b.prog);

    let prev = anchors[0].pt;
    let next = anchors[anchors.length - 1].pt;
    for (let i = 0; i < anchors.length - 1; i++) {
      if (targetProg >= anchors[i].prog && targetProg <= anchors[i + 1].prog) {
        prev = anchors[i].pt;
        next = anchors[i + 1].pt;
        break;
      }
    }
    return { start: prev, end: next };
  };

  const dragPreviewPath = useMemo(() => {
    if (!dragPreview) return null;
    return [dragPreview.anchorStart, dragPreview.current, dragPreview.anchorEnd];
  }, [dragPreview]);

  const handleMapClick = (ev: MapMouseEvent) => {
    if (clickMode === 'none') {
      setHoverHandlePoint(null);
      return;
    }
    const latLng = ev.detail.latLng;
    if (!latLng) return;
    onMapPick({ lat: latLng.lat, lng: latLng.lng });
  };

  const handleCenterMyLocation = () => {
    if (!navigator.geolocation || !map) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        map.panTo({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        map.setZoom(15);
      },
      () => {
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  return (
    <div className="relative h-full w-full overflow-hidden">
      <GoogleMap
        className="h-full w-full"
        defaultCenter={BANDUNG_CENTER}
        defaultZoom={13}
        mapId="DEMO_MAP_ID"
        gestureHandling="greedy"
        disableDefaultUI={false}
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={false}
        internalUsageAttributionIds={['gmp_git_agentskills_v1']}
        onClick={handleMapClick}
      >
        <RouteOverlays
          routes={routes}
          selectedRouteId={selectedRouteId}
          onSelectRoute={onSelectRoute}
          hotspots={hotspots}
          focusRequest={focusRequest}
          fitBoundsSeq={fitBoundsSeq}
          enableRouteDrag={clickMode === 'none'}
          onRouteHoverPoint={handleRouteHoverPoint}
          onRouteHoverLeave={handleRouteHoverLeave}
          dragPreviewPath={dragPreviewPath}
        />

        {/* Home Marker */}
        {home && (
          <AdvancedMarker position={home.location} title={`Rumah: ${home.label}`} zIndex={40}>
            <Pin background="#0f766e" borderColor="#115e59" glyphColor="#ffffff" glyphText="R" />
          </AdvancedMarker>
        )}

        {/* Office Marker */}
        {office && (
          <AdvancedMarker position={office.location} title={`Kantor: ${office.label}`} zIndex={40}>
            <Pin background="#1d4ed8" borderColor="#1e3a8a" glyphColor="#ffffff" glyphText="K" />
          </AdvancedMarker>
        )}

        {/* Custom origin/destination if not matching saved Home/Office */}
        {origin &&
          (!home || (origin.lat !== home.location.lat && origin.lng !== home.location.lng)) &&
          (!office || (origin.lat !== office.location.lat && origin.lng !== office.location.lng)) && (
            <AdvancedMarker position={origin} title="Titik Awal" zIndex={41}>
              <Pin background="#059669" borderColor="#065f46" glyphColor="#ffffff" glyphText="A" />
            </AdvancedMarker>
          )}
        {destination &&
          (!home || (destination.lat !== home.location.lat && destination.lng !== home.location.lng)) &&
          (!office || (destination.lat !== office.location.lat && destination.lng !== office.location.lng)) && (
            <AdvancedMarker position={destination} title="Tujuan" zIndex={41}>
              <Pin background="#4338ca" borderColor="#312e81" glyphColor="#ffffff" glyphText="B" />
            </AdvancedMarker>
          )}

        {/* Draggable Via Waypoints */}
        {viaWaypoints.map((wp, idx) => (
          <AdvancedMarker
            key={`via-${idx}-${wp.lat}-${wp.lng}`}
            position={wp}
            draggable={clickMode === 'none'}
            title={`Titik Lewat (Via ${idx + 1}) — geser untuk belokkan rute, atau klik untuk hapus`}
            zIndex={44}
            onClick={() => onRemoveViaWaypoint(idx)}
            onDragStart={(e) => {
              const pt = e.latLng ? { lat: e.latLng.lat(), lng: e.latLng.lng() } : wp;
              isDraggingRef.current = true;
              const anchors = findAnchorsAroundPoint(wp, idx);
              setDragPreview({ anchorStart: anchors.start, anchorEnd: anchors.end, current: pt });
            }}
            onDrag={(e) => {
              if (!e.latLng) return;
              const pt = { lat: e.latLng.lat(), lng: e.latLng.lng() };
              setDragPreview((prev) => (prev ? { ...prev, current: pt } : null));
            }}
            onDragEnd={(e) => {
              isDraggingRef.current = false;
              setDragPreview(null);
              if (!e.latLng) return;
              onDragMoveVia(idx, { lat: e.latLng.lat(), lng: e.latLng.lng() });
            }}
          >
            <Pin background="#7c3aed" borderColor="#5b21b6" glyphColor="#ffffff" glyphText={`V${idx + 1}`} />
          </AdvancedMarker>
        ))}

        {/* Google Maps Style Drag-to-Reroute Handle on Hover/Tap */}
        {hoverHandlePoint && clickMode === 'none' && (
          <AdvancedMarker
            position={hoverHandlePoint}
            draggable
            title="Tarik ke jalan lain untuk belokkan rute"
            zIndex={50}
            onDragStart={(e) => {
              cancelHideHandle();
              isDraggingRef.current = true;
              const pt = e.latLng
                ? { lat: e.latLng.lat(), lng: e.latLng.lng() }
                : hoverHandlePoint;
              const anchors = findAnchorsAroundPoint(hoverHandlePoint);
              setDragPreview({ anchorStart: anchors.start, anchorEnd: anchors.end, current: pt });
            }}
            onDrag={(e) => {
              if (!e.latLng) return;
              const pt = { lat: e.latLng.lat(), lng: e.latLng.lng() };
              setDragPreview((prev) => (prev ? { ...prev, current: pt } : null));
            }}
            onDragEnd={(e) => {
              isDraggingRef.current = false;
              setDragPreview(null);
              setHoverHandlePoint(null);
              if (!e.latLng) return;
              onDragAddVia({ lat: e.latLng.lat(), lng: e.latLng.lng() });
            }}
          >
            <div
              onMouseEnter={cancelHideHandle}
              onMouseLeave={handleRouteHoverLeave}
              className="h-5 w-5 rounded-full border-2 border-slate-900 bg-white shadow-md ring-4 ring-blue-500/25 cursor-grab active:cursor-grabbing"
            />
          </AdvancedMarker>
        )}

        {/* Live GPS User Position Marker */}
        {liveGpsPosition && (
          <AdvancedMarker position={liveGpsPosition} title="Lokasi GPS Anda Saat Ini" zIndex={54}>
            <div className="h-4 w-4 rounded-full border-2 border-white bg-sky-500 shadow-md ring-4 ring-sky-400/40" />
          </AdvancedMarker>
        )}

        {/* Live Simulated Motorcycle Rider Marker */}
        {simulatedPosition && (
          <AdvancedMarker position={simulatedPosition} title="Posisi Simulasi Motor" zIndex={55}>
            <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-blue-600 text-white shadow-lg ring-4 ring-blue-500/30">
              <Bike className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
          </AdvancedMarker>
        )}

        {/* Manual Flood Hotspots */}
        {hotspots.map((hotspot) => (
          <AdvancedMarker
            key={hotspot.id}
            position={hotspot.location}
            title={`Rawan Banjir: ${hotspot.name}`}
            zIndex={35}
            onClick={() => onSelectHotspot(hotspot)}
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-red-600 text-white shadow-md transition-transform hover:scale-110">
              <Droplets className="h-4 w-4" aria-hidden="true" />
            </div>
          </AdvancedMarker>
        ))}

        {/* PetaBencana.id Community Flood Reports */}
        {petaBencanaEnabled &&
          petaBencanaReports.map((report) => (
            <AdvancedMarker
              key={`pb-${report.id}`}
              position={report.location}
              title={report.title}
              zIndex={34}
              onClick={() => setActiveReport(report)}
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-amber-600 text-white shadow-md">
                <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            </AdvancedMarker>
          ))}

        {activeReport && (
          <InfoWindow position={activeReport.location} onCloseClick={() => setActiveReport(null)}>
            <div className="max-w-56 space-y-1 p-0.5 text-xs text-slate-800">
              <p className="font-semibold text-amber-800">{activeReport.title}</p>
              {activeReport.text && <p className="text-slate-600">{activeReport.text}</p>}
              <p className="text-[11px] text-slate-400">Sumber: PetaBencana.id</p>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {/* Dragging Hint Banner */}
      {dragPreview && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute left-1/2 top-16 z-30 -translate-x-1/2 rounded-xl bg-slate-900/90 px-3.5 py-2 text-xs font-medium text-white shadow-lg lg:top-4"
        >
          Lepaskan di jalan yang diinginkan untuk belokkan rute
        </div>
      )}

      {/* Active Click Mode Instruction Banner */}
      {clickMode !== 'none' && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto absolute left-1/2 top-16 z-30 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-600 px-3.5 py-2.5 text-xs font-medium text-white shadow-lg lg:top-4"
        >
          <span>{CLICK_MODE_HINT[clickMode]}</span>
          <button
            type="button"
            onClick={() => onChangeClickMode('none')}
            aria-label="Batalkan mode pilih di peta"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/20 hover:bg-white/30 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Floating Map Toolbar */}
      <div className="pointer-events-auto absolute right-3 top-3 z-20 hidden flex-col items-end gap-2 lg:flex">
        <Button
          size="sm"
          variant={clickMode === 'add_flood' ? 'destructive' : 'outline'}
          onClick={() => onChangeClickMode(clickMode === 'add_flood' ? 'none' : 'add_flood')}
          className="shadow-md"
        >
          <MapPinPlus className="h-4 w-4" />
          {clickMode === 'add_flood' ? 'Batal Tandai Banjir' : 'Tandai Titik Banjir'}
        </Button>

        <Button
          size="sm"
          variant={petaBencanaEnabled ? 'default' : 'outline'}
          onClick={() => onTogglePetaBencana(!petaBencanaEnabled)}
          className="shadow-md"
        >
          <Layers className="h-4 w-4" />
          PetaBencana {petaBencanaEnabled ? `(${petaBencanaReports.length})` : ''}
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={handleCenterMyLocation}
          disabled={locating}
          aria-label="Pusatkan ke lokasi saya"
          className="shadow-md"
        >
          <Crosshair className="h-4 w-4" />
          {locating ? 'Mencari...' : 'Lokasi Saya'}
        </Button>
      </div>

      {/* Compact Traffic & Flood Legend */}
      <div className="pointer-events-none absolute bottom-24 left-3 z-10 hidden flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white/92 px-2.5 py-1.5 text-[11px] text-slate-700 shadow-sm backdrop-blur-xs lg:bottom-4 lg:flex">
        <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px]">
          <span className="h-2 w-2 rounded-full bg-green-600" /> Lancar
        </Badge>
        <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px]">
          <span className="h-2 w-2 rounded-full bg-amber-500" /> Padat
        </Badge>
        <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px]">
          <span className="h-2 w-2 rounded-full bg-red-600" /> Macet
        </Badge>
        <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px]">
          <span className="h-2 w-2 rounded-full bg-red-500/40 ring-1 ring-red-600" /> Zona Banjir
        </Badge>
      </div>
    </div>
  );
}
