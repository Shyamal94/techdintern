import { useState } from 'react';
import { Navigation, PhoneCall, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { EmergencyContact, LatLng, SafeHaven } from '../types/safety';

interface EmergencySosModalProps {
  isOpen: boolean;
  isSosActive: boolean;
  livePosition: LatLng;
  addressLabel: string;
  contacts: EmergencyContact[];
  nearestHavens: SafeHaven[];
  onClose: () => void;
  onDispatchSos: (reason: string) => Promise<void>;
  onResolveSos: () => Promise<void>;
  onRouteToHaven: (haven: SafeHaven) => void;
}

export function EmergencySosModal({
  isOpen,
  isSosActive,
  livePosition,
  addressLabel,
  contacts,
  nearestHavens,
  onClose,
  onDispatchSos,
  onResolveSos,
  onRouteToHaven,
}: EmergencySosModalProps) {
  const [reason, setReason] = useState('Immediate personal safety assistance requested');
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const policeAndHospital = nearestHavens
    .filter((h) => h.category === 'police' || h.category === 'hospital')
    .slice(0, 3);

  async function handleDispatch() {
    setBusy(true);
    try {
      await onDispatchSos(reason);
    } finally {
      setBusy(false);
    }
  }

  async function handleResolve() {
    setBusy(true);
    try {
      await onResolveSos();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[1100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden shadow-2xl">
        <div
          className={`px-6 py-4 flex items-center justify-between border-b ${
            isSosActive ? 'bg-red-600 text-white border-red-700' : 'bg-slate-900 text-white border-slate-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5" />
            <h3 className="text-base font-bold">
              {isSosActive ? 'Emergency SOS Broadcast Active' : 'Emergency SOS Dispatch'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close SOS panel"
            className="p-1 rounded-md hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs space-y-1">
            <div className="text-slate-500 font-medium">Current Live Coordinates</div>
            <div className="font-mono-tabular text-sm font-bold text-slate-900">
              {livePosition.lat.toFixed(6)}, {livePosition.lng.toFixed(6)}
            </div>
            <div className="text-slate-600">{addressLabel}</div>
          </div>

          {!isSosActive ? (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Situation Note (Sent to Trusted Guardians)
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={200}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
          ) : (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3.5 text-xs text-red-900">
              Real-time location stream is locked and broadcasting via WebSocket & Firestore to your emergency circle.
            </div>
          )}

          {/* Notified Emergency Contacts */}
          <div>
            <div className="text-xs font-semibold text-slate-700 mb-2">
              Trusted Guardians ({contacts.filter((c) => c.notifyOnSos).length} configured)
            </div>
            {contacts.length === 0 ? (
              <p className="text-xs text-slate-500">
                No personal contacts added yet. Dispatch still logs your live GPS alert and routes you to the nearest 24/7 Safe Haven.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {contacts.slice(0, 3).map((c) => (
                  <div key={c.id} className="px-3 py-2 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-slate-900">{c.name}</span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="text-slate-600">{c.relationship}</span>
                    </div>
                    <span className="font-mono-tabular text-slate-700 inline-flex items-center gap-1">
                      <PhoneCall className="w-3 h-3 text-teal-700" />
                      {c.phone}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Nearest Police / Hospital Safe Havens */}
          {policeAndHospital.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">Nearest 24/7 Safe Havens</div>
              <div className="space-y-2">
                {policeAndHospital.map((haven) => (
                  <div
                    key={haven.id}
                    className="flex items-center justify-between gap-3 border border-slate-200 rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{haven.name}</div>
                      <div className="text-xs text-slate-500 font-mono-tabular">
                        {haven.category.toUpperCase()} · {haven.distanceMeters ?? '—'}m away
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onRouteToHaven(haven);
                        onClose();
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Navigation className="w-3 h-3" />
                      Escape Route
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
            >
              Close
            </button>

            {!isSosActive ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleDispatch}
                className="px-5 py-2.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg transition-colors"
              >
                {busy ? 'Dispatching SOS...' : 'Confirm & Dispatch Live SOS'}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleResolve}
                className="px-5 py-2.5 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-4 h-4" />
                {busy ? 'Resolving...' : 'I Am Safe — Resolve SOS'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
