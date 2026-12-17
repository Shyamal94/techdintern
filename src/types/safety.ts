export type RouteType = 'safest' | 'fastest' | 'balanced';

export type TripStatus = 'active' | 'arrived' | 'sos' | 'cancelled';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  location: LatLng;
}

export interface EvaluatedRoute {
  id: string;
  routeType: RouteType;
  label: string;
  distanceMeters: number;
  durationMinutes: number;
  safetyScore: number;
  lightingScore: number;
  crowdActivityScore: number;
  safeHavensNearby: number;
  coordinates: LatLng[];
  steps: RouteStep[];
  highlights: string[];
  source: 'osrm' | 'corridor-fallback';
}

export interface SafeHaven {
  id: string;
  name: string;
  category: 'police' | 'hospital' | 'transit' | 'pharmacy' | 'verified_stay';
  lat: number;
  lng: number;
  address: string;
  open24x7: boolean;
  distanceMeters?: number;
}

export interface VerifiedStay {
  id: string;
  name: string;
  propertyType: 'Women-Only Co-Living' | 'Verified Boutique Suite' | 'Working Women Hostel' | 'Secure Studio';
  neighborhood: string;
  address: string;
  lat: number;
  lng: number;
  nightlyRate: number;
  monthlyRate: number;
  safetyScore: number;
  availableRooms: number;
  imageUrl: string;
  verifiedFeatures: string[];
  auditSummary: string;
  nearestTransitMeters: number;
  distanceMeters?: number;
}

export interface EmergencyContact {
  id: string;
  ownerId: string;
  name: string;
  relationship: string;
  phone: string;
  email?: string;
  notifyOnSos: boolean;
  notifyOnTrip: boolean;
}

export interface SafetyTripRecord {
  id: string;
  ownerId: string;
  shareCode: string;
  originLabel: string;
  destinationLabel: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  currentLat: number;
  currentLng: number;
  routeType: RouteType;
  safetyScore: number;
  etaMinutes: number;
  deviationMeters: number;
  status: TripStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveSharePayload {
  shareCode: string;
  tripId?: string;
  firstName: string;
  originLabel?: string;
  destinationLabel: string;
  currentLat: number;
  currentLng: number;
  destLat: number;
  destLng: number;
  routeCoordinates?: LatLng[];
  safetyScore: number;
  etaMinutes: number;
  deviationMeters: number;
  speedKmh?: number;
  status: TripStatus;
  lastCheckInAt?: string;
  updatedAt: string;
}

export interface SosAlertRecord {
  id: string;
  ownerId: string;
  tripId?: string;
  lat: number;
  lng: number;
  addressLabel: string;
  reason: string;
  status: 'active' | 'acknowledged' | 'resolved';
  notifiedCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StayBookingRecord {
  id: string;
  ownerId: string;
  stayId: string;
  stayName: string;
  neighborhood: string;
  checkInDate: string;
  nights: number;
  nightlyRate: number;
  status: 'confirmed' | 'checked_in' | 'completed' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiSafetyBriefing {
  overallAssessment: string;
  riskLevel: 'Low' | 'Moderate' | 'Elevated';
  keyPrecautions: string[];
  recommendedCheckInMinutes: number;
  nearestSafeHavenTip: string;
}

export interface GeocodeResult {
  label: string;
  shortName: string;
  lat: number;
  lng: number;
}
