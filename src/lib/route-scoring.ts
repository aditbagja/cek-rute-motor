import type {
  DetourGuardConfig,
  EvaluatedRoute,
  FloodHotspot,
  FloodRiskLevel,
  LatLngPoint,
  MatchedHotspot,
  PetaBencanaReport,
  RouteRecommendationBadge,
  RouteStepSummary,
  SpeedSegment,
  TrafficDataSource,
  WeatherSample,
} from '@/types/commute';
import { buildGoogleMapsNavigationUrl } from './gmaps-url';
import { evaluateRainSeverity } from './weather-risk';

const EARTH_RADIUS_M = 6371000;

export function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Local planar approximation (accurate within tens of meters for Bandung scale)
 * to project point P onto segment A-B and return distance in meters, factor t, and snapped coordinate.
 */
function projectOntoSegment(
  p: LatLngPoint,
  a: LatLngPoint,
  b: LatLngPoint
): { distanceMeters: number; t: number; snapped: LatLngPoint } {
  const cosLat = Math.cos((p.lat * Math.PI) / 180);
  const kx = 111320 * cosLat;
  const ky = 110540;

  const px = p.lng * kx;
  const py = p.lat * ky;
  const ax = a.lng * kx;
  const ay = a.lat * ky;
  const bx = b.lng * kx;
  const by = b.lat * ky;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return { distanceMeters: Math.hypot(px - ax, py - ay), t: 0, snapped: a };
  }

  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return {
    distanceMeters: Math.hypot(px - projX, py - projY),
    t,
    snapped: {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
    },
  };
}

export function minDistancePointToPolylineMeters(point: LatLngPoint, path: LatLngPoint[]): number {
  if (path.length === 0) return Infinity;
  if (path.length === 1) return haversineMeters(point, path[0]);

  let min = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const { distanceMeters } = projectOntoSegment(point, path[i], path[i + 1]);
    if (distanceMeters < min) min = distanceMeters;
  }
  return min;
}

/**
 * Finds the closest point on a route polyline and its cumulative progress in meters from the start.
 * Used to snap the drag-to-reroute handle and keep multiple Via waypoints ordered along the route.
 */
export function projectPointOntoPath(
  point: LatLngPoint,
  path: LatLngPoint[]
): { snappedPoint: LatLngPoint; progressMeters: number } {
  if (path.length === 0) return { snappedPoint: point, progressMeters: 0 };
  if (path.length === 1) return { snappedPoint: path[0], progressMeters: 0 };

  let bestDist = Infinity;
  let bestSnapped = path[0];
  let bestProgress = 0;
  let cumMeters = 0;

  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const segLen = haversineMeters(a, b);
    const proj = projectOntoSegment(point, a, b);
    if (proj.distanceMeters < bestDist) {
      bestDist = proj.distanceMeters;
      bestSnapped = proj.snapped;
      bestProgress = cumMeters + segLen * proj.t;
    }
    cumMeters += segLen;
  }

  return { snappedPoint: bestSnapped, progressMeters: bestProgress };
}

export interface RawComputedRouteInput {
  id: string;
  index: number;
  summary: string;
  warnings: string[];
  departureEpochMs: number;
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds: number;
  pessimisticDurationSeconds?: number;
  path: LatLngPoint[];
  speedSegments: SpeedSegment[];
  trafficSource: TrafficDataSource;
  steps: RouteStepSummary[];
  weatherSamples: WeatherSample[];
}

export function evaluateRoutes(params: {
  rawRoutes: RawComputedRouteInput[];
  hotspots: FloodHotspot[];
  petaBencanaReports: PetaBencanaReport[];
  detourGuard: DetourGuardConfig;
  origin: LatLngPoint;
  destination: LatLngPoint;
  viaWaypoints: LatLngPoint[];
}): EvaluatedRoute[] {
  const { rawRoutes, hotspots, petaBencanaReports, detourGuard, origin, destination, viaWaypoints } =
    params;

  if (rawRoutes.length === 0) return [];

  const shortestDistanceMeters = Math.min(...rawRoutes.map((r) => r.distanceMeters));
  const defaultDurationSeconds = rawRoutes[0].durationSeconds;

  const preliminary = rawRoutes.map((route) => {
    const rainEval = evaluateRainSeverity(route.weatherSamples);

    const matchedHotspots: MatchedHotspot[] = [];
    for (const hotspot of hotspots) {
      const dist = minDistancePointToPolylineMeters(hotspot.location, route.path);
      if (dist <= hotspot.radiusMeters) {
        const triggered = hotspot.sensitivity === 'always' || rainEval.isRainingNowOrRecent;
        matchedHotspots.push({
          hotspot,
          minDistanceMeters: Math.round(dist),
          triggeredByRain: triggered,
        });
      }
    }

    let nearPetaBencanaCount = 0;
    for (const report of petaBencanaReports) {
      const dist = minDistancePointToPolylineMeters(report.location, route.path);
      if (dist <= 350) {
        nearPetaBencanaCount += 1;
      }
    }

    let floodRisk: FloodRiskLevel = rainEval.level;
    const hasTriggeredHotspot = matchedHotspots.some((m) => m.triggeredByRain);
    const hasDormantHotspot = matchedHotspots.length > 0 && !hasTriggeredHotspot;

    if (hasTriggeredHotspot || nearPetaBencanaCount > 0) {
      floodRisk = 'high';
    } else if (hasDormantHotspot && floodRisk === 'safe') {
      floodRisk = 'caution';
    }

    const extraDistanceMetersVsShortest = Math.max(0, route.distanceMeters - shortestDistanceMeters);
    const extraDistancePctVsShortest =
      shortestDistanceMeters > 0 ? (extraDistanceMetersVsShortest / shortestDistanceMeters) * 100 : 0;

    const timeSavedSecondsVsDefault = defaultDurationSeconds - route.durationSeconds;
    const trafficDelaySeconds = Math.max(0, route.durationSeconds - route.staticDurationSeconds);

    const isShortestOrWithinTolerance = extraDistancePctVsShortest <= detourGuard.maxExtraDistancePct;
    const savesEnoughTimeIfDetour =
      route.index === 0 ||
      extraDistancePctVsShortest <= 2 ||
      timeSavedSecondsVsDefault >= detourGuard.minTimeSavedMinutes * 60;

    const passesDetourGuard = isShortestOrWithinTolerance && savesEnoughTimeIfDetour;

    return {
      ...route,
      trafficDelaySeconds,
      extraDistanceMetersVsShortest,
      extraDistancePctVsShortest: Math.round(extraDistancePctVsShortest * 10) / 10,
      timeSavedSecondsVsDefault,
      passesDetourGuard,
      floodRisk,
      matchedHotspots,
      maxRainMm6h: rainEval.maxRainMm6h,
      maxRainProbPct: rainEval.maxRainProbPct,
      nearPetaBencanaCount,
      googleMapsNavUrl: buildGoogleMapsNavigationUrl({
        origin,
        destination,
        waypoints:
          viaWaypoints.length > 0
            ? viaWaypoints
            : route.index > 0 && route.path.length > 10
              ? [route.path[Math.floor(route.path.length / 2)]]
              : [],
      }),
      isMotorBetaNoticeRequired: true,
    };
  });

  // Pick the single best route: lowest duration among safe + passesDetourGuard; fallback to lowest duration among passesDetourGuard; fallback to fastest overall
  const safeWithinGuard = preliminary
    .filter((r) => r.floodRisk !== 'high' && r.passesDetourGuard)
    .sort((a, b) => a.durationSeconds - b.durationSeconds);

  const withinGuard = preliminary
    .filter((r) => r.passesDetourGuard)
    .sort((a, b) => a.durationSeconds - b.durationSeconds);

  const fastestOverall = [...preliminary].sort((a, b) => a.durationSeconds - b.durationSeconds);
  const bestRouteId = (safeWithinGuard[0] ?? withinGuard[0] ?? fastestOverall[0])?.id;

  return preliminary.map((r) => {
    let badge: RouteRecommendationBadge = 'alternative';
    if (r.floodRisk === 'high') {
      badge = 'flood_risk';
    } else if (r.id === bestRouteId) {
      badge = 'best';
    } else if (!r.passesDetourGuard && r.extraDistancePctVsShortest > detourGuard.maxExtraDistancePct) {
      badge = 'long_detour';
    } else if (r.trafficDelaySeconds >= 8 * 60 || (r.staticDurationSeconds > 0 && r.trafficDelaySeconds / r.staticDurationSeconds > 0.35)) {
      badge = 'congested';
    }

    return { ...r, badge };
  });
}
