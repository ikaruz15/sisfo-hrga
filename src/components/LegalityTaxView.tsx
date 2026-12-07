import { useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, FileCheck2, Plus, Receipt, X } from 'lucide-react';
import type { LegalityRecord, UserRole, VehicleMaster, VehicleTaxRecord } from '../types/fleet';
import { daysUntil, formatRupiah } from '../utils/formatters';

interface LegalityTaxViewProps {
  vehicles: VehicleMaster[];
  legalities: LegalityRecord[];
  taxes: VehicleTaxRecord[];
  activeRole: UserRole;
  onCreateLegality: (payload: Record<string, any>) => Promise<void>;
  onCreateTax: (payload: Record<string, any>) => Promise<void>;
  onUpdateTaxStatus: (taxId: string, status: VehicleTaxRecord['status_permintaan_dana']) => Promise<void>;
}

export function LegalityTaxView({
  vehicles,
  legalities,
  taxes,
  activeRole,
  onCreateLegality,
  onCreateTax,
  onUpdateTaxStatus,
}: LegalityTaxViewProps) {
  const [tab, setTab] = useState<'legal' | 'tax'>('legal');
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [taxModalOpen, setTaxModalOpen] = useState(false);

  const canManage = activeRole === 'DEVELOPER' || activeRole === 'HRGA';
  const activeUnits = vehicles.filter((v) => !v.is_archived);
  const findPlate = (id: string) => vehicles.find((v) => v.vehicle_id === id)?.nomor_polisi || id;

  // Legal form
  const [lVehicleId, setLVehicleId] = useState(activeUnits[0]?.vehicle_id || '');
  const [lJenis, setLJenis] = useState<LegalityRecord['jenis_dokumen']>('STNK');
  const [lNomor, setLNomor] = useState('');
  const [lVendor, setLVendor] = useState('');
  const [lTerbit, setLTerbit] = useState('');
  const [lTempo, setLTempo] = useState('');
  const [lLokasi, setLLokasi] = useState('Kantor');
  const [lCatatan, setLCatatan] = useState('');

  // Tax form
  const [tVehicleId, setTVehicleId] = useState(activeUnits[0]?.vehicle_id || '');
  const [tJenis, setTJenis] = useState<VehicleTaxRecord['jenis_pajak']>('TAHUNAN');
  const [tTahun, setTTahun] = useState(2026);
  const [tBulanDana, setTBulanDana] = useState('Desember');
  const [tTempo, setTTempo] = useState('');
  const [tEstimasi, setTEstimasi] = useState(0);

  const handleSaveLegal = async (e: FormEvent) => {
    e.preventDefault();
    await onCreateLegality({
      vehicle_id: lVehicleId,
      jenis_dokumen: lJenis,
      nomor_dokumen: lNomor,
      vendor_penerbit: lVendor,
      tgl_terbit: lTerbit,
      tgl_jatuh_tempo: lTempo,
      lokasi_fisik: lLokasi,
      catatan: lCatatan,
    });
    setLegalModalOpen(false);
    setLNomor('');
    setLVendor('');
  };

  const handleSaveTax = async (e: FormEvent) => {
    e.preventDefault();
    await onCreateTax({
      vehicle_id: tVehicleId,
      jenis_pajak: tJenis,
      periode_tahun: Number(tTahun),
      bulan_dana: tBulanDana,
      tgl_jatuh_tempo: tTempo,
      nominal_estimasi: Number(tEstimasi),
    });
    setTaxModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('legal')}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
              tab === 'legal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Dokumen Legalitas ({legalities.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('tax')}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 ${
              tab === 'tax' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Pajak &amp; Dana ({taxes.length})</span>
          </button>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => (tab === 'legal' ? setLegalModalOpen(true) : setTaxModalOpen(true))}
            className="min-h-[42px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{tab === 'legal' ? 'Tambah Dokumen' : 'Tambah Jadwal Pajak'}</span>
          </button>
        )}
      </div>

      {tab === 'legal' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="divide-y divide-slate-100">
            {legalities.map((doc) => {
              const remaining = daysUntil(doc.tgl_jatuh_tempo);
              const urgent = remaining !== null && remaining <= 30;
              return (
                <div key={doc.legal_id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span className="font-mono tabular-nums">{findPlate(doc.vehicle_id)}</span>
                      <span className="text-slate-300">·</span>
                      <span>{doc.jenis_dokumen}</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono text-xs text-slate-500">{doc.nomor_dokumen}</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      Lokasi fisik: <strong>{doc.lokasi_fisik}</strong>
                      {doc.vendor_penerbit ? ` · Penerbit: ${doc.vendor_penerbit}` : ''} · Jatuh tempo{' '}
                      <span className="font-mono tabular-nums">{doc.tgl_jatuh_tempo}</span>
                    </div>
                    {doc.catatan && <p className="mt-1 text-xs text-slate-500">{doc.catatan}</p>}
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    {urgent ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {remaining !== null && remaining < 0
                          ? `Terlambat ${Math.abs(remaining)} hari`
                          : `Jatuh tempo ${remaining} hari lagi`}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {doc.status_dokumen}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="divide-y divide-slate-100">
            {taxes.map((t) => (
              <div key={t.tax_id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    <span className="font-mono tabular-nums">{findPlate(t.vehicle_id)}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>
                      Pajak {t.jenis_pajak === 'TAHUNAN' ? 'Tahunan' : '5 Tahunan'} ({t.periode_tahun})
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-600">
                    Jatuh tempo <span className="font-mono tabular-nums">{t.tgl_jatuh_tempo}</span>
                    {t.bulan_dana ? ` · Bulan Dana: ${t.bulan_dana}` : ''} · Estimasi{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatRupiah(t.nominal_estimasi)}
                    </span>
                    {t.nominal_realisasi > 0 && ` · Realisasi ${formatRupiah(t.nominal_realisasi)}`}
                  </div>
                </div>

                <div>
                  {canManage ? (
                    <select
                      value={t.status_permintaan_dana}
                      onChange={(e) =>
                        onUpdateTaxStatus(t.tax_id, e.target.value as VehicleTaxRecord['status_permintaan_dana'])
                      }
                      className="min-h-[40px] px-3 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50"
                    >
                      <option value="Belum Diajukan">Belum Diajukan</option>
                      <option value="Menunggu Approval">Menunggu Approval</option>
                      <option value="Dana Disetujui">Dana Disetujui</option>
                      <option value="Sudah Dibayar">Sudah Dibayar</option>
                    </select>
                  ) : (
                    <span className="text-xs font-semibold text-slate-700">{t.status_permintaan_dana}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {legalModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display text-base font-semibold text-slate-900">Tambah Dokumen Legalitas</h3>
              <button type="button" onClick={() => setLegalModalOpen(false)} className="p-2 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveLegal} className="mt-4 space-y-3">
              <select value={lVehicleId} onChange={(e) => setLVehicleId(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                {activeUnits.map((v) => (
                  <option key={v.vehicle_id} value={v.vehicle_id}>{v.nomor_polisi} — {v.merk_tipe}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <select value={lJenis} onChange={(e) => setLJenis(e.target.value as any)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                  <option value="STNK">STNK</option>
                  <option value="BPKB">BPKB</option>
                  <option value="KIR">KIR</option>
                  <option value="ASURANSI">Asuransi</option>
                </select>
                <input required placeholder="Nomor Dokumen" value={lNomor} onChange={(e) => setLNomor(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Tanggal Terbit</label>
                  <input type="date" value={lTerbit} onChange={(e) => setLTerbit(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Jatuh Tempo *</label>
                  <input required type="date" value={lTempo} onChange={(e) => setLTempo(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input placeholder="Lokasi Fisik (Kantor / Manajemen / SPPI)" value={lLokasi} onChange={(e) => setLLokasi(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
                <input placeholder="Vendor / Penerbit (Dishub / Asuransi)" value={lVendor} onChange={(e) => setLVendor(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
              </div>
              <input placeholder="Catatan" value={lCatatan} onChange={(e) => setLCatatan(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setLegalModalOpen(false)} className="min-h-[44px] px-4 text-sm border border-slate-200 rounded-lg">Batal</button>
                <button type="submit" className="min-h-[44px] px-5 text-sm font-medium text-white bg-blue-700 rounded-lg">Simpan Dokumen</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {taxModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display text-base font-semibold text-slate-900">Tambah Jadwal Pajak Kendaraan</h3>
              <button type="button" onClick={() => setTaxModalOpen(false)} className="p-2 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTax} className="mt-4 space-y-3">
              <select value={tVehicleId} onChange={(e) => setTVehicleId(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                {activeUnits.map((v) => (
                  <option key={v.vehicle_id} value={v.vehicle_id}>{v.nomor_polisi} — {v.merk_tipe}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <select value={tJenis} onChange={(e) => setTJenis(e.target.value as any)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                  <option value="TAHUNAN">Pajak Tahunan</option>
                  <option value="LIMA_TAHUNAN">Pajak 5 Tahunan</option>
                </select>
                <input type="number" value={tTahun} onChange={(e) => setTTahun(Number(e.target.value))} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <input required type="date" value={tTempo} onChange={(e) => setTTempo(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
                <select value={tBulanDana} onChange={(e) => setTBulanDana(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                  {['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'].map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <input required type="number" min={0} placeholder="Estimasi (Rp)" value={tEstimasi} onChange={(e) => setTEstimasi(Number(e.target.value))} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setTaxModalOpen(false)} className="min-h-[44px] px-4 text-sm border border-slate-200 rounded-lg">Batal</button>
                <button type="submit" className="min-h-[44px] px-5 text-sm font-medium text-white bg-blue-700 rounded-lg">Simpan Pajak</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
