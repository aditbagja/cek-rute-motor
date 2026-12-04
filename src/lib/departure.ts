import type { DayProfile, DeparturePreset } from '@/types/commute';

/**
 * Resolves the target departure Date from preset, HH:mm string, and day profile.
 * Returns undefined for immediate departure ('now').
 */
export function resolveDepartureDate(
  preset: DeparturePreset,
  customHHmm: string,
  dayProfile: DayProfile = 'weekday',
  nowMs: number = Date.now()
): Date | undefined {
  if (preset === 'now') return undefined;
  if (preset === 'plus_30m') return new Date(nowMs + 30 * 60 * 1000);
  if (preset === 'plus_60m') return new Date(nowMs + 60 * 60 * 1000);

  const [hhStr, mmStr] = customHHmm.split(':');
  const hh = Number(hhStr);
  const mm = Number(mmStr);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return undefined;

  const target = new Date(nowMs);
  target.setHours(hh, mm, 0, 0);
  if (target.getTime() <= nowMs + 60_000) {
    target.setDate(target.getDate() + 1);
  }

  if (dayProfile === 'weekday') {
    while (target.getDay() === 0 || target.getDay() === 6) {
      target.setDate(target.getDate() + 1);
    }
  } else if (dayProfile === 'weekend') {
    while (target.getDay() !== 0 && target.getDay() !== 6) {
      target.setDate(target.getDate() + 1);
    }
  }

  return target;
}

export function formatResolvedDepartureLabel(date: Date | undefined): string {
  if (!date) return 'Berangkat sekarang (live)';
  const dayStr = date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
  });
  const timeStr = date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `Prediksi: ${dayStr} · ${timeStr} WIB`;
}
