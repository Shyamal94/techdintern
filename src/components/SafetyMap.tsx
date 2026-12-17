import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { EvaluatedRoute, LatLng, SafeHaven, VerifiedStay } from '../types/safety';

interface SafetyMapProps {
  center: LatLng;
  livePosition: LatLng;
  origin?: LatLng | null;
  destination?: LatLng | null;
  routes: EvaluatedRoute[];
  selectedRouteId: string | null;
  havens: SafeHaven[];
  stays: VerifiedStay[];
  showHavens: boolean;
  showStays: boolean;
  isSosActive: boolean;
  deviationMeters: number;
  onSelectRoute: (routeId: string) => void;
  onMapPickDestination: (coords: LatLng) => void;
  onSelectStay: (stay: VerifiedStay) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function SafetyMap({
  center,
  livePosition,
  origin,
  destination,
  routes,
  selectedRouteId,
  havens,
  stays,
  showHavens,
  showStays,
  isSosActive,
  deviationMeters,
  onSelectRoute,
  onMapPickDestination,
  onSelectStay,
}: SafetyMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<{
    routesGroup: L.LayerGroup;
    havensGroup: L.LayerGroup;
    staysGroup: L.LayerGroup;
    liveGroup: L.LayerGroup;
  } | null>(null);

  const onMapPickRef = useRef(onMapPickDestination);
  onMapPickRef.current = onMapPickDestination;

  const onSelectRouteRef = useRef(onSelectRoute);
  onSelectRouteRef.current = onSelectRoute;

  const onSelectStayRef = useRef(onSelectStay);
  onSelectStayRef.current = onSelectStay;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 14,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);

    const routesGroup = L.layerGroup().addTo(map);
    const havensGroup = L.layerGroup().addTo(map);
    const staysGroup = L.layerGroup().addTo(map);
    const liveGroup = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapPickRef.current({ lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) });
    });

    mapRef.current = map;
    layersRef.current = { routesGroup, havensGroup, staysGroup, liveGroup };

    return () => {
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
    };
  }, []);

  // Re-center when center prop changes significantly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const currentCenter = map.getCenter();
    const dist = currentCenter.distanceTo([center.lat, center.lng]);
    if (dist > 350) {
      map.flyTo([center.lat, center.lng], Math.max(map.getZoom(), 14), { duration: 0.7 });
    }
  }, [center.lat, center.lng]);

  // Render evaluated routes
  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    if (!map || !layers) return;

    layers.routesGroup.clearLayers();

    routes.forEach((route) => {
      const isSelected = route.id === selectedRouteId;
      const latlngs: L.LatLngExpression[] = route.coordinates.map((c) => [c.lat, c.lng]);
      if (latlngs.length < 2) return;

      const color =
        route.routeType === 'safest'
          ? isSelected
            ? '#0f766e'
            : '#14b8a6'
          : isSelected
            ? '#334155'
            : '#94a3b8';

      const polyline = L.polyline(latlngs, {
        color,
        weight: isSelected ? 6 : 4,
        opacity: isSelected ? 0.92 : 0.55,
        dashArray: route.routeType === 'safest' ? undefined : '8 6',
      }).addTo(layers.routesGroup);

      polyline.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectRouteRef.current(route.id);
      });

      polyline.bindTooltip(
        `${escapeHtml(route.label)} · Safety ${route.safetyScore}/100 · ${route.durationMinutes} min`,
        { sticky: true },
      );
    });

    if (origin) {
      L.circleMarker([origin.lat, origin.lng], {
        radius: 7,
        color: '#0f172a',
        weight: 2.5,
        fillColor: '#ffffff',
        fillOpacity: 1,
      })
        .bindTooltip('Origin', { direction: 'top' })
        .addTo(layers.routesGroup);
    }

    if (destination) {
      const destIcon = L.divIcon({
        className: 'safestride-dest-pin',
        html: `<div style="width:26px;height:26px;border-radius:9999px;background:#0f172a;border:3px solid #ffffff;box-shadow:0 4px 10px rgba(15,23,42,0.35);display:flex;align-items:center;justify-content:center;color:#fff;font-size:11px;font-weight:700;">B</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      L.marker([destination.lat, destination.lng], { icon: destIcon })
        .bindTooltip('Destination', { direction: 'top' })
        .addTo(layers.routesGroup);
    }

    if (routes.length > 0 && selectedRouteId) {
      const active = routes.find((r) => r.id === selectedRouteId) ?? routes[0];
      if (active.coordinates.length >= 2) {
        const bounds = L.latLngBounds(active.coordinates.map((c) => [c.lat, c.lng]));
        map.fitBounds(bounds, { padding: [55, 55], maxZoom: 15 });
      }
    }
  }, [routes, selectedRouteId, origin, destination]);

  // Render Safe Havens
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.havensGroup.clearLayers();
    if (!showHavens) return;

    havens.forEach((haven) => {
      const badgeColor =
        haven.category === 'police'
          ? '#1d4ed8'
          : haven.category === 'hospital'
            ? '#dc2626'
            : haven.category === 'pharmacy'
              ? '#0f766e'
              : '#475569';
      const symbol =
        haven.category === 'police'
          ? 'P'
          : haven.category === 'hospital'
            ? 'H'
            : haven.category === 'pharmacy'
              ? '+'
              : 'T';

      const icon = L.divIcon({
        className: 'safestride-haven-pin',
        html: `<div style="width:24px;height:24px;border-radius:7px;background:${badgeColor};border:2px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.25);display:flex;align-items:center;justify-content:center;color:#ffffff;font-size:11px;font-weight:700;font-family:'Plus Jakarta Sans',sans-serif;">${symbol}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const marker = L.marker([haven.lat, haven.lng], { icon }).addTo(layers.havensGroup);
      marker.bindPopup(
        `<div style="min-width:190px">
          <div style="font-size:11px;font-weight:600;color:${badgeColor};text-transform:uppercase;letter-spacing:0.04em;">${escapeHtml(haven.category)} ${haven.open24x7 ? '· 24/7' : ''}</div>
          <div style="font-size:14px;font-weight:700;color:#0f172a;margin-top:2px;">${escapeHtml(haven.name)}</div>
          <div style="font-size:12px;color:#475569;margin-top:4px;">${escapeHtml(haven.address)}</div>
          ${typeof haven.distanceMeters === 'number' ? `<div style="font-size:12px;font-weight:600;color:#0f766e;margin-top:6px;">${haven.distanceMeters}m away</div>` : ''}
        </div>`,
      );
    });
  }, [havens, showHavens]);

  // Render Verified Stays
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.staysGroup.clearLayers();
    if (!showStays) return;

    stays.forEach((stay) => {
      const icon = L.divIcon({
        className: 'safestride-stay-pin',
        html: `<div style="padding:2px 8px;border-radius:8px;background:#0f766e;border:2px solid #ffffff;box-shadow:0 3px 10px rgba(15,23,42,0.28);color:#ffffff;font-size:11px;font-weight:700;white-space:nowrap;">$${stay.nightlyRate} · ${stay.safetyScore}</div>`,
        iconSize: [68, 24],
        iconAnchor: [34, 12],
      });

      const marker = L.marker([stay.lat, stay.lng], { icon }).addTo(layers.staysGroup);
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectStayRef.current(stay);
      });
      marker.bindTooltip(`${escapeHtml(stay.name)} · Safety Audit ${stay.safetyScore}/100`, { direction: 'top' });
    });
  }, [stays, showStays]);

  // Render Live GPS User Marker & Geofence Ring
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.liveGroup.clearLayers();

    const ringColor = isSosActive ? '#dc2626' : deviationMeters > 220 ? '#d97706' : '#0f766e';

    L.circle([livePosition.lat, livePosition.lng], {
      radius: 140,
      color: ringColor,
      weight: 1.5,
      fillColor: ringColor,
      fillOpacity: isSosActive ? 0.2 : 0.08,
    }).addTo(layers.liveGroup);

    const pulseRing = isSosActive
      ? 'box-shadow:0 0 0 8px rgba(220,38,38,0.28), 0 4px 12px rgba(15,23,42,0.35);background:#dc2626;'
      : 'box-shadow:0 0 0 6px rgba(15,118,110,0.22), 0 4px 12px rgba(15,23,42,0.35);background:#0f766e;';

    const liveIcon = L.divIcon({
      className: 'safestride-live-marker',
      html: `<div style="width:18px;height:18px;border-radius:9999px;border:3px solid #ffffff;${pulseRing}"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });

    L.marker([livePosition.lat, livePosition.lng], { icon: liveIcon })
      .bindTooltip(
        isSosActive
          ? 'EMERGENCY SOS ACTIVE'
          : `Live Position (${livePosition.lat.toFixed(4)}, ${livePosition.lng.toFixed(4)})`,
        { direction: 'top' },
      )
      .addTo(layers.liveGroup);
  }, [livePosition.lat, livePosition.lng, isSosActive, deviationMeters]);

  return (
    <div className="relative w-full h-full min-h-[520px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
      <div ref={containerRef} className="w-full h-full min-h-[520px]" />

      {/* Clean Map Legend Bar (bottom-left, subtle single-line surface) */}
      <div className="absolute bottom-3 left-3 z-[400] bg-white/95 backdrop-blur-sm border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700 flex flex-wrap items-center gap-x-4 gap-y-1 shadow-sm">
        <span className="flex items-center gap-1.5 font-medium">
          <span className="inline-block w-3 h-1 bg-teal-700 rounded-full" />
          Safe Corridor
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded bg-blue-700" />
          Police
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded bg-red-600" />
          Hospital
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded bg-teal-700" />
          Verified Stays
        </span>
        <span className="text-slate-400 hidden sm:inline">· Click map to set destination</span>
      </div>
    </div>
  );
}
