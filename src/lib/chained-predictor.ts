import { haversineMeters } from '@/lib/route-scoring';
import type { LatLngPoint, SpeedSegment, TrafficSpeedState } from '@/types/commute';

export interface ChainedPredictionResult {
  speedSegments: SpeedSegment[];
  totalDurationSeconds: number;
  totalStaticDurationSeconds: number;
  totalPessimisticDurationSeconds?: number;
}

export interface CongestionClassification {
  speed: TrafficSpeedState;
  avgSpeedKmh: number;
  reason: string;
}

function splitPathByDistance(path: LatLngPoint[], numSlices: number): LatLngPoint[][] {
  if (path.length < 2 || numSlices <= 1) return [path];

  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += haversineMeters(path[i - 1], path[i]);
    cum.push(total);
  }
  if (total <= 0) return [path];

  const slices: LatLngPoint[][] = [];
  let startIdx = 0;

  for (let s = 1; s <= numSlices; s++) {
    const targetDist = (total * s) / numSlices;
    let endIdx = path.length - 1;
    if (s < numSlices) {
      for (let i = startIdx + 1; i < cum.length; i++) {
        if (cum[i] >= targetDist) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx <= startIdx) {
      endIdx = Math.min(path.length - 1, startIdx + 1);
    }
    slices.push(path.slice(startIdx, endIdx + 1));
    startIdx = endIdx;
    if (startIdx >= path.length - 1) break;
  }

  return slices.filter((sl) => sl.length >= 2);
}

/**
 * Classifies a road slice using actual motorcycle speed (km/h), static duration ratio,
 * and optional DRIVE PESSIMISTIC peak-congestion signal.
 */
export function classifySegmentCongestion(params: {
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds: number;
  pessimisticDurationSeconds?: number;
  pessimisticStaticSeconds?: number;
}): CongestionClassification {
  const {
    distanceMeters,
    durationSeconds,
    staticDurationSeconds,
    pessimisticDurationSeconds,
    pessimisticStaticSeconds,
  } = params;

  const avgSpeedKmh =
    durationSeconds > 0 ? Math.round(((distanceMeters / 1000) / (durationSeconds / 3600)) * 10) / 10 : 30;
  const ratio = staticDurationSeconds > 0 ? durationSeconds / staticDurationSeconds : 1;

  const hasPessimistic =
    typeof pessimisticDurationSeconds === 'number' &&
    pessimisticDurationSeconds > 0 &&
    typeof pessimisticStaticSeconds === 'number' &&
    pessimisticStaticSeconds > 0;

  const pessimisticRatio = hasPessimistic
    ? pessimisticDurationSeconds / pessimisticStaticSeconds
    : undefined;
  const pessimisticSpeedKmh =
    typeof pessimisticDurationSeconds === 'number' && pessimisticDurationSeconds > 0
      ? Math.round(((distanceMeters / 1000) / (pessimisticDurationSeconds / 3600)) * 10) / 10
      : undefined;

  const pessimisticJam =
    pessimisticRatio !== undefined &&
    (pessimisticRatio >= 1.65 || (pessimisticSpeedKmh !== undefined && pessimisticSpeedKmh < 12));
  const pessimisticSlow = pessimisticRatio !== undefined && pessimisticRatio >= 1.3;

  if (avgSpeedKmh < 15 || ratio >= 1.18 || pessimisticJam) {
    const reason = pessimisticJam
      ? `Risiko macet parah ${pessimisticRatio!.toFixed(1)}x · motor ~${Math.round(avgSpeedKmh)} km/j`
      : `Macet · motor ~${Math.round(avgSpeedKmh)} km/j`;
    return { speed: 'TRAFFIC_JAM', avgSpeedKmh, reason };
  }

  if (avgSpeedKmh < 22 || ratio >= 1.06 || pessimisticSlow) {
    const reason = pessimisticSlow
      ? `Rawan padat ${pessimisticRatio!.toFixed(1)}x · motor ~${Math.round(avgSpeedKmh)} km/j`
      : `Padat · motor ~${Math.round(avgSpeedKmh)} km/j`;
    return { speed: 'SLOW', avgSpeedKmh, reason };
  }

  return {
    speed: 'NORMAL',
    avgSpeedKmh,
    reason: `Lancar · motor ~${Math.round(avgSpeedKmh)} km/j`,
  };
}

/**
 * Queries Google Routes API sequentially across slices of a chosen route,
 * chaining each slice's departureTime with the previous slice's predicted duration
 * so traffic ratios and speeds reflect the actual arrival hour at each road segment.
 */
export async function computeChainedSegmentPredictions(params: {
  routesLib: google.maps.RoutesLibrary;
  path: LatLngPoint[];
  totalDistanceMeters: number;
  departureEpochMs: number;
  includePessimistic?: boolean;
  isCancelled: () => boolean;
  onProgress?: (done: number, total: number) => void;
}): Promise<ChainedPredictionResult | null> {
  const {
    routesLib,
    path,
    totalDistanceMeters,
    departureEpochMs,
    includePessimistic = false,
    isCancelled,
    onProgress,
  } = params;
  if (path.length < 4) return null;

  const numSlices = Math.min(8, Math.max(4, Math.ceil(totalDistanceMeters / 2200)));
  const slices = splitPathByDistance(path, numSlices);
  if (slices.length === 0) return null;

  let cursorMs = Math.max(departureEpochMs, Date.now() + 30_000);
  const speedSegments: SpeedSegment[] = [];
  let totalDurationSeconds = 0;
  let totalStaticDurationSeconds = 0;
  let totalPessimisticDurationSeconds = 0;

  for (let i = 0; i < slices.length; i++) {
    if (isCancelled()) return null;

    const slice = slices[i];
    const origin = slice[0];
    const destination = slice[slice.length - 1];
    const mid = slice[Math.floor(slice.length / 2)];
    const intermediates = slice.length >= 4 ? [{ location: mid, via: true }] : undefined;
    const depDate = new Date(Math.max(cursorMs, Date.now() + 30_000));

    const motorPromise = routesLib.Route.computeRoutes({
      origin,
      destination,
      intermediates,
      travelMode: routesLib.TravelMode.TWO_WHEELER,
      routingPreference: routesLib.RoutingPreference.TRAFFIC_AWARE_OPTIMAL,
      departureTime: depDate,
      routeModifiers: {
        avoidTolls: true,
        avoidHighways: true,
      },
      fields: ['distanceMeters', 'durationMillis', 'staticDurationMillis'],
      internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
    });

    const pessimisticPromise = includePessimistic
      ? routesLib.Route.computeRoutes({
          origin,
          destination,
          intermediates,
          travelMode: routesLib.TravelMode.DRIVING,
          routingPreference: routesLib.RoutingPreference.TRAFFIC_AWARE_OPTIMAL,
          trafficModel: routesLib.TrafficModel.PESSIMISTIC,
          departureTime: depDate,
          routeModifiers: {
            avoidTolls: true,
            avoidHighways: true,
          },
          fields: ['distanceMeters', 'durationMillis', 'staticDurationMillis'],
          internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
        }).catch(() => null)
      : Promise.resolve(null);

    const [motorRes, pessimisticRes] = await Promise.all([motorPromise, pessimisticPromise]);

    if (isCancelled()) return null;

    const segRoute = motorRes.routes?.[0];
    const distMeters = Math.max(100, segRoute?.distanceMeters ?? 0);
    const durSec = Math.max(1, Math.round((segRoute?.durationMillis ?? 0) / 1000));
    const statSec = Math.max(
      1,
      Math.round((segRoute?.staticDurationMillis ?? segRoute?.durationMillis ?? durSec * 1000) / 1000)
    );

    const pessRoute = pessimisticRes?.routes?.[0];
    const pessDurSec = pessRoute?.durationMillis
      ? Math.max(1, Math.round(pessRoute.durationMillis / 1000))
      : undefined;
    const pessStatSec = pessRoute?.staticDurationMillis
      ? Math.max(1, Math.round(pessRoute.staticDurationMillis / 1000))
      : pessDurSec;

    const classified = classifySegmentCongestion({
      distanceMeters: distMeters,
      durationSeconds: durSec,
      staticDurationSeconds: statSec,
      pessimisticDurationSeconds: pessDurSec,
      pessimisticStaticSeconds: pessStatSec,
    });

    speedSegments.push({
      path: slice,
      speed: classified.speed,
      durationSeconds: durSec,
      staticDurationSeconds: statSec,
      pessimisticDurationSeconds: pessDurSec,
      avgSpeedKmh: classified.avgSpeedKmh,
      congestionReason: classified.reason,
    });

    totalDurationSeconds += durSec;
    totalStaticDurationSeconds += statSec;
    if (pessDurSec !== undefined) {
      totalPessimisticDurationSeconds += pessDurSec;
    }
    cursorMs += durSec * 1000;
    onProgress?.(i + 1, slices.length);
  }

  return {
    speedSegments,
    totalDurationSeconds,
    totalStaticDurationSeconds,
    totalPessimisticDurationSeconds:
      includePessimistic && totalPessimisticDurationSeconds > 0
        ? totalPessimisticDurationSeconds
        : undefined,
  };
}
