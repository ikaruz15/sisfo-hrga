import { useState } from 'react';
import { Download } from 'lucide-react';
import type {
  ActualInspection,
  LegalityRecord,
  ServiceRecord,
  VehicleMaster,
  VehicleTaxRecord,
} from '../types/fleet';
import { formatNumberId, formatRupiah } from '../utils/formatters';

interface ReportsViewProps {
  vehicles: VehicleMaster[];
  inspections: ActualInspection[];
  services: ServiceRecord[];
  legalities: LegalityRecord[];
  taxes: VehicleTaxRecord[];
}

export function ReportsView({ vehicles, inspections, services, legalities, taxes }: ReportsViewProps) {
  const [reportTab, setReportTab] = useState<'kendaraan' | 'kunci' | 'pemeriksaan' | 'servis' | 'biaya' | 'legalitas'>('kendaraan');

  const activeUnits = vehicles.filter((v) => !v.is_archived);
  const totalServisCost = services.reduce((a, b) => a + b.total_biaya, 0);
  const totalTaxEst = taxes.reduce((a, b) => a + b.nominal_estimasi, 0);

  const exportCsv = () => {
    let rows: string[][] = [];
    let filename = `rekap_${reportTab}_2026.csv`;

    if (reportTab === 'kendaraan' || reportTab === 'kunci') {
      rows = [
        ['vehicle_id', 'nomor_polisi', 'merk_tipe', 'lokasi_penempatan', 'pic_nama', 'status_operasional', 'status_kunci_cadangan', 'lokasi_stnk', 'km_terakhir'],
        ...activeUnits.map((v) => [
          v.vehicle_id,
          v.nomor_polisi,
          v.merk_tipe,
          v.lokasi_penempatan,
          v.pic_nama,
          v.status_operasional,
          v.status_kunci_cadangan,
          v.lokasi_stnk,
          String(v.km_terakhir),
        ]),
      ];
    } else if (reportTab === 'pemeriksaan') {
      rows = [
        [
          'inspect_id',
          'vehicle_id',
          'tgl_pemeriksaan',
          'petugas',
          'km_aktual',
          'kunci_utama',
          'kunci_cadangan',
          'status_kunci_cadangan',
          'lokasi_stnk',
          'kondisi_ban',
          'kondisi_body',
          'kondisi_mesin',
          'kondisi_air_radiator',
          'kebersihan_mobil',
          'kondisi_kelistrikan_lampu',
          'kondisi_rem_kaki',
          'kelengkapan_darurat',
        ],
        ...inspections.map((i) => [
          i.inspect_id,
          i.vehicle_id,
          i.tgl_pemeriksaan,
          i.petugas_nama,
          String(i.km_aktual),
          i.kunci_utama_ada,
          i.kunci_cadangan_ada,
          i.status_kunci_cadangan,
          i.lokasi_stnk,
          i.kondisi_ban || '',
          i.kondisi_body || '',
          i.kondisi_mesin || '',
          i.kondisi_air_radiator || '',
          i.kebersihan_mobil || '',
          i.kondisi_kelistrikan_lampu || '',
          i.kondisi_rem_kaki || '',
          i.kelengkapan_darurat || '',
        ]),
      ];
    } else if (reportTab === 'servis' || reportTab === 'biaya') {
      rows = [
        ['service_id', 'vehicle_id', 'tgl_servis', 'kategori', 'bengkel', 'km_servis', 'total_biaya', 'status_servis'],
        ...services.map((s) => [
          s.service_id,
          s.vehicle_id,
          s.tgl_servis,
          s.kategori,
          s.bengkel,
          String(s.km_servis),
          String(s.total_biaya),
          s.status_servis,
        ]),
      ];
    } else {
      rows = [
        ['legal_id', 'vehicle_id', 'jenis_dokumen', 'nomor_dokumen', 'tgl_jatuh_tempo', 'lokasi_fisik', 'status_dokumen'],
        ...legalities.map((l) => [
          l.legal_id,
          l.vehicle_id,
          l.jenis_dokumen,
          l.nomor_dokumen,
          l.tgl_jatuh_tempo,
          l.lokasi_fisik,
          l.status_dokumen,
        ]),
      ];
    }

    const csvContent = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {[
            { id: 'kendaraan', label: 'Kendaraan' },
            { id: 'kunci', label: 'Kunci Cadangan' },
            { id: 'pemeriksaan', label: 'Pemeriksaan' },
            { id: 'servis', label: 'Servis' },
            { id: 'biaya', label: 'Biaya' },
            { id: 'legalitas', label: 'Legalitas' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setReportTab(t.id as any)}
              className={`min-h-[38px] px-3 text-xs font-medium rounded-md whitespace-nowrap ${
                reportTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={exportCsv}
          className="min-h-[42px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>Ekspor CSV</span>
        </button>
      </div>

      {/* Cost & Readiness Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Akumulasi Servis</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">{formatRupiah(totalServisCost)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Estimasi Pajak</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">{formatRupiah(totalTaxEst)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Kepatuhan Kunci Cadangan</div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {activeUnits.filter((v) => v.status_kunci_cadangan === 'Tersedia').length} / {activeUnits.length} unit
          </div>
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          {(reportTab === 'kendaraan' || reportTab === 'kunci') && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">ID &amp; Nopol</th>
                  <th className="py-3 px-4">Unit</th>
                  <th className="py-3 px-4">Lokasi</th>
                  <th className="py-3 px-4">Status Kunci Cadangan</th>
                  <th className="py-3 px-4">Lokasi STNK</th>
                  <th className="py-3 px-4 text-right">KM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeUnits.map((v) => (
                  <tr key={v.vehicle_id}>
                    <td className="py-3 px-4 font-mono font-semibold">{v.nomor_polisi} · {v.vehicle_id}</td>
                    <td className="py-3 px-4">{v.merk_tipe}</td>
                    <td className="py-3 px-4">{v.lokasi_penempatan}</td>
                    <td className="py-3 px-4 font-medium">{v.status_kunci_cadangan}</td>
                    <td className="py-3 px-4">{v.lokasi_stnk}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatNumberId(v.km_terakhir)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportTab === 'pemeriksaan' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">ID Inspeksi</th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">ID Kendaraan</th>
                  <th className="py-3 px-4">Petugas</th>
                  <th className="py-3 px-4">Kunci Cadangan</th>
                  <th className="py-3 px-4">STNK</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inspections.map((i) => (
                  <tr key={i.inspect_id}>
                    <td className="py-3 px-4 font-mono">{i.inspect_id}</td>
                    <td className="py-3 px-4 font-mono">{i.tgl_pemeriksaan}</td>
                    <td className="py-3 px-4 font-mono">{i.vehicle_id}</td>
                    <td className="py-3 px-4">{i.petugas_nama}</td>
                    <td className="py-3 px-4">{i.status_kunci_cadangan}</td>
                    <td className="py-3 px-4">{i.lokasi_stnk}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {(reportTab === 'servis' || reportTab === 'biaya') && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">ID Servis</th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Bengkel</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Biaya</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {services.map((s) => (
                  <tr key={s.service_id}>
                    <td className="py-3 px-4 font-mono">{s.service_id}</td>
                    <td className="py-3 px-4 font-mono">{s.tgl_servis}</td>
                    <td className="py-3 px-4">{s.bengkel}</td>
                    <td className="py-3 px-4">{s.kategori}</td>
                    <td className="py-3 px-4">{s.status_servis}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">{formatRupiah(s.total_biaya)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportTab === 'legalitas' && (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">ID Dokumen</th>
                  <th className="py-3 px-4">ID Kendaraan</th>
                  <th className="py-3 px-4">Jenis</th>
                  <th className="py-3 px-4">Nomor</th>
                  <th className="py-3 px-4">Jatuh Tempo</th>
                  <th className="py-3 px-4">Lokasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {legalities.map((l) => (
                  <tr key={l.legal_id}>
                    <td className="py-3 px-4 font-mono">{l.legal_id}</td>
                    <td className="py-3 px-4 font-mono">{l.vehicle_id}</td>
                    <td className="py-3 px-4">{l.jenis_dokumen}</td>
                    <td className="py-3 px-4 font-mono">{l.nomor_dokumen}</td>
                    <td className="py-3 px-4 font-mono">{l.tgl_jatuh_tempo}</td>
                    <td className="py-3 px-4">{l.lokasi_fisik}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
