import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, CircleMarker, useMap } from 'react-leaflet';
import L from 'leaflet';
import { VEH_STATUS, FIX_LABEL, sourceOf, lastUpdate } from '../utils/tracking';

const ISB = [33.6844, 73.0479];
const icon = (v, selected) => L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -16],
  html: `<div class="veh tone-${VEH_STATUS[v.status].tone} ${selected ? 'sel' : ''} ${v.source === 'simulated' ? 'sim' : ''}">${VEH_STATUS[v.status].glyph}</div>` });
const stopColor = { pending: '#d67b14', collected: '#1f9d6b', failed: '#a01932' };

/** Pan only when the chosen vehicle changes, so live updates do not fight the user's scrolling. */
function Focus({ vehicle }) {
  const map = useMap();
  useEffect(() => { if (vehicle?.lat != null) map.setView([vehicle.lat, vehicle.lng], Math.max(map.getZoom(), 14)); }, [vehicle?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function TrackingMap({ vehicles, selected, onSelect, tracking, trail = [], depot, height = 560 }) {
  return (
    <MapContainer center={depot || ISB} zoom={12} style={{ height }} scrollWheelZoom>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Focus vehicle={selected} />
      {depot && <CircleMarker center={depot} radius={8} pathOptions={{ color: '#14342b', fillOpacity: 0.9 }}><Popup>Depot</Popup></CircleMarker>}
      {tracking?.remaining?.geometry && <Polyline positions={tracking.remaining.geometry} pathOptions={{ color: '#2f6fd0', weight: 4, opacity: 0.6, dashArray: '8 8' }} />}
      {trail.length > 1 && <Polyline positions={trail.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#14342b', weight: 3 }} />}
      {tracking?.stops.filter((s) => s.lat != null).map((s) => (
        <CircleMarker key={s.id} center={[s.lat, s.lng]} radius={9} pathOptions={{ color: '#fff', weight: 2, fillColor: stopColor[s.status], fillOpacity: 1 }}>
          <Popup>Stop {s.order}: {s.name}<br />{s.status}</Popup>
        </CircleMarker>))}
      {vehicles.filter((v) => v.lat != null).map((v) => (
        <Marker key={v.id} position={[v.lat, v.lng]} icon={icon(v, selected?.id === v.id)} eventHandlers={{ click: () => onSelect(v.id) }}>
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
