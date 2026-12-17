import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Copy,
  Crosshair,
  Eye,
  MapPin,
  Navigation,
  Radio,
  Route,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { auth, googleProvider } from './lib/firebase';
import {
  addEmergencyContact,
  createMonitoredTrip,
  createSosAlertRecord,
  createStayBooking,
  ensureUserProfile,
  fetchRecentTrips,
  fetchSosAlerts,
  removeEmergencyContact,
  resolveSosAlertRecord,
  subscribeEmergencyContacts,
  subscribeStayBookings,
  updateStayBookingStatus,
  updateTripLocationAndStatus,
} from './lib/firestoreSafety';
import { useRealtimeSafetySocket } from './hooks/useRealtimeSafetySocket';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SafetyMap } from './components/SafetyMap';
import { VerifiedStaysPanel } from './components/VerifiedStaysPanel';
import { GuardianWatchPanel } from './components/GuardianWatchPanel';
import { EmergencySosModal } from './components/EmergencySosModal';
import { ContactsAndHistoryPanel } from './components/ContactsAndHistoryPanel';
import type {
  AiSafetyBriefing,
  EmergencyContact,
  EvaluatedRoute,
  GeocodeResult,
  LatLng,
  SafetyTripRecord,
  SafeHaven,
  SosAlertRecord,
  StayBookingRecord,
  VerifiedStay,
} from './types/safety';

type ActiveTab = 'monitor' | 'stays' | 'guardian' | 'contacts';

const DEFAULT_CENTER: LatLng = { lat: 12.9716, lng: 77.5946 };

function distanceMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h =
    s1 * s1 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function SafeStrideApp() {
  const initialWatchCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('watch');
  }, []);

  const [activeTab, setActiveTab] = useState<ActiveTab>(initialWatchCode ? 'guardian' : 'monitor');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Geospatial & Live GPS State
  const [mapCenter, setMapCenter] = useState<LatLng>(DEFAULT_CENTER);
  const [livePosition, setLivePosition] = useState<LatLng>(DEFAULT_CENTER);
  const [originLabel, setOriginLabel] = useState('Current GPS Location');
  const [gpsTrackingMode, setGpsTrackingMode] = useState<'idle' | 'device' | 'route-stream'>('idle');
  const [gpsStatusMessage, setGpsStatusMessage] = useState<string | null>(null);
  const [liveAddressLabel, setLiveAddressLabel] = useState('Central Civic Hub');

  // Search & Routing State
  const [destQuery, setDestQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [searchingDest, setSearchingDest] = useState(false);
  const [destination, setDestination] = useState<LatLng | null>(null);
  const [destinationLabel, setDestinationLabel] = useState('');
  const [travelMode, setTravelMode] = useState<'foot' | 'driving'>('foot');
  const [routes, setRoutes] = useState<EvaluatedRoute[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [routingBusy, setRoutingBusy] = useState(false);
  const [routingError, setRoutingError] = useState<string | null>(null);

  // Safe Havens & Verified Stays
  const [havens, setHavens] = useState<SafeHaven[]>([]);
  const [stays, setStays] = useState<VerifiedStay[]>([]);
  const [showHavens, setShowHavens] = useState(true);
  const [showStays, setShowStays] = useState(true);

  // AI Safety Briefing
  const [briefing, setBriefing] = useState<AiSafetyBriefing | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  // Active Monitored Trip & SOS
  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [activeShareCode, setActiveShareCode] = useState<string | null>(initialWatchCode);
  const [isTripActive, setIsTripActive] = useState(false);
  const [isSosActive, setIsSosActive] = useState(false);
  const [activeSosId, setActiveSosId] = useState<string | null>(null);
  const [sosModalOpen, setSosModalOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [lastCheckInAt, setLastCheckInAt] = useState<string | null>(null);

  // Firestore Collections State
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [bookings, setBookings] = useState<StayBookingRecord[]>([]);
  const [pastTrips, setPastTrips] = useState<SafetyTripRecord[]>([]);
  const [pastAlerts, setPastAlerts] = useState<SosAlertRecord[]>([]);

  const watchIdRef = useRef<number | null>(null);
  const streamTimerRef = useRef<number | null>(null);
  const routeIndexRef = useRef(0);
  const lastFirestoreSyncRef = useRef(0);

  const {
    connected: wsConnected,
    remoteShare,
    roomEvents,
    subscribeToRoom,
    startTripRoom,
    sendTelemetry,
    sendCheckIn,
    triggerSosBroadcast,
    updateTripStatus,
  } = useRealtimeSafetySocket();

  // Firebase Auth Lifecycle
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        try {
          await ensureUserProfile(nextUser);
          const [tripsList, alertsList] = await Promise.all([
            fetchRecentTrips(nextUser.uid),
            fetchSosAlerts(nextUser.uid),
          ]);
          setPastTrips(tripsList);
          setPastAlerts(alertsList);
        } catch (err) {
          console.error(err);
        }
      } else {
        setContacts([]);
        setBookings([]);
        setPastTrips([]);
        setPastAlerts([]);
      }
    });
    return unsub;
  }, []);

  // Live Firestore subscriptions gated on authReady & user
  useEffect(() => {
    if (!authReady || !user) return;
    const unsubContacts = subscribeEmergencyContacts(user.uid, setContacts);
    const unsubBookings = subscribeStayBookings(user.uid, setBookings);
    return () => {
      unsubContacts();
      unsubBookings();
    };
  }, [authReady, user]);

  // Load Safe Havens & Verified Stays around current center
  const loadGeospatialContext = useCallback(async (coords: LatLng) => {
    try {
      const [havensRes, staysRes] = await Promise.all([
        fetch(`/api/safe-havens?lat=${coords.lat}&lng=${coords.lng}`),
        fetch(`/api/stays?lat=${coords.lat}&lng=${coords.lng}`),
      ]);
      if (havensRes.ok) {
        const hJson = (await havensRes.json()) as { havens: SafeHaven[] };
        setHavens(hJson.havens ?? []);
      }
      if (staysRes.ok) {
        const sJson = (await staysRes.json()) as { stays: VerifiedStay[] };
        setStays(sJson.stays ?? []);
      }
    } catch {
      // Non-fatal background refresh
    }
  }, []);

  useEffect(() => {
    void loadGeospatialContext(mapCenter);
  }, [mapCenter.lat, mapCenter.lng, loadGeospatialContext]);

  // Reverse geocode live position occasionally
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const resp = await fetch(
          `/api/reverse-geocode?lat=${livePosition.lat}&lng=${livePosition.lng}`,
        );
        if (!resp.ok || cancelled) return;
        const json = (await resp.json()) as { label?: string };
        if (json.label && !cancelled) {
          setLiveAddressLabel(json.label.split(',').slice(0, 3).join(','));
        }
      } catch {
        // Ignore
      }
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [livePosition.lat, livePosition.lng]);

  // Debounced Nominatim Destination Search
  useEffect(() => {
    const q = destQuery.trim();
    if (q.length < 2 || q === destinationLabel) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearchingDest(true);
      try {
        const resp = await fetch(
          `/api/geocode?q=${encodeURIComponent(q)}&lat=${livePosition.lat}&lng=${livePosition.lng}`,
        );
        if (resp.ok) {
          const json = (await resp.json()) as { results: GeocodeResult[] };
          setSearchResults(json.results ?? []);
        }
      } finally {
        setSearchingDest(false);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [destQuery, destinationLabel, livePosition.lat, livePosition.lng]);

  // Auth Handlers
  async function handleSignIn() {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In was cancelled.');
    }
  }

  async function handleSignOut() {
    await signOut(auth);
  }

  // Real Browser Geolocation Watch
  function handleEnableDeviceGps() {
    if (!('geolocation' in navigator)) {
      setGpsStatusMessage('Browser geolocation is unavailable on this device.');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setGpsStatusMessage('Acquiring real-time GPS lock...');
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const nextPos = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setLivePosition(nextPos);
        setMapCenter(nextPos);
        setOriginLabel('My Live GPS Location');
        setGpsTrackingMode('device');
        setGpsStatusMessage(`Live GPS locked (±${Math.round(pos.coords.accuracy)}m)`);

        if (isTripActive && activeShareCode) {
          const activeRoute = routes.find((r) => r.id === selectedRouteId);
          const remaining = destination ? Math.max(1, Math.round(distanceMeters(nextPos, destination) / 80)) : 5;
          const speedKmh = pos.coords.speed ? pos.coords.speed * 3.6 : undefined;
          sendTelemetry(activeShareCode, nextPos.lat, nextPos.lng, remaining, speedKmh);

          const now = Date.now();
          if (user && activeTripId && now - lastFirestoreSyncRef.current > 6000) {
            lastFirestoreSyncRef.current = now;
            void updateTripLocationAndStatus({
              tripId: activeTripId,
              shareCode: activeShareCode,
              currentLat: nextPos.lat,
              currentLng: nextPos.lng,
              etaMinutes: remaining,
              deviationMeters: activeRoute ? 0 : 0,
            });
          }
        }
      },
      (err) => {
        setGpsStatusMessage(`GPS unavailable (${err.message}). Click map or search to set coordinates.`);
        setGpsTrackingMode('idle');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
    );
  }

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
      if (streamTimerRef.current !== null) window.clearInterval(streamTimerRef.current);
    };
  }, []);

  // Compute Safe Routes via Backend OSRM + Safety Scoring
  const computeRoutesTo = useCallback(
    async (destCoords: LatLng, destLabelText: string) => {
      setDestination(destCoords);
      setDestinationLabel(destLabelText);
      setDestQuery(destLabelText);
      setSearchResults([]);
      setRoutingBusy(true);
      setRoutingError(null);
      setBriefing(null);
      setBriefingError(null);

      try {
        const resp = await fetch('/api/routes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            origin: livePosition,
            destination: destCoords,
            mode: travelMode,
          }),
        });
        if (!resp.ok) {
          const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Could not compute route.');
        }
        const json = (await resp.json()) as {
          routes: EvaluatedRoute[];
          havens: SafeHaven[];
          stays: VerifiedStay[];
        };
        setRoutes(json.routes ?? []);
        if (json.havens?.length) setHavens(json.havens);
        if (json.stays?.length) setStays(json.stays);
        const safest = json.routes.find((r) => r.routeType === 'safest') ?? json.routes[0];
        if (safest) setSelectedRouteId(safest.id);
      } catch (err) {
        setRoutingError(err instanceof Error ? err.message : 'Route calculation failed.');
      } finally {
        setRoutingBusy(false);
      }
    },
    [livePosition, travelMode],
  );

  // Re-evaluate routes if travelMode toggles while destination is selected
  useEffect(() => {
    if (destination && destinationLabel && !isTripActive) {
      void computeRoutesTo(destination, destinationLabel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [travelMode]);

  const activeRoute = useMemo(
    () => routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null,
    [routes, selectedRouteId],
  );

  // Fetch AI Safety Briefing via Gemini Interactions API
  async function handleGenerateBriefing() {
    if (!activeRoute || !destinationLabel) return;
    setBriefingLoading(true);
    setBriefingError(null);
    try {
      const resp = await fetch('/api/safety/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originLabel,
          destinationLabel,
          distanceMeters: activeRoute.distanceMeters,
          durationMinutes: activeRoute.durationMinutes,
          safetyScore: activeRoute.safetyScore,
          safeHavensNearby: activeRoute.safeHavensNearby,
          localTimeIso: new Date().toISOString(),
        }),
      });
      const json = (await resp.json()) as { briefing?: AiSafetyBriefing; error?: string };
      if (!resp.ok || !json.briefing) {
        throw new Error(json.error || 'Unable to generate AI safety briefing.');
      }
      setBriefing(json.briefing);
    } catch (err) {
      setBriefingError(err instanceof Error ? err.message : 'Briefing request failed.');
    } finally {
      setBriefingLoading(false);
    }
  }

  // Start Real-Time Monitored Trip
  async function handleStartMonitoredTrip() {
    if (!activeRoute || !destination) return;
    const shareCode = `ss_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    const firstName = user?.displayName?.split(' ')[0] || 'Traveler';

    setActiveShareCode(shareCode);
    setIsTripActive(true);
    routeIndexRef.current = 0;

    startTripRoom({
      shareCode,
      firstName,
      originLabel,
      destinationLabel,
      currentLat: livePosition.lat,
      currentLng: livePosition.lng,
      destLat: destination.lat,
      destLng: destination.lng,
      routeCoordinates: activeRoute.coordinates,
      safetyScore: activeRoute.safetyScore,
      etaMinutes: activeRoute.durationMinutes,
      deviationMeters: 0,
      status: 'active',
      updatedAt: new Date().toISOString(),
    });

    if (user) {
      try {
        const tripId = await createMonitoredTrip({
          uid: user.uid,
          firstName,
          shareCode,
          originLabel,
          destinationLabel,
          originLat: livePosition.lat,
          originLng: livePosition.lng,
          destLat: destination.lat,
          destLng: destination.lng,
          routeType: activeRoute.routeType,
          safetyScore: activeRoute.safetyScore,
          etaMinutes: activeRoute.durationMinutes,
        });
        setActiveTripId(tripId);
      } catch (err) {
        console.error(err);
      }
    }
  }

  // Toggle Real-Time Corridor Stream Progression (for testing live movement when stationary indoors)
  function handleToggleRouteStream() {
    if (streamTimerRef.current !== null) {
      window.clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
      setGpsTrackingMode(watchIdRef.current !== null ? 'device' : 'idle');
      return;
    }

    if (!activeRoute || activeRoute.coordinates.length < 2 || !activeShareCode) return;
    setGpsTrackingMode('route-stream');

    streamTimerRef.current = window.setInterval(() => {
      const coords = activeRoute.coordinates;
      const nextIdx = Math.min(coords.length - 1, routeIndexRef.current + 1);
      routeIndexRef.current = nextIdx;
      const pt = coords[nextIdx];
      setLivePosition(pt);

      const remainingPct = 1 - nextIdx / Math.max(1, coords.length - 1);
      const remainingEta = Math.max(0, Math.round(activeRoute.durationMinutes * remainingPct));
      sendTelemetry(activeShareCode, pt.lat, pt.lng, remainingEta, travelMode === 'driving' ? 28 : 4.8);

      if (nextIdx >= coords.length - 1) {
        if (streamTimerRef.current !== null) {
          window.clearInterval(streamTimerRef.current);
          streamTimerRef.current = null;
        }
        setGpsTrackingMode('idle');
        void handleCompleteTrip('arrived');
      }
    }, 1500);
  }

  function handleTriggerDeviationTest() {
    if (!activeShareCode) return;
    const deviatedPt = {
      lat: Number((livePosition.lat + 0.0032).toFixed(6)),
      lng: Number((livePosition.lng + 0.0032).toFixed(6)),
    };
    setLivePosition(deviatedPt);
    sendTelemetry(activeShareCode, deviatedPt.lat, deviatedPt.lng, activeRoute?.durationMinutes ?? 8, 5.2);
  }

  function handleConfirmCheckIn() {
    if (!activeShareCode) return;
    sendCheckIn(activeShareCode);
    setLastCheckInAt(new Date().toLocaleTimeString());
  }

  async function handleCompleteTrip(finalStatus: 'arrived' | 'cancelled') {
    if (streamTimerRef.current !== null) {
      window.clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    setIsTripActive(false);
    setGpsTrackingMode(watchIdRef.current !== null ? 'device' : 'idle');

    if (activeShareCode) {
      updateTripStatus(activeShareCode, finalStatus);
    }
    if (user && activeTripId && activeShareCode) {
      try {
        await updateTripLocationAndStatus({
          tripId: activeTripId,
          shareCode: activeShareCode,
          currentLat: livePosition.lat,
          currentLng: livePosition.lng,
          etaMinutes: 0,
          deviationMeters: remoteShare?.deviationMeters ?? 0,
          status: finalStatus,
        });
        const refreshed = await fetchRecentTrips(user.uid);
        setPastTrips(refreshed);
      } catch (err) {
        console.error(err);
      }
    }
    setActiveTripId(null);
  }

  // Emergency SOS Dispatch & Resolution
  async function handleDispatchSos(reason: string) {
    setIsSosActive(true);
    const code = activeShareCode || `sos_${Date.now().toString(36)}`;
    if (!activeShareCode) {
      setActiveShareCode(code);
      startTripRoom({
        shareCode: code,
        firstName: user?.displayName?.split(' ')[0] || 'Traveler',
        destinationLabel: destinationLabel || 'Emergency Safe Haven',
        currentLat: livePosition.lat,
        currentLng: livePosition.lng,
        destLat: destination?.lat ?? livePosition.lat,
        destLng: destination?.lng ?? livePosition.lng,
        safetyScore: 0,
        etaMinutes: 0,
        deviationMeters: 0,
        status: 'sos',
        updatedAt: new Date().toISOString(),
      });
    }
    triggerSosBroadcast(code, livePosition.lat, livePosition.lng, reason);

    if (user) {
      try {
        const sosId = await createSosAlertRecord({
          uid: user.uid,
          tripId: activeTripId ?? undefined,
          lat: livePosition.lat,
          lng: livePosition.lng,
          addressLabel: liveAddressLabel,
          reason,
          notifiedCount: contacts.filter((c) => c.notifyOnSos).length,
        });
        setActiveSosId(sosId);
        if (activeTripId && activeShareCode) {
          await updateTripLocationAndStatus({
            tripId: activeTripId,
            shareCode: activeShareCode,
            currentLat: livePosition.lat,
            currentLng: livePosition.lng,
            etaMinutes: remoteShare?.etaMinutes ?? 0,
            deviationMeters: remoteShare?.deviationMeters ?? 0,
            status: 'sos',
          });
        }
        const refreshed = await fetchSosAlerts(user.uid);
        setPastAlerts(refreshed);
      } catch (err) {
        console.error(err);
      }
    }
  }

  async function handleResolveSos() {
    setIsSosActive(false);
    if (activeShareCode) {
      updateTripStatus(activeShareCode, isTripActive ? 'active' : 'arrived');
    }
    if (user && activeSosId) {
      try {
        await resolveSosAlertRecord(activeSosId);
        if (activeTripId && activeShareCode && isTripActive) {
          await updateTripLocationAndStatus({
            tripId: activeTripId,
            shareCode: activeShareCode,
            currentLat: livePosition.lat,
            currentLng: livePosition.lng,
            etaMinutes: remoteShare?.etaMinutes ?? 10,
            deviationMeters: remoteShare?.deviationMeters ?? 0,
            status: 'active',
          });
        }
        const refreshed = await fetchSosAlerts(user.uid);
        setPastAlerts(refreshed);
      } catch (err) {
        console.error(err);
      }
    }
    setActiveSosId(null);
    setSosModalOpen(false);
  }

  function handleCopyShareLink() {
    if (!activeShareCode) return;
    const url = `${window.location.origin}/?watch=${encodeURIComponent(activeShareCode)}`;
    void navigator.clipboard.writeText(url);
    setCopiedShare(true);
    window.setTimeout(() => setCopiedShare(false), 2500);
  }

  const currentDeviation = remoteShare?.deviationMeters ?? 0;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-[900]">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('monitor')}
            className="text-xl font-extrabold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded"
          >
            SafeStride
          </button>

          {/* Zone 2: 4 Clean Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {(
              [
                { id: 'monitor', label: 'Live Monitor' },
                { id: 'stays', label: 'Verified Stays' },
                { id: 'guardian', label: 'Guardian Watch' },
                { id: 'contacts', label: 'Contacts & Logs' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'border-teal-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {user.displayName?.split(' ')[0] || 'Account'} · Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Mobile Tab Strip */}
        <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-4 overflow-x-auto text-xs font-medium">
          {(
            [
              { id: 'monitor', label: 'Live Monitor' },
              { id: 'stays', label: 'Verified Stays' },
              { id: 'guardian', label: 'Guardian Watch' },
              { id: 'contacts', label: 'Contacts & Logs' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`whitespace-nowrap shrink-0 pb-1 border-b-2 ${
                activeTab === item.id ? 'border-teal-700 text-slate-900 font-semibold' : 'border-transparent text-slate-600'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {authError && (
        <div className="max-w-[1440px] w-full mx-auto px-6 pt-3">
          <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-4 py-2.5 text-xs flex items-center justify-between">
            <span>{authError}</span>
            <button type="button" onClick={() => setAuthError(null)} className="font-semibold underline">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6">
        {activeTab === 'monitor' && (
          <div className="space-y-6">
            {/* Active SOS or Deviation Alert Banner */}
            {(isSosActive || currentDeviation > 220) && (
              <div
                className={`rounded-xl px-5 py-3.5 border flex flex-wrap items-center justify-between gap-4 ${
                  isSosActive
                    ? 'bg-red-600 border-red-700 text-white'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <div className="flex items-center gap-3 text-sm font-medium">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <span>
                    {isSosActive
                      ? 'Emergency SOS broadcast is active. Live coordinates are streaming to your emergency circle.'
                      : `Route deviation detected (${currentDeviation}m off planned safe corridor). Confirm your safety check-in.`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {!isSosActive && (
                    <button
                      type="button"
                      onClick={handleConfirmCheckIn}
                      className="px-3 py-1.5 text-xs font-semibold bg-amber-900 text-white rounded-lg hover:bg-amber-800 whitespace-nowrap"
                    >
                      I Am Safe
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSosModalOpen(true)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap ${
                      isSosActive
                        ? 'bg-white text-red-700 hover:bg-red-50'
                        : 'bg-red-600 text-white hover:bg-red-700'
                    }`}
                  >
                    Open SOS Center
                  </button>
                </div>
              </div>
            )}

            {/* Main 2-Column Split: Left Command Rail + Right Live Geospatial Map */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left Command & Navigation Rail */}
              <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
                <div className="space-y-5">
                  {/* Immediate SOS & GPS Lock Controls */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSosModalOpen(true)}
                      className={`min-h-[44px] px-4 py-2.5 text-xs font-bold rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                        isSosActive
                          ? 'bg-red-700 text-white ring-2 ring-red-300'
                          : 'bg-red-600 hover:bg-red-700 text-white'
                      }`}
                    >
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      {isSosActive ? 'SOS Active' : 'Emergency SOS'}
                    </button>

                    <button
                      type="button"
                      onClick={handleEnableDeviceGps}
                      className="min-h-[44px] px-3 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Crosshair className="w-4 h-4 text-teal-700 shrink-0" />
                      Use Live GPS
                    </button>
                  </div>

                  {gpsStatusMessage && (
                    <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                      {gpsStatusMessage}
                    </p>
                  )}

                  {/* Safe Route Planner */}
                  <div className="pt-4 border-t border-slate-100 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-slate-900">Safe Route Navigation</h2>
                      <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
                        <button
                          type="button"
                          onClick={() => setTravelMode('foot')}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                            travelMode === 'foot' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                          }`}
                        >
                          Walk
                        </button>
                        <button
                          type="button"
                          onClick={() => setTravelMode('driving')}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                            travelMode === 'driving' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                          }`}
                        >
                          Ride
                        </button>
                      </div>
                    </div>

                    <div className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
                      <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="truncate">From: {liveAddressLabel}</span>
                    </div>

                    {/* Destination Search */}
                    <div className="relative">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={destQuery}
                          onChange={(e) => setDestQuery(e.target.value)}
                          placeholder="Search destination or click map..."
                          className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
                        />
                      </div>

                      {(searchingDest || searchResults.length > 0) && (
                        <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-[500] max-h-56 overflow-y-auto divide-y divide-slate-100">
                          {searchingDest && (
                            <div className="px-3 py-2.5 text-xs text-slate-500">Searching street addresses...</div>
                          )}
                          {searchResults.map((res, idx) => (
                            <button
                              key={`${res.lat}-${res.lng}-${idx}`}
                              type="button"
                              onClick={() => void computeRoutesTo({ lat: res.lat, lng: res.lng }, res.shortName)}
                              className="w-full text-left px-3 py-2.5 hover:bg-slate-50 transition-colors"
                            >
                              <div className="text-xs font-semibold text-slate-900 truncate">{res.shortName}</div>
                              <div className="text-xs text-slate-500 truncate">{res.label}</div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Quick Destinations (Nearest Verified Stay / Safe Haven) */}
                    {stays.length > 0 && routes.length === 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs text-slate-500">Quick Safe Corridor Targets</div>
                        <div className="grid grid-cols-1 gap-1.5">
                          {stays.slice(0, 2).map((stay) => (
                            <button
                              key={stay.id}
                              type="button"
                              onClick={() => void computeRoutesTo({ lat: stay.lat, lng: stay.lng }, stay.name)}
                              className="w-full text-left px-3 py-2 text-xs bg-slate-50 hover:bg-teal-50 border border-slate-200 rounded-lg transition-colors flex items-center justify-between gap-2"
                            >
                              <span className="font-medium text-slate-800 truncate">{stay.name}</span>
                              <span className="font-mono-tabular text-teal-700 shrink-0">
                                {stay.safetyScore}/100
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {routingBusy && (
                      <div className="text-xs text-slate-500 py-2">Evaluating lit corridors & 24/7 Safe Havens...</div>
                    )}
                    {routingError && (
                      <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">
                        {routingError}
                      </div>
                    )}

                    {/* Route Alternatives */}
                    {routes.length > 0 && (
                      <div className="space-y-2">
                        {routes.map((r) => {
                          const selected = r.id === activeRoute?.id;
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => setSelectedRouteId(r.id)}
                              className={`w-full text-left p-3 rounded-lg border transition-colors ${
                                selected
                                  ? 'bg-teal-50/70 border-teal-600'
                                  : 'bg-white border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900">{r.label}</span>
                                <span className="text-xs font-bold font-mono-tabular text-teal-800">
                                  Safety {r.safetyScore}/100
                                </span>
                              </div>
                              <div className="mt-1 text-xs text-slate-600 font-mono-tabular flex items-center gap-2">
                                <span>{r.durationMinutes} min</span>
                                <span aria-hidden="true">·</span>
                                <span>{(r.distanceMeters / 1000).toFixed(2)} km</span>
                                <span aria-hidden="true">·</span>
                                <span>{r.safeHavensNearby} Safe Havens</span>
                              </div>
                              {r.highlights[0] && (
                                <div className="mt-1 text-xs text-slate-500">{r.highlights[0]}</div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Active Trip & Real-Time Streaming Controls */}
                  {activeRoute && (
                    <div className="pt-4 border-t border-slate-100 space-y-3">
                      {!isTripActive ? (
                        <button
                          type="button"
                          onClick={handleStartMonitoredTrip}
                          className="w-full min-h-[44px] px-4 py-2.5 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                        >
                          <Navigation className="w-4 h-4" />
                          Start Live Monitored Commute
                        </button>
                      ) : (
                        <div className="space-y-2.5 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                              {wsConnected && (
                                <span className="w-2 h-2 rounded-full bg-teal-600 animate-pulse" />
                              )}
                              Live Trip Sharing Active
                            </span>
                            <span className="font-mono-tabular text-slate-600">{activeShareCode}</span>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={handleCopyShareLink}
                              className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 rounded-md inline-flex items-center justify-center gap-1.5"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              {copiedShare ? 'Link Copied' : 'Copy Watch Link'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (activeShareCode) subscribeToRoom(activeShareCode);
                                setActiveTab('guardian');
                              }}
                              className="px-2.5 py-2 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-100 rounded-md inline-flex items-center justify-center gap-1.5"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Guardian View
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={handleToggleRouteStream}
                              className={`px-2.5 py-2 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 ${
                                gpsTrackingMode === 'route-stream'
                                  ? 'bg-slate-900 text-white'
                                  : 'bg-teal-700 text-white hover:bg-teal-800'
                              }`}
                            >
                              <Radio className="w-3.5 h-3.5" />
                              {gpsTrackingMode === 'route-stream' ? 'Pause Stream' : 'Stream Route'}
                            </button>
                            <button
                              type="button"
                              onClick={handleConfirmCheckIn}
                              className="px-2.5 py-2 text-xs font-semibold bg-white border border-teal-600 text-teal-800 hover:bg-teal-50 rounded-md inline-flex items-center justify-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Safe Check-In
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={handleTriggerDeviationTest}
                              className="text-xs text-amber-800 hover:underline font-medium"
                            >
                              Test Deviation Alert
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleCompleteTrip('arrived')}
                              className="text-xs text-teal-800 hover:underline font-semibold"
                            >
                              Mark Arrived Safely
                            </button>
                          </div>
                          {lastCheckInAt && (
                            <div className="text-xs text-slate-500 font-mono-tabular">
                              Last Check-In: {lastCheckInAt}
                            </div>
                          )}
                        </div>
                      )}

                      {/* AI Intelligent Safety Briefing Button */}
                      <button
                        type="button"
                        disabled={briefingLoading}
                        onClick={handleGenerateBriefing}
                        className="w-full px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-teal-700" />
                        {briefingLoading ? 'Analyzing Corridor Safety...' : 'Generate AI Route Safety Briefing'}
                      </button>

                      {briefingError && <p className="text-xs text-red-600">{briefingError}</p>}

                      {briefing && (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs">
                          <div className="flex items-center justify-between font-bold text-slate-900">
                            <span>AI Corridor Briefing</span>
                            <span
                              className={
                                briefing.riskLevel === 'Low'
                                  ? 'text-teal-700'
                                  : briefing.riskLevel === 'Moderate'
                                    ? 'text-amber-700'
                                    : 'text-red-600'
                              }
                            >
                              {briefing.riskLevel} Risk
                            </span>
                          </div>
                          <p className="text-slate-700 leading-relaxed">{briefing.overallAssessment}</p>
                          <ul className="space-y-1 text-slate-600 list-disc pl-4">
                            {briefing.keyPrecautions.map((tip, i) => (
                              <li key={i}>{tip}</li>
                            ))}
                          </ul>
                          <div className="pt-1 text-slate-500 border-t border-slate-200">
                            {briefing.nearestSafeHavenTip} · Check-in every{' '}
                            <span className="font-mono-tabular font-semibold">
                              {briefing.recommendedCheckInMinutes}m
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Map Layer Toggles */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                  <span className="font-medium">Map Layers</span>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showHavens}
                        onChange={(e) => setShowHavens(e.target.checked)}
                        className="accent-teal-700 rounded"
                      />
                      Safe Havens
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showStays}
                        onChange={(e) => setShowStays(e.target.checked)}
                        className="accent-teal-700 rounded"
                      />
                      Verified Stays
                    </label>
                  </div>
                </div>
              </aside>

              {/* Right Interactive Geospatial Viewport */}
              <section className="lg:col-span-8 min-h-[560px] flex flex-col">
                <SafetyMap
                  center={mapCenter}
                  livePosition={livePosition}
                  origin={routes.length > 0 ? livePosition : null}
                  destination={destination}
                  routes={routes}
                  selectedRouteId={activeRoute?.id ?? null}
                  havens={havens}
                  stays={stays}
                  showHavens={showHavens}
                  showStays={showStays}
                  isSosActive={isSosActive}
                  deviationMeters={currentDeviation}
                  onSelectRoute={setSelectedRouteId}
                  onMapPickDestination={(coords) => {
                    void computeRoutesTo(
                      coords,
                      `Pin (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
                    );
                  }}
                  onSelectStay={(stay) => {
                    void computeRoutesTo({ lat: stay.lat, lng: stay.lng }, stay.name);
                  }}
                />
              </section>
            </div>

            {/* Full-Width 4-Column Operational Metrics Strip Below Split */}
            <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
              <div className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">Nearby 24/7 Safe Havens</div>
                  <div className="mt-1 text-xl font-bold font-mono-tabular text-slate-900">
                    {havens.length}
                  </div>
                </div>
                <Shield className="w-5 h-5 text-teal-700 shrink-0" />
              </div>

              <div className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">Active Corridor Safety</div>
                  <div className="mt-1 text-xl font-bold font-mono-tabular text-teal-700">
                    {activeRoute ? `${activeRoute.safetyScore}/100` : 'Ready'}
                  </div>
                </div>
                <Route className="w-5 h-5 text-teal-700 shrink-0" />
              </div>

              <div className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">Corridor Drift</div>
                  <div
                    className={`mt-1 text-xl font-bold font-mono-tabular ${
                      currentDeviation > 220 ? 'text-amber-600' : 'text-slate-900'
                    }`}
                  >
                    {currentDeviation} m
                  </div>
                </div>
                <Crosshair className="w-5 h-5 text-slate-400 shrink-0" />
              </div>

              <div className="p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">Verified Stays Nearby</div>
                  <div className="mt-1 text-xl font-bold font-mono-tabular text-slate-900">
                    {stays.length}
                  </div>
                </div>
                <Building2 className="w-5 h-5 text-teal-700 shrink-0" />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'stays' && (
          <VerifiedStaysPanel
            stays={stays}
            bookings={bookings}
            isAuthenticated={Boolean(user)}
            onRequireSignIn={handleSignIn}
            onRouteToStay={(stay) => {
              setActiveTab('monitor');
              void computeRoutesTo({ lat: stay.lat, lng: stay.lng }, stay.name);
            }}
            onBookStay={async (stay, checkInDate, nights) => {
              if (!user) return;
              await createStayBooking({
                uid: user.uid,
                stayId: stay.id,
                stayName: stay.name,
                neighborhood: stay.neighborhood,
                checkInDate,
                nights,
                nightlyRate: stay.nightlyRate,
              });
            }}
            onUpdateBookingStatus={async (bookingId, status) => {
              await updateStayBookingStatus(bookingId, status);
            }}
          />
        )}

        {activeTab === 'guardian' && (
          <GuardianWatchPanel
            wsConnected={wsConnected}
            activeShareCode={activeShareCode}
            remoteShare={remoteShare}
            roomEvents={roomEvents}
            onSubscribeRoom={subscribeToRoom}
          />
        )}

        {activeTab === 'contacts' && (
          <ContactsAndHistoryPanel
            isAuthenticated={Boolean(user)}
            contacts={contacts}
            pastTrips={pastTrips}
            pastAlerts={pastAlerts}
            onRequireSignIn={handleSignIn}
            onAddContact={async (contact) => {
              if (!user) return;
              await addEmergencyContact(user.uid, contact);
            }}
            onRemoveContact={async (contactId) => {
              if (!user) return;
              await removeEmergencyContact(user.uid, contactId);
            }}
          />
        )}
      </main>

      {/* Emergency SOS Modal */}
      <EmergencySosModal
        isOpen={sosModalOpen}
        isSosActive={isSosActive}
        livePosition={livePosition}
        addressLabel={liveAddressLabel}
        contacts={contacts}
        nearestHavens={havens}
        onClose={() => setSosModalOpen(false)}
        onDispatchSos={handleDispatchSos}
        onResolveSos={handleResolveSos}
        onRouteToHaven={(haven) => {
          setActiveTab('monitor');
          void computeRoutesTo({ lat: haven.lat, lng: haven.lng }, haven.name);
        }}
      />

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-[1440px] mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>SafeStride Geospatial Safety & Verified Stay Network</span>
          <span>
            Map data &copy; OpenStreetMap contributors · Real-time telemetry via WebSocket &amp; Firestore
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SafeStrideApp />
    </ErrorBoundary>
  );
}
