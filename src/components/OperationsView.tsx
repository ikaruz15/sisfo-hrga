import { useMemo, useState, type FormEvent } from 'react';
import { CarFront, History, Plus, ShieldAlert, Trash2, Wrench, X } from 'lucide-react';
import type {
  ReplacementLoanRecord,
  ServiceDetailItem,
  ServiceRecord,
  UserRole,
  VehicleCaseRecord,
  VehicleMaster,
} from '../types/fleet';
import { formatDateId, formatNumberId, formatRupiah } from '../utils/formatters';

interface OperationsViewProps {
  vehicles: VehicleMaster[];
  services: ServiceRecord[];
  serviceDetails: ServiceDetailItem[];
  cases: VehicleCaseRecord[];
  loans: ReplacementLoanRecord[];
  activeRole: UserRole;
  onCreateService: (payload: Record<string, any>) => Promise<void>;
  onUpdateServiceStatus: (serviceId: string, status: ServiceRecord['status_servis']) => Promise<void>;
  onCreateCase: (payload: Record<string, any>) => Promise<void>;
  onUpdateCase: (
    caseId: string,
    payload: {
      status_case?: VehicleCaseRecord['status_case'];
      jalur_penanganan?: VehicleCaseRecord['jalur_penanganan'];
      estimasi_biaya?: number;
    }
  ) => Promise<void>;
  onCreateLoan: (payload: Record<string, any>) => Promise<void>;
  onReturnLoan: (loanId: string) => Promise<void>;
}

function formatCaseKategoriLabel(kat: VehicleCaseRecord['kategori_case']) {
  if (kat === 'PERBAIKAN_CEK_RUTIN') return 'Perbaikan / Cek Rutin';
  return kat;
}

export function OperationsView({
  vehicles,
  services,
  serviceDetails,
  cases,
  loans,
  activeRole,
  onCreateService,
  onUpdateServiceStatus,
  onCreateCase,
  onUpdateCase,
  onCreateLoan,
  onReturnLoan,
}: OperationsViewProps) {
  const [tab, setTab] = useState<'services' | 'cases' | 'loans'>('services');
  const [svcModalOpen, setSvcModalOpen] = useState(false);
  const [caseModalOpen, setCaseModalOpen] = useState(false);
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [maintenanceVehicleFilter, setMaintenanceVehicleFilter] = useState<string>('ALL');

  const canManageOps = activeRole === 'DEVELOPER' || activeRole === 'HRGA';
  const canReportCase = activeRole === 'DEVELOPER' || activeRole === 'HRGA' || activeRole === 'DRIVER';
  const activeUnits = vehicles.filter((v) => !v.is_archived);
  const findUnitLabel = (id: string) => {
    const u = vehicles.find((v) => v.vehicle_id === id);
    return u ? `${u.nomor_polisi} · ${u.merk_tipe}` : id;
  };

  // Service Form State
  const [sVehicleId, setSVehicleId] = useState(activeUnits[0]?.vehicle_id || '');
  const [sTgl, setSTgl] = useState(new Date().toISOString().slice(0, 10));
  const [sKategori, setSKategori] = useState<ServiceRecord['kategori']>('SERVIS_RUTIN');
  const [sBengkel, setSBengkel] = useState('');
  const [sKm, setSKm] = useState(0);
  const [sStatus, setSStatus] = useState<ServiceRecord['status_servis']>('Sedang Dikerjakan');
  const [sCaseId, setSCaseId] = useState('');
  const [sCatatan, setSCatatan] = useState('');
  const [sItems, setSItems] = useState<
    { jenis_item: 'JASA' | 'SPAREPART' | 'OLI'; nama_item: string; qty: number; harga_satuan: number }[]
  >([{ jenis_item: 'JASA', nama_item: 'Servis Berkala', qty: 1, harga_satuan: 450000 }]);

  // Case Form State
  const [cVehicleId, setCVehicleId] = useState(activeUnits[0]?.vehicle_id || '');
  const [cTgl, setCTgl] = useState(new Date().toISOString().slice(0, 10));
  const [cKategori, setCKategori] = useState<VehicleCaseRecord['kategori_case']>('KERUSAKAN');
  const [cJalur, setCJalur] = useState<NonNullable<VehicleCaseRecord['jalur_penanganan']>>('Menunggu Keputusan HRGA');
  const [cPicDriver, setCPicDriver] = useState('');
  const [cSeverity, setCSeverity] = useState<VehicleCaseRecord['tingkat_keparahan']>('Sedang');
  const [cEstimasi, setCEstimasi] = useState(0);
  const [cKronologi, setCKronologi] = useState('');

  // Loan Form State
  const [lVehicleId, setLVehicleId] = useState(activeUnits[0]?.vehicle_id || '');
  const [lCaseId, setLCaseId] = useState('');
  const [lUnitPengganti, setLUnitPengganti] = useState('');
  const [lLokasiAsal, setLLokasiAsal] = useState('Sunbiz Porong');
  const [lLokasiTujuan, setLLokasiTujuan] = useState('');
  const [lPeminjam, setLPeminjam] = useState('');
  const [lKmKeluar, setLKmKeluar] = useState(0);
  const [lTglPinjam, setLTglPinjam] = useState(new Date().toISOString().slice(0, 10));
  const [lTglKembali, setLTglKembali] = useState('');
  const [lCatatan, setLCatatan] = useState('');

  const svcCalculatedTotal = sItems.reduce((acc, it) => acc + it.qty * it.harga_satuan, 0);

  const perVehicleMaintenance = useMemo(() => {
    return activeUnits.map((unit) => {
      const unitSvcs = services
        .filter((s) => s.vehicle_id === unit.vehicle_id)
        .sort((a, b) => String(b.tgl_servis || '').localeCompare(String(a.tgl_servis || '')));
      const totalBiaya = unitSvcs.reduce((acc, s) => acc + Number(s.total_biaya || 0), 0);
      const latest = unitSvcs[0] || null;
      return {
        unit,
        services: unitSvcs,
        count: unitSvcs.length,
        totalBiaya,
        latest,
      };
    });
  }, [activeUnits, services]);

  const filteredServices = useMemo(() => {
    if (maintenanceVehicleFilter === 'ALL') return services;
    return services.filter((s) => s.vehicle_id === maintenanceVehicleFilter);
  }, [maintenanceVehicleFilter, services]);

  const selectedUnitSummary = useMemo(() => {
    if (maintenanceVehicleFilter === 'ALL') return null;
    return perVehicleMaintenance.find((x) => x.unit.vehicle_id === maintenanceVehicleFilter) || null;
  }, [maintenanceVehicleFilter, perVehicleMaintenance]);

  const handleSaveService = async (e: FormEvent) => {
    e.preventDefault();
    await onCreateService({
      vehicle_id: sVehicleId,
      tgl_servis: sTgl,
      kategori: sKategori,
      bengkel: sBengkel,
      km_servis: Number(sKm),
      status_servis: sStatus,
      case_id: sCaseId,
      catatan: sCatatan,
      items: sItems,
    });
    setSvcModalOpen(false);
  };

  const handleSaveCase = async (e: FormEvent) => {
    e.preventDefault();
    await onCreateCase({
      vehicle_id: cVehicleId,
      tgl_kejadian: cTgl,
      kategori_case: cKategori,
      jalur_penanganan: canManageOps ? cJalur : 'Menunggu Keputusan HRGA',
      pic_driver: cPicDriver,
      tingkat_keparahan: cSeverity,
      estimasi_biaya: Number(cEstimasi),
      kronologi: cKronologi,
    });
    setCaseModalOpen(false);
    setCKronologi('');
    setCPicDriver('');
  };

  const handleSaveLoan = async (e: FormEvent) => {
    e.preventDefault();
    await onCreateLoan({
      vehicle_id: lVehicleId,
      case_id: lCaseId,
      unit_pengganti_info: lUnitPengganti,
      lokasi_asal: lLokasiAsal,
      lokasi_tujuan: lLokasiTujuan,
      peminjam_nama: lPeminjam,
      km_keluar: Number(lKmKeluar),
      tgl_pinjam: lTglPinjam,
      tgl_kembali_rencana: lTglKembali,
      catatan: lCatatan,
    });
    setLoanModalOpen(false);
    setLUnitPengganti('');
    setLLokasiTujuan('');
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation & Context Action */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {[
            { id: 'services', label: `Servis & Oli (${services.length})`, icon: Wrench },
            { id: 'cases', label: `Case & Insiden (${cases.length})`, icon: ShieldAlert },
            { id: 'loans', label: `Unit Pengganti (${loans.length})`, icon: CarFront },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as any)}
                className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
                  tab === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {tab === 'services' && canManageOps && (
            <button
              type="button"
              onClick={() => setSvcModalOpen(true)}
              className="min-h-[42px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Catat Servis / Oli</span>
            </button>
          )}
          {tab === 'cases' && canReportCase && (
            <button
              type="button"
              onClick={() => setCaseModalOpen(true)}
              className="min-h-[42px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Laporkan Case</span>
            </button>
          )}
          {tab === 'loans' && canManageOps && (
            <button
              type="button"
              onClick={() => setLoanModalOpen(true)}
              className="min-h-[42px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Pinjam Unit Pengganti</span>
            </button>
          )}
        </div>
      </div>

      {/* Servis & Detail Sparepart Tab */}
      {tab === 'services' && (
        <div className="space-y-5">
          {/* Kartu Riwayat Maintenance per Mobil */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <History className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Kartu Riwayat Maintenance per Mobil
                  </h3>
                  <p className="text-xs text-slate-500">
                    Pilih kendaraan untuk melihat kartu akumulasi servis, biaya perbaikan, KM servis terakhir, dan rincian sparepart per unit.
                  </p>
                </div>
              </div>
              <select
                value={maintenanceVehicleFilter}
                onChange={(e) => setMaintenanceVehicleFilter(e.target.value)}
                aria-label="Filter kartu maintenance per mobil"
                className="min-h-[40px] px-3 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50 text-slate-900"
              >
                <option value="ALL">Semua Unit Armada ({activeUnits.length})</option>
                {activeUnits.map((v) => (
                  <option key={v.vehicle_id} value={v.vehicle_id}>
                    {v.nomor_polisi} — {v.merk_tipe}
                  </option>
                ))}
              </select>
            </div>

            {selectedUnitSummary ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs text-slate-500">
                      {selectedUnitSummary.unit.vehicle_id} · {selectedUnitSummary.unit.lokasi_penempatan}
                    </div>
                    <div className="font-display text-base font-bold text-slate-900">
                      {selectedUnitSummary.unit.nomor_polisi} — {selectedUnitSummary.unit.merk_tipe}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMaintenanceVehicleFilter('ALL')}
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    Tampilkan Semua Unit
                  </button>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 bg-white border border-slate-200 rounded-lg">
                    <div className="text-slate-500">Total Maintenance</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {selectedUnitSummary.count}x servis
                    </div>
                  </div>
                  <div className="p-3 bg-white border border-slate-200 rounded-lg">
                    <div className="text-slate-500">Akumulasi Biaya</div>
                    <div className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {formatRupiah(selectedUnitSummary.totalBiaya)}
                    </div>
                  </div>
                  <div className="p-3 bg-white border border-slate-200 rounded-lg">
                    <div className="text-slate-500">Servis Terakhir</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {selectedUnitSummary.latest ? formatDateId(selectedUnitSummary.latest.tgl_servis) : 'Belum ada'}
                    </div>
                    {selectedUnitSummary.latest && (
                      <div className="text-[11px] text-slate-500 truncate">{selectedUnitSummary.latest.bengkel}</div>
                    )}
                  </div>
                  <div className="p-3 bg-white border border-slate-200 rounded-lg">
                    <div className="text-slate-500">Target KM Berikutnya</div>
                    <div className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {selectedUnitSummary.latest?.km_berikutnya
                        ? `${formatNumberId(selectedUnitSummary.latest.km_berikutnya)} km`
                        : `${formatNumberId(selectedUnitSummary.unit.km_terakhir)} km (kini)`}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {perVehicleMaintenance.map(({ unit, count, totalBiaya, latest }) => (
                  <button
                    key={unit.vehicle_id}
                    type="button"
                    onClick={() => setMaintenanceVehicleFilter(unit.vehicle_id)}
                    className="text-left p-3.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/30 transition space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-xs font-bold text-slate-900">{unit.nomor_polisi}</div>
                        <div className="text-xs font-medium text-slate-700 truncate max-w-[180px]">{unit.merk_tipe}</div>
                      </div>
                      <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
                        {count}x servis
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100">
                      <span className="text-slate-500">
                        {latest ? `Terakhir: ${latest.tgl_servis}` : 'Belum ada servis'}
                      </span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatRupiah(totalBiaya)}
                      </span>
                    </div>
                  </button>
                ))}
                {perVehicleMaintenance.length === 0 && (
                  <div className="col-span-full py-4 text-center text-xs text-slate-500">
                    Belum ada unit kendaraan aktif di Master Armada.
                  </div>
                )}
              </div>
            )}
          </section>

          <div className="space-y-4">
            {filteredServices.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                Belum ada riwayat transaksi servis untuk unit yang dipilih.
              </div>
            ) : (
              filteredServices.map((svc) => {
                const details = serviceDetails.filter((d) => d.service_id === svc.service_id);
                return (
                  <section key={svc.service_id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <div className="font-mono text-xs text-slate-500 tabular-nums">
                          {svc.service_id} · {svc.tgl_servis} · {svc.kategori} · KM {formatNumberId(svc.km_servis)}
                          {svc.case_id ? ` · Terhubung ke ${svc.case_id}` : ''}
                        </div>
                        <h3 className="font-display text-base font-semibold text-slate-900 mt-0.5">
                          {findUnitLabel(svc.vehicle_id)} — {svc.bengkel}
                        </h3>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                          {formatRupiah(svc.total_biaya)}
                        </span>
                        {canManageOps ? (
                          <select
                            value={svc.status_servis}
                            onChange={(e) =>
                              onUpdateServiceStatus(svc.service_id, e.target.value as ServiceRecord['status_servis'])
                            }
                            className="h-9 px-2.5 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50"
                          >
                            <option value="Terjadwal">Terjadwal</option>
                            <option value="Sedang Dikerjakan">Sedang Dikerjakan</option>
                            <option value="Selesai">Selesai</option>
                          </select>
                        ) : (
                          <span className="text-xs font-medium text-slate-600">{svc.status_servis}</span>
                        )}
                      </div>
                    </div>

                    {details.length > 0 && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="text-slate-500 border-b border-slate-100">
                              <th className="py-2 pr-3">Jenis</th>
                              <th className="py-2 pr-3">Pekerjaan / Sparepart</th>
                              <th className="py-2 pr-3 text-right">Qty</th>
                              <th className="py-2 pr-3 text-right">Harga Satuan</th>
                              <th className="py-2 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {details.map((d) => (
                              <tr key={d.detail_id}>
                                <td className="py-2 pr-3 font-medium text-slate-600">{d.jenis_item}</td>
                                <td className="py-2 pr-3 text-slate-900">{d.nama_item}</td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">{d.qty}</td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">{formatRupiah(d.harga_satuan)}</td>
                                <td className="py-2 text-right font-mono font-medium tabular-nums">{formatRupiah(d.subtotal)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {svc.catatan && <p className="text-xs text-slate-500">{svc.catatan}</p>}
                  </section>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Case Kendaraan Tab */}
      {tab === 'cases' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cases.map((c) => {
            const currentJalur = c.jalur_penanganan || 'Menunggu Keputusan HRGA';
            return (
              <section key={c.case_id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-mono text-xs text-slate-500 tabular-nums">
                      {c.case_id} · {c.tgl_kejadian} · {formatCaseKategoriLabel(c.kategori_case)} ({c.tingkat_keparahan})
                    </div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 mt-1">
                      {findUnitLabel(c.vehicle_id)}
                    </h3>
                  </div>
                  {canManageOps ? (
                    <select
                      value={c.status_case}
                      onChange={(e) =>
                        onUpdateCase(c.case_id, {
                          status_case: e.target.value as VehicleCaseRecord['status_case'],
                        })
                      }
                      aria-label={`Status case ${c.case_id}`}
                      className="h-9 px-2 text-xs border border-slate-200 rounded-lg bg-slate-50"
                    >
                      <option value="Terbuka">Terbuka</option>
                      <option value="Proses Perbaikan">Proses Perbaikan</option>
                      <option value="Menunggu Sparepart">Menunggu Sparepart</option>
                      <option value="Selesai">Selesai</option>
                    </select>
                  ) : (
                    <span className="text-xs font-medium text-slate-700">{c.status_case}</span>
                  )}
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">{c.kronologi}</p>

                {/* Vonis Jalur Asuransi oleh HRGA */}
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-700">Vonis Asuransi HRGA:</span>
                  {canManageOps ? (
                    <select
                      value={currentJalur}
                      onChange={(e) =>
                        onUpdateCase(c.case_id, {
                          jalur_penanganan: e.target.value as VehicleCaseRecord['jalur_penanganan'],
                        })
                      }
                      aria-label={`Vonis asuransi HRGA untuk ${c.case_id}`}
                      className={`h-8 px-2.5 text-xs font-semibold rounded-md border ${
                        currentJalur === 'Menunggu Keputusan HRGA'
                          ? 'bg-amber-50 border-amber-300 text-amber-900'
                          : currentJalur === 'Klaim Asuransi'
                          ? 'bg-blue-50 border-blue-300 text-blue-800'
                          : 'bg-white border-slate-300 text-slate-800'
                      }`}
                    >
                      <option value="Menunggu Keputusan HRGA">Menunggu Keputusan HRGA</option>
                      <option value="Klaim Asuransi">Klaim Asuransi</option>
                      <option value="Non-Asuransi (Mandiri)">Non-Asuransi (Mandiri)</option>
                    </select>
                  ) : (
                    <span
                      className={`font-semibold ${
                        currentJalur === 'Menunggu Keputusan HRGA'
                          ? 'text-amber-700'
                          : currentJalur === 'Klaim Asuransi'
                          ? 'text-blue-700'
                          : 'text-slate-700'
                      }`}
                    >
                      {currentJalur}
                    </span>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>PIC / Driver: {c.pic_driver || '-'}</span>
                  <span>
                    Estimasi: <strong className="font-mono text-slate-900">{formatRupiah(c.estimasi_biaya)}</strong> ·{' '}
                    {c.service_id ? `Servis: ${c.service_id}` : 'Belum ada link servis'}
                  </span>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Peminjaman Unit Pengganti Tab */}
      {tab === 'loans' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="divide-y divide-slate-100">
            {loans.map((l) => (
              <div key={l.loan_id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-xs text-slate-500 tabular-nums">
                    {l.loan_id} · Unit Asal: {findUnitLabel(l.vehicle_id)} {l.case_id ? `· ${l.case_id}` : ''}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-1">{l.unit_pengganti_info}</div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Peminjam: {l.peminjam_nama} · Rute: {l.lokasi_asal || '-'} → {l.lokasi_tujuan || '-'} · Pinjam: {l.tgl_pinjam} · Rencana Kembali: {l.tgl_kembali_rencana || '-'}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-semibold ${l.status_pinjam === 'Dikembalikan' ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {l.status_pinjam}
                  </span>
                  {canManageOps && l.status_pinjam !== 'Dikembalikan' && (
                    <button
                      type="button"
                      onClick={() => onReturnLoan(l.loan_id)}
                      className="min-h-[40px] px-3 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg"
                    >
                      Tandai Dikembalikan
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create Service Modal */}
      {svcModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl bg-white rounded-t-2xl sm:rounded-xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display text-base font-semibold text-slate-900">Catat Servis &amp; Detail Sparepart</h3>
              <button type="button" onClick={() => setSvcModalOpen(false)} className="p-2 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveService} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Kendaraan</label>
                  <select value={sVehicleId} onChange={(e) => setSVehicleId(e.target.value)} className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                    {activeUnits.map((v) => (
                      <option key={v.vehicle_id} value={v.vehicle_id}>{v.nomor_polisi} — {v.merk_tipe}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Kategori Servis</label>
                  <select value={sKategori} onChange={(e) => setSKategori(e.target.value as any)} className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                    <option value="SERVIS_RUTIN">Servis Rutin</option>
                    <option value="GANTI_OLI">Ganti Oli</option>
                    <option value="PERBAIKAN_CASE">Perbaikan Case</option>
                    <option value="MODIFIKASI_KAROSERI">Modifikasi Karoseri</option>
                    <option value="PEMASANGAN_STIKER">Pemasangan Stiker</option>
                    <option value="GANTI_BAN">Ganti Ban</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Nama Bengkel *</label>
                  <input required value={sBengkel} onChange={(e) => setSBengkel(e.target.value)} className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Tanggal &amp; KM Servis</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="date" value={sTgl} onChange={(e) => setSTgl(e.target.value)} className="min-h-[42px] px-2 text-xs border border-slate-200 rounded-lg font-mono" />
                    <input type="number" value={sKm} onChange={(e) => setSKm(Number(e.target.value))} placeholder="KM" className="min-h-[42px] px-2 text-xs border border-slate-200 rounded-lg font-mono" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Link Case (Opsional)</label>
                  <select value={sCaseId} onChange={(e) => setSCaseId(e.target.value)} className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                    <option value="">Tidak Terkait Case</option>
                    {cases.map((c) => (
                      <option key={c.case_id} value={c.case_id}>{c.case_id} ({c.kategori_case})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Status Pengerjaan</label>
                  <select value={sStatus} onChange={(e) => setSStatus(e.target.value as any)} className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                    <option value="Terjadwal">Terjadwal</option>
                    <option value="Sedang Dikerjakan">Sedang Dikerjakan</option>
                    <option value="Selesai">Selesai</option>
                  </select>
                </div>
              </div>

              {/* Detail Pekerjaan / Sparepart Builder */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Detail Pekerjaan &amp; Sparepart</span>
                  <button
                    type="button"
                    onClick={() => setSItems([...sItems, { jenis_item: 'SPAREPART', nama_item: '', qty: 1, harga_satuan: 0 }])}
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    + Tambah Baris Item
                  </button>
                </div>
                {sItems.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={it.jenis_item}
                      onChange={(e) => {
                        const next = [...sItems];
                        next[idx].jenis_item = e.target.value as any;
                        setSItems(next);
                      }}
                      className="col-span-3 min-h-[38px] px-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="JASA">Jasa</option>
                      <option value="SPAREPART">Sparepart</option>
                      <option value="OLI">Oli</option>
                    </select>
                    <input
                      placeholder="Nama item"
                      value={it.nama_item}
                      onChange={(e) => {
                        const next = [...sItems];
                        next[idx].nama_item = e.target.value;
                        setSItems(next);
                      }}
                      className="col-span-4 min-h-[38px] px-2 text-xs border border-slate-200 rounded-lg"
                    />
                    <input
                      type="number"
                      min={1}
                      value={it.qty}
                      onChange={(e) => {
                        const next = [...sItems];
                        next[idx].qty = Number(e.target.value);
                        setSItems(next);
                      }}
                      className="col-span-2 min-h-[38px] px-2 text-xs border border-slate-200 rounded-lg font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      value={it.harga_satuan}
                      onChange={(e) => {
                        const next = [...sItems];
                        next[idx].harga_satuan = Number(e.target.value);
                        setSItems(next);
                      }}
                      className="col-span-2 min-h-[38px] px-2 text-xs border border-slate-200 rounded-lg font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setSItems(sItems.filter((_, i) => i !== idx))}
                      className="col-span-1 flex justify-center text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <div className="text-right text-sm font-semibold text-slate-900 font-mono tabular-nums pt-1">
                  Total Estimasi: {formatRupiah(svcCalculatedTotal)}
                </div>
              </div>

              <input
                value={sCatatan}
                onChange={(e) => setSCatatan(e.target.value)}
                placeholder="Catatan keluhan atau garansi bengkel"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSvcModalOpen(false)} className="min-h-[44px] px-4 text-sm border border-slate-200 rounded-lg">
                  Batal
                </button>
                <button type="submit" className="min-h-[44px] px-5 text-sm font-medium text-white bg-blue-700 rounded-lg">
                  Simpan Servis
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Case Modal */}
      {caseModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display text-base font-semibold text-slate-900">Laporkan Case / Kecelakaan</h3>
              <button type="button" onClick={() => setCaseModalOpen(false)} className="p-2 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCase} className="mt-4 space-y-3">
              <select value={cVehicleId} onChange={(e) => setCVehicleId(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                {activeUnits.map((v) => (
                  <option key={v.vehicle_id} value={v.vehicle_id}>{v.nomor_polisi} — {v.merk_tipe}</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <select value={cKategori} onChange={(e) => setCKategori(e.target.value as any)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                  <option value="PERBAIKAN_CEK_RUTIN">Perbaikan / Cek Rutin</option>
                  <option value="KECELAKAAN">Kecelakaan</option>
                  <option value="KERUSAKAN">Kerusakan</option>
                  <option value="KEHILANGAN">Kehilangan</option>
                </select>
                <select value={cSeverity} onChange={(e) => setCSeverity(e.target.value as any)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                  <option value="Ringan">Ringan</option>
                  <option value="Sedang">Sedang</option>
                  <option value="Berat">Berat</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {canManageOps ? (
                  <select value={cJalur} onChange={(e) => setCJalur(e.target.value as any)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                    <option value="Menunggu Keputusan HRGA">Menunggu Keputusan HRGA</option>
                    <option value="Klaim Asuransi">Klaim Asuransi (Vonis HRGA)</option>
                    <option value="Non-Asuransi (Mandiri)">Non-Asuransi / Mandiri (Vonis HRGA)</option>
                  </select>
                ) : (
                  <div className="min-h-[44px] px-3 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-600 flex items-center">
                    Asuransi diputuskan oleh HRGA
                  </div>
                )}
                <input placeholder="PIC / Driver" value={cPicDriver} onChange={(e) => setCPicDriver(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="date" value={cTgl} onChange={(e) => setCTgl(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
                <input type="number" min={0} placeholder="Estimasi biaya (Rp)" value={cEstimasi} onChange={(e) => setCEstimasi(Number(e.target.value))} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
              </div>
              <textarea required rows={3} placeholder="Kronologi kejadian..." value={cKronologi} onChange={(e) => setCKronologi(e.target.value)} className="w-full p-3 text-sm border border-slate-200 rounded-lg" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCaseModalOpen(false)} className="min-h-[44px] px-4 text-sm border border-slate-200 rounded-lg">Batal</button>
                <button type="submit" className="min-h-[44px] px-5 text-sm font-medium text-white bg-blue-700 rounded-lg">Simpan Case</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Loan Modal */}
      {loanModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-display text-base font-semibold text-slate-900">Catat Peminjaman Unit Pengganti</h3>
              <button type="button" onClick={() => setLoanModalOpen(false)} className="p-2 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveLoan} className="mt-4 space-y-3">
              <select value={lVehicleId} onChange={(e) => setLVehicleId(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                {activeUnits.map((v) => (
                  <option key={v.vehicle_id} value={v.vehicle_id}>{v.nomor_polisi} — {v.merk_tipe}</option>
                ))}
              </select>
              <select value={lCaseId} onChange={(e) => setLCaseId(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="">Tanpa Relasi Case</option>
                {cases.map((c) => (
                  <option key={c.case_id} value={c.case_id}>{c.case_id} · {c.kategori_case}</option>
                ))}
              </select>
              <input required placeholder="Info Unit Pengganti (Nopol & Merk)" value={lUnitPengganti} onChange={(e) => setLUnitPengganti(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
              <div className="grid grid-cols-2 gap-3">
                <input placeholder="Lokasi Asal (mis: Sunbiz Porong)" value={lLokasiAsal} onChange={(e) => setLLokasiAsal(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
                <input placeholder="Lokasi Tujuan (mis: SPPG Candi 1)" value={lLokasiTujuan} onChange={(e) => setLLokasiTujuan(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Nama Peminjam / PIC" value={lPeminjam} onChange={(e) => setLPeminjam(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
                <input type="number" min={0} placeholder="KM Keluar" value={lKmKeluar} onChange={(e) => setLKmKeluar(Number(e.target.value))} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input type="date" value={lTglPinjam} onChange={(e) => setLTglPinjam(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
                <input type="date" value={lTglKembali} onChange={(e) => setLTglKembali(e.target.value)} className="min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono" />
              </div>
              <input placeholder="Catatan serah terima" value={lCatatan} onChange={(e) => setLCatatan(e.target.value)} className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setLoanModalOpen(false)} className="min-h-[44px] px-4 text-sm border border-slate-200 rounded-lg">Batal</button>
                <button type="submit" className="min-h-[44px] px-5 text-sm font-medium text-white bg-blue-700 rounded-lg">Simpan Peminjaman</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
