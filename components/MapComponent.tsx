'use client';
import 'leaflet/dist/leaflet.css';
import { useEffect, useState } from 'react';

export interface MapData { Komoditas: string; PROJECT: string; BHID: string; Latitude: number; Longitude: number; Total_Depth: number; Kadar_Utama: number; Ore_Zone: string; }

const layers = {
  satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  street: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  dark: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
} as const;

// Parsing koordinat aman: null/undefined/'' -> NaN agar tidak jadi titik (0,0) di laut.
const toCoord = (v: unknown): number => {
  if (v === null || v === undefined || v === '') return NaN;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

export default function MapComponent({ data, basemap = 'satellite' }: { data: MapData[]; basemap?: keyof typeof layers }) {
  const [leafletReady, setLeafletReady] = useState(false);
  const [leaflet, setLeaflet] = useState<typeof import('react-leaflet') | null>(null);

  useEffect(() => {
    let mounted = true;

    import('react-leaflet')
      .then((mod) => {
        if (mounted) {
          setLeaflet(mod);
          setLeafletReady(true);
        }
      })
      .catch(() => {
        if (mounted) {
          setLeafletReady(false);
          setLeaflet(null);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  if (!leafletReady || !leaflet) {
    return <div className="flex h-full items-center justify-center text-sm text-slate-500">Memuat peta spasial...</div>;
  }

  const { CircleMarker, MapContainer, Popup, TileLayer } = leaflet;

  return (
    <MapContainer center={[-2.5489, 118.0149]} zoom={5} className="h-full w-full z-0">
      <TileLayer key={basemap} attribution="&copy; OpenStreetMap, Esri, CARTO" url={layers[basemap]} />
      {data.map((item, index) => {
        const lat = toCoord(item.Latitude);
        const lng = toCoord(item.Longitude);
        const nickel = item.Komoditas?.toUpperCase() === 'NIKEL';

        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

        return (
          <CircleMarker
            key={`${item.BHID}-${index}`}
            center={[lat, lng]}
            radius={6}
            pathOptions={{ color: '#fff', weight: 1.5, fillColor: nickel ? '#0284c7' : '#ea580c', fillOpacity: 0.9 }}
          >
            <Popup>
              <div className="min-w-44 p-1 text-xs text-slate-700">
                <h3 className="mb-1 border-b pb-1 text-sm font-bold text-slate-900">
                  {item.BHID || 'Titik Bor'} <span className={nickel ? 'text-sky-700' : 'text-orange-700'}>({item.Komoditas})</span>
                </h3>
                <p><b>Project:</b> {item.PROJECT || '-'}</p>
                <p><b>Zona Bijih:</b> {item.Ore_Zone || '-'}</p>
                <p><b>Kedalaman:</b> {Number(item.Total_Depth || 0).toFixed(2)} m</p>
                <p><b>Kadar Utama:</b> {Number(item.Kadar_Utama || 0).toFixed(2)}%</p>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}