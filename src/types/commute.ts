export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface SavedPlace {
  label: string;
  address: string;
  location: LatLngPoint;
}

export type FloodSensitivity = 'rain_or_recent' | 'always';

export interface FloodHotspot {
  id: string;
  name: string;
  location: LatLngPoint;
  radiusMeters: number;
  sensitivity: FloodSensitivity;
  notes?: string;
  createdAt: string;
}

export interface DetourGuardConfig {
  maxExtraDistancePct: number; // e.g., 15 (%)
  minTimeSavedMinutes: number; // e.g., 3 (minutes)
}

export type CommuteDirection = 'to_office' | 'to_home' | 'custom';

export type DeparturePreset = 'now' | 'plus_30m' | 'plus_60m' | 'custom';

export type DayProfile = 'weekday' | 'nearest' | 'weekend';

export interface WeatherSample {
  label: string;
  location: LatLngPoint;
  temperatureC: number | null;
  conditionText: string;
  conditionType: string;
  iconUri: string | null;
  rainProbabilityPct: number;
  currentRainMm: number;
  recentRain6hMm: number;
  historyRain24hMm: number;
  thunderstormProbabilityPct: number;
  isForecast: boolean;
  forecastTimeIso?: string;
}

export type FloodRiskLevel = 'safe' | 'caution' | 'high';

export interface MatchedHotspot {
  hotspot: FloodHotspot;
  minDistanceMeters: number;
  triggeredByRain: boolean;
}

export type RouteRecommendationBadge =
  | 'best'
  | 'flood_risk'
  | 'long_detour'
  | 'congested'
  | 'alternative';

export type TrafficSpeedState = 'NORMAL' | 'SLOW' | 'TRAFFIC_JAM' | 'UNKNOWN';

export interface SpeedSegment {
  path: LatLngPoint[];
  speed: TrafficSpeedState;
  durationSeconds?: number;
  staticDurationSeconds?: number;
  pessimisticDurationSeconds?: number;
  avgSpeedKmh?: number;
  congestionReason?: string;
}

export type TrafficDataSource = 'live_polyline' | 'predicted_chained';

export interface RouteStepSummary {
  instruction: string;
  distanceMeters: number;
  staticDurationSeconds: number;
  startLocation: LatLngPoint | null;
  endLocation: LatLngPoint | null;
}

export interface EvaluatedRoute {
  id: string;
  index: number;
  summary: string;
  warnings: string[];
  departureEpochMs: number;
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds: number;
  pessimisticDurationSeconds?: number;
  trafficDelaySeconds: number;
  extraDistanceMetersVsShortest: number;
  extraDistancePctVsShortest: number;
  timeSavedSecondsVsDefault: number;
  passesDetourGuard: boolean;
  badge: RouteRecommendationBadge;
  floodRisk: FloodRiskLevel;
  matchedHotspots: MatchedHotspot[];
  weatherSamples: WeatherSample[];
  maxRainMm6h: number;
  maxRainProbPct: number;
  nearPetaBencanaCount: number;
  path: LatLngPoint[];
  speedSegments: SpeedSegment[];
  trafficSource: TrafficDataSource;
  steps: RouteStepSummary[];
  googleMapsNavUrl: string;
  isMotorBetaNoticeRequired: boolean;
}

export interface PetaBencanaReport {
  id: string;
  title: string;
  text: string;
  state: number; // 1 unknown, 2 minor, 3 moderate, 4 severe
  createdAt: string;
  location: LatLngPoint;
}
