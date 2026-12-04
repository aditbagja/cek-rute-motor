import type { FloodRiskLevel, LatLngPoint, WeatherSample } from '@/types/commute';

/**
 * Picks up to 3 representative sample coordinates along a route polyline
 * (Start, Middle, End) to minimize Weather API quota usage.
 */
export function pickRouteWeatherSamples(path: LatLngPoint[]): Array<{ lat: number; lng: number; label: string }> {
  if (path.length === 0) return [];
  if (path.length === 1) {
    return [{ lat: path[0].lat, lng: path[0].lng, label: 'Titik Rute' }];
  }
  const start = path[0];
  const mid = path[Math.floor(path.length / 2)];
  const end = path[path.length - 1];

  return [
    { lat: start.lat, lng: start.lng, label: 'Titik Awal' },
    { lat: mid.lat, lng: mid.lng, label: 'Tengah Rute' },
    { lat: end.lat, lng: end.lng, label: 'Tujuan' },
  ];
}

export function evaluateRainSeverity(samples: WeatherSample[]): {
  level: FloodRiskLevel;
  maxRainMm6h: number;
  maxRainProbPct: number;
  isRainingNowOrRecent: boolean;
  summaryText: string;
} {
  if (samples.length === 0) {
    return {
      level: 'safe',
      maxRainMm6h: 0,
      maxRainProbPct: 0,
      isRainingNowOrRecent: false,
      summaryText: 'Data cuaca belum tersedia',
    };
  }

  let maxRainNow = 0;
  let maxRain6h = 0;
  let maxRainProb = 0;
  let hasThunder = false;

  for (const s of samples) {
    if (s.currentRainMm > maxRainNow) maxRainNow = s.currentRainMm;
    if (s.recentRain6hMm > maxRain6h) maxRain6h = s.recentRain6hMm;
    if (s.rainProbabilityPct > maxRainProb) maxRainProb = s.rainProbabilityPct;
    if (s.thunderstormProbabilityPct >= 40) hasThunder = true;
  }

  const isRainingNowOrRecent = maxRainNow >= 0.8 || maxRain6h >= 4.0 || maxRainProb >= 60;

  if (maxRainNow >= 7.0 || maxRain6h >= 18.0 || (hasThunder && maxRainProb >= 70)) {
    return {
      level: 'high',
      maxRainMm6h: Math.round(maxRain6h * 10) / 10,
      maxRainProbPct: maxRainProb,
      isRainingNowOrRecent: true,
      summaryText: `Hujan deras / akumulasi 6 jam ${maxRain6h.toFixed(1)} mm`,
    };
  }

  if (isRainingNowOrRecent) {
    return {
      level: 'caution',
      maxRainMm6h: Math.round(maxRain6h * 10) / 10,
      maxRainProbPct: maxRainProb,
      isRainingNowOrRecent: true,
      summaryText: `Potensi hujan (${maxRainProb}%) / riwayat ${maxRain6h.toFixed(1)} mm`,
    };
  }

  return {
    level: 'safe',
    maxRainMm6h: Math.round(maxRain6h * 10) / 10,
    maxRainProbPct: maxRainProb,
    isRainingNowOrRecent: false,
    summaryText: 'Cerah / berawan aman untuk motor',
  };
}
