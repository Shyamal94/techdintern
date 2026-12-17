import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  EmergencyContact,
  LiveSharePayload,
  RouteType,
  SafetyTripRecord,
  SosAlertRecord,
  StayBookingRecord,
  TripStatus,
} from '../types/safety';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const uid = sanitizeId(user.uid);
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: (user.displayName || 'SafeStride Member').slice(0, 100),
        email: (user.email || '').slice(0, 160),
        phone: '',
        checkInIntervalMin: 15,
        autoSosOnDeviation: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeEmergencyContacts(
  uid: string,
  onData: (contacts: EmergencyContact[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = `users/${uid}/contacts`;
  const q = query(collection(db, 'users', uid, 'contacts'), limit(25));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: EmergencyContact[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? uid),
          name: String(data.name ?? ''),
          relationship: String(data.relationship ?? ''),
          phone: String(data.phone ?? ''),
          email: data.email ? String(data.email) : undefined,
          notifyOnSos: Boolean(data.notifyOnSos),
          notifyOnTrip: Boolean(data.notifyOnTrip),
        };
      });
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Surfaced via onError callback
      }
    },
  );
}

export async function addEmergencyContact(
  uid: string,
  contact: Omit<EmergencyContact, 'id' | 'ownerId'>,
): Promise<string> {
  const id = `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `users/${uid}/contacts/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'contacts', id), {
      ownerId: uid,
      name: contact.name.trim().slice(0, 80),
      relationship: contact.relationship.trim().slice(0, 40),
      phone: contact.phone.trim().slice(0, 32),
      email: (contact.email || '').trim().slice(0, 160),
      notifyOnSos: Boolean(contact.notifyOnSos),
      notifyOnTrip: Boolean(contact.notifyOnTrip),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeEmergencyContact(uid: string, contactId: string): Promise<void> {
  const path = `users/${uid}/contacts/${contactId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'contacts', contactId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createMonitoredTrip(params: {
  uid: string;
  firstName: string;
  shareCode: string;
  originLabel: string;
  destinationLabel: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  routeType: RouteType;
  safetyScore: number;
  etaMinutes: number;
}): Promise<string> {
  const tripId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const shareId = sanitizeId(params.shareCode);
  const path = `trips/${tripId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'trips', tripId), {
      ownerId: params.uid,
      shareCode: shareId,
      originLabel: params.originLabel.slice(0, 160),
      destinationLabel: params.destinationLabel.slice(0, 160),
      originLat: params.originLat,
      originLng: params.originLng,
      destLat: params.destLat,
      destLng: params.destLng,
      currentLat: params.originLat,
      currentLng: params.originLng,
      routeType: params.routeType,
      safetyScore: Math.max(0, Math.min(100, Math.round(params.safetyScore))),
      etaMinutes: Math.max(0, Math.min(1440, Math.round(params.etaMinutes))),
      deviationMeters: 0,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'liveShares', shareId), {
      ownerId: params.uid,
      tripId,
      firstName: params.firstName.slice(0, 60) || 'Traveler',
      destinationLabel: params.destinationLabel.slice(0, 160),
      currentLat: params.originLat,
      currentLng: params.originLng,
      destLat: params.destLat,
      destLng: params.destLng,
      safetyScore: Math.max(0, Math.min(100, Math.round(params.safetyScore))),
      etaMinutes: Math.max(0, Math.min(1440, Math.round(params.etaMinutes))),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return tripId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripLocationAndStatus(params: {
  tripId: string;
  shareCode: string;
  currentLat: number;
  currentLng: number;
  etaMinutes: number;
  deviationMeters: number;
  status?: TripStatus;
}): Promise<void> {
  const path = `trips/${params.tripId}`;
  const shareId = sanitizeId(params.shareCode);
  try {
    const batch = writeBatch(db);
    const tripPatch: Record<string, unknown> = {
      currentLat: params.currentLat,
      currentLng: params.currentLng,
      etaMinutes: Math.max(0, Math.min(1440, Math.round(params.etaMinutes))),
      deviationMeters: Math.max(0, Math.round(params.deviationMeters)),
      updatedAt: serverTimestamp(),
    };
    const sharePatch: Record<string, unknown> = {
      currentLat: params.currentLat,
      currentLng: params.currentLng,
      etaMinutes: Math.max(0, Math.min(1440, Math.round(params.etaMinutes))),
      updatedAt: serverTimestamp(),
    };
    if (params.status) {
      tripPatch.status = params.status;
      sharePatch.status = params.status;
    }
    batch.update(doc(db, 'trips', params.tripId), tripPatch);
    batch.update(doc(db, 'liveShares', shareId), sharePatch);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchLiveShareSnapshot(shareCode: string): Promise<LiveSharePayload | null> {
  const shareId = sanitizeId(shareCode);
  const path = `liveShares/${shareId}`;
  try {
    const snap = await getDoc(doc(db, 'liveShares', shareId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      shareCode: shareId,
      tripId: String(d.tripId ?? ''),
      firstName: String(d.firstName ?? 'Traveler'),
      destinationLabel: String(d.destinationLabel ?? ''),
      currentLat: Number(d.currentLat),
      currentLng: Number(d.currentLng),
      destLat: Number(d.destLat),
      destLng: Number(d.destLng),
      safetyScore: Number(d.safetyScore ?? 90),
      etaMinutes: Number(d.etaMinutes ?? 10),
      deviationMeters: 0,
      status: (d.status as TripStatus) ?? 'active',
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchRecentTrips(uid: string): Promise<SafetyTripRecord[]> {
  const path = 'trips';
  try {
    const q = query(
      collection(db, 'trips'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(15),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SafetyTripRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createSosAlertRecord(params: {
  uid: string;
  tripId?: string;
  lat: number;
  lng: number;
  addressLabel: string;
  reason: string;
  notifiedCount: number;
}): Promise<string> {
  const alertId = `sos_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `sosAlerts/${alertId}`;
  try {
    await setDoc(doc(db, 'sosAlerts', alertId), {
      ownerId: params.uid,
      tripId: (params.tripId || '').slice(0, 128),
      lat: params.lat,
      lng: params.lng,
      addressLabel: params.addressLabel.slice(0, 200) || `${params.lat.toFixed(5)}, ${params.lng.toFixed(5)}`,
      reason: params.reason.slice(0, 240) || 'Emergency SOS triggered',
      status: 'active',
      notifiedCount: Math.max(0, Math.min(50, Math.round(params.notifiedCount))),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return alertId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resolveSosAlertRecord(alertId: string): Promise<void> {
  const path = `sosAlerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'sosAlerts', alertId), {
      status: 'resolved',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchSosAlerts(uid: string): Promise<SosAlertRecord[]> {
  const path = 'sosAlerts';
  try {
    const q = query(
      collection(db, 'sosAlerts'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(15),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SosAlertRecord, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createStayBooking(params: {
  uid: string;
  stayId: string;
  stayName: string;
  neighborhood: string;
  checkInDate: string;
  nights: number;
  nightlyRate: number;
}): Promise<string> {
  const bookingId = `bk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const path = `bookings/${bookingId}`;
  try {
    await setDoc(doc(db, 'bookings', bookingId), {
      ownerId: params.uid,
      stayId: sanitizeId(params.stayId),
      stayName: params.stayName.slice(0, 120),
      neighborhood: params.neighborhood.slice(0, 100),
      checkInDate: params.checkInDate.slice(0, 32),
      nights: Math.max(1, Math.min(90, Math.round(params.nights))),
      nightlyRate: Math.max(1, Math.min(10000, Number(params.nightlyRate))),
      status: 'confirmed',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return bookingId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStayBookingStatus(
  bookingId: string,
  status: 'checked_in' | 'completed' | 'cancelled',
): Promise<void> {
  const path = `bookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeStayBookings(
  uid: string,
  onData: (bookings: StayBookingRecord[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const path = 'bookings';
  const q = query(
    collection(db, 'bookings'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(20),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StayBookingRecord, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Handled via onError
      }
    },
  );
}
