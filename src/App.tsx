import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  useApiLoadingStatus,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bike,
  ChevronUp,
  Droplets,
  ExternalLink,
  KeyRound,
  Layers,
  MapPinPlus,
  Navigation,
  SlidersHorizontal,
} from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { FloodHotspotDialog, FloodManagerList } from '@/components/FloodManager';
import { MapView, type MapClickMode } from '@/components/MapView';
import { RoutePanel } from '@/components/RoutePanel';
import { RouteSimulatorBar } from '@/components/RouteSimulatorBar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { computeChainedSegmentPredictions } from '@/lib/chained-predictor';
import { formatResolvedDepartureLabel, resolveDepartureDate } from '@/lib/departure';
import {
  evaluateRoutes,
  haversineMeters,
  projectPointOntoPath,
  type RawComputedRouteInput,
} from '@/lib/route-scoring';
import {
  buildRouteTimeline,
  sampleRouteAtTime,
  type TrafficBottleneck,
} from '@/lib/route-timeline';
import {
  loadDetourGuard,
  loadFloodHotspots,
  loadHomePlace,
  loadOfficePlace,
  loadPessimisticEnabled,
  loadPetaBencanaEnabled,
  saveDetourGuard,
  saveFloodHotspots,
  saveHomePlace,
  saveOfficePlace,
  savePessimisticEnabled,
  savePetaBencanaEnabled,
} from '@/lib/storage';
import { formatDistance, formatDuration } from '@/lib/utils';
import { pickRouteWeatherSamples } from '@/lib/weather-risk';
import type {
  CommuteDirection,
  DayProfile,
  DeparturePreset,
  DetourGuardConfig,
  FloodHotspot,
  LatLngPoint,
  PetaBencanaReport,
  RouteStepSummary,
  SavedPlace,
  SpeedSegment,
  WeatherSample,
} from '@/types/commute';

function toLatLngPoint(pt: google.maps.LatLng | google.maps.LatLngLiteral | google.maps.LatLngAltitude): LatLngPoint {
  const latVal = typeof pt.lat === 'function' ? pt.lat() : pt.lat;
  const lngVal = typeof pt.lng === 'function' ? pt.lng() : pt.lng;
  return { lat: Number(latVal), lng: Number(lngVal) };
}

const LIVE_WATCH_INTERVAL_SEC = 180;
const LIVE_WATCH_MAX_DURATION_MS = 30 * 60 * 1000;

function MissingApiKeyScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-lg shadow-lg">
        <CardContent className="space-y-4 p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">API Key Google Maps Belum Diisi</h1>
              <p className="text-xs text-slate-500">Cek Rute Motor</p>
            </div>
          </div>

          <p className="text-sm text-slate-700">
            Untuk menjalankan peta, rute motor, dan cuaca, salin file <code>.env.example</code> menjadi{' '}
            <code>.env</code> lalu isi <code>VITE_GOOGLE_MAPS_API_KEY</code> dan{' '}
            <code>GOOGLE_MAPS_API_KEY</code> (boleh menggunakan <strong>Maps Demo Key</strong> untuk
            prototyping).
          </p>

          <ol className="list-decimal space-y-1.5 pl-5 text-xs text-slate-600">
            <li>
              Buka{' '}
              <a
                href="https://mapsplatform.google.com/maps-demo-key?utm_campaign=gmp_git_agentskills_v1"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-600 underline"
              >
                halaman Maps Demo Key
              </a>{' '}
              dan login dengan akun Google pribadi.
            </li>
            <li>Setujui ketentuan Maps Demo Project lalu salin Demo Key Anda.</li>
            <li>
              Simpan di file <code>.env</code> pada root proyek, lalu jalankan ulang <code>npm run dev</code>.
            </li>
          </ol>

          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
            {`VITE_GOOGLE_MAPS_API_KEY=PASTE_KEY_ANDA_DI_SINI\nGOOGLE_MAPS_API_KEY=PASTE_KEY_ANDA_DI_SINI`}
          </pre>
        </CardContent>
      </Card>
    </div>
  );
}

function CommuteWorkspace() {
  const apiStatus = useApiLoadingStatus();
  const routesLib = useMapsLibrary('routes');

  const [home, setHome] = useState<SavedPlace | null>(() => loadHomePlace());
  const [office, setOffice] = useState<SavedPlace | null>(() => loadOfficePlace());
  const [customOrigin, setCustomOrigin] = useState<SavedPlace | null>(null);
  const [customDestination, setCustomDestination] = useState<SavedPlace | null>(null);
  const [direction, setDirection] = useState<CommuteDirection>('to_office');

  const [hotspots, setHotspots] = useState<FloodHotspot[]>(() => loadFloodHotspots());
  const [detourGuard, setDetourGuard] = useState<DetourGuardConfig>(() => loadDetourGuard());
  const [petaBencanaEnabled, setPetaBencanaEnabled] = useState<boolean>(() => loadPetaBencanaEnabled());
  const [petaBencanaReports, setPetaBencanaReports] = useState<PetaBencanaReport[]>([]);

  const [departurePreset, setDeparturePreset] = useState<DeparturePreset>('now');
  const [customDepartureTime, setCustomDepartureTime] = useState('07:20');
  const [dayProfile, setDayProfile] = useState<DayProfile>('weekday');
  const [pessimisticEnabled, setPessimisticEnabled] = useState<boolean>(() => loadPessimisticEnabled());
  const [liveWatchEnabled, setLiveWatchEnabled] = useState(false);
  const [liveWatchCountdownSec, setLiveWatchCountdownSec] = useState<number | null>(null);
  const [gpsFollowEnabled, setGpsFollowEnabled] = useState(false);
  const [liveGpsPosition, setLiveGpsPosition] = useState<LatLngPoint | null>(null);
  const [viaWaypoints, setViaWaypoints] = useState<LatLngPoint[]>([]);

  const [rawRoutes, setRawRoutes] = useState<RawComputedRouteInput[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [isComputing, setIsComputing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [clickMode, setClickMode] = useState<MapClickMode>('none');
  const [activeTab, setActiveTab] = useState<string>('routes');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [floodDialogOpen, setFloodDialogOpen] = useState(false);
  const [pendingFloodPoint, setPendingFloodPoint] = useState<LatLngPoint | null>(null);
  const [editingHotspot, setEditingHotspot] = useState<FloodHotspot | null>(null);

  const [simElapsedSec, setSimElapsedSec] = useState(0);
  const [isSimPlaying, setIsSimPlaying] = useState(false);
  const [simSpeedMultiplier, setSimSpeedMultiplier] = useState<number>(30);
  const [showMobileSim, setShowMobileSim] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{ point: LatLngPoint; seq: number } | null>(null);
  const [fitBoundsSeq, setFitBoundsSeq] = useState(0);
  const [predictionProgress, setPredictionProgress] = useState<{ done: number; total: number } | null>(null);
  const predictionRunIdRef = useRef(0);
  const predictedAttemptedKeysRef = useRef<Set<string>>(new Set());
  const lastComputedDurationRef = useRef<number | null>(null);
  const lastRoutedGpsRef = useRef<LatLngPoint | null>(null);
  const lastWeatherCacheRef = useRef<{ fetchedAtMs: number; samples: WeatherSample[] } | null>(null);

  const activeOrigin =
    direction === 'to_office' ? home : direction === 'to_home' ? office : customOrigin;
  const activeDestination =
    direction === 'to_office' ? office : direction === 'to_home' ? home : customDestination;

  const effectiveOriginPoint = gpsFollowEnabled && liveGpsPosition ? liveGpsPosition : activeOrigin?.location ?? null;

  const resolvedDepartureLabel = useMemo(() => {
    const dt = resolveDepartureDate(departurePreset, customDepartureTime, dayProfile);
    return formatResolvedDepartureLabel(dt);
  }, [departurePreset, customDepartureTime, dayProfile]);

  // Fetch optional PetaBencana Bandung reports when toggle is enabled
  useEffect(() => {
    if (!petaBencanaEnabled) return;
    let cancelled = false;
    fetch('/api/petabencana')
      .then((res) => res.json())
      .then((data: { reports?: PetaBencanaReport[]; unavailable?: boolean }) => {
        if (cancelled) return;
        setPetaBencanaReports(Array.isArray(data.reports) ? data.reports : []);
        if (data.unavailable) {
          toast.info('Layer PetaBencana sedang tidak tersedia; skor hujan & titik pribadi tetap aktif.');
        }
      })
      .catch(() => {
        if (!cancelled) {
          toast.info('Gagal memuat PetaBencana; fitur rute & titik banjir pribadi tetap berjalan.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [petaBencanaEnabled]);

  // Evaluate routes locally in memory whenever Detour Guard sliders or flood hotspots change (0 extra API calls)
  const evaluatedRoutes = useMemo(() => {
    if (!effectiveOriginPoint || !activeDestination || rawRoutes.length === 0) return [];
    return evaluateRoutes({
      rawRoutes,
      hotspots,
      petaBencanaReports: petaBencanaEnabled ? petaBencanaReports : [],
      detourGuard,
      origin: effectiveOriginPoint,
      destination: activeDestination.location,
      viaWaypoints,
    });
  }, [
    rawRoutes,
    hotspots,
    petaBencanaEnabled,
    petaBencanaReports,
    detourGuard,
    effectiveOriginPoint,
    activeDestination,
    viaWaypoints,
  ]);

  useEffect(() => {
    if (evaluatedRoutes.length === 0) {
      setSelectedRouteId(null);
      return;
    }
    const stillExists = evaluatedRoutes.some((r) => r.id === selectedRouteId);
    if (!stillExists) {
      const best = evaluatedRoutes.find((r) => r.badge === 'best') ?? evaluatedRoutes[0];
      setSelectedRouteId(best.id);
    }
  }, [evaluatedRoutes, selectedRouteId]);

  const selectedRoute = useMemo(
    () => evaluatedRoutes.find((r) => r.id === selectedRouteId) ?? evaluatedRoutes[0] ?? null,
    [evaluatedRoutes, selectedRouteId]
  );

  const selectedTimeline = useMemo(
    () => (selectedRoute ? buildRouteTimeline(selectedRoute) : null),
    [selectedRoute]
  );

  // Reset simulator when selected route changes
  useEffect(() => {
    setSimElapsedSec(0);
    setIsSimPlaying(false);
  }, [selectedRoute?.id]);

  // Playback timer for real-time route simulation
  useEffect(() => {
    if (!isSimPlaying || !selectedTimeline) return;
    const total = selectedTimeline.totalDurationSec;
    const interval = window.setInterval(() => {
      setSimElapsedSec((prev) => {
        const next = prev + 0.1 * simSpeedMultiplier;
        if (next >= total) {
          setIsSimPlaying(false);
          return total;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [isSimPlaying, simSpeedMultiplier, selectedTimeline]);

  const simSnapshot = useMemo(() => {
    if (!selectedTimeline) return null;
    return sampleRouteAtTime(selectedTimeline, simElapsedSec, hotspots);
  }, [selectedTimeline, simElapsedSec, hotspots]);

  const handleCycleSimSpeed = () => {
    const order = [1, 15, 30, 60];
    const idx = order.indexOf(simSpeedMultiplier);
    setSimSpeedMultiplier(order[(idx + 1) % order.length]);
  };

  const handleJumpToBottleneck = (bn: TrafficBottleneck) => {
    setIsSimPlaying(false);
    setSimElapsedSec(bn.startOffsetSec);
    setFocusRequest((prev) => ({ point: bn.focusPoint, seq: (prev?.seq ?? 0) + 1 }));
    if (window.innerWidth < 1024) {
      setMobileDrawerOpen(false);
      setShowMobileSim(true);
    }
  };

  const runChainedPredictionForRoute = useCallback(
    async (
      target: {
        id: string;
        path: LatLngPoint[];
        distanceMeters: number;
        departureEpochMs: number;
      },
      usePessimistic: boolean
    ) => {
      if (!routesLib || target.path.length < 4) return;

      const runId = ++predictionRunIdRef.current;
      const isCancelled = () => predictionRunIdRef.current !== runId;
      setPredictionProgress({ done: 0, total: 1 });

      try {
        const result = await computeChainedSegmentPredictions({
          routesLib,
          path: target.path,
          totalDistanceMeters: target.distanceMeters,
          departureEpochMs: target.departureEpochMs,
          includePessimistic: usePessimistic,
          isCancelled,
          onProgress: (done, total) => {
            if (!isCancelled()) {
              setPredictionProgress({ done, total });
            }
          },
        });

        if (!result || isCancelled()) return;

        setRawRoutes((prev) =>
          prev.map((r) =>
            r.id === target.id
              ? {
                  ...r,
                  speedSegments: result.speedSegments,
                  durationSeconds: result.totalDurationSeconds,
                  staticDurationSeconds: result.totalStaticDurationSeconds,
                  pessimisticDurationSeconds: result.totalPessimisticDurationSeconds,
                  trafficSource: 'predicted_chained',
                }
              : r
          )
        );
      } catch {
        if (!isCancelled()) {
          toast.info('Prediksi bertahap per ruas dilewati; menggunakan estimasi rute utama.');
        }
      } finally {
        if (!isCancelled()) {
          setPredictionProgress(null);
        }
      }
    },
    [routesLib]
  );

  // Auto-refine selected route with chained time-dependent predictions (for future departure OR >15m / >4km 'Sekarang')
  useEffect(() => {
    if (!selectedRoute || !routesLib) return;
    const isLongOrFuture =
      selectedRoute.durationSeconds > 15 * 60 ||
      selectedRoute.distanceMeters > 4000 ||
      selectedRoute.departureEpochMs - Date.now() > 15 * 60 * 1000;
    if (!isLongOrFuture) return;

    const attemptKey = `${selectedRoute.id}:${pessimisticEnabled ? 'pess' : 'bal'}`;
    if (predictedAttemptedKeysRef.current.has(attemptKey)) return;

    predictedAttemptedKeysRef.current.add(attemptKey);
    void runChainedPredictionForRoute(
      {
        id: selectedRoute.id,
        path: selectedRoute.path,
        distanceMeters: selectedRoute.distanceMeters,
        departureEpochMs: selectedRoute.departureEpochMs,
      },
      pessimisticEnabled
    );
  }, [selectedRoute, routesLib, pessimisticEnabled, runChainedPredictionForRoute]);

  const handleStartSimulation = () => {
    if (!selectedTimeline) return;
    if (simElapsedSec >= selectedTimeline.totalDurationSec - 1) {
      setSimElapsedSec(0);
    }
    setIsSimPlaying(true);
    if (window.innerWidth < 1024) {
      setMobileDrawerOpen(false);
      setShowMobileSim(true);
    }
  };

  const handleSetHome = (place: SavedPlace) => {
    setHome(place);
    saveHomePlace(place);
    toast.success(`Rumah diatur: ${place.label}`);
  };

  const handleSetOffice = (place: SavedPlace) => {
    setOffice(place);
    saveOfficePlace(place);
    toast.success(`Kantor diatur: ${place.label}`);
  };

  const handleChangeDetourGuard = (cfg: DetourGuardConfig) => {
    setDetourGuard(cfg);
    saveDetourGuard(cfg);
  };

  const handleTogglePetaBencana = (next: boolean) => {
    setPetaBencanaEnabled(next);
    savePetaBencanaEnabled(next);
  };

  const handleTogglePessimistic = (next: boolean) => {
    setPessimisticEnabled(next);
    savePessimisticEnabled(next);
  };

  const handleSaveHotspot = (hotspot: FloodHotspot) => {
    setHotspots((prev) => {
      const exists = prev.some((h) => h.id === hotspot.id);
      const next = exists ? prev.map((h) => (h.id === hotspot.id ? hotspot : h)) : [hotspot, ...prev];
      saveFloodHotspots(next);
      return next;
    });
    toast.success(`Titik banjir "${hotspot.name}" disimpan.`);
  };

  const handleDeleteHotspot = (id: string) => {
    setHotspots((prev) => {
      const next = prev.filter((h) => h.id !== id);
      saveFloodHotspots(next);
      return next;
    });
    toast.success('Titik rawan banjir dihapus.');
  };

  const handleMapPick = (point: LatLngPoint) => {
    if (clickMode === 'add_flood') {
      setEditingHotspot(null);
      setPendingFloodPoint(point);
      setFloodDialogOpen(true);
      setClickMode('none');
      return;
    }

    if (clickMode === 'set_home') {
      handleSetHome({
        label: `Rumah (${point.lat.toFixed(4)}, ${point.lng.toFixed(4)})`,
        address: `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`,
        location: point,
      });
      setClickMode('none');
      return;
    }

    if (clickMode === 'set_office') {
      handleSetOffice({
        label: `Kantor (${point.lat.toFixed(4)}, ${point.lng.toFixed(4)})`,
        address: `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`,
        location: point,
      });
      setClickMode('none');
      return;
    }

    if (clickMode === 'add_via') {
      setViaWaypoints((prev) => [...prev.slice(0, 4), point]);
      setClickMode('none');
      toast.success('Titik lewat (Via) ditambahkan. Tekan "Cek Rute Motor" untuk menghitung ulang.');
    }
  };

  const computeRoutesWithWaypoints = useCallback(
    async (
      waypointsToUse: LatLngPoint[],
      opts: { fitBounds?: boolean; openDrawerOnMobile?: boolean; isLiveRefresh?: boolean } = {}
    ) => {
      const { fitBounds = true, openDrawerOnMobile = true, isLiveRefresh = false } = opts;
      if (!effectiveOriginPoint || !activeDestination) {
        setErrorMsg('Atur lokasi asal dan tujuan terlebih dahulu.');
        return;
      }
      if (!routesLib) {
        setErrorMsg('Library Routes Google Maps sedang dimuat, coba sebentar lagi.');
        return;
      }

      setIsComputing(true);
      setErrorMsg(null);

      try {
        const departureDate = resolveDepartureDate(departurePreset, customDepartureTime, dayProfile);

        const request: google.maps.routes.ComputeRoutesRequest = {
          origin: effectiveOriginPoint,
          destination: activeDestination.location,
          travelMode: routesLib.TravelMode.TWO_WHEELER,
          routingPreference: routesLib.RoutingPreference.TRAFFIC_AWARE_OPTIMAL,
          computeAlternativeRoutes: waypointsToUse.length === 0,
          intermediates:
            waypointsToUse.length > 0
              ? waypointsToUse.map((wp) => ({ location: wp, via: true }))
              : undefined,
          departureTime: departureDate,
          routeModifiers: {
            avoidTolls: true,
            avoidHighways: true,
          },
          extraComputations: [routesLib.ComputeRoutesExtraComputation.TRAFFIC_ON_POLYLINE],
          fields: [
            'description',
            'distanceMeters',
            'durationMillis',
            'staticDurationMillis',
            'path',
            'speedPaths',
            'legs',
            'warnings',
          ],
          internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
        };

        const departureEpochMs = (departureDate ?? new Date()).getTime();

        const { routes } = await routesLib.Route.computeRoutes(request);
        if (!routes || routes.length === 0) {
          setRawRoutes([]);
          setErrorMsg('Tidak ditemukan rute motor untuk pasangan lokasi tersebut.');
          return;
        }

        // Reuse weather cache during live watch refreshes (<10 min) to conserve Weather API quota
        const primaryPath = (routes[0].path ?? []).map(toLatLngPoint);
        const samplePoints = pickRouteWeatherSamples(primaryPath);

        let weatherSamples: WeatherSample[] = [];
        const cachedWeather = lastWeatherCacheRef.current;
        if (isLiveRefresh && cachedWeather && Date.now() - cachedWeather.fetchedAtMs < 10 * 60 * 1000) {
          weatherSamples = cachedWeather.samples;
        } else if (samplePoints.length > 0) {
          try {
            const wRes = await fetch('/api/weather', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                points: samplePoints,
                departureTimeIso: departureDate?.toISOString(),
              }),
            });
            if (wRes.ok) {
              const wJson = (await wRes.json()) as { samples?: WeatherSample[] };
              weatherSamples = Array.isArray(wJson.samples) ? wJson.samples : [];
              lastWeatherCacheRef.current = { fetchedAtMs: Date.now(), samples: weatherSamples };
            } else {
              const errJson = (await wRes.json().catch(() => ({}))) as {
                error?: string;
                message?: string;
              };
              if (errJson.error === 'QUOTA_EXCEEDED') {
                toast.warning(errJson.message || 'Kuota harian Weather API tercapai.');
              } else if (errJson.error === 'MISSING_API_KEY') {
                toast.info('Info cuaca belum aktif: isi GOOGLE_MAPS_API_KEY di .env.');
              }
            }
          } catch {
            // Non-fatal: routing still works even if weather proxy is unreachable
          }
        }

        const mapped: RawComputedRouteInput[] = routes.map((route, idx) => {
          const path = (route.path ?? []).map(toLatLngPoint);
          const speedSegments: SpeedSegment[] = (route.speedPaths ?? []).map((sp) => ({
            path: (sp.path ?? []).map(toLatLngPoint),
            speed: (sp.speed as SpeedSegment['speed']) ?? 'UNKNOWN',
          }));

          const steps: RouteStepSummary[] = (route.legs ?? []).flatMap((leg) =>
            (leg.steps ?? []).map((st) => ({
              instruction: st.instructions || 'Lanjutkan perjalanan',
              distanceMeters: st.distanceMeters ?? 0,
              staticDurationSeconds: Math.round((st.staticDurationMillis ?? 0) / 1000),
              startLocation: st.startLocation ? toLatLngPoint(st.startLocation) : null,
              endLocation: st.endLocation ? toLatLngPoint(st.endLocation) : null,
            }))
          );

          return {
            id: `route-${idx}-${Date.now()}`,
            index: idx,
            summary: route.description || '',
            warnings: route.warnings ?? [],
            departureEpochMs,
            distanceMeters: route.distanceMeters ?? 0,
            durationSeconds: Math.round((route.durationMillis ?? 0) / 1000),
            staticDurationSeconds: Math.round(
              (route.staticDurationMillis ?? route.durationMillis ?? 0) / 1000
            ),
            path,
            speedSegments,
            trafficSource: 'live_polyline',
            steps,
            weatherSamples,
          };
        });

        const newPrimaryDur = mapped[0]?.durationSeconds ?? null;
        if (
          isLiveRefresh &&
          newPrimaryDur !== null &&
          lastComputedDurationRef.current !== null &&
          newPrimaryDur - lastComputedDurationRef.current >= 300
        ) {
          const extraMins = Math.round((newPrimaryDur - lastComputedDurationRef.current) / 60);
          toast.warning(`Pantau Live: estimasi waktu naik +${extraMins} mnt karena kepadatan baru.`);
        }
        if (newPrimaryDur !== null) {
          lastComputedDurationRef.current = newPrimaryDur;
        }
        if (gpsFollowEnabled && liveGpsPosition) {
          lastRoutedGpsRef.current = liveGpsPosition;
        }

        predictionRunIdRef.current += 1;
        predictedAttemptedKeysRef.current.clear();
        setPredictionProgress(null);
        setRawRoutes(mapped);
        setSelectedRouteId(null);
        if (fitBounds) {
          setFitBoundsSeq((s) => s + 1);
        }
        if (openDrawerOnMobile && window.innerWidth < 1024) {
          setMobileDrawerOpen(true);
        }
      } catch (err: any) {
        const msg = String(err?.message || err || '');
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
          setErrorMsg(
            'Kuota harian Maps Demo Key tercapai. Coba lagi besok atau beralih ke API Key Google Cloud standar.'
          );
        } else {
          setErrorMsg(`Gagal menghitung rute motor: ${msg || 'Periksa API Key atau koneksi internet.'}`);
        }
      } finally {
        setIsComputing(false);
      }
    },
    [
      effectiveOriginPoint,
      activeDestination,
      routesLib,
      departurePreset,
      customDepartureTime,
      dayProfile,
      gpsFollowEnabled,
      liveGpsPosition,
    ]
  );

  const latestLiveRefreshRef = useRef<() => void>(() => {});
  latestLiveRefreshRef.current = () => {
    void computeRoutesWithWaypoints(viaWaypoints, {
      fitBounds: false,
      openDrawerOnMobile: false,
      isLiveRefresh: true,
    });
  };

  // Pantau Live auto-refresh timer (every 3 minutes, auto-stops after 30 minutes)
  useEffect(() => {
    if (!liveWatchEnabled) {
      setLiveWatchCountdownSec(null);
      return;
    }
    if (!effectiveOriginPoint || !activeDestination) {
      toast.info('Atur lokasi asal dan tujuan dulu sebelum mengaktifkan Pantau Live.');
      setLiveWatchEnabled(false);
      return;
    }

    const expiresAtMs = Date.now() + LIVE_WATCH_MAX_DURATION_MS;
    let remaining = LIVE_WATCH_INTERVAL_SEC;
    setLiveWatchCountdownSec(remaining);

    if (rawRoutes.length === 0) {
      latestLiveRefreshRef.current();
    }

    const timer = window.setInterval(() => {
      if (Date.now() >= expiresAtMs) {
        setLiveWatchEnabled(false);
        setLiveWatchCountdownSec(null);
        toast.info('Pantau Live dihentikan otomatis setelah 30 menit untuk menghemat kuota.');
        return;
      }
      remaining -= 1;
      if (remaining <= 0) {
        remaining = LIVE_WATCH_INTERVAL_SEC;
        latestLiveRefreshRef.current();
      }
      setLiveWatchCountdownSec(remaining);
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [liveWatchEnabled, effectiveOriginPoint, activeDestination, rawRoutes.length]);

  // Ikuti Lokasi GPS Saya (watchPosition with clean teardown)
  useEffect(() => {
    if (!gpsFollowEnabled) {
      setLiveGpsPosition(null);
      lastRoutedGpsRef.current = null;
      return;
    }
    if (!navigator.geolocation) {
      toast.error('Browser atau perangkat ini tidak mendukung GPS Geolocation.');
      setGpsFollowEnabled(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nextPt = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setLiveGpsPosition(nextPt);

        if (
          liveWatchEnabled &&
          lastRoutedGpsRef.current &&
          haversineMeters(lastRoutedGpsRef.current, nextPt) >= 300
        ) {
          lastRoutedGpsRef.current = nextPt;
          latestLiveRefreshRef.current();
        }
      },
      () => {
        toast.error('Izin lokasi GPS ditolak atau sinyal tidak tersedia.');
        setGpsFollowEnabled(false);
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 10_000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [gpsFollowEnabled, liveWatchEnabled]);

  const handleComputeRoutes = useCallback(() => {
    void computeRoutesWithWaypoints(viaWaypoints, { fitBounds: true, openDrawerOnMobile: true });
  }, [computeRoutesWithWaypoints, viaWaypoints]);

  const sortWaypointsAlongSelectedRoute = useCallback(
    (points: LatLngPoint[]): LatLngPoint[] => {
      if (!selectedRoute || selectedRoute.path.length < 2 || points.length <= 1) {
        return points.slice(0, 8);
      }
      return [...points]
        .slice(0, 8)
        .sort(
          (a, b) =>
            projectPointOntoPath(a, selectedRoute.path).progressMeters -
            projectPointOntoPath(b, selectedRoute.path).progressMeters
        );
    },
    [selectedRoute]
  );

  const handleDragAddVia = useCallback(
    (point: LatLngPoint) => {
      if (viaWaypoints.length >= 8) {
        toast.warning('Maksimal 8 titik belokan (Via). Hapus salah satu jika ingin menambah lagi.');
        return;
      }
      const next = sortWaypointsAlongSelectedRoute([...viaWaypoints, point]);
      setViaWaypoints(next);
      void computeRoutesWithWaypoints(next, { fitBounds: false, openDrawerOnMobile: false });
    },
    [viaWaypoints, sortWaypointsAlongSelectedRoute, computeRoutesWithWaypoints]
  );

  const handleDragMoveVia = useCallback(
    (idx: number, point: LatLngPoint) => {
      const updated = viaWaypoints.map((wp, i) => (i === idx ? point : wp));
      const next = sortWaypointsAlongSelectedRoute(updated);
      setViaWaypoints(next);
      void computeRoutesWithWaypoints(next, { fitBounds: false, openDrawerOnMobile: false });
    },
    [viaWaypoints, sortWaypointsAlongSelectedRoute, computeRoutesWithWaypoints]
  );

  const handleRemoveViaWaypoint = useCallback(
    (idx: number) => {
      const next = viaWaypoints.filter((_, i) => i !== idx);
      setViaWaypoints(next);
      if (rawRoutes.length > 0) {
        void computeRoutesWithWaypoints(next, { fitBounds: false, openDrawerOnMobile: false });
      }
    },
    [viaWaypoints, rawRoutes.length, computeRoutesWithWaypoints]
  );

  const handleClearViaWaypoints = useCallback(() => {
    setViaWaypoints([]);
    if (rawRoutes.length > 0) {
      void computeRoutesWithWaypoints([], { fitBounds: false, openDrawerOnMobile: false });
    }
  }, [rawRoutes.length, computeRoutesWithWaypoints]);

  if (apiStatus === APILoadingStatus.AUTH_FAILURE || apiStatus === APILoadingStatus.FAILED) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
        <Card className="max-w-md border-red-200">
          <CardContent className="space-y-3 p-6 text-sm text-slate-700">
            <h1 className="text-base font-bold text-red-700">Gagal Memuat Google Maps JavaScript API</h1>
            <p>
              Pastikan <code>VITE_GOOGLE_MAPS_API_KEY</code> di file <code>.env</code> valid dan kuota
              harian Maps Demo Key belum habis.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const sidebarContent = (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-slate-200 px-4 pt-3 pb-2.5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Bike className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-bold leading-tight text-slate-900">Cek Rute Motor</h1>
              <p className="text-[11px] text-slate-500">Anti-Macet · Cuaca · Rawan Banjir</p>
            </div>
          </div>
          <Badge variant="outline" className="text-[10px]">
            TWO_WHEELER
          </Badge>
        </div>

        <TabsList>
          <TabsTrigger value="routes">Rute Commute</TabsTrigger>
          <TabsTrigger value="flood">
            Titik Banjir ({hotspots.length})
          </TabsTrigger>
        </TabsList>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 pb-8 [touch-action:pan-y] [-webkit-overflow-scrolling:touch]">
        <TabsContent value="routes" className="mt-0">
          <RoutePanel
            home={home}
            office={office}
            customOrigin={customOrigin}
            customDestination={customDestination}
            direction={direction}
            onChangeDirection={setDirection}
            onSetHome={handleSetHome}
            onSetOffice={handleSetOffice}
            onSetCustomOrigin={setCustomOrigin}
            onSetCustomDestination={setCustomDestination}
            onRequestMapPick={(mode) => {
              setClickMode(mode);
              setMobileDrawerOpen(false);
            }}
            departurePreset={departurePreset}
            customDepartureTime={customDepartureTime}
            dayProfile={dayProfile}
            resolvedDepartureLabel={resolvedDepartureLabel}
            onChangeDeparturePreset={setDeparturePreset}
            onChangeCustomDepartureTime={setCustomDepartureTime}
            onChangeDayProfile={setDayProfile}
            pessimisticEnabled={pessimisticEnabled}
            onTogglePessimistic={handleTogglePessimistic}
            liveWatchEnabled={liveWatchEnabled}
            liveWatchCountdownSec={liveWatchCountdownSec}
            onToggleLiveWatch={setLiveWatchEnabled}
            gpsFollowEnabled={gpsFollowEnabled}
            onToggleGpsFollow={setGpsFollowEnabled}
            detourGuard={detourGuard}
            onChangeDetourGuard={handleChangeDetourGuard}
            viaWaypoints={viaWaypoints}
            onRemoveViaWaypoint={handleRemoveViaWaypoint}
            onClearViaWaypoints={handleClearViaWaypoints}
            onComputeRoutes={handleComputeRoutes}
            isComputing={isComputing}
            errorMsg={errorMsg}
            routes={evaluatedRoutes}
            selectedRouteId={selectedRouteId}
            onSelectRoute={setSelectedRouteId}
            selectedTimeline={selectedTimeline}
            predictionProgress={predictionProgress}
            onRunChainedPrediction={() => {
              if (selectedRoute) {
                void runChainedPredictionForRoute(
                  {
                    id: selectedRoute.id,
                    path: selectedRoute.path,
                    distanceMeters: selectedRoute.distanceMeters,
                    departureEpochMs: selectedRoute.departureEpochMs,
                  },
                  pessimisticEnabled
                );
              }
            }}
            onJumpToBottleneck={handleJumpToBottleneck}
            onStartSimulation={handleStartSimulation}
          />
        </TabsContent>

        <TabsContent value="flood" className="mt-0">
          <FloodManagerList
            hotspots={hotspots}
            onStartPinOnMap={() => {
              setClickMode('add_flood');
              setMobileDrawerOpen(false);
            }}
            onEditHotspot={(h) => {
              setEditingHotspot(h);
              setPendingFloodPoint(null);
              setFloodDialogOpen(true);
            }}
            onDeleteHotspot={handleDeleteHotspot}
            onImportData={(payload) => {
              if (payload.home) handleSetHome(payload.home);
              if (payload.office) handleSetOffice(payload.office);
              setHotspots(payload.hotspots);
              saveFloodHotspots(payload.hotspots);
              if (payload.detourGuard) handleChangeDetourGuard(payload.detourGuard);
            }}
          />
        </TabsContent>
      </div>
    </Tabs>
  );

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden h-full w-[410px] shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        {sidebarContent}
      </aside>

      {/* Main Map Area */}
      <main className="relative h-full flex-1">
        <MapView
          home={home}
          office={office}
          origin={effectiveOriginPoint}
          destination={activeDestination?.location ?? null}
          viaWaypoints={viaWaypoints}
          routes={evaluatedRoutes}
          selectedRouteId={selectedRouteId}
          onSelectRoute={setSelectedRouteId}
          hotspots={hotspots}
          petaBencanaEnabled={petaBencanaEnabled}
          onTogglePetaBencana={handleTogglePetaBencana}
          petaBencanaReports={petaBencanaReports}
          clickMode={clickMode}
          onChangeClickMode={setClickMode}
          onMapPick={handleMapPick}
          onRemoveViaWaypoint={handleRemoveViaWaypoint}
          onDragAddVia={handleDragAddVia}
          onDragMoveVia={handleDragMoveVia}
          onSelectHotspot={(h) => {
            setEditingHotspot(h);
            setPendingFloodPoint(null);
            setFloodDialogOpen(true);
          }}
          simulatedPosition={simSnapshot?.position ?? null}
          liveGpsPosition={liveGpsPosition}
          focusRequest={focusRequest}
          fitBoundsSeq={fitBoundsSeq}
        />

        {/* Desktop Floating Route Simulator */}
        {selectedTimeline && simSnapshot && (
          <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 hidden w-[min(560px,calc(100%-220px))] -translate-x-1/2 lg:block">
            <RouteSimulatorBar
              timeline={selectedTimeline}
              snapshot={simSnapshot}
              isPlaying={isSimPlaying}
              speedMultiplier={simSpeedMultiplier}
              predictionProgress={predictionProgress}
              liveWatchEnabled={liveWatchEnabled}
              liveWatchCountdownSec={liveWatchCountdownSec}
              onRunChainedPrediction={() => {
                if (selectedRoute) {
                  void runChainedPredictionForRoute(
                    {
                      id: selectedRoute.id,
                      path: selectedRoute.path,
                      distanceMeters: selectedRoute.distanceMeters,
                      departureEpochMs: selectedRoute.departureEpochMs,
                    },
                    pessimisticEnabled
                  );
                }
              }}
              onTogglePlay={() => setIsSimPlaying((p) => !p)}
              onCycleSpeed={handleCycleSimSpeed}
              onSeek={(sec) => {
                setIsSimPlaying(false);
                setSimElapsedSec(sec);
              }}
              onReset={() => {
                setIsSimPlaying(false);
                setSimElapsedSec(0);
              }}
            />
          </div>
        )}

        {/* Mobile Floating Top Bar */}
        <div className="pointer-events-auto absolute inset-x-3 top-3 z-20 flex items-center justify-between gap-2 lg:hidden">
          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur-xs">
            <button
              type="button"
              onClick={() => setDirection('to_office')}
              className={`min-h-8 rounded-lg px-2.5 text-xs font-medium cursor-pointer ${
                direction === 'to_office' ? 'bg-blue-600 text-white' : 'text-slate-700'
              }`}
            >
              → Kantor
            </button>
            <button
              type="button"
              onClick={() => setDirection('to_home')}
              className={`min-h-8 rounded-lg px-2.5 text-xs font-medium cursor-pointer ${
                direction === 'to_home' ? 'bg-blue-600 text-white' : 'text-slate-700'
              }`}
            >
              → Rumah
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              size="icon"
              variant={clickMode === 'add_flood' ? 'destructive' : 'outline'}
              onClick={() => setClickMode(clickMode === 'add_flood' ? 'none' : 'add_flood')}
              aria-label="Tandai titik rawan banjir di peta"
              className="h-10 w-10 rounded-xl shadow-md"
            >
              <MapPinPlus className="h-4 w-4" />
            </Button>
            <Button
              size="icon"
              variant={petaBencanaEnabled ? 'default' : 'outline'}
              onClick={() => handleTogglePetaBencana(!petaBencanaEnabled)}
              aria-label="Toggle layer PetaBencana"
              className="h-10 w-10 rounded-xl shadow-md"
            >
              <Layers className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Mobile Bottom Summary Bar + Simulator + Drawer Trigger */}
        <div className="pointer-events-auto absolute inset-x-3 bottom-3 z-20 space-y-2 lg:hidden">
          {showMobileSim && selectedTimeline && simSnapshot && (
            <RouteSimulatorBar
              timeline={selectedTimeline}
              snapshot={simSnapshot}
              isPlaying={isSimPlaying}
              speedMultiplier={simSpeedMultiplier}
              predictionProgress={predictionProgress}
              liveWatchEnabled={liveWatchEnabled}
              liveWatchCountdownSec={liveWatchCountdownSec}
              onRunChainedPrediction={() => {
                if (selectedRoute) {
                  void runChainedPredictionForRoute(
                    {
                      id: selectedRoute.id,
                      path: selectedRoute.path,
                      distanceMeters: selectedRoute.distanceMeters,
                      departureEpochMs: selectedRoute.departureEpochMs,
                    },
                    pessimisticEnabled
                  );
                }
              }}
              onTogglePlay={() => setIsSimPlaying((p) => !p)}
              onCycleSpeed={handleCycleSimSpeed}
              onSeek={(sec) => {
                setIsSimPlaying(false);
                setSimElapsedSec(sec);
              }}
              onReset={() => {
                setIsSimPlaying(false);
                setSimElapsedSec(0);
              }}
              onClose={() => {
                setIsSimPlaying(false);
                setShowMobileSim(false);
              }}
            />
          )}

          <div className="rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-xl backdrop-blur-xs">
            {selectedRoute ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(true)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-base font-bold text-slate-900">
                        {formatDuration(selectedRoute.durationSeconds)}
                      </span>
                      <span className="text-xs text-slate-500">
                        ({formatDistance(selectedRoute.distanceMeters)})
                      </span>
                      {selectedRoute.floodRisk === 'high' && (
                        <Badge variant="destructive" className="text-[10px]">
                          <Droplets className="h-3 w-3" /> Rawan Banjir
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-600">
                      {selectedRoute.summary || 'Ketuk untuk lihat opsi rute & cuaca'}
                    </p>
                  </button>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setMobileDrawerOpen(true)}
                    className="shrink-0"
                  >
                    <ChevronUp className="h-4 w-4" />
                    Detail
                  </Button>
                </div>

                <div className="flex gap-2">
                  <a
                    href={selectedRoute.googleMapsNavUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Mulai di Google Maps
                    <ExternalLink className="h-3 w-3 opacity-85" />
                  </a>
                  <Button
                    size="sm"
                    variant={showMobileSim ? 'default' : 'outline'}
                    onClick={() => setShowMobileSim((v) => !v)}
                  >
                    Simulasi
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={handleComputeRoutes}
                    disabled={isComputing}
                  >
                    {isComputing ? '...' : 'Refresh'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  size="default"
                  onClick={
                    activeOrigin && activeDestination
                      ? handleComputeRoutes
                      : () => setMobileDrawerOpen(true)
                  }
                  disabled={isComputing}
                  className="flex-1"
                >
                  <Bike className="h-4 w-4" />
                  {activeOrigin && activeDestination
                    ? isComputing
                      ? 'Mengecek...'
                      : 'Cek Rute Motor'
                    : 'Atur Rumah & Kantor'}
                </Button>
                <Button
                  size="default"
                  variant="outline"
                  onClick={() => setMobileDrawerOpen(true)}
                  aria-label="Buka panel pengaturan"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Bottom Sheet Drawer */}
        <Drawer open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
          <DrawerContent className="lg:hidden">
            <DrawerTitle className="sr-only">Panel Rute Motor &amp; Titik Banjir</DrawerTitle>
            <DrawerDescription className="sr-only">
              Atur lokasi pulang pergi, filter rute, cuaca, dan titik rawan banjir.
            </DrawerDescription>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{sidebarContent}</div>
          </DrawerContent>
        </Drawer>
      </main>

      {/* Add/Edit Manual Flood Hotspot Dialog */}
      <FloodHotspotDialog
        open={floodDialogOpen}
        onOpenChange={setFloodDialogOpen}
        initialLocation={pendingFloodPoint}
        editingHotspot={editingHotspot}
        onSave={handleSaveHotspot}
        onDelete={handleDeleteHotspot}
      />
    </div>
  );
}

export default function App() {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();

  if (!apiKey) {
    return (
      <>
        <MissingApiKeyScreen />
        <Toaster richColors position="top-center" />
      </>
    );
  }

  return (
    <APIProvider apiKey={apiKey} language="id" region="ID" libraries={['places', 'routes']}>
      <CommuteWorkspace />
      <Toaster richColors position="top-center" />
    </APIProvider>
  );
}
