import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Bike,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Compass,
  ExternalLink,
  Home,
  Building2,
  MapPin,
  Navigation,
  Route as RouteIcon,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { PlaceInput } from '@/components/PlaceInput';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { formatClockHHmm, type RouteTimeline, type TrafficBottleneck } from '@/lib/route-timeline';
import { formatDistance, formatDuration } from '@/lib/utils';
import type {
  CommuteDirection,
  DayProfile,
  DeparturePreset,
  DetourGuardConfig,
  EvaluatedRoute,
  LatLngPoint,
  SavedPlace,
} from '@/types/commute';
import type { MapClickMode } from './MapView';

interface RoutePanelProps {
  home: SavedPlace | null;
  office: SavedPlace | null;
  customOrigin: SavedPlace | null;
  customDestination: SavedPlace | null;
  direction: CommuteDirection;
  onChangeDirection: (dir: CommuteDirection) => void;
  onSetHome: (place: SavedPlace) => void;
  onSetOffice: (place: SavedPlace) => void;
  onSetCustomOrigin: (place: SavedPlace) => void;
  onSetCustomDestination: (place: SavedPlace) => void;
  onRequestMapPick: (mode: MapClickMode) => void;
  departurePreset: DeparturePreset;
  customDepartureTime: string;
  dayProfile: DayProfile;
  resolvedDepartureLabel: string;
  onChangeDeparturePreset: (preset: DeparturePreset) => void;
  onChangeCustomDepartureTime: (val: string) => void;
  onChangeDayProfile: (profile: DayProfile) => void;
  pessimisticEnabled: boolean;
  onTogglePessimistic: (next: boolean) => void;
  liveWatchEnabled: boolean;
  liveWatchCountdownSec: number | null;
  onToggleLiveWatch: (next: boolean) => void;
  gpsFollowEnabled: boolean;
  onToggleGpsFollow: (next: boolean) => void;
  detourGuard: DetourGuardConfig;
  onChangeDetourGuard: (cfg: DetourGuardConfig) => void;
  viaWaypoints: LatLngPoint[];
  onRemoveViaWaypoint: (idx: number) => void;
  onClearViaWaypoints: () => void;
  onComputeRoutes: () => void;
  isComputing: boolean;
  errorMsg: string | null;
  routes: EvaluatedRoute[];
  selectedRouteId: string | null;
  onSelectRoute: (id: string) => void;
  selectedTimeline: RouteTimeline | null;
  predictionProgress: { done: number; total: number } | null;
  onRunChainedPrediction: () => void;
  onJumpToBottleneck: (bn: TrafficBottleneck) => void;
  onStartSimulation: () => void;
}

const BADGE_META: Record<
  EvaluatedRoute['badge'],
  { label: string; variant: 'success' | 'destructive' | 'warning' | 'secondary' }
> = {
  best: { label: 'Rekomendasi Terbaik', variant: 'success' },
  flood_risk: { label: 'Waspada Banjir / Hujan Deras', variant: 'destructive' },
  long_detour: { label: 'Cepat tapi Memutar Jauh', variant: 'warning' },
  congested: { label: 'Macet / Padat', variant: 'warning' },
  alternative: { label: 'Rute Alternatif', variant: 'secondary' },
};

export function RoutePanel({
  home,
  office,
  customOrigin,
  customDestination,
  direction,
  onChangeDirection,
  onSetHome,
  onSetOffice,
  onSetCustomOrigin,
  onSetCustomDestination,
  onRequestMapPick,
  departurePreset,
  customDepartureTime,
  dayProfile,
  resolvedDepartureLabel,
  onChangeDeparturePreset,
  onChangeCustomDepartureTime,
  onChangeDayProfile,
  pessimisticEnabled,
  onTogglePessimistic,
  liveWatchEnabled,
  liveWatchCountdownSec,
  onToggleLiveWatch,
  gpsFollowEnabled,
  onToggleGpsFollow,
  detourGuard,
  onChangeDetourGuard,
  viaWaypoints,
  onRemoveViaWaypoint,
  onClearViaWaypoints,
  onComputeRoutes,
  isComputing,
  errorMsg,
  routes,
  selectedRouteId,
  onSelectRoute,
  selectedTimeline,
  predictionProgress,
  onRunChainedPrediction,
  onJumpToBottleneck,
  onStartSimulation,
}: RoutePanelProps) {
  const [showPlaceSetup, setShowPlaceSetup] = useState(!home || !office);
  const [showDetourSettings, setShowDetourSettings] = useState(false);

  const activeOrigin =
    direction === 'to_office' ? home : direction === 'to_home' ? office : customOrigin;
  const activeDestination =
    direction === 'to_office' ? office : direction === 'to_home' ? home : customDestination;

  const canCompute = Boolean(activeOrigin && activeDestination);

  return (
    <div className="space-y-4">
      {/* Direction Quick Switch */}
      <fieldset className="space-y-1.5">
        <legend className="text-xs font-medium uppercase tracking-wide text-slate-500">
          Arah Perjalanan
        </legend>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onChangeDirection('to_office')}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
              direction === 'to_office'
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            <span>→ Kantor</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeDirection('to_home')}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
              direction === 'to_home'
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>→ Rumah</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeDirection('custom')}
            className={`flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
              direction === 'custom'
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            <span>Kustom</span>
          </button>
        </div>
      </fieldset>

      {/* Active Route Summary + Toggle Edit Locations */}
      <Card className="bg-slate-50/70">
        <CardContent className="space-y-2.5 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1 text-xs">
              <div className="flex items-center gap-1.5 text-slate-700">
                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[10px] font-bold text-white">
                  A
                </span>
                <span className="truncate font-medium">
                  {activeOrigin ? activeOrigin.label : 'Lokasi awal belum diatur'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-700">
                <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-700 text-[10px] font-bold text-white">
                  B
                </span>
                <span className="truncate font-medium">
                  {activeDestination ? activeDestination.label : 'Tujuan belum diatur'}
                </span>
              </div>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowPlaceSetup((v) => !v)}
              className="h-8 shrink-0 px-2 text-xs text-blue-700"
            >
              {showPlaceSetup ? 'Tutup' : 'Ubah'}
            </Button>
          </div>

          {showPlaceSetup && (
            <div className="space-y-3 border-t border-slate-200 pt-3">
              {direction === 'custom' ? (
                <>
                  <div className="space-y-1">
                    <Label htmlFor="custom-origin-ac" className="text-xs">
                      Titik Awal Kustom
                    </Label>
                    <PlaceInput
                      id="custom-origin-ac"
                      placeholder="Cari alamat awal di Bandung..."
                      onPlaceSelect={onSetCustomOrigin}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="custom-dest-ac" className="text-xs">
                      Titik Tujuan Kustom
                    </Label>
                    <PlaceInput
                      id="custom-dest-ac"
                      placeholder="Cari tujuan di Bandung..."
                      onPlaceSelect={onSetCustomDestination}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="home-ac" className="text-xs">
                        Lokasi Rumah (Tersimpan)
                      </Label>
                      <button
                        type="button"
                        onClick={() => onRequestMapPick('set_home')}
                        className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                      >
                        Pilih di Peta
                      </button>
                    </div>
                    <PlaceInput
                      id="home-ac"
                      placeholder={home ? home.label : 'Cari lokasi rumah di Bandung...'}
                      onPlaceSelect={onSetHome}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="office-ac" className="text-xs">
                        Lokasi Kantor (Tersimpan)
                      </Label>
                      <button
                        type="button"
                        onClick={() => onRequestMapPick('set_office')}
                        className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
                      >
                        Pilih di Peta
                      </button>
                    </div>
                    <PlaceInput
                      id="office-ac"
                      placeholder={office ? office.label : 'Cari lokasi kantor di Bandung...'}
                      onPlaceSelect={onSetOffice}
                    />
                  </div>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Departure Time Simulator */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1 text-xs font-medium text-slate-700">
            <Clock className="h-3.5 w-3.5 text-slate-500" />
            Jam Berangkat
          </span>
          {departurePreset === 'custom' && (
            <input
              type="time"
              aria-label="Pilih jam berangkat"
              value={customDepartureTime}
              onChange={(e) => onChangeCustomDepartureTime(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
            />
          )}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {(
            [
              { id: 'now', label: 'Sekarang' },
              { id: 'plus_30m', label: '+30 mnt' },
              { id: 'plus_60m', label: '+1 jam' },
              { id: 'custom', label: 'Pilih Jam' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeDeparturePreset(item.id)}
              className={`min-h-9 rounded-lg border px-2 text-xs font-medium transition-colors cursor-pointer ${
                departurePreset === item.id
                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {departurePreset === 'custom' && (
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2">
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'weekday', label: 'Hari Kerja' },
                  { id: 'nearest', label: 'Terdekat' },
                  { id: 'weekend', label: 'Akhir Pekan' },
                ] as const
              ).map((dp) => (
                <button
                  key={dp.id}
                  type="button"
                  onClick={() => onChangeDayProfile(dp.id)}
                  className={`min-h-8 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer ${
                    dayProfile === dp.id
                      ? 'border-blue-600 bg-white text-blue-700 shadow-2xs'
                      : 'border-transparent text-slate-600 hover:bg-white/70'
                  }`}
                >
                  {dp.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-600">{resolvedDepartureLabel}</p>
          </div>
        )}
      </div>

      {/* Traffic & Live Watch Toggles */}
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <Label htmlFor="toggle-pessimistic" className="text-xs font-medium text-slate-800 cursor-pointer">
              Deteksi Rawan Macet Jam Sibuk
            </Label>
            <p className="text-[10px] text-slate-500">
              Cek sinyal antrean padat (Pessimistic) per jam tiba · +kuota
            </p>
          </div>
          <Switch
            id="toggle-pessimistic"
            checked={pessimisticEnabled}
            onCheckedChange={onTogglePessimistic}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <div className="min-w-0">
            <Label htmlFor="toggle-live-watch" className="text-xs font-medium text-slate-800 cursor-pointer">
              Pantau Live (Refresh 3 mnt)
            </Label>
            <p className="text-[10px] text-slate-500">
              {liveWatchEnabled && liveWatchCountdownSec !== null
                ? `Aktif · refresh berikutnya ${liveWatchCountdownSec} dtk (auto-stop 30 mnt)`
                : 'Auto-cek lonjakan macet saat bersiap berangkat'}
            </p>
          </div>
          <Switch
            id="toggle-live-watch"
            checked={liveWatchEnabled}
            onCheckedChange={onToggleLiveWatch}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <div className="min-w-0">
            <Label htmlFor="toggle-gps-follow" className="text-xs font-medium text-slate-800 cursor-pointer">
              Ikuti Lokasi GPS Saya
            </Label>
            <p className="text-[10px] text-slate-500">
              Gunakan titik GPS terkini sebagai lokasi awal rute
            </p>
          </div>
          <Switch
            id="toggle-gps-follow"
            checked={gpsFollowEnabled}
            onCheckedChange={onToggleGpsFollow}
          />
        </div>
        {gpsFollowEnabled && (
          <p className="rounded-md bg-amber-50 px-2 py-1 text-[10px] text-amber-800">
            Utamakan keselamatan: gunakan navigasi suara Google Maps saat berkendara.
          </p>
        )}
      </div>

      {/* Collapsible Smart Detour Guard */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowDetourSettings((v) => !v)}
          className="flex min-h-10 w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-slate-800 cursor-pointer"
        >
          <span className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600" />
            Smart Detour Guard (Maks +{detourGuard.maxExtraDistancePct}% jarak · min hemat{' '}
            {detourGuard.minTimeSavedMinutes} mnt)
          </span>
          {showDetourSettings ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showDetourSettings && (
          <div className="space-y-3 border-t border-slate-100 px-3 py-3 text-xs">
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <Label className="text-xs">Maksimal Tambah Jarak vs Rute Terpendek</Label>
                <span className="font-semibold text-blue-700">+{detourGuard.maxExtraDistancePct}%</span>
              </div>
              <Slider
                min={0}
                max={50}
                step={5}
                value={[detourGuard.maxExtraDistancePct]}
                onValueChange={([v]) =>
                  onChangeDetourGuard({ ...detourGuard, maxExtraDistancePct: v ?? 15 })
                }
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between">
                <Label className="text-xs">Minimal Hemat Waktu Agar Mau Memutar</Label>
                <span className="font-semibold text-blue-700">{detourGuard.minTimeSavedMinutes} mnt</span>
              </div>
              <Slider
                min={0}
                max={15}
                step={1}
                value={[detourGuard.minTimeSavedMinutes]}
                onValueChange={([v]) =>
                  onChangeDetourGuard({ ...detourGuard, minTimeSavedMinutes: v ?? 3 })
                }
              />
            </div>
          </div>
        )}
      </div>

      {/* Optional Via Waypoints */}
      {viaWaypoints.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {viaWaypoints.map((wp, idx) => (
            <Badge key={`${wp.lat}-${wp.lng}-${idx}`} variant="outline" className="gap-1 py-1 pr-1">
              <Compass className="h-3 w-3 text-violet-600" />
              Via {idx + 1}
              <button
                type="button"
                aria-label={`Hapus titik lewat ${idx + 1}`}
                onClick={() => onRemoveViaWaypoint(idx)}
                className="ml-0.5 rounded-full p-0.5 hover:bg-slate-200 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          <button
            type="button"
            onClick={onClearViaWaypoints}
            className="text-[11px] font-medium text-slate-500 hover:text-red-600 hover:underline cursor-pointer"
          >
            Hapus semua
          </button>
        </div>
      )}

      {/* Main Action Buttons */}
      <div className="flex gap-2">
        <Button
          size="lg"
          onClick={onComputeRoutes}
          disabled={!canCompute || isComputing}
          className="flex-1 font-semibold"
        >
          <Bike className="h-4 w-4" />
          {isComputing ? 'Mengecek Rute & Cuaca...' : 'Cek Rute Motor'}
        </Button>
        <Button
          size="lg"
          variant="outline"
          onClick={() => onRequestMapPick('add_via')}
          disabled={!canCompute}
          title="Tambahkan titik lewat (via) di peta untuk memaksa jalur memutar"
        >
          <MapPin className="h-4 w-4" />
          Via
        </Button>
      </div>

      {/* Error Message */}
      {errorMsg && (
        <div
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Computed Routes List */}
      {routes.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{routes.length} opsi rute ditemukan</span>
            <span>Mode: Motor (Non-Tol)</span>
          </div>
          <p className="text-[11px] text-slate-500">
            Tips: Arahkan kursor (atau ketuk) garis rute di peta lalu tarik titik putih ke jalan lain untuk belokkan rute.
          </p>

          {routes.map((route) => {
            const isSelected = route.id === selectedRouteId;
            const meta = BADGE_META[route.badge];

            return (
              <Card
                key={route.id}
                onClick={() => onSelectRoute(route.id)}
                className={`cursor-pointer transition-all ${
                  isSelected
                    ? 'border-blue-600 ring-2 ring-blue-600/20'
                    : 'hover:border-slate-300'
                }`}
              >
                <CardContent className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                      <p className="text-xs font-medium text-slate-600">
                        {route.summary ? `Via ${route.summary}` : `Rute #${route.index + 1}`}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold leading-tight text-slate-900">
                        {formatDuration(route.durationSeconds)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDistance(route.distanceMeters)}
                        {route.extraDistancePctVsShortest > 0 && (
                          <span className="ml-1 text-slate-600">(+{route.extraDistancePctVsShortest}%)</span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Traffic & Flood Details */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {route.trafficDelaySeconds >= 120 ? (
                      <Badge variant="warning" className="text-[11px]">
                        +{Math.round(route.trafficDelaySeconds / 60)} mnt macet
                      </Badge>
                    ) : (
                      <Badge variant="success" className="text-[11px]">
                        Lalu lintas lancar
                      </Badge>
                    )}

                    {route.floodRisk === 'safe' ? (
                      <Badge variant="success" className="text-[11px]">
                        <ShieldCheck className="h-3 w-3" /> Bebas Rawan Banjir
                      </Badge>
                    ) : route.floodRisk === 'caution' ? (
                      <Badge variant="warning" className="text-[11px]">
                        <CloudRain className="h-3 w-3" /> Waspada Hujan ({route.maxRainProbPct}%)
                      </Badge>
                    ) : (
                      <Badge variant="destructive" className="text-[11px]">
                        <ShieldAlert className="h-3 w-3" /> Risiko Genangan / Banjir
                      </Badge>
                    )}
                  </div>

                  {/* Matched Flood Hotspots List */}
                  {route.matchedHotspots.length > 0 && (
                    <div className="rounded-lg border border-red-200/80 bg-red-50/70 px-2.5 py-2 text-[11px] text-red-900">
                      <p className="font-semibold">Melewati titik rawan banjir Anda:</p>
                      <ul className="mt-0.5 list-disc pl-4">
                        {route.matchedHotspots.map((m) => (
                          <li key={m.hotspot.id}>
                            {m.hotspot.name} (jarak ~{m.minDistanceMeters} m
                            {m.triggeredByRain ? ', aktif' : ', pantau cuaca'})
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {route.nearPetaBencanaCount > 0 && (
                    <p className="text-[11px] font-medium text-amber-800">
                      Terdeteksi {route.nearPetaBencanaCount} laporan banjir PetaBencana di sekitar rute ini.
                    </p>
                  )}

                  {/* Weather along the route */}
                  {route.weatherSamples.length > 0 && (
                    <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-50 p-2 text-[11px]">
                      {route.weatherSamples.map((ws, i) => (
                        <div key={`${ws.label}-${i}`} className="min-w-0">
                          <p className="truncate font-medium text-slate-500">{ws.label}</p>
                          <p className="font-semibold text-slate-900">
                            {ws.temperatureC !== null ? `${ws.temperatureC}°C` : '-'} · {ws.rainProbabilityPct}%
                          </p>
                          <p className="truncate text-[10px] text-slate-600">{ws.conditionText}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Traffic Breakdown, ETA & Bottlenecks for Selected Route */}
                  {isSelected && selectedTimeline && (
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2 font-medium text-slate-700">
                        <span>Berangkat {formatClockHHmm(selectedTimeline.departureEpochMs)}</span>
                        <span className="text-blue-700">
                          Estimasi Tiba {formatClockHHmm(selectedTimeline.arrivalEpochMs)}
                        </span>
                      </div>

                      {selectedTimeline.pessimisticDurationSec &&
                        selectedTimeline.pessimisticDurationSec > selectedTimeline.totalDurationSec + 180 && (
                          <p className="text-[10px] font-medium text-amber-800">
                            Rentang realistis jam sibuk: {formatDuration(selectedTimeline.totalDurationSec)} s/d{' '}
                            {formatDuration(selectedTimeline.pessimisticDurationSec)} bila antrean padat
                          </p>
                        )}

                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        {predictionProgress ? (
                          <span className="font-medium text-blue-700">
                            Memprediksi kemacetan per ruas ({predictionProgress.done}/
                            {predictionProgress.total})...
                          </span>
                        ) : selectedTimeline.trafficSource === 'predicted_chained' ? (
                          <span className="font-medium text-emerald-700">
                            ✓ Warna &amp; durasi tiap ruas sesuai prediksi jam tiba
                          </span>
                        ) : (
                          <>
                            <span className="text-slate-500">Warna garis: trafik live saat ini</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRunChainedPrediction();
                              }}
                              className="font-semibold text-blue-600 hover:underline cursor-pointer"
                            >
                              Prediksi sesuai jam tiba
                            </button>
                          </>
                        )}
                      </div>

                      {(() => {
                        const bd = selectedTimeline.breakdown;
                        const total =
                          bd.normalMeters + bd.slowMeters + bd.jamMeters + bd.unknownMeters || 1;
                        return (
                          <div className="space-y-1">
                            <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200">
                              {bd.normalMeters > 0 && (
                                <div
                                  className="bg-green-600"
                                  style={{ width: `${(bd.normalMeters / total) * 100}%` }}
                                />
                              )}
                              {bd.slowMeters > 0 && (
                                <div
                                  className="bg-amber-500"
                                  style={{ width: `${(bd.slowMeters / total) * 100}%` }}
                                />
                              )}
                              {bd.jamMeters > 0 && (
                                <div
                                  className="bg-red-600"
                                  style={{ width: `${(bd.jamMeters / total) * 100}%` }}
                                />
                              )}
                              {bd.unknownMeters > 0 && (
                                <div
                                  className="bg-blue-600"
                                  style={{ width: `${(bd.unknownMeters / total) * 100}%` }}
                                />
                              )}
                            </div>
                            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-slate-600">
                              <span className="flex items-center gap-1">
                                <span className="h-1.5 w-1.5 rounded-full bg-green-600" />
                                Lancar {formatDistance(bd.normalMeters)}
                              </span>
                              {bd.slowMeters > 0 && (
                                <span className="flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                  Padat {formatDistance(bd.slowMeters)}
                                </span>
                              )}
                              {bd.jamMeters > 0 && (
                                <span className="flex items-center gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
                                  Macet {formatDistance(bd.jamMeters)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      {selectedTimeline.bottlenecks.length > 0 ? (
                        <div className="space-y-1 pt-0.5">
                          <p className="font-semibold text-slate-700">
                            Perkiraan jam sampai di titik padat/macet (klik untuk lihat):
                          </p>
                          <div className="space-y-1">
                            {selectedTimeline.bottlenecks.map((bn) => (
                              <button
                                key={bn.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onJumpToBottleneck(bn);
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left transition-colors hover:border-blue-400 hover:bg-blue-50/40 cursor-pointer"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`h-2 w-2 shrink-0 rounded-full ${
                                        bn.speed === 'TRAFFIC_JAM' ? 'bg-red-600' : 'bg-amber-500'
                                      }`}
                                    />
                                    <span className="truncate font-medium text-slate-800">
                                      {bn.roadLabel}
                                    </span>
                                  </div>
                                  <p className="pl-3.5 text-[10px] text-slate-500">
                                    {bn.speed === 'TRAFFIC_JAM' ? 'Macet' : 'Padat'} sepanjang{' '}
                                    {formatDistance(bn.lengthMeters)}
                                    {bn.reason ? ` · ${bn.reason}` : ''}
                                  </p>
                                </div>
                                <span className="shrink-0 font-semibold text-slate-700">
                                  {formatClockHHmm(bn.etaStartMs)}–{formatClockHHmm(bn.etaEndMs)}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-emerald-700">
                          Tidak ada segmen macet signifikan sepanjang rute pada jam ini.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Open in Google Maps Navigation + Simulate */}
                  {isSelected && (
                    <div className="flex gap-2 pt-1">
                      <a
                        href={route.googleMapsNavUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-emerald-700 sm:text-sm"
                      >
                        <Navigation className="h-4 w-4 shrink-0" />
                        Mulai di Google Maps
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-85" />
                      </a>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          onStartSimulation();
                        }}
                        className="min-h-11 shrink-0 px-3 text-xs font-semibold"
                      >
                        Simulasi
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}

          <p className="flex items-start gap-1.5 rounded-lg bg-slate-100 px-2.5 py-2 text-[11px] text-slate-600">
            <RouteIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span>
              Rute sepeda motor (<code>TWO_WHEELER</code>) Google Maps berstatus beta. Selalu perhatikan
              rambu lalu lintas &amp; kondisi genangan di lapangan.
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
