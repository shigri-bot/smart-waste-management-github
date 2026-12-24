import { Fragment, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, ZoomControl, useMap } from 'react-leaflet';
import L from 'leaflet';
import { VEH_STATUS, FIX_LABEL, sourceOf, lastUpdate } from '../utils/tracking';

const ISB = [33.6844, 73.0479];
const TRUCK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M2 6h12v10H2zM15 9h4l3 4v3h-7z"/><circle cx="6" cy="17" r="2.2"/><circle cx="17" cy="17" r="2.2"/></svg>';
const icon = (v, selected) => L.divIcon({ className: '', iconSize: [36, 36], iconAnchor: [18, 18], popupAnchor: [0, -18],
  html: `<div class="veh tone-${VEH_STATUS[v.status].tone} ${selected ? 'sel' : ''} ${v.source === 'simulated' ? 'sim' : ''}" title="${VEH_STATUS[v.status].label}">${TRUCK}</div>` });
const pin = (cls, text) => L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -14], html: `<div class="stop-pin stop-${cls}">${text}</div>` });

/** Thick green road line with a dark edge and white direction dots. */
function RouteLine({ positions }) {
  return (
    <Fragment>
      <Polyline positions={positions} pathOptions={{ color: '#0f5f2a', weight: 13, opacity: 0.95 }} />
      <Polyline positions={positions} pathOptions={{ color: '#27b04b', weight: 9 }} />
      <Polyline positions={positions} pathOptions={{ color: '#fff', weight: 3, dashArray: '2 16' }} />
    </Fragment>
  );
}

/** Show the whole route once when it loads. */
function Fit({ tracking }) {
  const map = useMap();
  useEffect(() => {
    const pts = tracking?.planned?.geometry;
    // room for the panels drawn over the map on wide screens
    const wide = map.getSize().x > 900;
    if (pts?.length > 1) map.fitBounds(pts, { animate: false, paddingTopLeft: [wide ? 290 : 30, 30], paddingBottomRight: [wide ? 310 : 30, wide ? 170 : 30] });
  }, [tracking?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Pan only when the chosen vehicle changes, so live updates do not fight the user's scrolling. */
function Focus({ vehicle }) {
  const map = useMap();
  useEffect(() => { if (vehicle?.lat != null) map.setView([vehicle.lat, vehicle.lng], Math.max(map.getZoom(), 14), { animate: false }); }, [vehicle?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function TrackingMap({ vehicles, selected, onSelect, tracking, trail = [], depot, height = 640 }) {
  const stops = tracking?.stops.filter((s) => s.lat != null) || [];
  const start = tracking?.depot ? [tracking.depot.lat, tracking.depot.lng] : depot;
  return (
    <MapContainer center={depot || ISB} zoom={12} style={{ height }} scrollWheelZoom zoomControl={false}>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <ZoomControl position="bottomleft" />
      <Focus vehicle={tracking ? null : selected} />
      <Fit tracking={tracking} />
      {tracking?.planned?.geometry && <RouteLine positions={tracking.planned.geometry} />}
      {tracking?.remaining?.geometry && <Polyline positions={tracking.remaining.geometry} pathOptions={{ color: '#2563eb', weight: 4, dashArray: '8 8' }} />}
      {trail.length > 1 && <Polyline positions={trail.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#111827', weight: 3 }} />}
      {start && <Marker position={start} icon={pin('start', 'S')}><Popup>Source and return point: {tracking?.depot.name || 'Depot'}</Popup></Marker>}
      {stops.map((s, i) => (
        <Marker key={s.id} position={[s.lat, s.lng]} icon={pin(i === stops.length - 1 && s.status === 'pending' ? 'dest' : s.status, i === stops.length - 1 ? '⚑' : s.order)}>
          <Popup>{i === stops.length - 1 ? 'Destination · ' : ''}Stop {s.order}: {s.name}<br />{s.status}{tracking.planned?.legs[i] ? <><br />{tracking.planned.legs[i].km} km from {tracking.planned.legs[i].from}</> : null}</Popup>
        </Marker>))}
      {vehicles.filter((v) => v.lat != null).map((v) => (
        <Marker key={v.id} zIndexOffset={1000} position={[v.lat, v.lng]} icon={icon(v, selected?.id === v.id)} eventHandlers={{ click: () => onSelect(v.id) }}>
          <Popup>
            <strong>{v.reg_number}</strong> · {VEH_STATUS[v.status].label}<br />
            Driver: {v.driver_name || 'unassigned'}<br />
            Speed: {v.speed_kmh == null ? '—' : `${v.speed_kmh} km/h`}<br />
            {FIX_LABEL[v.fix_status]} · {lastUpdate(v)}<br />
            Source: {sourceOf(v.source).label}
          </Popup>
        </Marker>))}
    </MapContainer>
  );
}
