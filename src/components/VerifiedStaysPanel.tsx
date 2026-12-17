import { useState } from 'react';
import { Building2, CheckCircle2, MapPin, Navigation, ShieldCheck, Train } from 'lucide-react';
import type { StayBookingRecord, VerifiedStay } from '../types/safety';

interface VerifiedStaysPanelProps {
  stays: VerifiedStay[];
  bookings: StayBookingRecord[];
  isAuthenticated: boolean;
  onRequireSignIn: () => void;
  onRouteToStay: (stay: VerifiedStay) => void;
  onBookStay: (stay: VerifiedStay, checkInDate: string, nights: number) => Promise<void>;
  onUpdateBookingStatus: (bookingId: string, status: 'checked_in' | 'completed' | 'cancelled') => Promise<void>;
}

export function VerifiedStaysPanel({
  stays,
  bookings,
  isAuthenticated,
  onRequireSignIn,
  onRouteToStay,
  onBookStay,
  onUpdateBookingStatus,
}: VerifiedStaysPanelProps) {
  const [filterType, setFilterType] = useState<'all' | VerifiedStay['propertyType']>('all');
  const [selectedStay, setSelectedStay] = useState<VerifiedStay | null>(null);
  const [checkInDate, setCheckInDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [nights, setNights] = useState(3);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingFeedback, setBookingFeedback] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const filteredStays = stays.filter((s) => filterType === 'all' || s.propertyType === filterType);

  async function handleConfirmBooking(stay: VerifiedStay) {
    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }
    setBookingBusy(true);
    setBookingFeedback(null);
    try {
      await onBookStay(stay, checkInDate, nights);
      setBookingFeedback(`Reservation confirmed at ${stay.name}. Safe check-in monitoring is ready.`);
      setSelectedStay(null);
    } catch (err) {
      setBookingFeedback(err instanceof Error ? err.message : 'Unable to save booking.');
    } finally {
      setBookingBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header & Interactive Segmented Filter */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Verified Women-Safe Homes & Short Stays
          </h2>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Audited residences along well-lit transit corridors with biometric entry, staffed lobbies, and direct SafeStride route pairing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
          {(
            [
              { id: 'all', label: 'All Verified' },
              { id: 'Women-Only Co-Living', label: 'Co-Living' },
              { id: 'Verified Boutique Suite', label: 'Suites' },
              { id: 'Working Women Hostel', label: 'Hostels' },
              { id: 'Secure Studio', label: 'Studios' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filterType === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {bookingFeedback && (
        <div className="bg-teal-50 border border-teal-200 text-teal-900 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
            <span>{bookingFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setBookingFeedback(null)}
            className="text-xs font-medium text-teal-800 hover:underline whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Stays Grid (2-column desktop, flat single-elevation cards) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {filteredStays.map((stay) => (
          <article
            key={stay.id}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col sm:flex-row"
          >
            <div className="sm:w-56 shrink-0 bg-slate-100 relative overflow-hidden">
              {!failedImages[stay.id] ? (
                <img
                  src={stay.imageUrl}
                  alt={stay.name}
                  referrerPolicy="no-referrer"
                  onError={() => setFailedImages((prev) => ({ ...prev, [stay.id]: true }))}
                  className="w-full h-48 sm:h-full object-cover"
                />
              ) : (
                <div className="w-full h-48 sm:h-full bg-gradient-to-br from-teal-50 to-slate-200 flex flex-col items-center justify-center p-4 text-center">
                  <Building2 className="w-8 h-8 text-teal-700 mb-2" />
                  <span className="text-xs font-medium text-slate-700">{stay.name}</span>
                </div>
              )}
            </div>

            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-teal-800">{stay.propertyType}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Safety Audit {stay.safetyScore}/100</span>
                  <span aria-hidden="true">·</span>
                  <span>{stay.availableRooms} rooms open</span>
                </div>

                <h3 className="mt-1.5 text-lg font-bold text-slate-900 leading-snug">{stay.name}</h3>

                <div className="mt-1 text-xs text-slate-600 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    {stay.neighborhood} · {stay.address}
                  </span>
                </div>

                <p className="mt-3 text-sm text-slate-600 leading-relaxed">{stay.auditSummary}</p>

                <div className="mt-3 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  {stay.verifiedFeatures.map((feat, idx) => (
                    <span key={feat} className="inline-flex items-center gap-2">
                      <span>{feat}</span>
                      {idx < stay.verifiedFeatures.length - 1 && (
                        <span className="text-slate-300" aria-hidden="true">
                          /
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-lg font-bold text-slate-900 font-mono-tabular">
                      ${stay.nightlyRate}
                    </span>
                    <span className="text-xs text-slate-500">/ night</span>
                    <span className="text-xs text-slate-400 ml-1 font-mono-tabular">
                      (${stay.monthlyRate}/mo)
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5 font-mono-tabular">
                    <Train className="w-3 h-3 text-slate-400" />
                    <span>{stay.nearestTransitMeters}m to transit</span>
                    {typeof stay.distanceMeters === 'number' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{(stay.distanceMeters / 1000).toFixed(2)} km away</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onRouteToStay(stay)}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    Route Safely
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStay(stay)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Book Safe Stay
                  </button>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* Inline Reservation Drawer / Modal */}
      {selectedStay && (
        <div className="fixed inset-0 z-[1000] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl">
            <div className="text-xs text-teal-700 font-medium">
              {selectedStay.propertyType} · Safety Score {selectedStay.safetyScore}/100
            </div>
            <h3 className="mt-1 text-lg font-bold text-slate-900">{selectedStay.name}</h3>
            <p className="mt-1 text-xs text-slate-600">{selectedStay.address}</p>

            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Check-in Date</label>
                <input
                  type="date"
                  value={checkInDate}
                  onChange={(e) => setCheckInDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Length of Stay (Nights)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={nights}
                  onChange={(e) => setNights(Math.max(1, Math.min(90, Number(e.target.value) || 1)))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-tabular focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center justify-between text-sm">
                <span className="text-slate-600">Estimated Total ({nights} nights)</span>
                <span className="font-bold text-slate-900 font-mono-tabular">
                  ${(selectedStay.nightlyRate * nights).toLocaleString()}
                </span>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setSelectedStay(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bookingBusy}
                onClick={() => handleConfirmBooking(selectedStay)}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors"
              >
                {bookingBusy
                  ? 'Confirming...'
                  : isAuthenticated
                    ? 'Confirm Safe Reservation'
                    : 'Sign In to Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* User's Saved Reservations & Check-In Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">Your Verified Stay Reservations & Check-Ins</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Active short-stay bookings automatically unlock Safe Arrival Check-In alerts for your emergency contacts.
            </p>
          </div>
          {!isAuthenticated && (
            <button
              type="button"
              onClick={onRequireSignIn}
              className="px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Sign In to Sync Bookings
            </button>
          )}
        </div>

        {bookings.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-medium text-slate-700">No stay bookings recorded yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Select any verified residence above to reserve a safe short-stay and enable check-in logging.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 font-medium">
                  <th className="py-2.5 px-4">Residence</th>
                  <th className="py-2.5 px-4">Check-in</th>
                  <th className="py-2.5 px-4 text-right">Nights</th>
                  <th className="py-2.5 px-4 text-right">Total</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((bk) => (
                  <tr key={bk.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{bk.stayName}</div>
                      <div className="text-xs text-slate-500">{bk.neighborhood}</div>
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-xs text-slate-700">{bk.checkInDate}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-slate-700">{bk.nights}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-medium text-slate-900">
                      ${(bk.nightlyRate * bk.nights).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span
                        className={
                          bk.status === 'checked_in'
                            ? 'text-teal-700'
                            : bk.status === 'cancelled'
                              ? 'text-slate-400'
                              : bk.status === 'completed'
                                ? 'text-slate-600'
                                : 'text-amber-700'
                        }
                      >
                        {bk.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {bk.status === 'confirmed' && (
                          <button
                            type="button"
                            onClick={() => onUpdateBookingStatus(bk.id, 'checked_in')}
                            className="px-2.5 py-1 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md whitespace-nowrap"
                          >
                            Safe Check-In
                          </button>
                        )}
                        {bk.status === 'checked_in' && (
                          <button
                            type="button"
                            onClick={() => onUpdateBookingStatus(bk.id, 'completed')}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                          >
                            Complete Stay
                          </button>
                        )}
                        {(bk.status === 'confirmed' || bk.status === 'checked_in') && (
                          <button
                            type="button"
                            onClick={() => onUpdateBookingStatus(bk.id, 'cancelled')}
                            className="px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
