import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  ClipboardList,
  MessageCircle,
  Send,
} from 'lucide-react';
import { OFFICIAL_PLACEMENT_LOCATIONS } from '../data/seedData';
import type {
  ReferenceItem,
  ReplacementLoanRecord,
  VehicleCaseRecord,
  VehicleMaster,
} from '../types/fleet';

interface DriverViewProps {
  driverName: string;
  vehicles: VehicleMaster[];
  references: ReferenceItem[];
  cases: VehicleCaseRecord[];
  loans: ReplacementLoanRecord[];
  hrgaWhatsappNumber: string;
  onCreateCase: (payload: Record<string, any>) => Promise<VehicleCaseRecord | null>;
  onCreateLoan: (payload: Record<string, any>) => Promise<ReplacementLoanRecord | null>;
  onReturnLoan: (loanId: string) => Promise<void>;
}

function sanitizeWaDigits(raw: string): string {
  let d = String(raw || '').replace(/\D+/g, '');
  if (d.startsWith('0')) d = `62${d.slice(1)}`;
  return d;
}

function buildWhatsAppHref(waDigits: string, text: string): string | null {
  const clean = sanitizeWaDigits(waDigits);
  if (clean.length < 10) return null;
  return `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
}

export function DriverView({
  driverName,
  vehicles,
  references,
  cases,
  loans,
  hrgaWhatsappNumber,
  onCreateCase,
  onCreateLoan,
  onReturnLoan,
}: DriverViewProps) {
  const [tab, setTab] = useState<'case' | 'loan'>('case');

  const activeVehicles = useMemo(() => vehicles.filter((v) => !v.is_archived), [vehicles]);
  const branchOptions = useMemo(() => {
    const vals = references
      .filter((r) => r.kategori === 'LOKASI_PENEMPATAN' && r.is_active)
      .map((r) => r.nilai);
    return vals.length > 0 ? vals : [...OFFICIAL_PLACEMENT_LOCATIONS];
  }, [references]);

  // Case / Laka form state
  const [cVehicleId, setCVehicleId] = useState(activeVehicles[0]?.vehicle_id || '');
  const [cDate, setCDate] = useState(new Date().toISOString().slice(0, 10));
  const [cCategory, setCCategory] = useState<VehicleCaseRecord['kategori_case']>('KECELAKAAN');
  const [cSeverity, setCSeverity] = useState<VehicleCaseRecord['tingkat_keparahan']>('Sedang');
  const [cLokasi, setCLokasi] = useState('');
  const [cKronologi, setCKronologi] = useState('');
  const [cDriverName, setCDriverName] = useState(driverName);
  const [caseSubmitting, setCaseSubmitting] = useState(false);
  const [lastSubmittedCase, setLastSubmittedCase] = useState<{
    record: VehicleCaseRecord;
    nopol: string;
    merk: string;
    waText: string;
  } | null>(null);

  const formatCaseCategory = (kat: VehicleCaseRecord['kategori_case']) => {
    if (kat === 'PERBAIKAN_CEK_RUTIN') return 'PERBAIKAN / CEK RUTIN (Service Kendaraan)';
    return kat;
  };

  // Loan form state
  const [lVehicleId, setLVehicleId] = useState(activeVehicles[0]?.vehicle_id || '');
  const [lUnitInfo, setLUnitInfo] = useState('');
  const [lAsal, setLAsal] = useState(branchOptions[0] || 'Sunbiz Porong');
  const [lTujuan, setLTujuan] = useState(branchOptions[1] || branchOptions[0] || '');
  const [lBorrower, setLBorrower] = useState(driverName);
  const [lPinjamDate, setLPinjamDate] = useState(new Date().toISOString().slice(0, 10));
  const [lPlanReturn, setLPlanReturn] = useState('');
  const [lKmKeluar, setLKmKeluar] = useState('');
  const [lCatatan, setLCatatan] = useState('');
  const [loanSubmitting, setLoanSubmitting] = useState(false);
  const [lastSubmittedLoan, setLastSubmittedLoan] = useState<{
    record: ReplacementLoanRecord;
    waText: string;
  } | null>(null);

  const selectedCaseUnit = activeVehicles.find((v) => v.vehicle_id === cVehicleId) || activeVehicles[0];
  const cleanWa = sanitizeWaDigits(hrgaWhatsappNumber);

  const liveDraftWaMessage = useMemo(() => {
    const unitLabel = selectedCaseUnit ? `${selectedCaseUnit.nomor_polisi} (${selectedCaseUnit.merk_tipe})` : '-';
    return [
      '*[NOTIFIKASI CASE / SERVICE DRIVER - FLEET 2026]*',
      `Pelapor/Driver: ${cDriverName || driverName}`,
      `Unit: ${unitLabel}`,
      `Tanggal: ${cDate}`,
      `Kategori: ${formatCaseCategory(cCategory)} (${cSeverity})`,
      cLokasi ? `Lokasi: ${cLokasi}` : '',
      `Kronologi / Keluhan: ${cKronologi || '(Sedang melengkapi uraian di portal)'}`,
      'Penentuan Asuransi: Menunggu Keputusan HRGA',
      '',
      '_Dikirim melalui Portal Driver Fleet & HRGA 2026_',
    ]
      .filter(Boolean)
      .join('\n');
  }, [cCategory, cDate, cDriverName, cKronologi, cLokasi, cSeverity, driverName, selectedCaseUnit]);

  const draftWaHref = buildWhatsAppHref(cleanWa, liveDraftWaMessage);

  const handleSubmitCase = async (e: FormEvent) => {
    e.preventDefault();
    const targetVehId = cVehicleId || activeVehicles[0]?.vehicle_id;
    if (!targetVehId) return;
    setCaseSubmitting(true);
    try {
      const unit = activeVehicles.find((v) => v.vehicle_id === targetVehId);
      const fullChronology = cLokasi ? `[Lokasi: ${cLokasi}] ${cKronologi}` : cKronologi;
      const created = await onCreateCase({
        vehicle_id: targetVehId,
        tgl_kejadian: cDate,
        kategori_case: cCategory,
        tingkat_keparahan: cSeverity,
        pic_driver: cDriverName || driverName,
        kronologi: fullChronology,
      });
      if (created) {
        const waText = [
          '*[LAPORAN CASE / SERVICE KENDARAAN - FLEET 2026]*',
          `ID Laporan: ${created.case_id}`,
          `Unit: ${unit ? `${unit.nomor_polisi} (${unit.merk_tipe})` : targetVehId}`,
          `Cabang Unit: ${unit?.lokasi_penempatan || '-'}`,
          `Tanggal: ${created.tgl_kejadian}`,
          `Kategori: ${formatCaseCategory(created.kategori_case)} | Keparahan: ${created.tingkat_keparahan}`,
          `Penentuan Asuransi: ${created.jalur_penanganan || 'Menunggu Keputusan HRGA'}`,
          `Pelapor (Driver): ${created.pic_driver || driverName}`,
          cLokasi ? `Lokasi: ${cLokasi}` : '',
          `Kronologi / Keluhan: ${cKronologi}`,
          '',
          'Mohon evaluasi & keputusan tindak lanjut dari Tim HRGA. Terima kasih.',
        ]
          .filter(Boolean)
          .join('\n');

        setLastSubmittedCase({
          record: created,
          nopol: unit?.nomor_polisi || targetVehId,
          merk: unit?.merk_tipe || '',
          waText,
        });
        setCKronologi('');
        setCLokasi('');
      }
    } finally {
      setCaseSubmitting(false);
    }
  };

  const handleSubmitLoan = async (e: FormEvent) => {
    e.preventDefault();
    const targetVehId = lVehicleId || activeVehicles[0]?.vehicle_id || '';
    const unit = activeVehicles.find((v) => v.vehicle_id === targetVehId);
    const unitInfo = lUnitInfo.trim() || (unit ? `${unit.nomor_polisi} - ${unit.merk_tipe}` : 'Unit Operasional');

    setLoanSubmitting(true);
    try {
      const created = await onCreateLoan({
        vehicle_id: targetVehId,
        unit_pengganti_info: unitInfo,
        lokasi_asal: lAsal,
        lokasi_tujuan: lTujuan,
        peminjam_nama: lBorrower || driverName,
        tgl_pinjam: lPinjamDate,
        tgl_kembali_rencana: lPlanReturn,
        km_keluar: Number(lKmKeluar || unit?.km_terakhir || 0),
        catatan: lCatatan,
      });
      if (created) {
        const waText = [
          '*[NOTIFIKASI PEMINJAMAN UNIT KENDARAAN - FLEET 2026]*',
          `ID Peminjaman: ${created.loan_id}`,
          `Peminjam / Driver: ${created.peminjam_nama}`,
          `Unit Dipinjam: ${created.unit_pengganti_info}`,
          `Asal -> Tujuan: ${created.lokasi_asal || '-'} -> ${created.lokasi_tujuan || '-'}`,
          `Tanggal Pinjam: ${created.tgl_pinjam}${created.tgl_kembali_rencana ? ` (Rencana kembali: ${created.tgl_kembali_rencana})` : ''}`,
          created.km_keluar ? `KM Keluar: ${created.km_keluar.toLocaleString('id-ID')} km` : '',
          created.catatan ? `Keperluan: ${created.catatan}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        setLastSubmittedLoan({ record: created, waText });
        setLUnitInfo('');
        setLCatatan('');
        setLKmKeluar('');
      }
    } finally {
      setLoanSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Portal Driver — Peminjaman &amp; Pelaporan Kendaraan
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Laporkan kendala/kecelakaan (Case/Laka) atau ajukan peminjaman unit. Laporan dapat langsung diteruskan ke WhatsApp HRGA.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {cleanWa ? (
            <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>WA HRGA aktif: <strong className="font-mono">+{cleanWa}</strong></span>
            </div>
          ) : (
            <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Nomor WA HRGA belum diatur di Pengaturan
            </div>
          )}
        </div>
      </section>

      {/* Switch Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('case')}
          className={`flex-1 min-h-[44px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition ${
            tab === 'case' ? 'bg-red-700 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Lapor Case / Laka + WhatsApp HRGA</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('loan')}
          className={`flex-1 min-h-[44px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition ${
            tab === 'loan' ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Car className="w-4 h-4 shrink-0" />
          <span>Pinjam Unit Kendaraan</span>
        </button>
      </div>

      {/* TAB 1: CASE / LAKA */}
      {tab === 'case' && (
        <div className="space-y-5">
          {lastSubmittedCase && (
            <div className="p-5 bg-emerald-50 border border-emerald-300 rounded-xl space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-bold text-emerald-950">
                    Laporan {lastSubmittedCase.record.case_id} ({lastSubmittedCase.nopol}) Tersimpan
                  </div>
                  <p className="text-xs text-emerald-900 mt-0.5">
                    Data sudah masuk ke sistem HRGA. Klik tombol di bawah untuk langsung mengirim isi pelaporan ke WhatsApp HRGA.
                  </p>
                </div>
              </div>
              {buildWhatsAppHref(cleanWa, lastSubmittedCase.waText) ? (
                <a
                  href={buildWhatsAppHref(cleanWa, lastSubmittedCase.waText)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold rounded-lg"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Kirim Isi Pelaporan ke WhatsApp HRGA</span>
                </a>
              ) : (
                <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
                  Nomor WhatsApp HRGA belum dikonfigurasi oleh Developer/HRGA. Laporan sudah tercatat di Portal HRGA.
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSubmitCase} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Formulir Pelaporan Case / Kecelakaan (Laka)
                </h3>
                <p className="text-xs text-slate-500">
                  Pilih unit kendaraan dan tulis kronologi kejadian secara ringkas dan jelas.
                </p>
              </div>
              {draftWaHref && (
                <a
                  href={draftWaHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-3.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Notifikasi Cepat WA HRGA</span>
                </a>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Unit Kendaraan *</span>
                <select
                  required
                  value={cVehicleId || activeVehicles[0]?.vehicle_id || ''}
                  onChange={(e) => setCVehicleId(e.target.value)}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg bg-white text-slate-900"
                >
                  {activeVehicles.length === 0 && (
                    <option value="">Belum ada unit kendaraan aktif di Master Armada</option>
                  )}
                  {activeVehicles.map((v) => (
                    <option key={v.vehicle_id} value={v.vehicle_id}>
                      {v.nomor_polisi} — {v.merk_tipe} ({v.lokasi_penempatan})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Nama Driver Pelapor *</span>
                <input
                  required
                  value={cDriverName}
                  onChange={(e) => setCDriverName(e.target.value)}
                  placeholder="Nama driver"
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Tanggal Kejadian *</span>
                <input
                  type="date"
                  required
                  value={cDate}
                  onChange={(e) => setCDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Kategori Kejadian / Permintaan *</span>
                <select
                  value={cCategory}
                  onChange={(e) => setCCategory(e.target.value as VehicleCaseRecord['kategori_case'])}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="PERBAIKAN_CEK_RUTIN">PERBAIKAN / CEK RUTIN (Service Kendaraan)</option>
                  <option value="KECELAKAAN">KECELAKAAN (Laka Lantas / Insiden)</option>
                  <option value="KERUSAKAN">KERUSAKAN (Mogok / Mesin / Bodi)</option>
                  <option value="KEHILANGAN">KEHILANGAN (STNK / Kunci / Part)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Tingkat Keparahan / Urgensi *</span>
                <select
                  value={cSeverity}
                  onChange={(e) => setCSeverity(e.target.value as VehicleCaseRecord['tingkat_keparahan'])}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Ringan">Ringan (Unit masih bisa jalan / cek berkala)</option>
                  <option value="Sedang">Sedang (Perlu bengkel / pemeriksaan)</option>
                  <option value="Berat">Berat (Unit tidak bisa beroperasi / darurat)</option>
                </select>
              </label>

              <div className="space-y-1">
                <span className="font-medium text-slate-700">Keputusan Asuransi / Biaya</span>
                <div className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-600 flex items-center">
                  Ditentukan (vonis) oleh Tim HRGA
                </div>
              </div>

              <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="font-medium text-slate-700">Lokasi Kejadian / Posisi Unit Saat Ini *</span>
                <input
                  required
                  value={cLokasi}
                  onChange={(e) => setCLokasi(e.target.value)}
                  placeholder="Contoh: Jl. Raya Porong KM 34 / Area SPPG Candi 1"
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg"
                />
              </label>

              <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="font-medium text-slate-700">Kronologi Singkat &amp; Kondisi Unit *</span>
                <textarea
                  required
                  rows={3}
                  value={cKronologi}
                  onChange={(e) => setCKronologi(e.target.value)}
                  placeholder="Jelaskan kronologi kejadian, bagian kendaraan yang terdampak, dan apakah butuh unit pengganti..."
                  className="w-full p-3 border border-slate-200 rounded-lg"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="submit"
                disabled={caseSubmitting || activeVehicles.length === 0}
                className="min-h-[44px] px-5 bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{caseSubmitting ? 'Mengirim Laporan...' : 'Simpan Laporan & Siapkan Pesan WA HRGA'}</span>
              </button>
            </div>
          </form>

          {/* Daftar Case Terbaru */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Riwayat Laporan Case / Laka Terbaru
              </h3>
              <span className="text-xs text-slate-500">{cases.length} laporan</span>
            </div>
            <div className="divide-y divide-slate-100">
              {cases.slice(0, 12).map((c) => {
                const v = vehicles.find((x) => x.vehicle_id === c.vehicle_id);
                const msg = [
                  '*[FOLLOW UP LAPORAN CASE - FLEET 2026]*',
                  `ID: ${c.case_id}`,
                  `Unit: ${v?.nomor_polisi || c.vehicle_id}`,
                  `Kategori: ${c.kategori_case} (${c.tingkat_keparahan})`,
                  `Status: ${c.status_case}`,
                  `Kronologi: ${c.kronologi}`,
                ].join('\n');
                const waHref = buildWhatsAppHref(cleanWa, msg);
                const jalurText = c.jalur_penanganan || 'Menunggu Keputusan HRGA';
                return (
                  <div key={c.case_id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">{v?.nomor_polisi || c.vehicle_id}</span>
                        <span className="text-slate-400">•</span>
                        <span className="font-semibold text-red-700">{formatCaseCategory(c.kategori_case)}</span>
                        <span className="text-slate-400">•</span>
                        <span className="text-slate-600">{c.tgl_kejadian}</span>
                        <span className="text-slate-400">•</span>
                        <span className="font-medium text-slate-800">Status: {c.status_case}</span>
                        <span className="text-slate-400">•</span>
                        <span className={`font-semibold ${jalurText === 'Klaim Asuransi' ? 'text-blue-700' : jalurText === 'Non-Asuransi (Mandiri)' ? 'text-slate-700' : 'text-amber-700'}`}>
                          Vonis HRGA: {jalurText}
                        </span>
                      </div>
                      <p className="text-slate-600">{c.kronologi || '-'}</p>
                      <div className="text-[11px] text-slate-500">Pelapor: {c.pic_driver || '-'}</div>
                    </div>
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] px-3 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-semibold rounded-lg inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Kirim WA HRGA</span>
                      </a>
                    )}
                  </div>
                );
              })}
              {cases.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">Belum ada laporan case kendaraan.</div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: PEMINJAMAN UNIT KENDARAAN */}
      {tab === 'loan' && (
        <div className="space-y-5">
          {lastSubmittedLoan && (
            <div className="p-4 bg-emerald-50 border border-emerald-300 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-bold text-emerald-950">
                  Peminjaman {lastSubmittedLoan.record.loan_id} berhasil dicatat!
                </div>
                <div className="text-emerald-900">
                  Unit: {lastSubmittedLoan.record.unit_pengganti_info}
                </div>
              </div>
              {buildWhatsAppHref(cleanWa, lastSubmittedLoan.waText) && (
                <a
                  href={buildWhatsAppHref(cleanWa, lastSubmittedLoan.waText)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-4 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-lg inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Beritahu HRGA via WhatsApp</span>
                </a>
              )}
            </div>
          )}

          <form onSubmit={handleSubmitLoan} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Formulir Peminjaman Unit Kendaraan / Unit Pengganti
              </h3>
              <p className="text-xs text-slate-500">
                Catat pengambilan unit untuk operasional cabang maupun unit pengganti sementara.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-medium text-slate-700">Unit Kendaraan yang Dipinjam *</span>
                <select
                  value={lVehicleId || activeVehicles[0]?.vehicle_id || ''}
                  onChange={(e) => setLVehicleId(e.target.value)}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg bg-white"
                >
                  {activeVehicles.length === 0 && (
                    <option value="">Pilih / isi manual di Keterangan Unit Pengganti</option>
                  )}
                  {activeVehicles.map((v) => (
                    <option key={v.vehicle_id} value={v.vehicle_id}>
                      {v.nomor_polisi} — {v.merk_tipe} ({v.status_operasional})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Keterangan Unit Pengganti (Opsional)</span>
                <input
                  value={lUnitInfo}
                  onChange={(e) => setLUnitInfo(e.target.value)}
                  placeholder="Misal: Unit Pool Avanza / Motor Cadangan"
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Nama Peminjam / Driver *</span>
                <input
                  required
                  value={lBorrower}
                  onChange={(e) => setLBorrower(e.target.value)}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Cabang Asal Unit</span>
                <select
                  value={lAsal}
                  onChange={(e) => setLAsal(e.target.value)}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg bg-white"
                >
                  {branchOptions.map((loc) => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Cabang / Lokasi Tujuan *</span>
                <select
                  value={lTujuan}
                  onChange={(e) => setLTujuan(e.target.value)}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg bg-white"
                >
                  {branchOptions.map((loc) => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">KM Saat Keluar</span>
                <input
                  type="number"
                  min={0}
                  value={lKmKeluar}
                  onChange={(e) => setLKmKeluar(e.target.value)}
                  placeholder="Contoh: 45200"
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg font-mono"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Tanggal Pinjam *</span>
                <input
                  type="date"
                  required
                  value={lPinjamDate}
                  onChange={(e) => setLPinjamDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Rencana Tanggal Kembali *</span>
                <input
                  type="date"
                  required
                  value={lPlanReturn}
                  onChange={(e) => setLPlanReturn(e.target.value)}
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg"
                />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-slate-700">Keperluan Peminjaman *</span>
                <input
                  required
                  value={lCatatan}
                  onChange={(e) => setLCatatan(e.target.value)}
                  placeholder="Pengiriman dapur / unit pengganti servis"
                  className="w-full min-h-[42px] px-3 border border-slate-200 rounded-lg"
                />
              </label>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={loanSubmitting}
                className="min-h-[44px] px-5 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-2 disabled:opacity-50"
              >
                <ClipboardList className="w-4 h-4" />
                <span>{loanSubmitting ? 'Menyimpan...' : 'Ajukan Peminjaman Unit'}</span>
              </button>
            </div>
          </form>

          {/* Riwayat Peminjaman */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">Daftar Peminjaman Unit Aktif &amp; Riwayat</h3>
              <span className="text-xs text-slate-500">{loans.length} catatan</span>
            </div>
            <div className="divide-y divide-slate-100">
              {loans.slice(0, 12).map((l) => (
                <div key={l.loan_id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{l.unit_pengganti_info || l.vehicle_id}</span>
                      <span className="text-slate-400">•</span>
                      <span className="text-slate-700">Peminjam: {l.peminjam_nama}</span>
                      <span className="text-slate-400">•</span>
                      <span className={l.status_pinjam === 'Dikembalikan' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                        {l.status_pinjam}
                      </span>
                    </div>
                    <div className="text-slate-500">
                      {l.lokasi_asal || '-'} → {l.lokasi_tujuan || '-'} | Pinjam: {l.tgl_pinjam} | Rencana Kembali: {l.tgl_kembali_rencana || '-'}
                    </div>
                    {l.catatan && <div className="text-slate-600">{l.catatan}</div>}
                  </div>
                  {l.status_pinjam !== 'Dikembalikan' && (
                    <button
                      type="button"
                      onClick={() => onReturnLoan(l.loan_id)}
                      className="min-h-[38px] px-3.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 font-semibold rounded-lg shrink-0"
                    >
                      Tandai Sudah Kembali
                    </button>
                  )}
                </div>
              ))}
              {loans.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">Belum ada data peminjaman unit.</div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
