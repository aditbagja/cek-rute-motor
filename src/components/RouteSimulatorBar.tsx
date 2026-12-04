import { Bike, Clock, Droplets, Pause, Play, Radio, RotateCcw, Sparkles, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatClockHHmm, type RouteTimeline, type SimulationSnapshot } from '@/lib/route-timeline';
import { formatDistance, formatDuration } from '@/lib/utils';

interface RouteSimulatorBarProps {
  timeline: RouteTimeline;
  snapshot: SimulationSnapshot;
  isPlaying: boolean;
  speedMultiplier: number;
  predictionProgress: { done: number; total: number } | null;
  liveWatchEnabled: boolean;
  liveWatchCountdownSec: number | null;
  onRunChainedPrediction: () => void;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onSeek: (elapsedSec: number) => void;
  onReset: () => void;
  onClose?: () => void;
}

const SPEED_BADGE: Record<
  SimulationSnapshot['speed'],
  { label: string; dotClass: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' }
> = {
  NORMAL: { label: 'Lancar', dotClass: 'bg-green-600', variant: 'success' },
  SLOW: { label: 'Padat', dotClass: 'bg-amber-500', variant: 'warning' },
  TRAFFIC_JAM: { label: 'Macet', dotClass: 'bg-red-600', variant: 'destructive' },
  UNKNOWN: { label: 'Normal', dotClass: 'bg-blue-600', variant: 'secondary' },
};

export function RouteSimulatorBar({
  timeline,
  snapshot,
  isPlaying,
  speedMultiplier,
  predictionProgress,
  liveWatchEnabled,
  liveWatchCountdownSec,
  onRunChainedPrediction,
  onTogglePlay,
  onCycleSpeed,
  onSeek,
  onReset,
  onClose,
}: RouteSimulatorBarProps) {
  const speedMeta = SPEED_BADGE[snapshot.speed];

  return (
    <div className="rounded-2xl border border-slate-200/95 bg-white/95 p-3 shadow-xl backdrop-blur-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Bike className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-bold text-slate-900">
                Pukul {formatClockHHmm(snapshot.currentEpochMs)}
              </span>
              <Badge variant={speedMeta.variant} className="gap-1 text-[10px]">
                <span className={`h-1.5 w-1.5 rounded-full ${speedMeta.dotClass}`} />
                {speedMeta.label}
                {snapshot.segmentLengthMeters > 0
                  ? ` · ${formatDistance(snapshot.segmentLengthMeters)}`
                  : ''}
                {typeof snapshot.avgSpeedKmh === 'number'
                  ? ` · ${Math.round(snapshot.avgSpeedKmh)} km/j`
                  : ''}
              </Badge>
              {predictionProgress ? (
                <Badge variant="outline" className="gap-1 text-[10px] text-blue-700">
                  <Sparkles className="h-3 w-3 animate-pulse" />
                  Prediksi ruas {predictionProgress.done}/{predictionProgress.total}...
                </Badge>
              ) : timeline.trafficSource === 'predicted_chained' ? (
                <Badge variant="success" className="gap-1 text-[10px]">
                  <Clock className="h-3 w-3" />
                  Prediksi Jam Tiba
                </Badge>
              ) : (
                <button
                  type="button"
                  onClick={onRunChainedPrediction}
                  className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700 hover:bg-blue-100 cursor-pointer"
                  title="Hitung prediksi kemacetan bertahap sesuai jam sampai di tiap ruas jalan"
                >
                  <Sparkles className="h-2.5 w-2.5" />
                  Prediksi per Jam Tiba
                </button>
              )}
              {liveWatchEnabled && (
                <Badge variant="outline" className="gap-1 border-emerald-300 bg-emerald-50 text-[10px] text-emerald-800">
                  <Radio className="h-2.5 w-2.5 animate-pulse text-emerald-600" />
                  Live {liveWatchCountdownSec !== null ? `${liveWatchCountdownSec}d` : ''}
                </Badge>
              )}
              {snapshot.nearbyHotspots.length > 0 && (
                <Badge variant="destructive" className="gap-1 text-[10px]">
                  <Droplets className="h-3 w-3" />
                  {snapshot.nearbyHotspots[0].name}
                </Badge>
              )}
            </div>
            <p className="truncate text-[11px] text-slate-600">
              {snapshot.congestionReason
                ? `${snapshot.congestionReason} — ${snapshot.instruction}`
                : snapshot.instruction}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="icon"
            variant={isPlaying ? 'secondary' : 'default'}
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Jeda simulasi' : 'Mulai simulasi perjalanan'}
            className="h-8 w-8 rounded-lg"
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={onCycleSpeed}
            title="Ubah kecepatan simulasi"
            className="h-8 px-2 text-[11px] font-semibold"
          >
            {speedMultiplier}x
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={onReset}
            aria-label="Ulangi dari awal"
            className="h-8 w-8 rounded-lg"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          {onClose && (
            <Button
              size="icon"
              variant="ghost"
              onClick={onClose}
              aria-label="Tutup simulasi"
              className="h-8 w-8 rounded-lg"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="mt-2 space-y-1">
        <input
          type="range"
          min={0}
          max={Math.max(1, Math.round(timeline.totalDurationSec))}
          value={Math.round(snapshot.elapsedSec)}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Geser waktu perjalanan"
          className="h-2 w-full cursor-pointer accent-blue-600"
        />
        <div className="flex items-center justify-between text-[10px] text-slate-500">
          <span>Berangkat {formatClockHHmm(timeline.departureEpochMs)}</span>
          <span>
            +{formatDuration(snapshot.elapsedSec)} · sisa {formatDuration(snapshot.remainingSec)}
          </span>
          <span>Tiba {formatClockHHmm(timeline.arrivalEpochMs)}</span>
        </div>
      </div>
    </div>
  );
}
