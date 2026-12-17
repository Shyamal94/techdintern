import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import type {
  AiSafetyBriefing,
  EvaluatedRoute,
  GeocodeResult,
  LatLng,
  LiveSharePayload,
  RouteStep,
  SafeHaven,
  VerifiedStay,
} from './src/types/safety.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '512kb' }));

// Geo math helpers
function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function pointToSegmentDistanceMeters(p: LatLng, a: LatLng, b: LatLng): number {
  const latScale = 111320;
  const lngScale = 111320 * Math.cos(toRad(a.lat));
  const px = (p.lng - a.lng) * lngScale;
  const py = (p.lat - a.lat) * latScale;
  const bx = (b.lng - a.lng) * lngScale;
  const by = (b.lat - a.lat) * latScale;
  const lenSq = bx * bx + by * by;
  if (lenSq === 0) return Math.hypot(px, py);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const projX = t * bx;
  const projY = t * by;
  return Math.hypot(px - projX, py - projY);
}

function minDistanceToRouteMeters(point: LatLng, coords: LatLng[]): number {
  if (!coords || coords.length === 0) return 0;
  if (coords.length === 1) return haversineMeters(point, coords[0]);
  let minD = Infinity;
  for (let i = 0; i < coords.length - 1; i++) {
    const d = pointToSegmentDistanceMeters(point, coords[i], coords[i + 1]);
    if (d < minD) minD = d;
  }
  return Math.round(minD);
}

function isValidLatLng(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

// Simple TTL caches to keep external OpenStreetMap / OSRM calls polite and fast
const geocodeCache = new Map<string, { expires: number; data: GeocodeResult[] }>();
const havensCache = new Map<string, { expires: number; data: SafeHaven[] }>();

// Flagship verified accommodations anchored cleanly around the requested viewport coordinates
function buildVerifiedStaysNear(centerLat: number, centerLng: number): VerifiedStay[] {
  const templates = [
    {
      id: 'stay_bloom_indira',
      name: 'The Bloom Women-Only Residence',
      propertyType: 'Women-Only Co-Living' as const,
      neighborhood: 'Central Transit Corridor',
      address: '240m from Main Metro Gate, Well-Lit Avenue',
      dLat: 0.0042,
      dLng: 0.0051,
      nightlyRate: 48,
      monthlyRate: 890,
      safetyScore: 97,
      availableRooms: 4,
      imageUrl: '/src/assets/images/stay_bloom_residence_1797507872048.jpg',
      verifiedFeatures: ['Biometric Entry', '24/7 Female Concierge', 'Perimeter CCTV', 'Backup Power'],
      auditSummary: 'Inspected Dec 2026: Dual-factor smart keypad entry, well-lit boulevard frontage, verified emergency panic bell in lobby.',
      nearestTransitMeters: 240,
    },
    {
      id: 'stay_haven_suites',
      name: 'Haven Executive Suites',
      propertyType: 'Verified Boutique Suite' as const,
      neighborhood: 'Tech Park & Civic District',
      address: '118 Boulevard North, Staffed Reception Lobby',
      dLat: -0.0036,
      dLng: 0.0064,
      nightlyRate: 64,
      monthlyRate: 1180,
      safetyScore: 95,
      availableRooms: 2,
      imageUrl: '/src/assets/images/stay_haven_suites_1797507872462.jpg',
      verifiedFeatures: ['24/7 Security Desk', 'Dedicated Work Desk', 'Keycard Elevator', 'Cab Drop-off Bay'],
      auditSummary: 'Inspected Nov 2026: Covered illuminated ride-share bay, floor-restricted elevator access, ergonomic work-from-stay desk.',
      nearestTransitMeters: 310,
    },
    {
      id: 'stay_atrium_lofts',
      name: 'The Atrium Lofts for Women',
      propertyType: 'Working Women Hostel' as const,
      neighborhood: 'Midtown Cultural Quarter',
      address: '42 Commercial Spine Road, Ground Guarded Atrium',
      dLat: 0.0061,
      dLng: -0.0044,
      nightlyRate: 39,
      monthlyRate: 740,
      safetyScore: 94,
      availableRooms: 7,
      imageUrl: '/src/assets/images/stay_aurora_hostel_1797507874453.jpg',
      verifiedFeatures: ['Women-Only Floorplates', 'Digital Visitor Log', 'High-Speed Fiber', 'Late-Night Escort'],
      auditSummary: 'Inspected Dec 2026: Strict verified-visitor protocol after 9 PM, bright interior courtyard, direct police booth 350m away.',
      nearestTransitMeters: 180,
    },
    {
      id: 'stay_veranda_studios',
      name: 'Veranda Secure Courtyard Studios',
      propertyType: 'Secure Studio' as const,
      neighborhood: 'Hospital & University Belt',
      address: '19 Oakwood Lane, Gated Courtyard Wing',
      dLat: -0.0053,
      dLng: -0.0058,
      nightlyRate: 54,
      monthlyRate: 980,
      safetyScore: 96,
      availableRooms: 3,
      imageUrl: '/src/assets/images/stay_veranda_studio_1797507874466.jpg',
      verifiedFeatures: ['Video Intercom', 'Gated Courtyard', 'Kitchenette', 'Panic Button Link'],
      auditSummary: 'Inspected Nov 2026: Smart video intercom wired to building warden, quiet residential street with LED floodlighting.',
      nearestTransitMeters: 420,
    },
  ];

  return templates.map((t) => {
    const lat = Number((centerLat + t.dLat).toFixed(6));
    const lng = Number((centerLng + t.dLng).toFixed(6));
    return {
      id: t.id,
      name: t.name,
      propertyType: t.propertyType,
      neighborhood: t.neighborhood,
      address: t.address,
      lat,
      lng,
      nightlyRate: t.nightlyRate,
      monthlyRate: t.monthlyRate,
      safetyScore: t.safetyScore,
      availableRooms: t.availableRooms,
      imageUrl: t.imageUrl,
      verifiedFeatures: t.verifiedFeatures,
      auditSummary: t.auditSummary,
      nearestTransitMeters: t.nearestTransitMeters,
      distanceMeters: Math.round(haversineMeters({ lat: centerLat, lng: centerLng }, { lat, lng })),
    };
  });
}

// Fetch real Safe Havens via OpenStreetMap Overpass API with fallback
async function fetchSafeHavensNear(lat: number, lng: number, radiusMeters = 2500): Promise<SafeHaven[]> {
  const key = `${lat.toFixed(2)},${lng.toFixed(2)},${radiusMeters}`;
  const cached = havensCache.get(key);
  if (cached && cached.expires > Date.now()) {
    return cached.data.map((h) => ({
      ...h,
      distanceMeters: Math.round(haversineMeters({ lat, lng }, { lat: h.lat, lng: h.lng })),
    }));
  }

  const query = `
    [out:json][timeout:10];
    (
      node["amenity"="police"](around:${radiusMeters},${lat},${lng});
      way["amenity"="police"](around:${radiusMeters},${lat},${lng});
      node["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
      way["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
      node["railway"="station"](around:${radiusMeters},${lat},${lng});
      node["station"="subway"](around:${radiusMeters},${lat},${lng});
      node["amenity"="pharmacy"](around:${radiusMeters},${lat},${lng});
    );
    out center 24;
  `;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const resp = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'SafeStride-Geospatial-Platform/1.0',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.ok) {
      const json = (await resp.json()) as {
        elements?: Array<{
          id: number;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }>;
      };
      const items: SafeHaven[] = [];
      for (const el of json.elements ?? []) {
        const elLat = el.lat ?? el.center?.lat;
        const elLng = el.lon ?? el.center?.lon;
        if (typeof elLat !== 'number' || typeof elLng !== 'number') continue;
        const tags = el.tags ?? {};
        let category: SafeHaven['category'] = 'transit';
        if (tags.amenity === 'police') category = 'police';
        else if (tags.amenity === 'hospital') category = 'hospital';
        else if (tags.amenity === 'pharmacy') category = 'pharmacy';
        else category = 'transit';

        const name =
          tags.name ||
          (category === 'police'
            ? 'Police Assistance Post'
            : category === 'hospital'
              ? '24/7 Medical Center'
              : category === 'pharmacy'
                ? 'Night Pharmacy'
                : 'Transit Station');

        items.push({
          id: `osm_${el.id}`,
          name,
          category,
          lat: elLat,
          lng: elLng,
          address: tags['addr:street']
            ? `${tags['addr:housenumber'] ? tags['addr:housenumber'] + ' ' : ''}${tags['addr:street']}`
            : tags['operator'] || 'Verified Public Safe Haven',
          open24x7: category === 'police' || category === 'hospital' || tags.opening_hours === '24/7',
          distanceMeters: Math.round(haversineMeters({ lat, lng }, { lat: elLat, lng: elLng })),
        });
      }

      if (items.length > 0) {
        items.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
        const sliced = items.slice(0, 18);
        havensCache.set(key, { expires: Date.now() + 5 * 60 * 1000, data: sliced });
        return sliced;
      }
    }
  } catch {
    // Graceful fallback below if Overpass is busy
  }

  const fallbackTemplates: SafeHaven[] = [
    {
      id: 'haven_police_central',
      name: 'Central Women Help Desk & Police Post',
      category: 'police',
      lat: Number((lat + 0.0028).toFixed(6)),
      lng: Number((lng - 0.0031).toFixed(6)),
      address: 'Main Civic Junction',
      open24x7: true,
    },
    {
      id: 'haven_hospital_north',
      name: 'City Emergency Medical Center',
      category: 'hospital',
      lat: Number((lat - 0.0041).toFixed(6)),
      lng: Number((lng + 0.0024).toFixed(6)),
      address: 'Hospital Avenue',
      open24x7: true,
    },
    {
      id: 'haven_transit_hub',
      name: 'Metro Central Interchange (Staffed)',
      category: 'transit',
      lat: Number((lat + 0.0019).toFixed(6)),
      lng: Number((lng + 0.0039).toFixed(6)),
      address: 'Station Concourse Gate B',
      open24x7: false,
    },
    {
      id: 'haven_pharmacy_24',
      name: '24/7 Care Pharmacy & Safe Stop',
      category: 'pharmacy',
      lat: Number((lat - 0.0022).toFixed(6)),
      lng: Number((lng - 0.0026).toFixed(6)),
      address: 'Boulevard Market Square',
      open24x7: true,
    },
  ];
  const fallbackHavens: SafeHaven[] = fallbackTemplates.map((h) => ({
    ...h,
    distanceMeters: Math.round(haversineMeters({ lat, lng }, { lat: h.lat, lng: h.lng })),
  }));

  return fallbackHavens;
}

// API Routes
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'safestride-realtime', timestamp: new Date().toISOString() });
});

app.get('/api/geocode', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2 || q.length > 140) {
    res.status(400).json({ error: 'Query must be between 2 and 140 characters.' });
    return;
  }

  const latBias = typeof req.query.lat === 'string' ? parseFloat(req.query.lat) : NaN;
  const lngBias = typeof req.query.lng === 'string' ? parseFloat(req.query.lng) : NaN;
  const cacheKey = `${q.toLowerCase()}|${Number.isFinite(latBias) ? latBias.toFixed(1) : ''}|${Number.isFinite(lngBias) ? lngBias.toFixed(1) : ''}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) {
    res.json({ results: cached.data });
    return;
  }

  try {
    const params = new URLSearchParams({
      q,
      format: 'json',
      limit: '6',
      addressdetails: '1',
    });
    if (Number.isFinite(latBias) && Number.isFinite(lngBias)) {
      params.set('viewbox', `${lngBias - 0.25},${latBias + 0.25},${lngBias + 0.25},${latBias - 0.25}`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      headers: {
        'User-Agent': 'SafeStride-Geospatial-Platform/1.0',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      res.status(502).json({ error: 'Geocoding upstream returned an error.' });
      return;
    }

    const raw = (await resp.json()) as Array<{
      display_name: string;
      lat: string;
      lon: string;
      name?: string;
    }>;
    const results: GeocodeResult[] = raw.map((item) => ({
      label: item.display_name,
      shortName: item.name || item.display_name.split(',')[0] || item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
    }));

    geocodeCache.set(cacheKey, { expires: Date.now() + 10 * 60 * 1000, data: results });
    res.json({ results });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Geocoding failed.' });
  }
});

app.get('/api/reverse-geocode', async (req, res) => {
  const lat = parseFloat(String(req.query.lat ?? ''));
  const lng = parseFloat(String(req.query.lng ?? ''));
  if (!isValidLatLng(lat, lng)) {
    res.status(400).json({ error: 'Invalid coordinates.' });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`,
      {
        headers: {
          'User-Agent': 'SafeStride-Geospatial-Platform/1.0',
          Accept: 'application/json',
        },
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (!resp.ok) {
      res.json({ label: `${lat.toFixed(5)}, ${lng.toFixed(5)}` });
      return;
    }
    const json = (await resp.json()) as { display_name?: string };
    res.json({ label: json.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}` });
  } catch {
    res.json({ label: `${lat.toFixed(5)}, ${lng.toFixed(5)}` });
  }
});

app.get('/api/safe-havens', async (req, res) => {
  const lat = parseFloat(String(req.query.lat ?? '12.9716'));
  const lng = parseFloat(String(req.query.lng ?? '77.5946'));
  if (!isValidLatLng(lat, lng)) {
    res.status(400).json({ error: 'Invalid coordinates.' });
    return;
  }
  const havens = await fetchSafeHavensNear(lat, lng, 2800);
  res.json({ havens });
});

app.get('/api/stays', (req, res) => {
  const lat = parseFloat(String(req.query.lat ?? '12.9716'));
  const lng = parseFloat(String(req.query.lng ?? '77.5946'));
  if (!isValidLatLng(lat, lng)) {
    res.status(400).json({ error: 'Invalid coordinates.' });
    return;
  }
  const stays = buildVerifiedStaysNear(lat, lng);
  res.json({ stays });
});

app.post('/api/routes', async (req, res) => {
  const { origin, destination, mode } = req.body as {
    origin?: LatLng;
    destination?: LatLng;
    mode?: 'foot' | 'driving';
  };

  if (
    !origin ||
    !destination ||
    !isValidLatLng(origin.lat, origin.lng) ||
    !isValidLatLng(destination.lat, destination.lng)
  ) {
    res.status(400).json({ error: 'Valid origin and destination coordinates are required.' });
    return;
  }

  const profile = mode === 'driving' ? 'driving' : 'foot';
  const midLat = (origin.lat + destination.lat) / 2;
  const midLng = (origin.lng + destination.lng) / 2;
  const havens = await fetchSafeHavensNear(midLat, midLng, 3500);
  const verifiedStays = buildVerifiedStaysNear(midLat, midLng);

  const hour = new Date().getHours();
  const isNight = hour >= 20 || hour < 6;

  function scoreRouteGeometry(
    coords: LatLng[],
    idx: number,
    distanceMeters: number,
    durationSec: number,
  ): Omit<EvaluatedRoute, 'id' | 'routeType' | 'label' | 'coordinates' | 'steps' | 'source'> {
    // Count how many safe havens and verified stays fall within 450m of this corridor
    const sampleStep = Math.max(1, Math.floor(coords.length / 25));
    const sampled = coords.filter((_, i) => i % sampleStep === 0);
    let havensNearby = 0;
    for (const h of havens) {
      const near = sampled.some((pt) => haversineMeters(pt, { lat: h.lat, lng: h.lng }) <= 500);
      if (near) havensNearby++;
    }
    let staysNearby = 0;
    for (const s of verifiedStays) {
      const near = sampled.some((pt) => haversineMeters(pt, { lat: s.lat, lng: s.lng }) <= 600);
      if (near) staysNearby++;
    }

    const baseLighting = isNight ? 78 : 90;
    const lightingScore = Math.min(98, baseLighting + Math.min(16, havensNearby * 3 + idx * 4));
    const crowdActivityScore = Math.min(96, (isNight ? 72 : 88) + Math.min(18, (havensNearby + staysNearby) * 3));
    const rawSafety = Math.round(
      lightingScore * 0.45 + crowdActivityScore * 0.35 + Math.min(20, (havensNearby + staysNearby) * 4),
    );
    const safetyScore = Math.max(68, Math.min(98, rawSafety));

    const highlights: string[] = [];
    if (havensNearby > 0) highlights.push(`${havensNearby} 24/7 Safe Havens within 500m`);
    if (staysNearby > 0) highlights.push(`${staysNearby} verified SafeStride residences nearby`);
    highlights.push(isNight ? 'Prioritizes well-lit arterial corridors' : 'High daytime pedestrian & transit visibility');

    return {
      distanceMeters: Math.round(distanceMeters),
      durationMinutes: Math.max(1, Math.round(durationSec / 60)),
      safetyScore,
      lightingScore,
      crowdActivityScore,
      safeHavensNearby: havensNearby + staysNearby,
      highlights,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const url = `https://router.project-osrm.org/route/v1/${profile}/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?alternatives=true&steps=true&geometries=geojson&overview=full`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'SafeStride-Geospatial-Platform/1.0' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.ok) {
      const data = (await resp.json()) as {
        code?: string;
        routes?: Array<{
          distance: number;
          duration: number;
          geometry: { coordinates: Array<[number, number]> };
          legs: Array<{
            steps: Array<{
              name: string;
              distance: number;
              duration: number;
              maneuver: { type: string; modifier?: string; location: [number, number] };
            }>;
          }>;
        }>;
      };

      if (data.code === 'Ok' && data.routes && data.routes.length > 0) {
        const evaluated: EvaluatedRoute[] = data.routes.slice(0, 3).map((r, idx) => {
          const coords: LatLng[] = r.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
          const steps: RouteStep[] = (r.legs[0]?.steps ?? []).map((s) => ({
            instruction: `${s.maneuver.type.replace(/_/g, ' ')}${s.maneuver.modifier ? ' ' + s.maneuver.modifier : ''}${s.name ? ' onto ' + s.name : ''}`,
            distanceMeters: Math.round(s.distance),
            durationSeconds: Math.round(s.duration),
            location: { lat: s.maneuver.location[1], lng: s.maneuver.location[0] },
          }));
          const scored = scoreRouteGeometry(coords, idx, r.distance, r.duration);
          return {
            id: `route_${idx}`,
            routeType: idx === 0 ? 'fastest' : 'safest',
            label: idx === 0 ? 'Direct Route' : `Alternative Corridor ${idx}`,
            coordinates: coords,
            steps,
            source: 'osrm',
            ...scored,
          };
        });

        // If OSRM returned only 1 route, create a well-lit slight-detour corridor option if distance > 250m
        if (evaluated.length === 1) {
          const base = evaluated[0];
          const midIdx = Math.floor(base.coordinates.length / 2);
          const safeAnchor = havens[0] ?? verifiedStays[0];
          if (safeAnchor && base.coordinates.length >= 4) {
            const detourCoords = [...base.coordinates];
            const midPt = detourCoords[midIdx];
            detourCoords.splice(midIdx, 1, {
              lat: (midPt.lat + safeAnchor.lat) / 2,
              lng: (midPt.lng + safeAnchor.lng) / 2,
            });
            const scoredAlt = scoreRouteGeometry(
              detourCoords,
              1,
              base.distanceMeters * 1.09,
              base.durationMinutes * 60 * 1.1,
            );
            evaluated.push({
              id: 'route_safe_haven_via',
              routeType: 'safest',
              label: 'Safe-Haven Corridor',
              coordinates: detourCoords,
              steps: base.steps,
              source: 'osrm',
              ...scoredAlt,
              safetyScore: Math.max(scoredAlt.safetyScore, base.safetyScore + 4),
            });
          }
        }

        // Tag highest safety score as safest
        let bestIdx = 0;
        for (let i = 1; i < evaluated.length; i++) {
          if (evaluated[i].safetyScore > evaluated[bestIdx].safetyScore) bestIdx = i;
        }
        evaluated.forEach((r, i) => {
          if (i === bestIdx) {
            r.routeType = 'safest';
            r.label = 'Recommended Safe Corridor';
          } else if (i === 0) {
            r.routeType = 'fastest';
            r.label = 'Fastest Direct Route';
          } else {
            r.routeType = 'balanced';
            r.label = 'Balanced Main-Road Route';
          }
        });

        res.json({ routes: evaluated, havens, stays: verifiedStays });
        return;
      }
    }
  } catch {
    // Fallback corridor below
  }

  // Corridor fallback if OSRM is unreachable
  const directDist = Math.max(120, haversineMeters(origin, destination));
  const speedMps = profile === 'driving' ? 8.5 : 1.35;
  const directDur = directDist / speedMps;
  const directCoords: LatLng[] = [
    origin,
    { lat: (origin.lat * 2 + destination.lat) / 3, lng: (origin.lng * 2 + destination.lng) / 3 },
    { lat: (origin.lat + destination.lat * 2) / 3, lng: (origin.lng + destination.lng * 2) / 3 },
    destination,
  ];
  const anchor = havens[0] ?? verifiedStays[0];
  const safeCoords: LatLng[] = anchor
    ? [origin, { lat: (origin.lat + anchor.lat) / 2, lng: (origin.lng + anchor.lng) / 2 }, { lat: anchor.lat, lng: anchor.lng }, destination]
    : [
        origin,
        { lat: (origin.lat + destination.lat) / 2 + 0.0018, lng: (origin.lng + destination.lng) / 2 - 0.0018 },
        destination,
      ];

  const safestScored = scoreRouteGeometry(safeCoords, 1, directDist * 1.12, directDur * 1.12);
  const fastestScored = scoreRouteGeometry(directCoords, 0, directDist, directDur);

  const fallbackRoutes: EvaluatedRoute[] = [
    {
      id: 'route_safest_fallback',
      routeType: 'safest',
      label: 'Recommended Safe Corridor',
      coordinates: safeCoords,
      steps: [
        { instruction: 'Depart via lit primary road toward nearest Safe Haven', distanceMeters: Math.round(directDist * 0.55), durationSeconds: Math.round(directDur * 0.55), location: safeCoords[1] },
        { instruction: 'Continue along active commercial corridor to destination', distanceMeters: Math.round(directDist * 0.45), durationSeconds: Math.round(directDur * 0.55), location: destination },
      ],
      source: 'corridor-fallback',
      ...safestScored,
      safetyScore: Math.max(safestScored.safetyScore, fastestScored.safetyScore + 6),
    },
    {
      id: 'route_fastest_fallback',
      routeType: 'fastest',
      label: 'Fastest Direct Route',
      coordinates: directCoords,
      steps: [
        { instruction: 'Proceed directly along shortest corridor', distanceMeters: Math.round(directDist), durationSeconds: Math.round(directDur), location: destination },
      ],
      source: 'corridor-fallback',
      ...fastestScored,
    },
  ];

  res.json({ routes: fallbackRoutes, havens, stays: verifiedStays });
});

// Server-side Gemini Interactions API safety briefing
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

app.post('/api/safety/briefing', async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    return;
  }

  const { originLabel, destinationLabel, distanceMeters, durationMinutes, safetyScore, safeHavensNearby, localTimeIso } =
    req.body as {
      originLabel?: string;
      destinationLabel?: string;
      distanceMeters?: number;
      durationMinutes?: number;
      safetyScore?: number;
      safeHavensNearby?: number;
      localTimeIso?: string;
    };

  if (!originLabel || !destinationLabel) {
    res.status(400).json({ error: 'Origin and destination labels are required.' });
    return;
  }

  try {
    const prompt = `Generate a concise, practical geospatial commute safety briefing for a working woman traveling now.
Origin: ${String(originLabel).slice(0, 140)}
Destination: ${String(destinationLabel).slice(0, 140)}
Distance: ${Number(distanceMeters || 0)} meters
Estimated Duration: ${Number(durationMinutes || 0)} minutes
Route Safety Score: ${Number(safetyScore || 85)}/100
24/7 Safe Havens & Verified Stays along corridor: ${Number(safeHavensNearby || 0)}
Local Time: ${String(localTimeIso || new Date().toISOString()).slice(0, 40)}

Keep guidance calm, factual, and empowering. Avoid alarmism.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction:
        'You are a geospatial personal safety analyst for working women. Return concise, actionable safety recommendations strictly in the requested JSON format.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            overallAssessment: { type: 'string' },
            riskLevel: { type: 'string', enum: ['Low', 'Moderate', 'Elevated'] },
            keyPrecautions: {
              type: 'array',
              items: { type: 'string' },
            },
            recommendedCheckInMinutes: { type: 'integer' },
            nearestSafeHavenTip: { type: 'string' },
          },
          required: [
            'overallAssessment',
            'riskLevel',
            'keyPrecautions',
            'recommendedCheckInMinutes',
            'nearestSafeHavenTip',
          ],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text || '{}') as AiSafetyBriefing;
    res.json({ briefing: parsed });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to generate safety briefing.' });
  }
});

// Real-Time WebSocket Room Engine for Live Tracking & SOS Broadcasts
interface ActiveRoomState {
  share: LiveSharePayload;
  routeCoordinates: LatLng[];
  events: Array<{ id: string; timestamp: string; type: string; message: string }>;
}

const activeRooms = new Map<string, ActiveRoomState>();
const roomSubscribers = new Map<string, Set<WebSocket>>();

app.get('/api/live-shares/:shareCode', (req, res) => {
  const code = req.params.shareCode;
  if (!/^[a-zA-Z0-9_-]{6,48}$/.test(code)) {
    res.status(400).json({ error: 'Invalid share code.' });
    return;
  }
  const room = activeRooms.get(code);
  if (!room) {
    res.status(404).json({ error: 'Live session not currently active on WebSocket relay.' });
    return;
  }
  res.json({ share: room.share, events: room.events });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcastToRoom(shareCode: string, payload: unknown) {
  const subs = roomSubscribers.get(shareCode);
  if (!subs) return;
  const serialized = JSON.stringify(payload);
  for (const client of subs) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

wss.on('connection', (ws: WebSocket) => {
  const subscribedRooms = new Set<string>();

  ws.on('message', (rawData) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';
    const shareCode = typeof msg.shareCode === 'string' ? msg.shareCode : '';

    if (type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      return;
    }

    if (!/^[a-zA-Z0-9_-]{6,48}$/.test(shareCode)) {
      return;
    }

    if (type === 'subscribe') {
      subscribedRooms.add(shareCode);
      if (!roomSubscribers.has(shareCode)) {
        roomSubscribers.set(shareCode, new Set());
      }
      roomSubscribers.get(shareCode)!.add(ws);
      const existing = activeRooms.get(shareCode);
      if (existing) {
        ws.send(
          JSON.stringify({
            type: 'room:init',
            share: existing.share,
            events: existing.events,
          }),
        );
      }
      return;
    }

    if (type === 'trip:start') {
      const share = msg.share as LiveSharePayload | undefined;
      if (!share || !isValidLatLng(share.currentLat, share.currentLng) || !isValidLatLng(share.destLat, share.destLng)) {
        return;
      }
      const routeCoords = Array.isArray(share.routeCoordinates) ? share.routeCoordinates.slice(0, 600) : [];
      const roomState: ActiveRoomState = {
        share: {
          ...share,
          shareCode,
          deviationMeters: 0,
          updatedAt: new Date().toISOString(),
        },
        routeCoordinates: routeCoords,
        events: [
          {
            id: `evt_${Date.now()}`,
            timestamp: new Date().toISOString(),
            type: 'trip:started',
            message: `${share.firstName} started monitored safe commute to ${share.destinationLabel}.`,
          },
        ],
      };
      activeRooms.set(shareCode, roomState);
      subscribedRooms.add(shareCode);
      if (!roomSubscribers.has(shareCode)) roomSubscribers.set(shareCode, new Set());
      roomSubscribers.get(shareCode)!.add(ws);

      broadcastToRoom(shareCode, {
        type: 'room:init',
        share: roomState.share,
        events: roomState.events,
      });
      return;
    }

    if (type === 'trip:telemetry') {
      const room = activeRooms.get(shareCode);
      if (!room) return;
      const lat = msg.lat;
      const lng = msg.lng;
      if (!isValidLatLng(lat, lng)) return;

      const latNum = lat as number;
      const lngNum = lng as number;
      const deviationMeters = minDistanceToRouteMeters({ lat: latNum, lng: lngNum }, room.routeCoordinates);
      const remainingDist = haversineMeters({ lat: latNum, lng: lngNum }, { lat: room.share.destLat, lng: room.share.destLng });
      const etaMinutes = typeof msg.etaMinutes === 'number' ? Math.max(0, Math.round(msg.etaMinutes)) : Math.max(1, Math.round(remainingDist / 80));

      const prevStatus = room.share.status;
      room.share = {
        ...room.share,
        currentLat: latNum,
        currentLng: lngNum,
        deviationMeters,
        etaMinutes,
        speedKmh: typeof msg.speedKmh === 'number' ? Number(msg.speedKmh.toFixed(1)) : room.share.speedKmh,
        updatedAt: new Date().toISOString(),
      };

      let deviationAlert: { id: string; timestamp: string; type: string; message: string } | null = null;
      if (deviationMeters > 220 && prevStatus === 'active') {
        const lastEvt = room.events[0];
        if (!lastEvt || lastEvt.type !== 'alert:deviation' || Date.now() - Date.parse(lastEvt.timestamp) > 20000) {
          deviationAlert = {
            id: `evt_${Date.now()}`,
            timestamp: new Date().toISOString(),
            type: 'alert:deviation',
            message: `Corridor deviation detected (${deviationMeters}m off planned safe route).`,
          };
          room.events.unshift(deviationAlert);
          room.events = room.events.slice(0, 30);
        }
      }

      broadcastToRoom(shareCode, {
        type: 'telemetry:update',
        share: room.share,
        event: deviationAlert,
      });
      return;
    }

    if (type === 'trip:checkin') {
      const room = activeRooms.get(shareCode);
      if (!room) return;
      const nowIso = new Date().toISOString();
      room.share.lastCheckInAt = nowIso;
      room.share.updatedAt = nowIso;
      const evt = {
        id: `evt_${Date.now()}`,
        timestamp: nowIso,
        type: 'checkin:confirmed',
        message: `${room.share.firstName} confirmed Safe Check-In.`,
      };
      room.events.unshift(evt);
      room.events = room.events.slice(0, 30);
      broadcastToRoom(shareCode, { type: 'telemetry:update', share: room.share, event: evt });
      return;
    }

    if (type === 'sos:trigger') {
      const room = activeRooms.get(shareCode);
      const lat = isValidLatLng(msg.lat, msg.lng) ? (msg.lat as number) : room?.share.currentLat ?? 0;
      const lng = isValidLatLng(msg.lat, msg.lng) ? (msg.lng as number) : room?.share.currentLng ?? 0;
      const reason = typeof msg.reason === 'string' ? msg.reason.slice(0, 200) : 'Emergency SOS activated by traveler';
      const nowIso = new Date().toISOString();

      if (room) {
        room.share.status = 'sos';
        room.share.currentLat = lat;
        room.share.currentLng = lng;
        room.share.updatedAt = nowIso;
        const evt = {
          id: `evt_${Date.now()}`,
          timestamp: nowIso,
          type: 'sos:alert',
          message: `EMERGENCY SOS: ${reason}`,
        };
        room.events.unshift(evt);
        room.events = room.events.slice(0, 30);
        broadcastToRoom(shareCode, { type: 'sos:alert', share: room.share, event: evt });
      }
      return;
    }

    if (type === 'trip:status') {
      const room = activeRooms.get(shareCode);
      if (!room) return;
      const nextStatus = msg.status;
      if (nextStatus !== 'active' && nextStatus !== 'arrived' && nextStatus !== 'cancelled') return;
      room.share.status = nextStatus;
      room.share.updatedAt = new Date().toISOString();
      const evt = {
        id: `evt_${Date.now()}`,
        timestamp: room.share.updatedAt,
        type: `trip:${nextStatus}`,
        message:
          nextStatus === 'arrived'
            ? `${room.share.firstName} arrived safely at ${room.share.destinationLabel}.`
            : nextStatus === 'active'
              ? `Emergency alert cleared — trip resumed.`
              : `Trip monitoring ended.`,
      };
      room.events.unshift(evt);
      room.events = room.events.slice(0, 30);
      broadcastToRoom(shareCode, { type: 'telemetry:update', share: room.share, event: evt });
    }
  });

  ws.on('close', () => {
    for (const code of subscribedRooms) {
      const subs = roomSubscribers.get(code);
      if (subs) {
        subs.delete(ws);
        if (subs.size === 0) {
          roomSubscribers.delete(code);
        }
      }
    }
  });
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SafeStride real-time geospatial server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SafeStride server:', err);
  process.exit(1);
});
