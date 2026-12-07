import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  KeyRound,
  ShieldAlert,
  Truck,
  Wrench,
} from 'lucide-react';
import type {
  ActiveModule,
  ActualInspection,
  DashboardSummary,
  ServiceRecord,
  SpareKeyStatus,
  VehicleMaster,
  VehicleTaxRecord,
} from '../types/fleet';
import { formatDateId, formatNumberId, formatRupiah } from '../utils/formatters';

interface DashboardViewProps {
  summary: DashboardSummary;
  vehicles: VehicleMaster[];
  recentInspections: ActualInspection[];
  upcomingTaxes: VehicleTaxRecord[];
  upcomingServices: ServiceRecord[];
  onNavigate: (mod: ActiveModule, opts?: { keyFilter?: SpareKeyStatus | 'ALL'; vehicleId?: string }) => void;
}

export function DashboardView({
  summary,
  vehicles,
  recentInspections,
  upcomingTaxes,
  upcomingServices,
  onNavigate,
}: DashboardViewProps) {
  const findPlate = (vehicleId: string) =>
    vehicles.find((v) => v.vehicle_id === vehicleId)?.nomor_polisi || vehicleId;

  const missingKeyUnits = vehicles.filter(
    (v) => v.status_kunci_cadangan === 'Tidak tersedia' || v.status_kunci_cadangan === 'Hilang'
  );

  const kpiCards = [
    {
      label: 'Total Kendaraan',
      value: summary.totalVehicles,
      sub: 'Unit terdaftar aktif',
      tone: 'text-slate-900',
      onClick: () => onNavigate('armada', { keyFilter: 'ALL' }),
    },
    {
      label: 'Unit Aktif',
      value: summary.activeUnits,
      sub: 'Siap operasional',
      tone: 'text-emerald-700',
      onClick: () => onNavigate('armada', { keyFilter: 'ALL' }),
    },
    {
      label: 'Unit di Bengkel',
      value: summary.workshopUnits,
      sub: 'Sedang perawatan',
      tone: 'text-amber-700',
      onClick: () => onNavigate('operasional'),
    },
    {
      label: 'Unit Bermasalah',
      value: summary.problemUnits,
      sub: 'Butuh penanganan',
      tone: 'text-red-700',
      onClick: () => onNavigate('operasional'),
    },
    {
      label: 'Tanpa Kunci Cadangan',
      value: summary.missingSpareKeys,
      sub: 'Prioritas pengadaan',
      tone: summary.missingSpareKeys > 0 ? 'text-red-700' : 'text-emerald-700',
      onClick: () => onNavigate('armada', { keyFilter: 'Tidak tersedia' }),
    },
    {
      label: 'Belum Diperiksa',
      value: summary.uninspectedVehicles,
      sub: 'Menunggu ceklis fisik',
      tone: 'text-amber-700',
      onClick: () => onNavigate('armada', { keyFilter: 'Belum diperiksa' }),
    },
    {
      label: 'Legalitas Jatuh Tempo',
      value: summary.expiringLegalities,
      sub: 'Dalam <= 30 hari',
      tone: 'text-amber-700',
      onClick: () => onNavigate('legalitas'),
    },
    {
      label: 'Pengingat Servis',
      value: summary.serviceReminders,
      sub: 'Jadwal servis aktif',
      tone: 'text-blue-700',
      onClick: () => onNavigate('operasional'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Primary Action Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Ringkasan Kesiapan Armada &amp; Kontrol Kunci
          </h2>
          <p className="text-sm text-slate-600">
            Pantau kesiapan kendaraan, status kunci cadangan, lokasi STNK, serta jadwal perawatan dalam satu portal.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('pemeriksaan')}
            className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <ClipboardList className="w-4 h-4" />
            <span>Mulai Pemeriksaan Lapangan</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="min-h-[44px] px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
          >
            Audit &amp; Migrasi
          </button>
        </div>
      </section>

      {/* 8 Operational KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" aria-label="Indikator Armada">
        {kpiCards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={card.onClick}
            className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <div className="text-xs font-medium text-slate-500">{card.label}</div>
            <div className={`mt-2 font-mono text-2xl sm:text-3xl font-bold tabular-nums ${card.tone}`}>
              {card.value}
            </div>
            <div className="mt-1 text-xs text-slate-500">{card.sub}</div>
          </button>
        ))}
      </section>

      {/* Priority Attention Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Missing Spare Key Triage */}
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-red-700" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                Prioritas Kunci Cadangan
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('armada', { keyFilter: 'Tidak tersedia' })}
              className="text-xs font-medium text-blue-700 hover:underline flex items-center gap-1 whitespace-nowrap"
            >
              <span>Lihat semua</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {missingKeyUnits.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              <span>Seluruh kendaraan aktif memiliki kunci cadangan terdata.</span>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {missingKeyUnits.map((unit) => (
                <div key={unit.vehicle_id} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span className="font-mono tabular-nums">{unit.nomor_polisi}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="truncate font-normal text-slate-600">{unit.merk_tipe}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{unit.lokasi_penempatan}</span>
                      <span aria-hidden="true">·</span>
                      <span>PIC: {unit.pic_nama}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-medium text-red-700">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {unit.status_kunci_cadangan}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('pemeriksaan', { vehicleId: unit.vehicle_id })}
                    className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap shrink-0"
                  >
                    Periksa
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Field Inspections */}
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-slate-700" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                Pemeriksaan Lapangan Terbaru
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('pemeriksaan')}
              className="text-xs font-medium text-blue-700 hover:underline flex items-center gap-1 whitespace-nowrap"
            >
              <span>Riwayat lengkap</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {recentInspections.map((insp) => (
              <div key={insp.inspect_id} className="py-3.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <span className="font-mono tabular-nums">{findPlate(insp.vehicle_id)}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {formatDateId(insp.tgl_pemeriksaan)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>STNK: {insp.lokasi_stnk}</span>
                    <span aria-hidden="true">·</span>
                    <span>Kunci Cadangan: {insp.status_kunci_cadangan}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatNumberId(insp.km_aktual)} km</span>
                  </div>
                </div>
                <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                  {insp.petugas_nama}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Bottom Operational Schedule Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                Pajak &amp; Permintaan Dana Aktif
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('legalitas')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Kelola Legalitas
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {upcomingTaxes.length === 0 ? (
              <p className="py-6 text-sm text-slate-500 text-center">Tidak ada tagihan pajak tertunda.</p>
            ) : (
              upcomingTaxes.map((tax) => (
                <div key={tax.tax_id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      <span className="font-mono tabular-nums">{findPlate(tax.vehicle_id)}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span>Pajak {tax.jenis_pajak === 'TAHUNAN' ? 'Tahunan' : '5 Tahunan'}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      Jatuh tempo <span className="font-mono tabular-nums">{tax.tgl_jatuh_tempo}</span>
                      <span className="mx-1.5">·</span>
                      <span>{tax.status_permintaan_dana}</span>
                    </div>
                  </div>
                  <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatRupiah(tax.nominal_estimasi)}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-blue-700" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                Agenda Servis &amp; Bengkel
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('operasional')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Buka Operasional
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {upcomingServices.length === 0 ? (
              <p className="py-6 text-sm text-slate-500 text-center">Tidak ada antrean servis terbuka.</p>
            ) : (
              upcomingServices.map((svc) => (
                <div key={svc.service_id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      <span className="font-mono tabular-nums">{findPlate(svc.vehicle_id)}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span>{svc.bengkel}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
                      <span className="font-mono tabular-nums">{svc.tgl_servis}</span>
                      <span>·</span>
                      <span>{svc.status_servis}</span>
                    </div>
                  </div>
                  <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {formatRupiah(svc.total_biaya)}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
