import { useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, CircleMarker } from 'react-leaflet';
import L from 'leaflet';
import { Link } from 'react-router-dom';
import { STATUS_LABEL, ago } from '../utils/format';
import { sourceOf } from '../utils/tracking';

const ROUTE_COLORS = ['#1f9d6b', '#2f6fd0', '#c2410c', '#7c3aed', '#0e7490'];
const pin = (status, sq) => L.divIcon({ className: '', html: `<div class="pin st-${status} ${sq ? 'sq' : ''}"></div>`, iconSize: [22, 22], iconAnchor: [11, 22], popupAnchor: [0, -20] });
const ISB = [33.6844, 73.0479];

/** bins: [{id,name,bin_code,latitude,longitude,status,waste_level,...}]  vehicles: [{reg_number,last_lat,last_lng,location_source}]
 *  routes: [{id, stops:[{lat,lng}]}] drawn as straight segments depot -> stops (sequence only, not road geometry) */
export default function MapView({ bins = [], vehicles = [], routes = [], depot, height = 420, base = '/admin' }) {
  const center = useMemo(() => {
    const pts = bins.filter((b) => b.latitude != null);
    if (!pts.length) return depot ? [depot.lat, depot.lng] : ISB;
    return [pts.reduce((s, b) => s + Number(b.latitude), 0) / pts.length, pts.reduce((s, b) => s + Number(b.longitude), 0) / pts.length];
  }, [bins, depot]);
  return (
    <MapContainer center={center} zoom={12} style={{ height }} scrollWheelZoom>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {depot && <CircleMarker center={[depot.lat, depot.lng]} radius={9} pathOptions={{ color: '#14342b', fillColor: '#14342b', fillOpacity: 0.9 }}><Popup>Depot</Popup></CircleMarker>}
      {routes.map((r, i) => {
        const pts = [...(depot ? [[depot.lat, depot.lng]] : []), ...r.stops.map((s) => [Number(s.lat), Number(s.lng)]), ...(depot ? [[depot.lat, depot.lng]] : [])];
        return <Polyline key={r.id} positions={pts} pathOptions={{ color: ROUTE_COLORS[i % ROUTE_COLORS.length], weight: 4, opacity: 0.8, dashArray: '8 6' }} />;
      })}
      {bins.filter((b) => b.latitude != null).map((b) => (
        <Marker key={b.id} position={[Number(b.latitude), Number(b.longitude)]} icon={pin(b.status)}>
          <Popup>
            <strong>{b.name}</strong><br />{b.bin_code} · {STATUS_LABEL[b.status]}<br />
            Level: {b.waste_level == null ? 'no reading' : `${Number(b.waste_level).toFixed(0)}%`}<br />
            <span style={{ fontSize: 12 }}>Last reading {ago(b.last_reading_at)}</span><br />
            <Link to={`${base}/bins/${b.id}`}>Open details</Link>
          </Popup>
        </Marker>))}
      {vehicles.filter((v) => v.last_lat != null).map((v) => (
        <Marker key={`v${v.id}`} position={[Number(v.last_lat), Number(v.last_lng)]} icon={pin('normal', true)}>
          <Popup><strong>{v.reg_number}</strong><br />{sourceOf(v.location_source).label} position · {ago(v.last_location_at)}</Popup>
        </Marker>))}
    </MapContainer>
  );
}
