import type { DetourGuardConfig, FloodHotspot, SavedPlace } from '@/types/commute';

const KEYS = {
  HOME: 'smc_bandung_home_v1',
  OFFICE: 'smc_bandung_office_v1',
  HOTSPOTS: 'smc_bandung_hotspots_v1',
  DETOUR_GUARD: 'smc_bandung_detour_v1',
  PETABENCANA_ENABLED: 'smc_bandung_petabencana_v1',
  PESSIMISTIC_ENABLED: 'crm_pessimistic_enabled_v1',
} as const;

export const BANDUNG_CENTER = { lat: -6.9175, lng: 107.6191 };

export const DEFAULT_DETOUR_GUARD: DetourGuardConfig = {
  maxExtraDistancePct: 15,
  minTimeSavedMinutes: 3,
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function loadHomePlace(): SavedPlace | null {
  return safeReadJson<SavedPlace | null>(KEYS.HOME, null);
}

export function saveHomePlace(place: SavedPlace | null): void {
  if (!place) {
    window.localStorage.removeItem(KEYS.HOME);
    return;
  }
  safeWriteJson(KEYS.HOME, place);
}

export function loadOfficePlace(): SavedPlace | null {
  return safeReadJson<SavedPlace | null>(KEYS.OFFICE, null);
}

export function saveOfficePlace(place: SavedPlace | null): void {
  if (!place) {
    window.localStorage.removeItem(KEYS.OFFICE);
    return;
  }
  safeWriteJson(KEYS.OFFICE, place);
}

export function loadFloodHotspots(): FloodHotspot[] {
  const list = safeReadJson<FloodHotspot[]>(KEYS.HOTSPOTS, []);
  return Array.isArray(list) ? list : [];
}

export function saveFloodHotspots(list: FloodHotspot[]): void {
  safeWriteJson(KEYS.HOTSPOTS, list);
}

export function loadDetourGuard(): DetourGuardConfig {
  return safeReadJson<DetourGuardConfig>(KEYS.DETOUR_GUARD, DEFAULT_DETOUR_GUARD);
}

export function saveDetourGuard(config: DetourGuardConfig): void {
  safeWriteJson(KEYS.DETOUR_GUARD, config);
}

export function loadPetaBencanaEnabled(): boolean {
  return safeReadJson<boolean>(KEYS.PETABENCANA_ENABLED, false);
}

export function savePetaBencanaEnabled(enabled: boolean): void {
  safeWriteJson(KEYS.PETABENCANA_ENABLED, enabled);
}

export function loadPessimisticEnabled(): boolean {
  return safeReadJson<boolean>(KEYS.PESSIMISTIC_ENABLED, false);
}

export function savePessimisticEnabled(enabled: boolean): void {
  safeWriteJson(KEYS.PESSIMISTIC_ENABLED, enabled);
}

export interface ExportBundle {
  version: 1;
  exportedAt: string;
  home: SavedPlace | null;
  office: SavedPlace | null;
  hotspots: FloodHotspot[];
  detourGuard: DetourGuardConfig;
}

export function buildExportBundle(): ExportBundle {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    home: loadHomePlace(),
    office: loadOfficePlace(),
    hotspots: loadFloodHotspots(),
    detourGuard: loadDetourGuard(),
  };
}

export function isValidExportBundle(data: unknown): data is ExportBundle {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  return obj.version === 1 && Array.isArray(obj.hotspots);
}
