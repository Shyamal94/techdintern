import { useState } from 'react';
import { Phone, Plus, Trash2, UserCheck } from 'lucide-react';
import type { EmergencyContact, SafetyTripRecord, SosAlertRecord } from '../types/safety';

interface ContactsAndHistoryPanelProps {
  isAuthenticated: boolean;
  contacts: EmergencyContact[];
  pastTrips: SafetyTripRecord[];
  pastAlerts: SosAlertRecord[];
  onRequireSignIn: () => void;
  onAddContact: (contact: Omit<EmergencyContact, 'id' | 'ownerId'>) => Promise<void>;
  onRemoveContact: (contactId: string) => Promise<void>;
}

export function ContactsAndHistoryPanel({
  isAuthenticated,
  contacts,
  pastTrips,
  pastAlerts,
  onRequireSignIn,
  onAddContact,
  onRemoveContact,
}: ContactsAndHistoryPanelProps) {
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('Family');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireSignIn();
      return;
    }
    if (!name.trim() || phone.trim().length < 5) {
      setError('Enter a contact name and valid phone number.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onAddContact({
        name: name.trim(),
        relationship: relationship.trim() || 'Trusted Contact',
        phone: phone.trim(),
        email: email.trim() || undefined,
        notifyOnSos: true,
        notifyOnTrip: true,
      });
      setName('');
      setPhone('');
      setEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save contact.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Trusted Circle & Safety Ledger
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Manage emergency guardians and review your persisted commute monitoring and SOS logs.
          </p>
        </div>
        {!isAuthenticated && (
          <button
            type="button"
            onClick={onRequireSignIn}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Sign In with Google to Sync
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Add Emergency Contact Form */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-teal-700" />
            Add Trusted Guardian
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Guardians receive your real-time Share Code on night commutes and instant SOS coordinates.
          </p>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Ananya Rao"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Relationship</label>
                <input
                  type="text"
                  value={relationship}
                  onChange={(e) => setRelationship(e.target.value)}
                  placeholder="Sister / Colleague"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 555 234 5678"
                  className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Email (Optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="guardian@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {error && <p className="text-xs text-red-600">{error}</p>}

            <button
              type="submit"
              disabled={busy}
              className="w-full px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {busy ? 'Saving...' : isAuthenticated ? 'Save Emergency Contact' : 'Sign In to Add Contact'}
            </button>
          </form>
        </div>

        {/* Saved Contacts List */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Emergency Contacts ({contacts.length})</h3>
            <span className="text-xs text-slate-500">SOS & Live Trip Alerts Enabled</span>
          </div>

          {contacts.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-700">No trusted contacts configured</p>
              <p className="text-xs text-slate-500 mt-1">
                Add at least one family member, roommate, or workplace safety lead.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {contacts.map((c) => (
                <div key={c.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                      <span>{c.relationship}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular inline-flex items-center gap-1">
                        <Phone className="w-3 h-3" />
                        {c.phone}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveContact(c.id)}
                    aria-label={`Remove ${c.name}`}
                    className="p-2 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Trip & SOS Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">Recent Monitored Trips</h3>
          </div>
          {pastTrips.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">No monitored trips logged yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="py-2 px-4">Destination</th>
                    <th className="py-2 px-4 text-right">Safety</th>
                    <th className="py-2 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pastTrips.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2.5 px-4 font-medium text-slate-900 max-w-[200px] truncate">
                        {t.destinationLabel}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-tabular text-teal-700 font-semibold">
                        {t.safetyScore}/100
                      </td>
                      <td className="py-2.5 px-4 capitalize text-slate-600">{t.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">SOS Incident Audit Log</h3>
          </div>
          {pastAlerts.length === 0 ? (
            <div className="p-6 text-xs text-slate-500">No SOS alerts triggered.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="py-2 px-4">Location</th>
                    <th className="py-2 px-4">Reason</th>
                    <th className="py-2 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pastAlerts.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-4 font-mono-tabular text-slate-700">
                        {a.lat.toFixed(4)}, {a.lng.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 max-w-[180px] truncate">{a.reason}</td>
                      <td className="py-2.5 px-4 capitalize font-medium text-slate-800">{a.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
