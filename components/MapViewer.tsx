'use client';
import 'leaflet/dist/leaflet.css';
import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Satellite, Map as MapIcon, Moon, Eye, EyeOff, Layers, Sparkles, MountainSnow } from 'lucide-react';

export interface MapHole {
  Komoditas: string;
  Geologi?: string;
  PROJECT: string;
  BHID: string;
  Latitude: number;
  Longitude: number;
  Collar?: number;
  Total_Depth: number;
  Kadar_Utama: number | null;
  Ore_Zone: string;
  Elevation?: number;
  Dens?: number | null;
  MC?: number | null;
  Sample_Site?: number | null;
  Ni_Count?: number;
  Fe_Count?: number;
  Al2O3_Count?: number;
  R_SiO2_Count?: number;
}

export const GEOLOGY_ZONE_COLORS: Record<string, string> = {
  'Saprolite (High Grade)': '#f97316', // Oranye terang
  'Limonite (Low Grade)': '#2563eb', // Biru safir
  'Waste / Overburden': '#64748b', // Abu-abu slate
  'Concretion Bauxite': '#ea580c', // Oranye kemerahan
  'Overburden (Soil)': '#eab308', // Kuning emas
  'Bedrock / Clay': '#475569' // Abu-abu arang
};

const basemaps = {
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

export default function MapViewer({
  holes,
  loading,
  selectedProject = 'ALL',
  colorMode: externalColorMode,
  onColorModeChange
}: {
  holes: MapHole[];
  loading?: boolean;
  selectedProject?: string;
  colorMode?: 'commodity' | 'geology';
  onColorModeChange?: (mode: 'commodity' | 'geology') => void;
}) {
  const [basemap, setBasemap] = useState<keyof typeof basemaps>('satellite');
  const [showIup, setShowIup] = useState(true);
  const [iupData, setIupData] = useState<any>(null);
  const [internalColorMode, setInternalColorMode] = useState<'commodity' | 'geology'>('commodity');
  const [leaflet, setLeaflet] = useState<typeof import('react-leaflet') | null>(null);

  const activeColorMode = externalColorMode !== undefined ? externalColorMode : internalColorMode;
  const setColorMode = (m: 'commodity' | 'geology') => {
    setInternalColorMode(m);
    if (onColorModeChange) onColorModeChange(m);
  };

  // Dynamic client-only load of react-leaflet
  useEffect(() => {
    let active = true;
    import('react-leaflet')
      .then((mod) => {
        if (active) setLeaflet(mod);
      })
      .catch((err) => console.error('Gagal memuat react-leaflet:', err));

    return () => {
      active = false;
    };
  }, []);

  // Fetch IUP GeoJSON
  useEffect(() => {
    const fetchIup = async () => {
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('geomin_token') : null;
        const res = await axios.get(
          `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000'}/api/iup-geojson`,
          token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
        );
        if (res.data.success && res.data.data) {
          setIupData(res.data.data);
        }
      } catch (e) {
        console.warn('Gagal memuat batas IUP GeoJSON:', e);
      }
    };
    fetchIup();
  }, []);

  if (!leaflet) {
    return (
      <div className="flex h-[660px] w-full items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 text-sm font-semibold text-slate-500">
        <div className="flex items-center gap-2">
          <div className="size-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
          <span>Memuat modul peta geospasial enterprise...</span>
        </div>
      </div>
    );
  }

  const { MapContainer, TileLayer, CircleMarker, Popup, Tooltip, GeoJSON, useMap } = leaflet;

  // Controller to auto-focus and zoom bounds when project or holes filter changes
  function MapViewController({
    currentHoles,
    proj
  }: {
    currentHoles: MapHole[];
    proj?: string;
  }) {
    const map = useMap();

    useEffect(() => {
      const INDONESIA_WORK_BOUNDS: [[number, number], [number, number]] = [
        [-11.5, 94.5],
        [7.5, 141.5]
      ];

      // Filter "Semua Proyek" (atau tanpa titik valid): zoom-out mencakup seluruh
      // wilayah kerja (Kalimantan, Sulawesi, Maluku Utara) secara utuh.
      if (proj === 'ALL') {
        const valid = (currentHoles || []).filter(
          (h) => Number.isFinite(toCoord(h.Latitude)) && Number.isFinite(toCoord(h.Longitude))
        );
        if (valid.length <= 1) {
          map.fitBounds(INDONESIA_WORK_BOUNDS, { padding: [40, 40], duration: 1.0 });
          return;
        }
        const lats = valid.map((h) => toCoord(h.Latitude));
        const lngs = valid.map((h) => toCoord(h.Longitude));
        // Beri margin agar seluruh wilayah kerja tetap terlihat utuh
        const minLat = Math.min(Math.min(...lats), INDONESIA_WORK_BOUNDS[0][0]);
        const maxLat = Math.max(Math.max(...lats), INDONESIA_WORK_BOUNDS[1][0]);
        const minLng = Math.min(Math.min(...lngs), INDONESIA_WORK_BOUNDS[0][1]);
        const maxLng = Math.max(Math.max(...lngs), INDONESIA_WORK_BOUNDS[1][1]);
        map.fitBounds(
          [
            [minLat, minLng],
            [maxLat, maxLng]
          ],
          { padding: [40, 40], maxZoom: 15, duration: 1.0 }
        );
        return;
      }

      if (!currentHoles || currentHoles.length === 0) return;
      const valid = currentHoles.filter(
        (h) => Number.isFinite(toCoord(h.Latitude)) && Number.isFinite(toCoord(h.Longitude))
      );
      if (valid.length === 0) return;

      if (valid.length === 1) {
        map.flyTo([toCoord(valid[0].Latitude), toCoord(valid[0].Longitude)], 14, { duration: 1.0 });
      } else {
        const lats = valid.map((h) => toCoord(h.Latitude));
        const lngs = valid.map((h) => toCoord(h.Longitude));
        const minLat = Math.min(...lats);
        const maxLat = Math.max(...lats);
        const minLng = Math.min(...lngs);
        const maxLng = Math.max(...lngs);

        map.fitBounds(
          [
            [minLat, minLng],
            [maxLat, maxLng]
          ],
          { padding: [40, 40], maxZoom: 15, duration: 1.0 }
        );
      }
    }, [currentHoles, proj, map]);

    return null;
  }

  // Style for IUP Boundary Polygons
  const iupPolygonStyle = {
    color: '#eab308',
    weight: 2,
    opacity: 0.9,
    fillColor: '#f59e0b',
    fillOpacity: 0.15,
    dashArray: '4, 4'
  };

  const onEachIupFeature = (feature: any, layer: any) => {
    if (feature.properties) {
      const p = feature.properties;
      const popupContent = `
        <div style="font-family: inherit; font-size: 11px; color: #1e293b; max-width: 250px;">
          <h4 style="font-weight: 800; font-size: 13px; color: #b45309; border-bottom: 1px solid #fed7aa; padding-bottom: 4px; margin-bottom: 6px;">
            Batas Wilayah IUP
          </h4>
          <p style="margin: 2px 0;"><b>Perusahaan:</b> ${p.Nama_Perus || 'PT Aneka Tambang Tbk'}</p>
          <p style="margin: 2px 0;"><b>No. SK:</b> ${p.Nomor_SK || '-'}</p>
          <p style="margin: 2px 0;"><b>Komoditas:</b> <span style="font-weight: bold; color: #0284c7;">${p.Komoditas || '-'}</span></p>
          <p style="margin: 2px 0;"><b>Lokasi:</b> ${p.Nama_Kabup || '-'}, ${p.Nama_Provi || '-'}</p>
          <p style="margin: 2px 0;"><b>Tahapan:</b> ${p.Tahapan_Ke || '-'}</p>
          <p style="margin: 2px 0;"><b>Luas Wilayah:</b> ${p.Luas_Wilay ? Number(p.Luas_Wilay).toLocaleString('id-ID') : '-'} Ha</p>
        </div>
      `;
      layer.bindPopup(popupContent);
    }
  };

  // Helper function to resolve borehole marker color based on active mode
  // Helper function to resolve borehole marker color based on active mode
  const getHoleColor = (hole: MapHole) => {
    if (activeColorMode === 'geology') {
      return GEOLOGY_ZONE_COLORS[hole.Ore_Zone] || '#10b981';
    }
    const kom = (hole.Komoditas || '').toUpperCase();
    if (kom === 'NIKEL') return '#0284c7';
    if (kom === 'EMAS' || kom === 'GOLD') return '#eab308';
    return '#ea580c';
  };

  return (
    <div className="relative h-[660px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Top Floating Controls */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-[400] flex flex-wrap items-center justify-between gap-2.5">
        {/* Title Badge with Active Project */}
        <div className="pointer-events-auto rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 shadow-md backdrop-blur">
          <div className="flex items-center gap-2">
            <span className="flex size-2 rounded-full bg-emerald-500 animate-pulse" />
            <h3 className="text-xs font-bold text-slate-800">
              Peta Sebaran Titik Bor &amp; Layer Batas IUP
            </h3>
            <span className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-800">
              {holes.length} Titik
            </span>
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">
            Filter: <strong className="text-slate-800">{selectedProject === 'ALL' ? 'Semua Proyek' : `Proyek ${selectedProject}`}</strong> • Hover kursor pada titik untuk Power BI Tooltip
          </p>
        </div>

        {/* Action Controls: Coloring Mode, Basemap & IUP Toggle */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          {/* Grouping: Coloring Mode Switcher (Komoditas vs Litologi Geologi) */}
          <div className="flex rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur">
            <button
              onClick={() => setColorMode('commodity')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                activeColorMode === 'commodity'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Pewarnaan berdasarkan Komoditas (Nikel vs Bauksit)"
            >
              <Sparkles size={12} />
              <span>Komoditas</span>
            </button>

            <button
              onClick={() => setColorMode('geology')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                activeColorMode === 'geology'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Pewarnaan berdasarkan Zona Litologi / Mineralogi Geologi"
            >
              <MountainSnow size={12} />
              <span>Litologi Geologi</span>
            </button>
          </div>

          {/* IUP Boundary Toggle Button */}
          <button
            onClick={() => setShowIup(!showIup)}
            className={`flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold shadow-md backdrop-blur transition ${
              showIup
                ? 'bg-amber-500 text-white border-amber-600'
                : 'bg-white/95 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {showIup ? <Eye size={13} /> : <EyeOff size={13} />}
            <span className="hidden sm:inline">Batas IUP</span>
          </button>

          {/* Basemap Switcher */}
          <div className="flex rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur">
            {(
              [
                { k: 'satellite', i: Satellite, label: 'Satelit' },
                { k: 'street', i: MapIcon, label: 'Jalan' },
                { k: 'dark', i: Moon, label: 'Dark' }
              ] as const
            ).map(({ k, i: Icon, label }) => (
              <button
                key={k}
                onClick={() => setBasemap(k)}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition ${
                  basemap === k
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon size={12} />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Map Container */}
      <MapContainer center={[-2.5489, 118.0149]} zoom={5} className="h-full w-full z-0">
        <TileLayer
          key={basemap}
          attribution="&copy; OpenStreetMap, Esri, CARTO, Antam Geomin"
          url={basemaps[basemap]}
        />

        {/* Map View Bounds Controller */}
        <MapViewController currentHoles={holes} proj={selectedProject} />

        {/* IUP Boundary GeoJSON Layer */}
        {showIup && iupData && (
          <GeoJSON
            key="iup-boundary-layer"
            data={iupData}
            style={() => iupPolygonStyle}
            onEachFeature={onEachIupFeature}
          />
        )}

        {/* Drillholes Circle Markers with Power BI Tooltip & Popup */}
        {holes.map((hole, index) => {
          const lat = toCoord(hole.Latitude);
          const lng = toCoord(hole.Longitude);
          const kom = (hole.Komoditas || '').toUpperCase();
          const isNickel = kom === 'NIKEL';
          const isEmas = kom === 'EMAS' || kom === 'GOLD';
          const markerColor = getHoleColor(hole);

          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

          return (
            <CircleMarker
              key={`${hole.BHID}-${index}`}
              center={[lat, lng]}
              radius={selectedProject !== 'ALL' ? 7.5 : 6}
              pathOptions={{
                color: '#ffffff',
                weight: 1.5,
                fillColor: markerColor,
                fillOpacity: 0.95
              }}
            >
              {/* Power BI Interactive Hover Tooltip (Exact Match to Power BI Screenshot) */}
              <Tooltip
                direction="top"
                offset={[0, -10]}
                opacity={1}
                sticky={true}
                className="pbi-exact-resume-tooltip"
              >
                <div className="p-1 font-['Segoe_UI',-apple-system,BlinkMacSystemFont,Roboto,Helvetica,Arial,sans-serif] text-[13px] text-slate-800 leading-normal select-none">
                  <table className="border-collapse whitespace-nowrap text-[13px]">
                    <thead>
                      <tr className="border-b border-slate-900/90 text-slate-900 font-normal">
                        <th className="pr-6 pb-1 text-left font-normal">BHID</th>
                        <th className="pr-6 pb-1 text-left font-normal">PROJECT</th>
                        <th className="pr-6 pb-1 text-right font-normal">Collar</th>
                        <th className="pr-6 pb-1 text-left font-normal">Geologi</th>
                        <th className="pr-6 pb-1 text-right font-normal">MC</th>
                        <th className="pr-6 pb-1 text-right font-normal">Dens</th>
                        <th className="pb-1 text-right font-normal">
                          <span className="inline-flex items-center gap-1">
                            Sample_Site
                            <span className="text-[10px] text-slate-700">▼</span>
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="text-slate-900">
                      <tr>
                        <td className="pr-6 pt-1.5 text-left">{hole.BHID}</td>
                        <td className="pr-6 pt-1.5 text-left">{hole.PROJECT || '-'}</td>
                        <td className="pr-6 pt-1.5 text-right font-normal">
                          {Number(hole.Collar ?? hole.Total_Depth ?? 0).toFixed(2)}
                        </td>
                        <td className="pr-6 pt-1.5 text-left">
                          {hole.Geologi || hole.Komoditas || '-'}
                        </td>
                        <td className="pr-6 pt-1.5 text-right font-normal">
                          {hole.MC !== null && hole.MC !== undefined && !isNaN(Number(hole.MC))
                            ? Number(hole.MC).toFixed(2)
                            : ''}
                        </td>
                        <td className="pr-6 pt-1.5 text-right font-normal">
                          {hole.Dens !== null && hole.Dens !== undefined && !isNaN(Number(hole.Dens))
                            ? Number(hole.Dens).toFixed(2)
                            : ''}
                        </td>
                        <td className="pt-1.5 text-right font-normal">
                          {hole.Sample_Site !== null && hole.Sample_Site !== undefined
                            ? hole.Sample_Site
                            : '-'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </Tooltip>

              {/* Click Popup for persistent inspection (kartu mini modern) */}
              <Popup>
                {(() => {
                  const counts = [
                    Number(hole.Ni_Count) || 0,
                    Number(hole.Fe_Count) || 0,
                    Number(hole.Al2O3_Count) || 0,
                    Number(hole.R_SiO2_Count) || 0
                  ];
                  const filled = counts.filter((v) => v > 0).length;
                  const qcStatus =
                    filled === 0 ? 'Belum Ada Assay' : filled === counts.length ? 'Lengkap' : 'Sebagian';
                  const qcClass =
                    qcStatus === 'Lengkap'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : qcStatus === 'Sebagian'
                      ? 'bg-amber-50 text-amber-700 border-amber-300'
                      : 'bg-rose-50 text-rose-700 border-rose-300';
                  return (
                    <div className="min-w-56 overflow-hidden rounded-xl border border-slate-200 bg-white text-xs text-slate-700 shadow-lg">
                      {/* Header gradient */}
                      <div
                        className={`flex items-center justify-between gap-2 px-3 py-2 ${
                          isNickel
                            ? 'bg-gradient-to-r from-sky-600 to-blue-600'
                            : isEmas
                            ? 'bg-gradient-to-r from-yellow-500 to-amber-500'
                            : 'bg-gradient-to-r from-orange-500 to-amber-600'
                        }`}
                      >
                        <span className="font-mono text-sm font-black text-white">{hole.BHID}</span>
                        <span className="rounded-full bg-white/25 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur">
                          {hole.Komoditas}
                        </span>
                      </div>

                      {/* Body */}
                      <div className="grid grid-cols-2 gap-1.5 px-3 py-2.5">
                        <div className="col-span-2 flex items-center justify-between">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Proyek</span>
                          <span className="font-bold text-slate-800">{hole.PROJECT || '-'}</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Total Depth</span>
                          <span className="font-mono font-bold text-slate-800">
                            {Number(hole.Total_Depth || 0).toFixed(2)} m
                          </span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Kadar Utama</span>
                          <span className="font-mono font-bold text-emerald-700">
                            {hole.Kadar_Utama === null || hole.Kadar_Utama === undefined
                              ? '—'
                              : Number(hole.Kadar_Utama).toFixed(2)}{isEmas ? '' : '%'}
                            <span className="text-slate-400"> ({isNickel ? 'Ni' : isEmas ? 'Au ppm' : 'Al2O3'})</span>
                          </span>
                        </div>
                        <div className="col-span-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Status QA/QC</span>
                          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${qcClass}`}>
                            <span className="size-1.5 rounded-full bg-current" />
                            {qcStatus}
                          </span>
                        </div>
                        <div className="col-span-2 flex items-center justify-between">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Zona Litologi</span>
                          <span className="text-[11px] font-semibold text-slate-700">{hole.Ore_Zone || '-'}</span>
                        </div>
                      </div>

                      {/* Footer coords */}
                      <div className="border-t border-slate-100 bg-slate-50 px-3 py-1 font-mono text-[9px] text-slate-400">
                        Lat {lat.toFixed(6)}, Lon {lng.toFixed(6)}
                      </div>
                    </div>
                  );
                })()}
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

      {/* Dynamic Map Legend Bar */}
      <div className="absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 text-xs shadow-md backdrop-blur">
        <span className="font-bold text-slate-700">
          {activeColorMode === 'commodity' ? 'Legenda Komoditas:' : 'Legenda Litologi Geologi:'}
        </span>

        {activeColorMode === 'commodity' ? (
          <>
            <div className="flex items-center gap-1.5">
              <span className="size-3 rounded-full bg-sky-600 border border-white shadow-xs" />
              <span className="text-slate-600 font-medium">Nikel (Ni)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-3 rounded-full bg-orange-600 border border-white shadow-xs" />
              <span className="text-slate-600 font-medium">Bauksit (Bx)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-3 rounded-full bg-yellow-500 border border-white shadow-xs" />
              <span className="text-slate-600 font-medium">Emas (Au)</span>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            {Object.entries(GEOLOGY_ZONE_COLORS).map(([zoneName, color]) => (
              <div key={zoneName} className="flex items-center gap-1.5">
                <span
                  className="size-2.5 rounded-full border border-white shadow-xs"
                  style={{ backgroundColor: color }}
                />
                <span className="text-slate-700 font-medium text-[11px]">{zoneName}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
          <span className="h-2 w-4 rounded-xs border-2 border-dashed border-amber-500 bg-amber-500/20" />
          <span className="text-amber-800 font-medium text-[11px]">Batas IUP (.shp)</span>
        </div>
      </div>
    </div>
  );
}
