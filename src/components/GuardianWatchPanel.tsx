import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, Radio, ShieldAlert } from 'lucide-react';
import { SafetyMap } from './SafetyMap';
import type { LiveSharePayload } from '../types/safety';
import type { RealtimeRoomEvent } from '../hooks/useRealtimeSafetySocket';
import { fetchLiveShareSnapshot } from '../lib/firestoreSafety';

interface GuardianWatchPanelProps {
  wsConnected: boolean;
  activeShareCode: string | null;
  remoteShare: LiveSharePayload | null;
  roomEvents: RealtimeRoomEvent[];
  onSubscribeRoom: (shareCode: string) => void;
}

export function GuardianWatchPanel({
  wsConnected,
  activeShareCode,
  remoteShare,
  roomEvents,
  onSubscribeRoom,
}: GuardianWatchPanelProps) {
  const [inputCode, setInputCode] = useState(activeShareCode ?? '');
  const [fallbackShare, setFallbackShare] = useState<LiveSharePayload | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (activeShareCode && !inputCode) {
      setInputCode(activeShareCode);
      onSubscribeRoom(activeShareCode);
    }
  }, [activeShareCode, inputCode, onSubscribeRoom]);

  const currentShare = remoteShare ?? fallbackShare;

  async function handleJoinWatch(e: React.FormEvent) {
    e.preventDefault();
    const code = inputCode.trim();
    if (code.length < 6) {
      setLookupError('Enter a valid trip Share Code (at least 6 characters).');
      return;
    }
    setLookupError(null);
    setLoading(true);
    onSubscribeRoom(code);
    try {
      const resp = await fetch(`/api/live-shares/${encodeURIComponent(code)}`);
      if (resp.ok) {
        const json = (await resp.json()) as { share: LiveSharePayload };
        setFallbackShare(json.share);
      } else {
        const fsSnap = await fetchLiveShareSnapshot(code);
        if (fsSnap) {
          setFallbackShare(fsSnap);
        } else {
          setLookupError('No active live trip found for that Share Code.');
        }
      }
    } catch {
      setLookupError('Could not connect to live share service.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Real-Time Guardian Watch Console
          </h2>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Trusted family members or colleagues enter a live trip Share Code to monitor real-time GPS coordinates, corridor adherence, check-ins, and SOS alerts.
          </p>
        </div>

        <form onSubmit={handleJoinWatch} className="flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value)}
            placeholder="Enter Share Code (e.g. ss_...)"
            className="w-60 px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5" />
            {loading ? 'Connecting...' : 'Watch Live Trip'}
          </button>
        </form>
      </div>

      {lookupError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-4 py-3 text-sm">
          {lookupError}
        </div>
      )}

      {!currentShare ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Radio className="w-8 h-8 text-teal-700 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-900">Waiting for Live Telemetry Stream</h3>
          <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
            Start a monitored commute in the Live Monitor tab to generate a Share Code, or paste an active traveler Share Code above.
          </p>
          {activeShareCode && (
            <button
              type="button"
              onClick={() => {
                setInputCode(activeShareCode);
                onSubscribeRoom(activeShareCode);
              }}
              className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
            >
              Connect to Your Active Trip ({activeShareCode})
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-8 min-h-[520px]">
            <SafetyMap
              center={{ lat: currentShare.currentLat, lng: currentShare.currentLng }}
              livePosition={{ lat: currentShare.currentLat, lng: currentShare.currentLng }}
              destination={{ lat: currentShare.destLat, lng: currentShare.destLng }}
              routes={[]}
              selectedRouteId={null}
              havens={[]}
              stays={[]}
              showHavens={false}
              showStays={false}
              isSosActive={currentShare.status === 'sos'}
              deviationMeters={currentShare.deviationMeters}
              onSelectRoute={() => {}}
              onMapPickDestination={() => {}}
              onSelectStay={() => {}}
            />
          </div>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              {currentShare.status === 'sos' && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 text-red-900 flex items-start gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide">Emergency SOS Triggered</div>
                    <p className="text-xs mt-0.5">
                      Live GPS locked at {currentShare.currentLat.toFixed(5)}, {currentShare.currentLng.toFixed(5)}.
                    </p>
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Traveler Telemetry</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-teal-700">
                    {wsConnected && <span className="w-2 h-2 rounded-full bg-teal-600 animate-pulse" />}
                    {wsConnected ? 'Live Stream' : 'Snapshot'}
                  </span>
                </div>
                <h3 className="mt-1 text-lg font-bold text-slate-900">{currentShare.firstName}</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Destination: <span className="font-medium text-slate-800">{currentShare.destinationLabel}</span>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Trip Status</div>
                  <div
                    className={`mt-0.5 text-sm font-bold capitalize ${
                      currentShare.status === 'sos'
                        ? 'text-red-600'
                        : currentShare.status === 'arrived'
                          ? 'text-teal-700'
                          : 'text-slate-900'
                    }`}
                  >
                    {currentShare.status}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Remaining ETA</div>
                  <div className="mt-0.5 text-sm font-bold font-mono-tabular text-slate-900">
                    {currentShare.etaMinutes} min
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Corridor Drift</div>
                  <div
                    className={`mt-0.5 text-sm font-bold font-mono-tabular ${
                      currentShare.deviationMeters > 220 ? 'text-amber-600' : 'text-teal-700'
                    }`}
                  >
                    {currentShare.deviationMeters} m
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Route Safety</div>
                  <div className="mt-0.5 text-sm font-bold font-mono-tabular text-slate-900">
                    {currentShare.safetyScore}/100
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-700 mb-2">Live Event Feed</div>
                {roomEvents.length === 0 ? (
                  <p className="text-xs text-slate-500">Listening for real-time telemetry updates...</p>
                ) : (
                  <ul className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {roomEvents.map((evt) => (
                      <li key={evt.id} className="text-xs border-b border-slate-100 pb-2 last:border-none">
                        <div className="flex items-center justify-between text-slate-400 font-mono-tabular">
                          <span>{new Date(evt.timestamp).toLocaleTimeString()}</span>
                          {evt.type === 'sos:alert' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
                          ) : evt.type === 'checkin:confirmed' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-slate-700 leading-snug">{evt.message}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 font-mono-tabular">
              GPS: {currentShare.currentLat.toFixed(5)}, {currentShare.currentLng.toFixed(5)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
