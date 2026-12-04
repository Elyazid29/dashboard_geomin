'use client';
import React, { useState, useMemo } from 'react';
import {
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Download,
  Database,
  SlidersHorizontal,
  MountainSnow,
  Sparkles,
  RotateCcw
} from 'lucide-react';

export interface QCRecord {
  BHID: string;
  PROJECT: string;
  Komoditas: string;
  Total_Depth: number;
  Total_Sample: number;
  Ni_Count: number;
  Fe_Count: number;
  SiO2_Count: number;
  MgO_Count: number;
  Co_Count: number;
  Al2O3_Count: number;
  R_SiO2_Count: number;
  Status_QC: string;
  Ore_Zone?: string;
  Kadar_Utama?: number | null;
}

// Status QC memakai parameter yang relevan per komoditas.
// Nikel tidak punya Al2O3/R_SiO2; Bauksit tidak punya Ni/MgO/Co.
const NICKEL_ASSAY_FIELDS = ['Ni_Count', 'SiO2_Count', 'MgO_Count', 'Co_Count'] as const;
const BAUXITE_ASSAY_FIELDS = ['Fe_Count', 'SiO2_Count', 'Al2O3_Count', 'R_SiO2_Count'] as const;

const getAssayFields = (row: QCRecord) =>
    row.Komoditas === 'Bauksit' ? BAUXITE_ASSAY_FIELDS : NICKEL_ASSAY_FIELDS;

const deriveStatusQC = (row: QCRecord): string => {
    const filled = getAssayFields(row).filter((f) => (Number(row[f]) || 0) > 0).length;
    const total = getAssayFields(row).length;
    if (filled === 0) return 'Belum Ada Assay';
    if (filled === total) return 'Lengkap';
    return 'Sebagian';
};

const GEOLOGY_ZONE_BADGES: Record<string, { bg: string; text: string; border: string }> = {
  'Saprolite (High Grade)': { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200' },
  'Limonite (Low Grade)': { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  'Waste / Overburden': { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-300' },
  'Concretion Bauxite': { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-300' },
  'Overburden (Soil)': { bg: 'bg-yellow-50', text: 'text-yellow-800', border: 'border-yellow-300' },
  'Bedrock / Clay': { bg: 'bg-stone-100', text: 'text-stone-700', border: 'border-stone-300' }
};

export default function QCMatrixTable({
  data,
  loading,
  minGradeProp,
  maxGradeProp,
  oreZoneProp,
  onGradeFilterChange,
  onZoneFilterChange
}: {
  data: QCRecord[];
  loading: boolean;
  minGradeProp?: string;
  maxGradeProp?: string;
  oreZoneProp?: string;
  onGradeFilterChange?: (min: string, max: string) => void;
  onZoneFilterChange?: (zone: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [commodityFilter, setCommodityFilter] = useState<'ALL' | 'Nikel' | 'Bauksit'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Lengkap' | 'Sebagian' | 'Belum Ada Assay'>('ALL');

  // Internal Cut-off Grade (Min-Max) state if not controlled externally
  const [localMinGrade, setLocalMinGrade] = useState(minGradeProp || '');
  const [localMaxGrade, setLocalMaxGrade] = useState(maxGradeProp || '');
  const [localOreZone, setLocalOreZone] = useState(oreZoneProp || 'ALL');

  const minGrade = minGradeProp !== undefined ? minGradeProp : localMinGrade;
  const maxGrade = maxGradeProp !== undefined ? maxGradeProp : localMaxGrade;
  const oreZone = oreZoneProp !== undefined ? oreZoneProp : localOreZone;

  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Handle Cut-off Grade Filter input
  const handleMinChange = (val: string) => {
    setLocalMinGrade(val);
    setPage(1);
    if (onGradeFilterChange) onGradeFilterChange(val, maxGrade);
  };

  const handleMaxChange = (val: string) => {
    setLocalMaxGrade(val);
    setPage(1);
    if (onGradeFilterChange) onGradeFilterChange(minGrade, val);
  };

  const handleZoneChange = (val: string) => {
    setLocalOreZone(val);
    setPage(1);
    if (onZoneFilterChange) onZoneFilterChange(val);
  };

  // Quick Preset Helper
  const applyPreset = (min: string, max: string, zone = 'ALL') => {
    setLocalMinGrade(min);
    setLocalMaxGrade(max);
    setLocalOreZone(zone);
    setPage(1);
    if (onGradeFilterChange) onGradeFilterChange(min, max);
    if (onZoneFilterChange) onZoneFilterChange(zone);
  };

  const resetFilters = () => {
    setSearch('');
    setCommodityFilter('ALL');
    setStatusFilter('ALL');
    applyPreset('', '', 'ALL');
  };

  // Filter Data Client-Side
  const filtered = useMemo(() => {
    return data.filter((row) => {
      const matchSearch =
        String(row.BHID || '').toLowerCase().includes(search.toLowerCase()) ||
        String(row.PROJECT || '').toLowerCase().includes(search.toLowerCase());
      const matchCommodity = commodityFilter === 'ALL' || row.Komoditas === commodityFilter;
      // Gunakan status turunan sesuai parameter komoditas, bukan Status_QC dari DB.
      const matchStatus = statusFilter === 'ALL' || deriveStatusQC(row) === statusFilter;

      // Grade Min-Max Cutoff. Kadar NULL (belum ada assay) tidak lolos cutoff angka.
      const grade = row.Kadar_Utama === null || row.Kadar_Utama === undefined
        ? null
        : Number(row.Kadar_Utama);
      const min = minGrade !== '' ? parseFloat(minGrade) : null;
      const max = maxGrade !== '' ? parseFloat(maxGrade) : null;

      const matchMin = min === null || isNaN(min) || (grade !== null && grade >= min);
      const matchMax = max === null || isNaN(max) || (grade !== null && grade <= max);

      // Geology Mineral Zone
      const matchZone = oreZone === 'ALL' || row.Ore_Zone === oreZone;

      return matchSearch && matchCommodity && matchStatus && matchMin && matchMax && matchZone;
    });
  }, [data, search, commodityFilter, statusFilter, minGrade, maxGrade, oreZone]);

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const paginatedData = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page]);

  // Export to CSV helper
  const exportCSV = () => {
    const headers = [
      'BHID',
      'PROJECT',
      'Komoditas',
      'Ore_Zone',
      'Kadar_Utama',
      'Total_Depth',
      'Total_Sample',
      'Ni',
      'Fe',
      'SiO2',
      'MgO',
      'Co',
      'Al2O3',
      'R_SiO2',
      'Status_QC'
    ];
    const rows = filtered.map((r) => [
      r.BHID,
      r.PROJECT,
      r.Komoditas,
      r.Ore_Zone || '-',
      r.Kadar_Utama ?? '',
      r.Total_Depth,
      r.Total_Sample,
      r.Ni_Count,
      r.Fe_Count,
      r.SiO2_Count,
      r.MgO_Count,
      r.Co_Count,
      r.Al2O3_Count,
      r.R_SiO2_Count,
      deriveStatusQC(r)
    ]);
    const csvContent =
      'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `QC_Kelengkapan_Data_Geomin_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const renderBadge = (count: number, relevant = true) => {
    if (!relevant) {
      return (
        <span className="inline-flex min-w-[28px] items-center justify-center rounded-md bg-slate-50 px-1.5 py-0.5 text-xs font-bold text-slate-300 border border-slate-200">
          –
        </span>
      );
    }
    if (count > 0) {
      return (
        <span className="inline-flex min-w-[28px] items-center justify-center rounded-md bg-emerald-50 px-1.5 py-0.5 text-xs font-bold text-emerald-700 border border-emerald-300 shadow-xs">
          {count}
        </span>
      );
    }
    return (
      <span className="inline-flex min-w-[28px] items-center justify-center rounded-md bg-rose-50 px-1.5 py-0.5 text-xs font-bold text-rose-700 border border-rose-300 shadow-xs">
        0
      </span>
    );
  };

  const isRelevantField = (row: QCRecord, field: string) =>
    (getAssayFields(row) as readonly string[]).includes(field);

  const renderZoneBadge = (zone?: string) => {
    if (!zone) return <span className="text-slate-400">-</span>;
    const style = GEOLOGY_ZONE_BADGES[zone] || {
      bg: 'bg-slate-100',
      text: 'text-slate-700',
      border: 'border-slate-200'
    };
    return (
      <span
        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold border ${style.bg} ${style.text} ${style.border}`}
      >
        {zone}
      </span>
    );
  };

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex size-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100">
              <Database size={16} />
            </div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
              Matriks QA/QC Kelengkapan Data Kadar per Lubang Bor
            </h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-mono text-slate-600">
              {filtered.length} Titik Sesuai Kriteria
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Sumber View SQL Server: <code className="font-mono text-emerald-700">dbo.vw_QC_Kelengkapan_Data</code>.{' '}
            Status dihitung dari parameter yang relevan per komoditas:{' '}
            <strong className="text-sky-700">Nikel</strong> = Ni, SiO2, MgO, Co;{' '}
            <strong className="text-orange-700">Bauksit</strong> = Fe/Fe2O3, SiO2, Al2O3, R_SiO2.{' '}
            <strong className="text-emerald-700">Lengkap (Hijau)</strong>: seluruh parameter relevan terisi (&gt; 0),{' '}
            <strong className="text-amber-700">Sebagian (Kuning)</strong>: sebagian terisi,{' '}
            <strong className="text-rose-700">Belum Ada Assay (Merah)</strong>: semua parameter relevan 0 / NULL.{' '}
            Tanda <span className="font-bold text-slate-400">–</span> pada kolom lain = parameter tidak dipakai komoditas itu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search Box */}
          <div className="relative min-w-44">
            <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Cari BHID / Proyek..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          {/* Commodity Filter */}
          <select
            value={commodityFilter}
            onChange={(e) => {
              setCommodityFilter(e.target.value as any);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none"
          >
            <option value="ALL">Semua Komoditas</option>
            <option value="Nikel">Nikel</option>
            <option value="Bauksit">Bauksit</option>
          </select>

          {/* Status QC Filter */}
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as any);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none"
          >
            <option value="ALL">Semua Status QC</option>
            <option value="Lengkap">Lengkap</option>
            <option value="Sebagian">Sebagian</option>
            <option value="Belum Ada Assay">Belum Ada Assay</option>
          </select>

          {/* Export Button */}
          <button
            onClick={exportCSV}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 hover:text-emerald-700"
          >
            <Download size={13} />
            <span>Ekspor CSV</span>
          </button>
        </div>
      </div>

      {/* REVISI 1 & 2: Cut-off Grade (Min-Max) & Geology Mineral Zone Filter Bar */}
      <div className="my-3.5 rounded-xl border border-emerald-100 bg-emerald-50/40 p-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Fitur 1: Dual Input Box Cut-off Grade Min-Max */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <SlidersHorizontal size={14} className="text-emerald-600" />
              <span>Rentang Kadar (Cut-off Min-Max):</span>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="number"
                step="0.05"
                placeholder="Min %"
                value={minGrade}
                onChange={(e) => handleMinChange(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono font-bold text-slate-900 focus:border-emerald-600 focus:outline-none shadow-xs"
              />
              <span className="text-slate-400 font-bold">-</span>
              <input
                type="number"
                step="0.05"
                placeholder="Max %"
                value={maxGrade}
                onChange={(e) => handleMaxChange(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-mono font-bold text-slate-900 focus:border-emerald-600 focus:outline-none shadow-xs"
              />
              <span className="text-[11px] font-semibold text-slate-500">% Kadar Utama</span>
            </div>

            {/* Quick Preset Buttons */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                onClick={() => applyPreset('', '')}
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                  minGrade === '' && maxGrade === ''
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                Semua
              </button>
              <button
                onClick={() => applyPreset('0.5', '1.29')}
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                  minGrade === '0.5' && maxGrade === '1.29'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                Ni Low (&lt;1.3%)
              </button>
              <button
                onClick={() => applyPreset('1.3', '1.8')}
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                  minGrade === '1.3' && maxGrade === '1.8'
                    ? 'bg-amber-600 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                Ni Med (1.3-1.8%)
              </button>
              <button
                onClick={() => applyPreset('1.8', '3.0')}
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                  minGrade === '1.8' && maxGrade === '3.0'
                    ? 'bg-orange-600 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                Ni High (≥1.8%)
              </button>
              <button
                onClick={() => applyPreset('42', '60')}
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                  minGrade === '42' && maxGrade === '60'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                Bx High (≥42% Al2O3)
              </button>
            </div>
          </div>

          {/* Fitur 2: Modul Grouping Zona Mineralogi / Litologi Geologi */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <MountainSnow size={14} className="text-amber-600" />
              <span>Zona Litologi Geologi:</span>
            </div>

            <select
              value={oreZone}
              onChange={(e) => handleZoneChange(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-emerald-600 focus:outline-none shadow-xs"
            >
              <option value="ALL">Semua Zona Litologi</option>
              <option value="Saprolite (High Grade)">Saprolite (High Grade Ni)</option>
              <option value="Limonite (Low Grade)">Limonite (Low Grade Ni)</option>
              <option value="Waste / Overburden">Waste / Overburden</option>
              <option value="Concretion Bauxite">Concretion Bauxite (BEI)</option>
              <option value="Overburden (Soil)">Overburden (Soil)</option>
              <option value="Bedrock / Clay">Bedrock / Clay</option>
            </select>

            {(minGrade !== '' || maxGrade !== '' || oreZone !== 'ALL') && (
              <button
                onClick={resetFilters}
                title="Reset Filter Kadar & Litologi"
                className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
              >
                <RotateCcw size={11} />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table Container */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
            <tr>
              <th className="p-3">Kode BHID</th>
              <th className="p-3">Proyek</th>
              <th className="p-3">Komoditas</th>
              <th className="p-3">Zonasi Mineral / Litologi</th>
              <th className="p-3 text-right">Kadar Utama</th>
              <th className="p-3 text-right">Kedalaman</th>
              <th className="p-3 text-center">Sampel</th>
              <th className="p-3 text-center font-mono">Ni</th>
              <th className="p-3 text-center font-mono">Fe / Fe2O3</th>
              <th className="p-3 text-center font-mono">SiO2</th>
              <th className="p-3 text-center font-mono">MgO</th>
              <th className="p-3 text-center font-mono">Co</th>
              <th className="p-3 text-center font-mono">Al2O3</th>
              <th className="p-3 text-center font-mono">R_SiO2</th>
              <th className="p-3 text-center">Status QA/QC</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
            {loading ? (
              <tr>
                <td colSpan={15} className="py-12 text-center text-slate-400">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <div className="size-6 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
                    <span>Memuat data matriks QA/QC geomin...</span>
                  </div>
                </td>
              </tr>
            ) : paginatedData.length === 0 ? (
              <tr>
                <td colSpan={15} className="py-10 text-center text-slate-500">
                  Tidak ditemukan titik bor yang sesuai dengan rentang kadar atau zona litologi terpilih.
                </td>
              </tr>
            ) : (
              paginatedData.map((row) => {
                const isNickel = row.Komoditas === 'Nikel';
                return (
                  <tr key={row.BHID} className="hover:bg-slate-50/80 transition-colors">
                    <td className="p-3 font-mono font-bold text-slate-900">{row.BHID}</td>
                    <td className="p-3 font-semibold text-slate-600">{row.PROJECT}</td>
                    <td className="p-3">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          isNickel
                            ? 'bg-sky-50 text-sky-700 border border-sky-200'
                            : 'bg-orange-50 text-orange-700 border border-orange-200'
                        }`}
                      >
                        {row.Komoditas}
                      </span>
                    </td>
                    <td className="p-3">{renderZoneBadge(row.Ore_Zone)}</td>
                    <td className="p-3 text-right font-mono font-bold text-emerald-700">
                      {row.Kadar_Utama !== undefined && row.Kadar_Utama !== null ? Number(row.Kadar_Utama).toFixed(2) + '%' : '-'}
                    </td>
                    <td className="p-3 text-right font-mono">{Number(row.Total_Depth).toFixed(2)} m</td>
                    <td className="p-3 text-center font-mono font-bold">{row.Total_Sample}</td>

                    {/* Assay Element Columns with Conditional Formatting */}
                    <td className="p-3 text-center">{renderBadge(row.Ni_Count, isRelevantField(row, 'Ni_Count'))}</td>
                    <td className="p-3 text-center">{renderBadge(row.Fe_Count, isRelevantField(row, 'Fe_Count'))}</td>
                    <td className="p-3 text-center">{renderBadge(row.SiO2_Count, isRelevantField(row, 'SiO2_Count'))}</td>
                    <td className="p-3 text-center">{renderBadge(row.MgO_Count, isRelevantField(row, 'MgO_Count'))}</td>
                    <td className="p-3 text-center">{renderBadge(row.Co_Count, isRelevantField(row, 'Co_Count'))}</td>
                    <td className="p-3 text-center">{renderBadge(row.Al2O3_Count, isRelevantField(row, 'Al2O3_Count'))}</td>
                    <td className="p-3 text-center">{renderBadge(row.R_SiO2_Count, isRelevantField(row, 'R_SiO2_Count'))}</td>

                    {/* Status dihitung hanya dari parameter relevan komoditas (lihat deriveStatusQC). */}
                    <td className="p-3 text-center">
                      {(() => {
                        const derivedStatus = deriveStatusQC(row);
                        return (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              derivedStatus === 'Lengkap'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                                : derivedStatus === 'Sebagian'
                                ? 'bg-amber-50 text-amber-800 border border-amber-300'
                                : 'bg-rose-50 text-rose-800 border border-rose-300'
                            }`}
                          >
                            {derivedStatus === 'Lengkap' && <CheckCircle2 size={12} className="text-emerald-600" />}
                            {derivedStatus === 'Sebagian' && <AlertCircle size={12} className="text-amber-600" />}
                            {derivedStatus === 'Belum Ada Assay' && <XCircle size={12} className="text-rose-600" />}
                            <span>{derivedStatus}</span>
                          </span>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs text-slate-500 sm:flex-row">
        <div>
          Menampilkan <strong className="text-slate-800">{filtered.length > 0 ? (page - 1) * pageSize + 1 : 0}</strong>{' '}
          sampai{' '}
          <strong className="text-slate-800">{Math.min(page * pageSize, filtered.length)}</strong> dari{' '}
          <strong className="text-slate-800">{filtered.length}</strong> data lubang bor
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <span className="px-2 font-mono font-bold text-slate-800">
            {page} / {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Selanjutnya
          </button>
        </div>
      </div>
    </div>
  );
}
