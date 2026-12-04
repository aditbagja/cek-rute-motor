import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const envPath = path.resolve(__dirname, '../.env');

let lastEnvMtimeMs = 0;
function syncEnvFromFile(): void {
  try {
    const stat = fs.statSync(envPath);
    if (stat.mtimeMs !== lastEnvMtimeMs) {
      dotenv.config({ path: envPath, override: true });
      lastEnvMtimeMs = stat.mtimeMs;
    }
  } catch {
    // .env may not exist when env vars are injected by the host
  }
}

syncEnvFromFile();

const app = express();
app.use(express.json({ limit: '256kb' }));

const PORT = Number(process.env.PORT || 3001);
const SOLUTION_HEADER = 'gmp_git_agentskills_v1';

// In-memory TTL cache (15 minutes, <= 1 hour ToS limit for Weather API)
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const weatherCache = new Map<string, CacheEntry<unknown>>();
const WEATHER_TTL_MS = 15 * 60 * 1000;
const petaBencanaCache = new Map<string, CacheEntry<unknown>>();
const PETABENCANA_TTL_MS = 5 * 60 * 1000;

function getServerApiKey(): string {
  syncEnvFromFile();
  return (process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
}

function getCached<T>(store: Map<string, CacheEntry<unknown>>, key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached(store: Map<string, CacheEntry<unknown>>, key: string, value: unknown, ttlMs: number): void {
  if (store.size > 400) {
    const oldestKey = store.keys().next().value;
    if (oldestKey) store.delete(oldestKey);
  }
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function isValidCoordinate(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    hasWeatherKey: Boolean(getServerApiKey()),
  });
});

interface WeatherPointInput {
  lat: number;
  lng: number;
  label?: string;
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string>, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }
    return { ok: res.ok, status: res.status, data: json };
  } finally {
    clearTimeout(timer);
  }
}

app.post('/api/weather', async (req: Request, res: Response) => {
  const apiKey = getServerApiKey();
  if (!apiKey) {
    res.status(400).json({
      error: 'MISSING_API_KEY',
      message: 'GOOGLE_MAPS_API_KEY belum diisi di file .env.',
    });
    return;
  }

  const body = req.body as { points?: WeatherPointInput[]; departureTimeIso?: string };
  const points = Array.isArray(body?.points) ? body.points.slice(0, 5) : [];

  if (points.length === 0 || points.some((p) => !isValidCoordinate(p?.lat, p?.lng))) {
    res.status(400).json({
      error: 'INVALID_POINTS',
      message: 'Koordinat sampel cuaca tidak valid.',
    });
    return;
  }

  const departureTimeMs = body.departureTimeIso ? Date.parse(body.departureTimeIso) : Date.now();
  const isFutureDeparture = Number.isFinite(departureTimeMs) && departureTimeMs - Date.now() > 30 * 60 * 1000;
  const hoursAhead = isFutureDeparture
    ? Math.min(24, Math.max(1, Math.ceil((departureTimeMs - Date.now()) / (60 * 60 * 1000)) + 1))
    : 0;

  const gmpHeaders = {
    'X-Goog-Maps-Solution-ID': SOLUTION_HEADER,
  };

  try {
    const samples = await Promise.all(
      points.map(async (pt, idx) => {
        const gridKey = `${pt.lat.toFixed(2)},${pt.lng.toFixed(2)}:${isFutureDeparture ? Math.floor(departureTimeMs / 3600000) : 'now'}`;
        const cached = getCached<Record<string, unknown>>(weatherCache, gridKey);
        if (cached) {
          return { ...cached, label: pt.label || `Titik ${idx + 1}`, location: { lat: pt.lat, lng: pt.lng } };
        }

        const currentUrl = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
        currentUrl.searchParams.set('key', apiKey);
        currentUrl.searchParams.set('location.latitude', String(pt.lat));
        currentUrl.searchParams.set('location.longitude', String(pt.lng));
        currentUrl.searchParams.set('unitsSystem', 'METRIC');

        const historyUrl = new URL('https://weather.googleapis.com/v1/history/hours:lookup');
        historyUrl.searchParams.set('key', apiKey);
        historyUrl.searchParams.set('location.latitude', String(pt.lat));
        historyUrl.searchParams.set('location.longitude', String(pt.lng));
        historyUrl.searchParams.set('hours', '6');
        historyUrl.searchParams.set('unitsSystem', 'METRIC');

        const requests = [
          fetchJsonWithTimeout(currentUrl.toString(), gmpHeaders),
          fetchJsonWithTimeout(historyUrl.toString(), gmpHeaders),
        ];

        if (isFutureDeparture) {
          const forecastUrl = new URL('https://weather.googleapis.com/v1/forecast/hours:lookup');
          forecastUrl.searchParams.set('key', apiKey);
          forecastUrl.searchParams.set('location.latitude', String(pt.lat));
          forecastUrl.searchParams.set('location.longitude', String(pt.lng));
          forecastUrl.searchParams.set('hours', String(hoursAhead));
          forecastUrl.searchParams.set('unitsSystem', 'METRIC');
          requests.push(fetchJsonWithTimeout(forecastUrl.toString(), gmpHeaders));
        }

        const [currentRes, historyRes, forecastRes] = await Promise.all(requests);

        if (!currentRes.ok) {
          const status = currentRes.status;
          const errMsg =
            (currentRes.data?.error as { message?: string } | undefined)?.message ||
            `Weather API error (${status})`;
          throw { status, message: errMsg };
        }

        const currentData = currentRes.data as Record<string, any>;
        const historyData = historyRes.ok ? (historyRes.data as Record<string, any>) : {};
        const historyHours: any[] = Array.isArray(historyData.historyHours) ? historyData.historyHours : [];

        const recentRain6hMm = historyHours.reduce((sum, h) => {
          const qty = Number(h?.precipitation?.qpf?.quantity ?? 0);
          return sum + (Number.isFinite(qty) ? qty : 0);
        }, 0);

        let chosenCondition = currentData.weatherCondition;
        let chosenTemp = currentData.temperature?.degrees ?? null;
        let chosenRainProb = Number(currentData.precipitation?.probability?.percent ?? 0);
        let chosenRainMm = Number(currentData.precipitation?.qpf?.quantity ?? 0);
        let chosenThunderPct = Number(currentData.thunderstormProbability ?? 0);
        let forecastTimeIso: string | undefined;

        if (isFutureDeparture && forecastRes?.ok) {
          const forecastHours: any[] = Array.isArray((forecastRes.data as any)?.forecastHours)
            ? (forecastRes.data as any).forecastHours
            : [];
          if (forecastHours.length > 0) {
            let closest = forecastHours[0];
            let bestDiff = Infinity;
            for (const fh of forecastHours) {
              const t = Date.parse(fh?.interval?.startTime || '');
              if (Number.isFinite(t)) {
                const diff = Math.abs(t - departureTimeMs);
                if (diff < bestDiff) {
                  bestDiff = diff;
                  closest = fh;
                }
              }
            }
            chosenCondition = closest.weatherCondition ?? chosenCondition;
            chosenTemp = closest.temperature?.degrees ?? chosenTemp;
            chosenRainProb = Number(closest.precipitation?.probability?.percent ?? chosenRainProb);
            chosenRainMm = Number(closest.precipitation?.qpf?.quantity ?? chosenRainMm);
            chosenThunderPct = Number(closest.thunderstormProbability ?? chosenThunderPct);
            forecastTimeIso = closest.interval?.startTime;
          }
        }

        const iconBase = chosenCondition?.iconBaseUri ? String(chosenCondition.iconBaseUri) : null;
        const normalized = {
          temperatureC: typeof chosenTemp === 'number' ? Math.round(chosenTemp * 10) / 10 : null,
          conditionText: String(chosenCondition?.description?.text ?? 'Tidak diketahui'),
          conditionType: String(chosenCondition?.type ?? 'UNKNOWN'),
          iconUri: iconBase ? `${iconBase}.svg` : null,
          rainProbabilityPct: Math.round(chosenRainProb),
          currentRainMm: Math.round(chosenRainMm * 10) / 10,
          recentRain6hMm: Math.round(recentRain6hMm * 10) / 10,
          historyRain24hMm: Math.round(Number(currentData.currentConditionsHistory?.qpf?.quantity ?? 0) * 10) / 10,
          thunderstormProbabilityPct: Math.round(chosenThunderPct),
          isForecast: isFutureDeparture,
          forecastTimeIso,
        };

        setCached(weatherCache, gridKey, normalized, WEATHER_TTL_MS);

        return {
          ...normalized,
          label: pt.label || `Titik ${idx + 1}`,
          location: { lat: pt.lat, lng: pt.lng },
        };
      })
    );

    res.json({ samples });
  } catch (err: any) {
    const status = typeof err?.status === 'number' ? err.status : 502;
    const isQuota = status === 429;
    res.status(status).json({
      error: isQuota ? 'QUOTA_EXCEEDED' : 'WEATHER_API_ERROR',
      message: isQuota
        ? 'Kuota harian Maps Demo Key / Weather API tercapai. Coba lagi besok atau gunakan API Key Google Cloud standar.'
        : err?.message || 'Gagal mengambil data Weather API.',
    });
  }
});

// Optional Bandung flood reports layer from PetaBencana.id (fail-safe)
app.get('/api/petabencana', async (_req: Request, res: Response) => {
  const cacheKey = 'bandung_floods';
  const cached = getCached<unknown>(petaBencanaCache, cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    // Query recent flood reports around Jawa Barat / Bandung
    const url = 'https://data.petabencana.id/reports?admin=ID-JB&timeperiod=21600';
    const result = await fetchJsonWithTimeout(url, { Accept: 'application/json' }, 6000);

    if (!result.ok) {
      res.json({ reports: [], unavailable: true });
      return;
    }

    const features: any[] = Array.isArray((result.data as any)?.result?.features)
      ? (result.data as any).result.features
      : [];

    // Filter roughly within Bandung Raya bounding box: lat [-7.12, -6.78], lng [107.42, 107.82]
    const bandungReports = features
      .filter((f) => {
        const coords = f?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) return false;
        const [lng, lat] = coords;
        const type = String(f?.properties?.disaster_type || '').toLowerCase();
        const inBandung = lat >= -7.12 && lat <= -6.78 && lng >= 107.42 && lng <= 107.82;
        return inBandung && (type === 'flood' || type === '');
      })
      .slice(0, 50)
      .map((f) => {
        const [lng, lat] = f.geometry.coordinates;
        const p = f.properties || {};
        return {
          id: String(p.pkey || `${lat},${lng}`),
          title: String(p.title || 'Laporan Genangan / Banjir'),
          text: String(p.text || ''),
          state: Number(p.report_data?.flood_depth ? (p.report_data.flood_depth > 150 ? 4 : p.report_data.flood_depth > 70 ? 3 : 2) : 1),
          createdAt: String(p.created_at || ''),
          location: { lat: Number(lat), lng: Number(lng) },
        };
      });

    const payload = { reports: bandungReports, unavailable: false };
    setCached(petaBencanaCache, cacheKey, payload, PETABENCANA_TTL_MS);
    res.json(payload);
  } catch {
    res.json({ reports: [], unavailable: true });
  }
});

// Serve built frontend in production
if (process.env.NODE_ENV === 'production') {
  const distDir = path.resolve(__dirname, '../dist');
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req: Request, res: Response) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`[api] Smart Motor Commute proxy listening on http://localhost:${PORT}`);
});
