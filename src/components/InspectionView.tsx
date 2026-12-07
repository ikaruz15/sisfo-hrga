import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  History,
  KeyRound,
  MapPin,
  Search,
  Upload,
} from 'lucide-react';
import type {
  ActualInspection,
  KeyHistoryLog,
  SpareKeyStatus,
  StnkLocation,
  UserRole,
  VehicleMaster,
  YesNoStatus,
} from '../types/fleet';
import { formatDateId, formatNumberId, getSpareKeyTextClass, isMissingSpareKey } from '../utils/formatters';
import { getAccessToken } from '../services/googleAuth';
import { uploadInspectionPhotoToDrive } from '../services/workspaceSync';

interface InspectionViewProps {
  vehicles: VehicleMaster[];
  inspections: ActualInspection[];
  keyHistory: KeyHistoryLog[];
  preselectedVehicleId?: string;
  activeRole: UserRole;
  inspectorName?: string;
  onSubmitInspection: (payload: Record<string, any>) => Promise<void>;
}

const STNK_LOCATIONS: StnkLocation[] = ['Kantor', 'Manajemen', 'SPPI', 'Dibawa Unit', 'Tidak Diketahui'];
const SPARE_KEY_STATUSES: SpareKeyStatus[] = [
  'Tersedia',
  'Tidak tersedia',
  'Dalam proses pengadaan',
  'Hilang',
  'Belum diperiksa',
];

const HRGA_CHECKLIST_ITEMS: {
  key:
    | 'kondisi_ban'
    | 'kondisi_body'
    | 'kondisi_mesin'
    | 'kondisi_air_radiator'
    | 'kebersihan_mobil'
    | 'kondisi_kelistrikan_lampu'
    | 'kondisi_rem_kaki'
    | 'kelengkapan_darurat';
  label: string;
  hint: string;
  options: string[];
}[] = [
  {
    key: 'kondisi_ban',
    label: 'Kondisi Ban',
    hint: 'Ketebalan alur, tekanan angin, ban depan & belakang',
    options: ['Baik & Tebal', 'Mulai Tipis / Kurang Angin', 'Aus / Wajib Ganti'],
  },
  {
    key: 'kondisi_body',
    label: 'Kondisi Body Mobil',
    hint: 'Cat eksterior, penyok/baret, kaca, spion & pintu box',
    options: ['Mulus / Baik', 'Baret / Penyok Ringan', 'Rusak / Perlu Perbaikan'],
  },
  {
    key: 'kondisi_mesin',
    label: 'Kondisi Mesin',
    hint: 'Suara mesin, tarikan, kebocoran oli & fan belt',
    options: ['Halus & Normal', 'Getar / Rembes Ringan', 'Bermasalah / Cek Bengkel'],
  },
  {
    key: 'kondisi_air_radiator',
    label: 'Kondisi Air Radiator',
    hint: 'Volume reservoir coolant, kejernihan & kebocoran selang',
    options: ['Penuh & Bersih', 'Kurang / Perlu Tambah', 'Keruh / Bocor'],
  },
  {
    key: 'kebersihan_mobil',
    label: 'Kebersihan Mobil (Dalam & Body)',
    hint: 'Kebersihan interior kabin, area kargo/box & eksterior body',
    options: ['Bersih (Kabin & Body)', 'Cukup Bersih', 'Kotor / Perlu Cuci'],
  },
  {
    key: 'kondisi_kelistrikan_lampu',
    label: 'Aki, Lampu & Kelistrikan (Tambahan)',
    hint: 'Starter aki, headlamp, lampu sein/rem, klakson & wiper',
    options: ['Normal Semua', 'Ada Lampu Mati / Aki Lemah', 'Bermasalah'],
  },
  {
    key: 'kondisi_rem_kaki',
    label: 'Rem & Kaki-Kaki (Tambahan)',
    hint: 'Rem utama, rem tangan, suspensi & kemudi',
    options: ['Pakem & Stabil', 'Perlu Stel / Cek Kampas', 'Bermasalah'],
  },
  {
    key: 'kelengkapan_darurat',
    label: 'Perlengkapan Darurat (Tambahan)',
    hint: 'Ban serep, dongkrak, kunci roda, segitiga pengaman, P3K/APAR',
    options: ['Lengkap', 'Kurang Lengkap', 'Tidak Ada'],
  },
];

const INITIAL_HRGA_CHECKS = {
  kondisi_ban: 'Baik & Tebal',
  kondisi_body: 'Mulus / Baik',
  kondisi_mesin: 'Halus & Normal',
  kondisi_air_radiator: 'Penuh & Bersih',
  kebersihan_mobil: 'Bersih (Kabin & Body)',
  kondisi_kelistrikan_lampu: 'Normal Semua',
  kondisi_rem_kaki: 'Pakem & Stabil',
  kelengkapan_darurat: 'Lengkap',
};

function isAlertInspectionValue(val?: string) {
  if (!val) return false;
  return !['Baik & Tebal', 'Mulus / Baik', 'Halus & Normal', 'Penuh & Bersih', 'Bersih (Kabin & Body)', 'Normal Semua', 'Pakem & Stabil', 'Lengkap'].includes(val);
}

export function InspectionView({
  vehicles,
  inspections,
  keyHistory,
  preselectedVehicleId,
  activeRole,
  inspectorName,
  onSubmitInspection,
}: InspectionViewProps) {
  const activeVehicles = vehicles.filter((v) => !v.is_archived);
  const [unitQuery, setUnitQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(
    preselectedVehicleId || activeVehicles[0]?.vehicle_id || ''
  );

  useEffect(() => {
    if (preselectedVehicleId) setSelectedId(preselectedVehicleId);
  }, [preselectedVehicleId]);

  const selectedUnit = activeVehicles.find((v) => v.vehicle_id === selectedId) || activeVehicles[0];

  // Checklist form states
  const [tglPeriksa, setTglPeriksa] = useState(new Date().toISOString().slice(0, 10));
  const [petugasNama, setPetugasNama] = useState(inspectorName || 'Tim HRGA');
  const [kmAktual, setKmAktual] = useState<number>(selectedUnit?.km_terakhir || 0);
  const [kondisiFisik, setKondisiFisik] = useState<ActualInspection['kondisi_fisik']>('Baik');

  const [kunciUtama, setKunciUtama] = useState<YesNoStatus>('Ada');
  const [kunciCadangan, setKunciCadangan] = useState<YesNoStatus>('Tidak Ada');
  const [jumlahKunci, setJumlahKunci] = useState<number>(1);
  const [kondisiKunci, setKondisiKunci] = useState<ActualInspection['kondisi_kunci']>('Baik');
  const [lokasiSimpanKunci, setLokasiSimpanKunci] = useState('Brankas GA Pusat');
  const [statusKunciCadangan, setStatusKunciCadangan] = useState<SpareKeyStatus>(
    selectedUnit?.status_kunci_cadangan || 'Belum diperiksa'
  );

  const [stnkTersedia, setStnkTersedia] = useState<YesNoStatus>('Ada');
  const [lokasiStnk, setLokasiStnk] = useState<StnkLocation>(selectedUnit?.lokasi_stnk || 'Kantor');
  const [hrgaChecks, setHrgaChecks] = useState<typeof INITIAL_HRGA_CHECKS>(INITIAL_HRGA_CHECKS);
  const [catatan, setCatatan] = useState('');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [photoFileName, setPhotoFileName] = useState('');
  const [driveFileId, setDriveFileId] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (selectedUnit) {
      setKmAktual(selectedUnit.km_terakhir);
      setStatusKunciCadangan(selectedUnit.status_kunci_cadangan);
      setKunciCadangan(selectedUnit.status_kunci_cadangan === 'Tersedia' ? 'Ada' : 'Tidak Ada');
      setJumlahKunci(selectedUnit.status_kunci_cadangan === 'Tersedia' ? 2 : 1);
      setLokasiStnk(selectedUnit.lokasi_stnk);
    }
  }, [selectedUnit?.vehicle_id]);

  const canInspect = activeRole === 'DEVELOPER' || activeRole === 'HRGA' || activeRole === 'DRIVER';

  const matchingUnits = activeVehicles.filter((v) => {
    if (!unitQuery.trim()) return true;
    const q = unitQuery.toLowerCase();
    return (
      v.nomor_polisi.toLowerCase().includes(q) ||
      v.vehicle_id.toLowerCase().includes(q) ||
      v.pic_nama.toLowerCase().includes(q) ||
      v.lokasi_penempatan.toLowerCase().includes(q)
    );
  });

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedUnit) return;
    setPhotoFileName(file.name);

    const token = getAccessToken();
    if (token) {
      setUploadingPhoto(true);
      try {
        const res = await uploadInspectionPhotoToDrive(file, selectedUnit.vehicle_id);
        setPhotoPreviewUrl(res.driveUrl);
        setDriveFileId(res.driveFileId);
      } catch {
        const localUrl = URL.createObjectURL(file);
        setPhotoPreviewUrl(localUrl);
      } finally {
        setUploadingPhoto(false);
      }
    } else {
      const localUrl = URL.createObjectURL(file);
      setPhotoPreviewUrl(localUrl);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUnit || !canInspect) return;
    setSubmitting(true);
    try {
      await onSubmitInspection({
        vehicle_id: selectedUnit.vehicle_id,
        tgl_pemeriksaan: tglPeriksa,
        petugas_nama: petugasNama,
        km_aktual: Number(kmAktual),
        kondisi_fisik: kondisiFisik,
        stnk_tersedia: stnkTersedia,
        lokasi_stnk: lokasiStnk,
        kunci_utama_ada: kunciUtama,
        kunci_cadangan_ada: kunciCadangan,
        jumlah_kunci: Number(jumlahKunci),
        kondisi_kunci: kondisiKunci,
        lokasi_simpan_kunci: lokasiSimpanKunci,
        status_kunci_cadangan: statusKunciCadangan,
        ...hrgaChecks,
        catatan,
        foto_drive_url: photoPreviewUrl,
        foto_nama_file: photoFileName,
        drive_file_id: driveFileId,
      });
      setHrgaChecks(INITIAL_HRGA_CHECKS);
      setCatatan('');
      setPhotoPreviewUrl('');
      setPhotoFileName('');
      setDriveFileId('');
    } finally {
      setSubmitting(false);
    }
  };

  const unitInspections = inspections.filter((i) => i.vehicle_id === selectedUnit?.vehicle_id);
  const unitKeyLogs = keyHistory.filter((k) => k.vehicle_id === selectedUnit?.vehicle_id);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left / Main Single-Column Mobile-First Inspection Form */}
      <div className="lg:col-span-7 space-y-5">
        {/* Step 1: Search & Select Vehicle */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900">
              1. Pilih Kendaraan untuk Pemeriksaan
            </h2>
            <span className="text-xs text-slate-500 tabular-nums">{activeVehicles.length} unit aktif</span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={unitQuery}
              onChange={(e) => setUnitQuery(e.target.value)}
              placeholder="Cari nopol, ID kendaraan, PIC, atau cabang..."
              className="w-full min-h-[44px] pl-10 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-lg"
            />
          </div>

          <select
            value={selectedUnit?.vehicle_id || ''}
            onChange={(e) => setSelectedId(e.target.value)}
            aria-label="Daftar pilihan kendaraan"
            className="w-full min-h-[46px] px-3 text-sm font-medium bg-white border border-slate-300 rounded-lg text-slate-900"
          >
            {matchingUnits.map((v) => (
              <option key={v.vehicle_id} value={v.vehicle_id}>
                {v.nomor_polisi} — {v.merk_tipe} ({v.status_kunci_cadangan})
              </option>
            ))}
          </select>

          {selectedUnit && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-slate-500">ID Kendaraan</div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">{selectedUnit.vehicle_id}</div>
              </div>
              <div>
                <div className="text-slate-500">Nomor Polisi</div>
                <div className="font-mono font-semibold text-slate-900 tabular-nums">{selectedUnit.nomor_polisi}</div>
              </div>
              <div>
                <div className="text-slate-500">Jenis</div>
                <div className="font-medium text-slate-900">{selectedUnit.jenis_kendaraan}</div>
              </div>
              <div>
                <div className="text-slate-500">Penempatan</div>
                <div className="font-medium text-slate-900">{selectedUnit.lokasi_penempatan}</div>
              </div>
              <div>
                <div className="text-slate-500">PIC</div>
                <div className="font-medium text-slate-900">{selectedUnit.pic_nama}</div>
              </div>
              <div>
                <div className="text-slate-500">Status Kunci Kini</div>
                <div className={`font-semibold inline-flex items-center gap-1 ${getSpareKeyTextClass(selectedUnit.status_kunci_cadangan)}`}>
                  {isMissingSpareKey(selectedUnit.status_kunci_cadangan) && <AlertTriangle className="w-3.5 h-3.5" />}
                  {selectedUnit.status_kunci_cadangan}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Step 2: Key, STNK & Actual Condition Checklist */}
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-5">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <KeyRound className="w-4 h-4 text-blue-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              2. Pemeriksaan Kunci &amp; Lokasi STNK
            </h2>
          </div>

          {!canInspect && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
              Mode Viewer hanya dapat melihat riwayat pemeriksaan. Ubah peran ke Petugas Lapangan / Admin GA untuk menyimpan ceklis.
            </div>
          )}

          {/* Kunci Utama & Cadangan Tactile Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1.5">Kunci Utama</span>
              <div className="grid grid-cols-2 gap-2">
                {(['Ada', 'Tidak Ada'] as YesNoStatus[]).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setKunciUtama(opt)}
                    className={`min-h-[44px] rounded-lg border text-sm font-medium transition-colors ${
                      kunciUtama === opt
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 mb-1.5">Kunci Cadangan</span>
              <div className="grid grid-cols-2 gap-2">
                {(['Ada', 'Tidak Ada'] as YesNoStatus[]).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setKunciCadangan(opt);
                      if (opt === 'Ada') {
                        setStatusKunciCadangan('Tersedia');
                        setJumlahKunci((prev) => Math.max(prev, 2));
                      } else {
                        setStatusKunciCadangan('Tidak tersedia');
                        setJumlahKunci(1);
                      }
                    }}
                    className={`min-h-[44px] rounded-lg border text-sm font-medium transition-colors ${
                      kunciCadangan === opt
                        ? opt === 'Ada'
                          ? 'bg-emerald-700 border-emerald-700 text-white'
                          : 'bg-red-700 border-red-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Jumlah Kunci Fisik</label>
              <input
                type="number"
                min={0}
                max={10}
                value={jumlahKunci}
                onChange={(e) => setJumlahKunci(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Kondisi Kunci</label>
              <select
                value={kondisiKunci}
                onChange={(e) => setKondisiKunci(e.target.value as ActualInspection['kondisi_kunci'])}
                className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="Baik">Baik</option>
                <option value="Aus / Retak">Aus / Retak</option>
                <option value="Baterai Lemah">Baterai Lemah</option>
                <option value="Rusak">Rusak</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Lokasi Simpan Kunci</label>
              <input
                value={lokasiSimpanKunci}
                onChange={(e) => setLokasiSimpanKunci(e.target.value)}
                placeholder="Brankas GA / Dipegang PIC"
                className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1.5">
              Status Kunci Cadangan (Sinkron ke Master Armada)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SPARE_KEY_STATUSES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusKunciCadangan(st)}
                  className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                    statusKunciCadangan === st
                      ? 'bg-blue-700 border-blue-700 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Pemeriksaan STNK */}
          <div className="pt-3 border-t border-slate-100 space-y-4">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-blue-700" />
              <h3 className="font-display text-sm font-semibold text-slate-900">Pemeriksaan STNK</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-medium text-slate-600 mb-1.5">Fisik STNK Tersedia?</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['Ada', 'Tidak Ada'] as YesNoStatus[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setStnkTersedia(opt)}
                      className={`min-h-[44px] rounded-lg border text-sm font-medium ${
                        stnkTersedia === opt
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Lokasi Penyimpanan STNK</label>
                <div className="grid grid-cols-3 gap-2">
                  {STNK_LOCATIONS.slice(0, 3).map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => setLokasiStnk(loc)}
                      className={`min-h-[44px] px-2 rounded-lg border text-xs font-medium ${
                        lokasiStnk === loc
                          ? 'bg-blue-700 border-blue-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {loc}
                    </button>
                  ))}
                </div>
                <select
                  value={lokasiStnk}
                  onChange={(e) => setLokasiStnk(e.target.value as StnkLocation)}
                  aria-label="Pilihan lokasi STNK lainnya"
                  className="mt-2 w-full min-h-[40px] px-3 text-xs border border-slate-200 rounded-lg bg-slate-50"
                >
                  {STNK_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Checklist Inspeksi Fisik, Mesin & Kebersihan oleh Tim HRGA */}
          <div className="pt-4 border-t border-slate-100 space-y-4">
            <div className="flex items-start gap-2">
              <ClipboardCheck className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  3. Inspeksi Fisik, Mesin &amp; Kebersihan Unit (Tim HRGA)
                </h3>
                <p className="text-xs text-slate-500">
                  Evaluasi langsung kondisi ban, body, mesin, air radiator, kebersihan kabin/body, kelistrikan, rem, dan perlengkapan darurat.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {HRGA_CHECKLIST_ITEMS.map((item) => {
                const currentVal = hrgaChecks[item.key];
                return (
                  <div key={item.key} className="p-3 bg-slate-50/70 border border-slate-200 rounded-lg space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-0.5">
                      <span className="text-xs font-semibold text-slate-900">{item.label}</span>
                      <span className="text-[11px] text-slate-500">{item.hint}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {item.options.map((opt, idx) => {
                        const active = currentVal === opt;
                        const activeClass =
                          idx === 0
                            ? 'bg-emerald-700 border-emerald-700 text-white'
                            : idx === 1
                            ? 'bg-amber-600 border-amber-600 text-white'
                            : 'bg-red-700 border-red-700 text-white';
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setHrgaChecks((prev) => ({ ...prev, [item.key]: opt }))}
                            className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-xs font-medium text-left sm:text-center transition-colors ${
                              active
                                ? activeClass
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Odometer, Kondisi Fisik, Foto & Catatan */}
          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Kilometer Aktual *</label>
              <input
                type="number"
                required
                min={0}
                value={kmAktual}
                onChange={(e) => setKmAktual(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono"
              />
              {selectedUnit && kmAktual < selectedUnit.km_terakhir && (
                <p className="mt-1 text-xs text-amber-700">
                  Catatan: KM lebih rendah dari catatan terakhir ({formatNumberId(selectedUnit.km_terakhir)} km).
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Kesimpulan Kondisi Unit</label>
              <select
                value={kondisiFisik}
                onChange={(e) => setKondisiFisik(e.target.value as ActualInspection['kondisi_fisik'])}
                className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="Baik">Baik (Siap Operasional)</option>
                <option value="Perlu Perhatian">Perlu Perhatian (Jadwalkan Cek)</option>
                <option value="Rusak Ringan">Rusak Ringan</option>
                <option value="Rusak Berat">Rusak Berat (Masuk Bengkel)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Tanggal Pemeriksaan</label>
              <input
                type="date"
                value={tglPeriksa}
                onChange={(e) => setTglPeriksa(e.target.value)}
                className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Petugas Inspeksi HRGA</label>
              <input
                required
                value={petugasNama}
                onChange={(e) => setPetugasNama(e.target.value)}
                className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Foto Dokumentasi (Otomatis ke Google Drive saat login Google)
            </label>
            <label className="min-h-[48px] px-4 py-2.5 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100 flex items-center justify-center gap-2 text-sm text-slate-700 cursor-pointer">
              {uploadingPhoto ? <Upload className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              <span>
                {uploadingPhoto
                  ? 'Mengunggah ke Google Drive...'
                  : photoFileName
                  ? `Terlampir: ${photoFileName}`
                  : 'Ambil atau Pilih Foto Pemeriksaan'}
              </span>
              <input type="file" accept="image/*" capture="environment" onChange={handlePhotoChange} className="sr-only" />
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Catatan Lapangan</label>
            <textarea
              rows={3}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Tuliskan temuan kondisi kunci, kelengkapan STNK, atau kerusakan bodi..."
              className="w-full p-3 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={!canInspect || submitting || !selectedUnit}
            className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{submitting ? 'Menyimpan Transaksi...' : 'Simpan Pemeriksaan & Perbarui Master'}</span>
          </button>
        </form>
      </div>

      {/* Right Column: Append-Only Inspection & Key History Feed */}
      <div className="lg:col-span-5 space-y-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-700" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Riwayat Pemeriksaan Unit ({unitInspections.length})
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500">{selectedUnit?.nomor_polisi}</span>
          </div>

          <div className="divide-y divide-slate-100 mt-2">
            {unitInspections.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 text-center">
                Belum ada riwayat pemeriksaan untuk unit ini.
              </p>
            ) : (
              unitInspections.map((insp) => (
                <div key={insp.inspect_id} className="py-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatDateId(insp.tgl_pemeriksaan)}
                    </span>
                    <span className="text-slate-500">{insp.petugas_nama} · {insp.kondisi_fisik}</span>
                  </div>
                  <div className="text-xs text-slate-700">
                    Kunci Cadangan:{' '}
                    <strong className={getSpareKeyTextClass(insp.status_kunci_cadangan)}>
                      {insp.status_kunci_cadangan}
                    </strong>{' '}
                    · Total {insp.jumlah_kunci} bh
                  </div>
                  <div className="text-xs text-slate-600">
                    STNK: {insp.stnk_tersedia} ({insp.lokasi_stnk}) ·{' '}
                    <span className="font-mono tabular-nums">{formatNumberId(insp.km_aktual)} km</span>
                  </div>
                  {(insp.kondisi_ban || insp.kondisi_body || insp.kondisi_mesin || insp.kondisi_air_radiator || insp.kebersihan_mobil) && (
                    <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                      {[
                        { label: 'Ban', val: insp.kondisi_ban },
                        { label: 'Body', val: insp.kondisi_body },
                        { label: 'Mesin', val: insp.kondisi_mesin },
                        { label: 'Radiator', val: insp.kondisi_air_radiator },
                        { label: 'Kebersihan', val: insp.kebersihan_mobil },
                        { label: 'Kelistrikan', val: insp.kondisi_kelistrikan_lampu },
                        { label: 'Rem & Kaki', val: insp.kondisi_rem_kaki },
                        { label: 'Darurat', val: insp.kelengkapan_darurat },
                      ]
                        .filter((x) => x.val)
                        .map((x) => (
                          <div
                            key={x.label}
                            className={`px-2 py-1 rounded border ${
                              isAlertInspectionValue(x.val)
                                ? 'bg-amber-50 border-amber-200 text-amber-900 font-medium'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            <span className="text-slate-500">{x.label}:</span> {x.val}
                          </div>
                        ))}
                    </div>
                  )}
                  {insp.catatan && <p className="text-xs text-slate-500">{insp.catatan}</p>}
                  {insp.foto_drive_url && (
                    <a
                      href={insp.foto_drive_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block text-xs font-medium text-blue-700 hover:underline"
                    >
                      Lihat Foto Dokumentasi
                    </a>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900 pb-3 border-b border-slate-100">
            Log Perubahan Status Kunci ({unitKeyLogs.length})
          </h3>
          <div className="divide-y divide-slate-100 mt-2">
            {unitKeyLogs.length === 0 ? (
              <p className="py-5 text-xs text-slate-500 text-center">Belum ada log perubahan kunci.</p>
            ) : (
              unitKeyLogs.map((log) => (
                <div key={log.key_log_id} className="py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      {log.status_sebelumnya} → {log.status_baru}
                    </span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {log.tgl_perubahan.slice(0, 10)}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    {log.jumlah_kunci} kunci · {log.lokasi_penyimpanan} · {log.petugas}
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
