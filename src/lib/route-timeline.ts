import { haversineMeters } from '@/lib/route-scoring';
import type {
  EvaluatedRoute,
  FloodHotspot,
  LatLngPoint,
  TrafficDataSource,
  TrafficSpeedState,
} from '@/types/commute';

export interface TimedSegment {
  path: LatLngPoint[];
  speed: TrafficSpeedState;
  lengthMeters: number;
  startOffsetSec: number;
  endOffsetSec: number;
  cumulativeLengths: number[];
  avgSpeedKmh?: number;
  congestionReason?: string;
}

export interface TrafficBottleneck {
  id: string;
  speed: 'SLOW' | 'TRAFFIC_JAM';
  lengthMeters: number;
  startOffsetSec: number;
  endOffsetSec: number;
  etaStartMs: number;
  etaEndMs: number;
  focusPoint: LatLngPoint;
  roadLabel: string;
  reason?: string;
}

export interface TrafficBreakdown {
  normalMeters: number;
  slowMeters: number;
  jamMeters: number;
  unknownMeters: number;
}

export interface RouteTimeline {
  departureEpochMs: number;
  arrivalEpochMs: number;
  totalDurationSec: number;
  pessimisticDurationSec?: number;
  trafficSource: TrafficDataSource;
  segments: TimedSegment[];
  breakdown: TrafficBreakdown;
  bottlenecks: TrafficBottleneck[];
  stepWindows: Array<{
    instruction: string;
    startOffsetSec: number;
    endOffsetSec: number;
    distanceMeters: number;
  }>;
}

export interface SimulationSnapshot {
  elapsedSec: number;
  remainingSec: number;
  currentEpochMs: number;
  position: LatLngPoint;
  speed: TrafficSpeedState;
  segmentLengthMeters: number;
  avgSpeedKmh?: number;
  congestionReason?: string;
  instruction: string;
  nearbyHotspots: FloodHotspot[];
}

const SPEED_TIME_WEIGHT: Record<TrafficSpeedState, number> = {
  NORMAL: 1.0,
  UNKNOWN: 1.15,
  SLOW: 1.85,
  TRAFFIC_JAM: 3.4,
};

function computePolylineCumulativeLengths(path: LatLngPoint[]): number[] {
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += haversineMeters(path[i - 1], path[i]);
    cum.push(total);
  }
  return cum;
}

function interpolateAlongPath(
  path: LatLngPoint[],
  cumLengths: number[],
  fraction: number
): LatLngPoint {
  if (path.length === 0) return { lat: -6.9175, lng: 107.6191 };
  if (path.length === 1 || fraction <= 0) return path[0];
  if (fraction >= 1) return path[path.length - 1];

  const totalLen = cumLengths[cumLengths.length - 1] || 0;
  if (totalLen <= 0) return path[0];

  const targetDist = totalLen * fraction;
  for (let i = 1; i < cumLengths.length; i++) {
    if (cumLengths[i] >= targetDist) {
      const prevDist = cumLengths[i - 1];
      const segLen = cumLengths[i] - prevDist;
      const localT = segLen > 0 ? (targetDist - prevDist) / segLen : 0;
      return {
        lat: path[i - 1].lat + (path[i].lat - path[i - 1].lat) * localT,
        lng: path[i - 1].lng + (path[i].lng - path[i - 1].lng) * localT,
      };
    }
  }
  return path[path.length - 1];
}

function extractRoadHint(instruction: string): string {
  const clean = instruction.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Ruas jalan rute';
  const match = clean.match(/(?:ke|melalui|di|menuju)\s+(Jl\.?\s+[^,\n]+|Jalan\s+[^,\n]+|[^,\n]+)/i);
  if (match && match[1]) {
    return match[1].trim().slice(0, 48);
  }
  return clean.slice(0, 48);
}

export function formatClockHHmm(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function buildRouteTimeline(route: EvaluatedRoute): RouteTimeline {
  const totalDurationSec = Math.max(1, route.durationSeconds);
  const departureEpochMs = route.departureEpochMs;

  const sourceSegments =
    route.speedSegments.length > 0
      ? route.speedSegments
      : [{ path: route.path, speed: 'UNKNOWN' as const }];

  const breakdown: TrafficBreakdown = {
    normalMeters: 0,
    slowMeters: 0,
    jamMeters: 0,
    unknownMeters: 0,
  };

  const preSegments = sourceSegments.map((seg) => {
    const cumLengths = computePolylineCumulativeLengths(seg.path);
    const lengthMeters = cumLengths[cumLengths.length - 1] ?? 0;
    const explicitDurSec = 'durationSeconds' in seg ? seg.durationSeconds : undefined;
    const weightedCost = Math.max(1, lengthMeters) * (SPEED_TIME_WEIGHT[seg.speed] ?? 1.0);

    if (seg.speed === 'NORMAL') breakdown.normalMeters += lengthMeters;
    else if (seg.speed === 'SLOW') breakdown.slowMeters += lengthMeters;
    else if (seg.speed === 'TRAFFIC_JAM') breakdown.jamMeters += lengthMeters;
    else breakdown.unknownMeters += lengthMeters;

    return {
      path: seg.path,
      speed: seg.speed,
      lengthMeters,
      cumulativeLengths: cumLengths,
      explicitDurSec,
      avgSpeedKmh: 'avgSpeedKmh' in seg ? seg.avgSpeedKmh : undefined,
      congestionReason: 'congestionReason' in seg ? seg.congestionReason : undefined,
      weightedCost,
    };
  });

  const hasExactSegmentDurations =
    preSegments.length > 0 && preSegments.every((s) => typeof s.explicitDurSec === 'number');
  const totalWeight = preSegments.reduce((sum, s) => sum + s.weightedCost, 0) || 1;
  let elapsedCursor = 0;

  const segments: TimedSegment[] = preSegments.map((s, idx) => {
    const segDur = hasExactSegmentDurations
      ? Math.max(1, s.explicitDurSec!)
      : idx === preSegments.length - 1
        ? totalDurationSec - elapsedCursor
        : (s.weightedCost / totalWeight) * totalDurationSec;
    const startOffsetSec = elapsedCursor;
    const endOffsetSec = elapsedCursor + segDur;
    elapsedCursor = endOffsetSec;
    return {
      path: s.path,
      speed: s.speed,
      lengthMeters: s.lengthMeters,
      startOffsetSec,
      endOffsetSec,
      cumulativeLengths: s.cumulativeLengths,
      avgSpeedKmh: s.avgSpeedKmh,
      congestionReason: s.congestionReason,
    };
  });

  const effectiveTotalDurationSec = hasExactSegmentDurations ? elapsedCursor : totalDurationSec;
  const effectiveArrivalEpochMs = departureEpochMs + effectiveTotalDurationSec * 1000;

  // Build step time windows proportionally across total distance/staticDuration
  const stepWindows: RouteTimeline['stepWindows'] = [];
  if (route.steps.length > 0) {
    const totalStepWeight =
      route.steps.reduce(
        (sum, st) => sum + Math.max(1, st.staticDurationSeconds || st.distanceMeters),
        0
      ) || 1;
    let stepCursor = 0;
    route.steps.forEach((st, idx) => {
      const w = Math.max(1, st.staticDurationSeconds || st.distanceMeters);
      const dur =
        idx === route.steps.length - 1
          ? effectiveTotalDurationSec - stepCursor
          : (w / totalStepWeight) * effectiveTotalDurationSec;
      stepWindows.push({
        instruction: st.instruction,
        startOffsetSec: stepCursor,
        endOffsetSec: stepCursor + dur,
        distanceMeters: st.distanceMeters,
      });
      stepCursor += dur;
    });
  }

  // Merge adjacent congested segments (SLOW or TRAFFIC_JAM) into readable bottleneck zones
  const bottlenecks: TrafficBottleneck[] = [];
  let currentGroup: TimedSegment[] = [];

  const flushGroup = () => {
    if (currentGroup.length === 0) return;
    const totalLen = currentGroup.reduce((sum, g) => sum + g.lengthMeters, 0);
    if (totalLen >= 120) {
      const first = currentGroup[0];
      const last = currentGroup[currentGroup.length - 1];
      const hasJam = currentGroup.some((g) => g.speed === 'TRAFFIC_JAM');
      const midSeg = currentGroup[Math.floor(currentGroup.length / 2)];
      const focusPoint =
        midSeg.path[Math.floor(midSeg.path.length / 2)] ?? first.path[0] ?? route.path[0];

      const midTimeSec = (first.startOffsetSec + last.endOffsetSec) / 2;
      const matchedStep =
        stepWindows.find((sw) => midTimeSec >= sw.startOffsetSec && midTimeSec <= sw.endOffsetSec) ??
        null;

      // Also try matching nearest step startLocation if stepWindows didn't align cleanly
      let roadLabel = matchedStep ? extractRoadHint(matchedStep.instruction) : '';
      if (!roadLabel && route.steps.length > 0 && focusPoint) {
        let bestDist = Infinity;
        for (const st of route.steps) {
          if (!st.startLocation) continue;
          const d = haversineMeters(focusPoint, st.startLocation);
          if (d < bestDist) {
            bestDist = d;
            roadLabel = extractRoadHint(st.instruction);
          }
        }
      }

      bottlenecks.push({
        id: `bn-${bottlenecks.length}-${Math.round(first.startOffsetSec)}`,
        speed: hasJam ? 'TRAFFIC_JAM' : 'SLOW',
        lengthMeters: Math.round(totalLen),
        startOffsetSec: first.startOffsetSec,
        endOffsetSec: last.endOffsetSec,
        etaStartMs: departureEpochMs + first.startOffsetSec * 1000,
        etaEndMs: departureEpochMs + last.endOffsetSec * 1000,
        focusPoint,
        roadLabel: roadLabel || (route.summary ? `Sekitar ${route.summary}` : 'Ruas padat rute'),
        reason: midSeg.congestionReason || first.congestionReason,
      });
    }
    currentGroup = [];
  };

  for (const seg of segments) {
    if (seg.speed === 'SLOW' || seg.speed === 'TRAFFIC_JAM') {
      const prev = currentGroup[currentGroup.length - 1];
      if (!prev || prev.speed === seg.speed) {
        currentGroup.push(seg);
      } else {
        flushGroup();
        currentGroup.push(seg);
      }
    } else {
      flushGroup();
    }
  }
  flushGroup();

  return {
    departureEpochMs,
    arrivalEpochMs: effectiveArrivalEpochMs,
    totalDurationSec: effectiveTotalDurationSec,
    pessimisticDurationSec: route.pessimisticDurationSeconds,
    trafficSource: route.trafficSource,
    segments,
    breakdown,
    bottlenecks,
    stepWindows,
  };
}

export function sampleRouteAtTime(
  timeline: RouteTimeline,
  elapsedSecInput: number,
  hotspots: FloodHotspot[]
): SimulationSnapshot {
  const elapsedSec = Math.max(0, Math.min(timeline.totalDurationSec, elapsedSecInput));
  const seg =
    timeline.segments.find((s) => elapsedSec >= s.startOffsetSec && elapsedSec <= s.endOffsetSec) ??
    timeline.segments[timeline.segments.length - 1];

  const segDur = seg ? Math.max(0.001, seg.endOffsetSec - seg.startOffsetSec) : 1;
  const frac = seg ? (elapsedSec - seg.startOffsetSec) / segDur : 0;
  const position = seg ? interpolateAlongPath(seg.path, seg.cumulativeLengths, frac) : { lat: -6.9175, lng: 107.6191 };

  const step = timeline.stepWindows.find(
    (sw) => elapsedSec >= sw.startOffsetSec && elapsedSec <= sw.endOffsetSec
  );

  const nearbyHotspots = hotspots.filter(
    (h) => haversineMeters(position, h.location) <= h.radiusMeters
  );

  return {
    elapsedSec,
    remainingSec: Math.max(0, timeline.totalDurationSec - elapsedSec),
    currentEpochMs: timeline.departureEpochMs + elapsedSec * 1000,
    position,
    speed: seg?.speed ?? 'UNKNOWN',
    segmentLengthMeters: Math.round(seg?.lengthMeters ?? 0),
    avgSpeedKmh: seg?.avgSpeedKmh,
    congestionReason: seg?.congestionReason,
    instruction: step?.instruction || 'Ikuti jalur rute motor',
    nearbyHotspots,
  };
}
