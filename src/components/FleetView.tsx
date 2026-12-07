import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Edit3,
  Eye,
  KeyRound,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActualInspection,
  KeyHistoryLog,
  KmLog,
  LegalityRecord,
  OperationalStatus,
  ReferenceItem,
  ServiceDetailItem,
  ServiceRecord,
  SpareKeyStatus,
  StnkLocation,
  UserRole,
  VehicleCaseRecord,
  VehicleMaster,
} from '../types/fleet';
import { OFFICIAL_PLACEMENT_LOCATIONS } from '../data/seedData';
import { formatDateId, formatNumberId, formatRupiah, getSpareKeyTextClass, isMissingSpareKey } from '../utils/formatters';
import { ConfirmDialog } from './ConfirmDialog';

interface FleetViewProps {
  vehicles: VehicleMaster[];
  references: ReferenceItem[];
  activeRole: UserRole;
  initialKeyFilter?: SpareKeyStatus | 'ALL';
  onStartInspection: (vehicleId: string) => void;
  onCreateVehicle: (payload: Partial<VehicleMaster>) => Promise<void>;
  onUpdateVehicle: (vehicleId: string, payload: Partial<VehicleMaster>) => Promise<void>;
  onDeleteVehicle?: (vehicleId: string) => Promise<void>;
  onPurgeDummyData?: () => Promise<void>;
  onAddLocation?: (nilai: string) => Promise<void>;
  onFetchVehicleDetail: (vehicleId: string) => Promise<{
    vehicle: VehicleMaster;
    inspections: ActualInspection[];
    keyHistory: KeyHistoryLog[];
    kmLogs: KmLog[];
    services: ServiceRecord[];
    serviceDetails?: ServiceDetailItem[];
    cases: VehicleCaseRecord[];
    legalities: LegalityRecord[];
  }>;
}

const KEY_FILTER_TABS: { id: SpareKeyStatus | 'ALL'; label: string }[] = [
  { id: 'ALL', label: 'Semua' },
  { id: 'Tersedia', label: 'Ada Cadangan' },
  { id: 'Tidak tersedia', label: 'Tidak Memiliki' },
  { id: 'Dalam proses pengadaan', label: 'Dalam Pengadaan' },
  { id: 'Hilang', label: 'Hilang' },
  { id: 'Belum diperiksa', label: 'Belum Diperiksa' },
];

export function FleetView({
  vehicles,
  references,
  activeRole,
  initialKeyFilter = 'ALL',
  onStartInspection,
  onCreateVehicle,
  onUpdateVehicle,
  onDeleteVehicle,
  onPurgeDummyData,
  onAddLocation,
  onFetchVehicleDetail,
}: FleetViewProps) {
  const [search, setSearch] = useState('');
  const [keyFilter, setKeyFilter] = useState<SpareKeyStatus | 'ALL'>(initialKeyFilter);
  const [opFilter, setOpFilter] = useState<OperationalStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [formOpen, setFormOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<VehicleMaster | null>(null);
  const [saving, setSaving] = useState(false);

  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<Awaited<ReturnType<FleetViewProps['onFetchVehicleDetail']>> | null>(null);
  const [detailTab, setDetailTab] = useState<'inspections' | 'keys' | 'km' | 'ops'>('inspections');

  const [archiveTarget, setArchiveTarget] = useState<VehicleMaster | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VehicleMaster | null>(null);
  const [purgeDummyOpen, setPurgeDummyOpen] = useState(false);
  const [purgingDummy, setPurgingDummy] = useState(false);

  const canManageMaster = activeRole === 'DEVELOPER' || activeRole === 'HRGA';
  const canInspect = activeRole === 'DEVELOPER' || activeRole === 'HRGA' || activeRole === 'DRIVER';
  const dummySeedCount = vehicles.filter((v) => /^VH-2026-000[1-6]$/.test(v.vehicle_id)).length;

  // Form states
  const [fNopol, setFNopol] = useState('');
  const [fNopolLama, setFNopolLama] = useState('');
  const [fNamaPt, setFNamaPt] = useState('PT GII');
  const [fKodeAset, setFKodeAset] = useState('');
  const [fMerk, setFMerk] = useState('');
  const [fJenis, setFJenis] = useState('Mobil Operasional');
  const [fTahun, setFTahun] = useState(2024);
  const [fVendorKaroseri, setFVendorKaroseri] = useState('');
  const [fLokasi, setFLokasi] = useState('Sunbiz Porong');
  const [fStatusDistribusi, setFStatusDistribusi] = useState('Terkirim / Aktif di Dapur');
  const [fPosisiBpkb, setFPosisiBpkb] = useState('Kantor');
  const [fPicNama, setFPicNama] = useState('');
  const [fPicJabatan, setFPicJabatan] = useState('');
  const [fNoRangka, setFNoRangka] = useState('');
  const [fNoMesin, setFNoMesin] = useState('');
  const [fStatusOp, setFStatusOp] = useState<OperationalStatus>('Aktif');
  const [fLokasiStnk, setFLokasiStnk] = useState<StnkLocation>('Kantor');
  const [fKm, setFKm] = useState(0);
  const [addingLocation, setAddingLocation] = useState(false);
  const [newLocationDraft, setNewLocationDraft] = useState('');

  const lokasiOptions = references.filter((r) => r.kategori === 'LOKASI_PENEMPATAN').map((r) => r.nilai);
  const jenisOptions = references.filter((r) => r.kategori === 'JENIS_KENDARAAN').map((r) => r.nilai);

  const filtered = vehicles.filter((v) => {
    if (v.is_archived) return false;
    if (keyFilter !== 'ALL' && v.status_kunci_cadangan !== keyFilter) return false;
    if (opFilter !== 'ALL' && v.status_operasional !== opFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      v.vehicle_id.toLowerCase().includes(q) ||
      v.nomor_polisi.toLowerCase().includes(q) ||
      v.merk_tipe.toLowerCase().includes(q) ||
      v.pic_nama.toLowerCase().includes(q) ||
      v.lokasi_penempatan.toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(Math.ceil(filtered.length / pageSize), 1);
  const safePage = Math.min(page, totalPages);
  const pagedItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const getNextAssetCode = () => {
    const maxNum = vehicles.reduce((max, v) => {
      const m = String(v.kode_aset || '').match(/AST-GA-(\d+)/i);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    return `AST-GA-${String(Math.max(maxNum, vehicles.length) + 1).padStart(3, '0')}`;
  };

  const openCreateModal = () => {
    setEditingUnit(null);
    setFNopol('');
    setFNopolLama('');
    setFNamaPt('PT GII');
    setFKodeAset(getNextAssetCode());
    setFMerk('');
    setFJenis(jenisOptions[0] || 'Mobil Operasional');
    setFTahun(2024);
    setFVendorKaroseri('');
    setFLokasi(lokasiOptions[0] || 'Sunbiz Porong');
    setFStatusDistribusi('Terkirim / Aktif di Dapur');
    setFPosisiBpkb('Kantor');
    setFPicNama('');
    setFPicJabatan('');
    setFNoRangka('');
    setFNoMesin('');
    setFStatusOp('Aktif');
    setFLokasiStnk('Kantor');
    setFKm(0);
    setFormOpen(true);
  };

  const openEditModal = (v: VehicleMaster) => {
    setEditingUnit(v);
    setFNopol(v.nomor_polisi);
    setFNopolLama(v.nopol_lama || '');
    setFNamaPt(v.nama_pt || 'PT GII');
    setFKodeAset(v.kode_aset || getNextAssetCode());
    setFMerk(v.merk_tipe);
    setFJenis(v.jenis_kendaraan);
    setFTahun(v.tahun_pembuatan);
    setFVendorKaroseri(v.vendor_karoseri || '');
    setFLokasi(v.lokasi_penempatan);
    setFStatusDistribusi(v.status_distribusi || 'Terkirim / Aktif di Dapur');
    setFPosisiBpkb(v.posisi_bpkb || 'Kantor');
    setFPicNama(v.pic_nama);
    setFPicJabatan(v.pic_jabatan);
    setFNoRangka(v.no_rangka);
    setFNoMesin(v.no_mesin);
    setFStatusOp(v.status_operasional);
    setFLokasiStnk(v.lokasi_stnk);
    setFKm(v.km_terakhir);
    setFormOpen(true);
  };

  const handleSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Partial<VehicleMaster> = {
        nomor_polisi: fNopol,
        nopol_lama: fNopolLama,
        nama_pt: fNamaPt,
        kode_aset: fKodeAset,
        merk_tipe: fMerk,
        jenis_kendaraan: fJenis,
        tahun_pembuatan: Number(fTahun),
        vendor_karoseri: fVendorKaroseri,
        lokasi_penempatan: fLokasi,
        lokasi_fisik: fLokasi,
        status_distribusi: fStatusDistribusi,
        posisi_bpkb: fPosisiBpkb,
        pic_nama: fPicNama,
        pic_jabatan: fPicJabatan,
        no_rangka: fNoRangka,
        no_mesin: fNoMesin,
        status_operasional: fStatusOp,
        lokasi_stnk: fLokasiStnk,
        km_terakhir: Number(fKm),
      };
      if (editingUnit) {
        await onUpdateVehicle(editingUnit.vehicle_id, payload);
      } else {
        await onCreateVehicle(payload);
      }
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDetail = async (vehicleId: string) => {
    setDetailLoading(true);
    setDetailTab('inspections');
    try {
      const data = await onFetchVehicleDetail(vehicleId);
      setDetailData(data);
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar: Search, Filters & Primary CTA */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nopol, vehicle ID, merk, PIC, atau lokasi..."
              className="w-full min-h-[44px] pl-10 pr-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={opFilter}
              onChange={(e) => {
                setOpFilter(e.target.value as OperationalStatus | 'ALL');
                setPage(1);
              }}
              aria-label="Filter status operasional"
              className="min-h-[44px] px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="ALL">Semua Status Unit</option>
              <option value="Aktif">Aktif</option>
              <option value="Standby Pool">Standby Pool</option>
              <option value="Bengkel">Bengkel</option>
              <option value="Bermasalah">Bermasalah</option>
              <option value="Cadangan">Cadangan</option>
              <option value="Nonaktif">Nonaktif</option>
            </select>

            {activeRole === 'DEVELOPER' && onPurgeDummyData && dummySeedCount > 0 && (
              <button
                type="button"
                onClick={() => setPurgeDummyOpen(true)}
                className="min-h-[44px] px-3.5 py-2 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus {dummySeedCount} Data Dummy</span>
              </button>
            )}

            {canManageMaster && (
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-lg flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Unit</span>
              </button>
            )}
          </div>
        </div>

        {/* Interactive Spare Key Segmented Filter Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {KEY_FILTER_TABS.map((tab) => {
            const active = keyFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setKeyFilter(tab.id);
                  setPage(1);
                }}
                className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Desktop Data Table */}
      <section className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">ID &amp; Nopol</th>
                <th className="py-3 px-4">Kendaraan &amp; Lokasi</th>
                <th className="py-3 px-4">PIC</th>
                <th className="py-3 px-4">Kunci Cadangan</th>
                <th className="py-3 px-4">Lokasi STNK</th>
                <th className="py-3 px-4 text-right">KM Terakhir</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    Tidak ada kendaraan yang sesuai dengan filter pencarian.
                  </td>
                </tr>
              ) : (
                pagedItems.map((unit) => {
                  const missingKey = isMissingSpareKey(unit.status_kunci_cadangan);
                  return (
                    <tr key={unit.vehicle_id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 align-top">
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          {unit.nomor_polisi}
                        </div>
                        <div className="font-mono text-xs text-slate-500 tabular-nums">{unit.vehicle_id}</div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="font-medium text-slate-900">{unit.merk_tipe}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {unit.lokasi_penempatan} · {unit.status_operasional}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="text-slate-900">{unit.pic_nama}</div>
                        <div className="text-xs text-slate-500">{unit.pic_jabatan}</div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className={`inline-flex items-center gap-1.5 text-xs font-semibold ${getSpareKeyTextClass(unit.status_kunci_cadangan)}`}>
                          {missingKey ? (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <KeyRound className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>
                            {missingKey ? `Peringatan: ${unit.status_kunci_cadangan}` : unit.status_kunci_cadangan}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                          Cek: {formatDateId(unit.tgl_periksa_terakhir)}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top text-slate-700 font-medium">{unit.lokasi_stnk}</td>
                      <td className="py-3 px-4 align-top text-right font-mono tabular-nums text-slate-900">
                        {formatNumberId(unit.km_terakhir)} km
                      </td>
                      <td className="py-3 px-4 align-top text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenDetail(unit.vehicle_id)}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            title="Detail Kendaraan"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {canInspect && (
                            <button
                              type="button"
                              onClick={() => onStartInspection(unit.vehicle_id)}
                              className="min-h-[36px] px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-lg flex items-center gap-1"
                              title="Periksa Kunci & STNK"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              <span>Periksa</span>
                            </button>
                          )}
                          {canManageMaster && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(unit)}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                                title="Edit Kendaraan"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setArchiveTarget(unit)}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-amber-50 hover:text-amber-700"
                                title="Arsipkan Kendaraan"
                              >
                                <Archive className="w-4 h-4" />
                              </button>
                              {onDeleteVehicle && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(unit)}
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
                                  title="Hapus Armada"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mobile Card List (No horizontal overflow) */}
      <section className="md:hidden space-y-3">
        {pagedItems.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            Tidak ada kendaraan ditemukan.
          </div>
        ) : (
          pagedItems.map((unit) => {
            const missingKey = isMissingSpareKey(unit.status_kunci_cadangan);
            return (
              <div key={unit.vehicle_id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-base font-bold text-slate-900 tabular-nums">
                      {unit.nomor_polisi}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      {unit.vehicle_id} · {unit.status_operasional}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-medium text-slate-700 tabular-nums">
                    {formatNumberId(unit.km_terakhir)} km
                  </span>
                </div>

                <div className="text-sm text-slate-800">
                  {unit.merk_tipe}
                  <div className="text-xs text-slate-500 mt-0.5">
                    {unit.lokasi_penempatan} · PIC: {unit.pic_nama}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className={`inline-flex items-center gap-1 font-semibold ${getSpareKeyTextClass(unit.status_kunci_cadangan)}`}>
                    {missingKey ? <AlertTriangle className="w-3.5 h-3.5" /> : <KeyRound className="w-3.5 h-3.5" />}
                    {unit.status_kunci_cadangan}
                  </span>
                  <span className="text-slate-600">STNK: {unit.lokasi_stnk}</span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleOpenDetail(unit.vehicle_id)}
                    className="min-h-[44px] px-3 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    Detail Unit
                  </button>
                  {canInspect && (
                    <button
                      type="button"
                      onClick={() => onStartInspection(unit.vehicle_id)}
                      className="min-h-[44px] px-3 text-xs font-medium text-white bg-blue-700 rounded-lg"
                    >
                      Periksa Kunci/STNK
                    </button>
                  )}
                  {canManageMaster && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(unit)}
                        className="min-h-[42px] px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg flex items-center justify-center gap-1.5"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      {onDeleteVehicle && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(unit)}
                          className="min-h-[42px] px-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center justify-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus Permanen</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Pagination Bar */}
      <div className="flex items-center justify-between text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-4 py-3">
        <span className="tabular-nums">
          Menampilkan {pagedItems.length} dari {filtered.length} unit
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 disabled:opacity-40"
            aria-label="Halaman sebelumnya"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono tabular-nums px-1">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 disabled:opacity-40"
            aria-label="Halaman berikutnya"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Add / Edit Vehicle Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-xl bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <h3 className="font-display text-base font-semibold text-slate-900">
                {editingUnit ? `Edit Unit ${editingUnit.nomor_polisi}` : 'Tambah Kendaraan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nomor Polisi *</label>
                <input
                  required
                  value={fNopol}
                  onChange={(e) => setFNopol(e.target.value)}
                  placeholder="B 1234 XYZ"
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Kode Aset (Otomatis)</label>
                <input
                  readOnly
                  value={fKodeAset}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 bg-slate-50 text-slate-600 rounded-lg font-mono cursor-default"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Merk &amp; Tipe *</label>
                <input
                  required
                  value={fMerk}
                  onChange={(e) => setFMerk(e.target.value)}
                  placeholder="Toyota Innova Reborn 2.4 G"
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Jenis Kendaraan</label>
                <select
                  value={fJenis}
                  onChange={(e) => setFJenis(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {(jenisOptions.length > 0 ? jenisOptions : ['MPV Operasional', 'Box Logistik', 'Pick Up']).map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Tahun Pembuatan</label>
                <input
                  type="number"
                  value={fTahun}
                  onChange={(e) => setFTahun(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600">Lokasi Penempatan</label>
                  {onAddLocation && canManageMaster && (
                    <button
                      type="button"
                      onClick={() => setAddingLocation((v) => !v)}
                      className="text-xs font-medium text-blue-700 hover:underline"
                    >
                      {addingLocation ? 'Batal' : '+ Cabang Baru'}
                    </button>
                  )}
                </div>
                {addingLocation ? (
                  <div className="flex gap-1.5">
                    <input
                      value={newLocationDraft}
                      onChange={(e) => setNewLocationDraft(e.target.value)}
                      placeholder="Nama cabang/SPPG baru"
                      className="flex-1 min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const clean = newLocationDraft.trim();
                        if (!clean || !onAddLocation) return;
                        await onAddLocation(clean);
                        setFLokasi(clean);
                        setNewLocationDraft('');
                        setAddingLocation(false);
                      }}
                      className="min-h-[44px] px-3 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap"
                    >
                      Simpan
                    </button>
                  </div>
                ) : (
                  <select
                    value={fLokasi}
                    onChange={(e) => setFLokasi(e.target.value)}
                    className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {(lokasiOptions.length > 0 ? lokasiOptions : [...OFFICIAL_PLACEMENT_LOCATIONS]).map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Status Operasional</label>
                <select
                  value={fStatusOp}
                  onChange={(e) => setFStatusOp(e.target.value as OperationalStatus)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Aktif">Aktif</option>
                  <option value="Standby Pool">Standby Pool</option>
                  <option value="Bengkel">Bengkel</option>
                  <option value="Bermasalah">Bermasalah</option>
                  <option value="Cadangan">Cadangan</option>
                  <option value="Nonaktif">Nonaktif</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nama PT Pemilik</label>
                <input
                  value={fNamaPt}
                  onChange={(e) => setFNamaPt(e.target.value)}
                  placeholder="PT GII"
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nopol Lama (Opsional)</label>
                <input
                  value={fNopolLama}
                  onChange={(e) => setFNopolLama(e.target.value)}
                  placeholder="Jika ada mutasi nopol"
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Posisi BPKB</label>
                <select
                  value={fPosisiBpkb}
                  onChange={(e) => setFPosisiBpkb(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Kantor">Kantor</option>
                  <option value="Leasing">Leasing</option>
                  <option value="Bank">Bank</option>
                  <option value="Dalam Pengurusan">Dalam Pengurusan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Status Distribusi</label>
                <select
                  value={fStatusDistribusi}
                  onChange={(e) => setFStatusDistribusi(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Terkirim / Aktif di Dapur">Terkirim / Aktif di Dapur</option>
                  <option value="Standby Pool Kantor">Standby Pool Kantor</option>
                  <option value="Proses Karoseri">Proses Karoseri</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Vendor Karoseri (Jika Box/Modifikasi)</label>
                <input
                  value={fVendorKaroseri}
                  onChange={(e) => setFVendorKaroseri(e.target.value)}
                  placeholder="Contoh: Karoseri Antika Raya"
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nama PIC</label>
                <input
                  value={fPicNama}
                  onChange={(e) => setFPicNama(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Jabatan PIC</label>
                <input
                  value={fPicJabatan}
                  onChange={(e) => setFPicJabatan(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Lokasi STNK</label>
                <select
                  value={fLokasiStnk}
                  onChange={(e) => setFLokasiStnk(e.target.value as StnkLocation)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Kantor">Kantor</option>
                  <option value="Manajemen">Manajemen</option>
                  <option value="SPPI">SPPI</option>
                  <option value="Dibawa Unit">Dibawa Unit</option>
                  <option value="Tidak Diketahui">Tidak Diketahui</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Odometer Awal (KM)</label>
                <input
                  type="number"
                  min={0}
                  value={fKm}
                  onChange={(e) => setFKm(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">No. Rangka</label>
                <input
                  value={fNoRangka}
                  onChange={(e) => setFNoRangka(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">No. Mesin</label>
                <input
                  value={fNoMesin}
                  onChange={(e) => setFNoMesin(e.target.value)}
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg font-mono"
                />
              </div>

              <div className="sm:col-span-2 pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="min-h-[44px] px-4 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-60"
                >
                  {saving ? 'Menyimpan...' : editingUnit ? 'Simpan Perubahan' : 'Daftarkan Unit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Vehicle Detail Slide-Over Drawer */}
      {(detailData || detailLoading) && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-2xl bg-white h-full overflow-y-auto border-l border-slate-200 p-6">
            {detailLoading || !detailData ? (
              <div className="py-12 text-center text-sm text-slate-500">Memuat riwayat kendaraan...</div>
            ) : (
              <div className="space-y-6">
                <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <div className="font-mono text-xs text-slate-500 tabular-nums">
                      {detailData.vehicle.vehicle_id} · {detailData.vehicle.kode_aset} · {detailData.vehicle.nama_pt || 'PT GII'}
                    </div>
                    <h3 className="font-display text-xl font-bold text-slate-900 mt-1">
                      {detailData.vehicle.nomor_polisi} — {detailData.vehicle.merk_tipe}
                    </h3>
                    <div className="mt-1 text-xs text-slate-500">
                      {detailData.vehicle.lokasi_penempatan} · PIC: {detailData.vehicle.pic_nama} ({detailData.vehicle.pic_jabatan}) · BPKB: {detailData.vehicle.posisi_bpkb || '-'}
                      {detailData.vehicle.vendor_karoseri ? ` · Karoseri: ${detailData.vehicle.vendor_karoseri}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailData(null)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Key & STNK Snapshot Row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="text-xs text-slate-500">Kunci Cadangan</div>
                    <div className={`mt-1 text-xs font-semibold ${getSpareKeyTextClass(detailData.vehicle.status_kunci_cadangan)}`}>
                      {detailData.vehicle.status_kunci_cadangan}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="text-xs text-slate-500">Lokasi STNK</div>
                    <div className="mt-1 text-xs font-semibold text-slate-900">{detailData.vehicle.lokasi_stnk}</div>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="text-xs text-slate-500">KM Terakhir</div>
                    <div className="mt-1 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatNumberId(detailData.vehicle.km_terakhir)} km
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="text-xs text-slate-500">Status Unit</div>
                    <div className="mt-1 text-xs font-semibold text-slate-900">{detailData.vehicle.status_operasional}</div>
                  </div>
                </div>

                {canInspect && (
                  <button
                    type="button"
                    onClick={() => {
                      const vId = detailData.vehicle.vehicle_id;
                      setDetailData(null);
                      onStartInspection(vId);
                    }}
                    className="w-full min-h-[44px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-lg flex items-center justify-center gap-2"
                  >
                    <ClipboardCheck className="w-4 h-4" />
                    <span>Catat Pemeriksaan Baru (Kunci &amp; STNK)</span>
                  </button>
                )}

                {/* History Sub-tabs */}
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                  {[
                    { id: 'inspections', label: `Pemeriksaan (${detailData.inspections.length})` },
                    { id: 'keys', label: `Riwayat Kunci (${detailData.keyHistory.length})` },
                    { id: 'km', label: `Log KM (${detailData.kmLogs.length})` },
                    { id: 'ops', label: `Maintenance & Case (${detailData.services.length + detailData.cases.length})` },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id as any)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                        detailTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {detailTab === 'inspections' && (
                  <div className="divide-y divide-slate-100">
                    {detailData.inspections.length === 0 ? (
                      <p className="py-6 text-sm text-slate-500 text-center">Belum ada riwayat pemeriksaan.</p>
                    ) : (
                      detailData.inspections.map((i) => (
                        <div key={i.inspect_id} className="py-3 space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-semibold text-slate-900">{i.tgl_pemeriksaan}</span>
                            <span className="text-slate-500">{i.petugas_nama} · {i.kondisi_fisik}</span>
                          </div>
                          <div className="text-xs text-slate-700">
                            Kunci Utama: {i.kunci_utama_ada} · Cadangan: {i.status_kunci_cadangan} ({i.jumlah_kunci} bh) · STNK: {i.lokasi_stnk}
                          </div>
                          {(i.kondisi_ban || i.kondisi_body || i.kondisi_mesin || i.kondisi_air_radiator || i.kebersihan_mobil) && (
                            <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-200">
                              {i.kondisi_ban && <div>Ban: <strong className="text-slate-800">{i.kondisi_ban}</strong></div>}
                              {i.kondisi_body && <div>Body: <strong className="text-slate-800">{i.kondisi_body}</strong></div>}
                              {i.kondisi_mesin && <div>Mesin: <strong className="text-slate-800">{i.kondisi_mesin}</strong></div>}
                              {i.kondisi_air_radiator && <div>Radiator: <strong className="text-slate-800">{i.kondisi_air_radiator}</strong></div>}
                              {i.kebersihan_mobil && <div>Kebersihan: <strong className="text-slate-800">{i.kebersihan_mobil}</strong></div>}
                              {i.kondisi_kelistrikan_lampu && <div>Kelistrikan: <strong className="text-slate-800">{i.kondisi_kelistrikan_lampu}</strong></div>}
                              {i.kondisi_rem_kaki && <div>Rem/Kaki: <strong className="text-slate-800">{i.kondisi_rem_kaki}</strong></div>}
                              {i.kelengkapan_darurat && <div>Darurat: <strong className="text-slate-800">{i.kelengkapan_darurat}</strong></div>}
                            </div>
                          )}
                          {i.catatan && <p className="text-xs text-slate-500">{i.catatan}</p>}
                        </div>
                      ))
                    )}
                  </div>
                )}

                {detailTab === 'keys' && (
                  <div className="divide-y divide-slate-100">
                    {detailData.keyHistory.length === 0 ? (
                      <p className="py-6 text-sm text-slate-500 text-center">Belum ada perubahan status kunci.</p>
                    ) : (
                      detailData.keyHistory.map((k) => (
                        <div key={k.key_log_id} className="py-3 text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-900">
                              {k.status_sebelumnya} → {k.status_baru}
                            </span>
                            <span className="font-mono text-slate-500">{k.tgl_perubahan.slice(0, 10)}</span>
                          </div>
                          <div className="text-slate-600">
                            Jumlah: {k.jumlah_kunci} · Simpan: {k.lokasi_penyimpanan} · Oleh: {k.petugas}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {detailTab === 'km' && (
                  <div className="divide-y divide-slate-100">
                    {detailData.kmLogs.map((km) => (
                      <div key={km.km_log_id} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatNumberId(km.km_nilai)} km
                          </span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-slate-600">{km.sumber_modul}</span>
                        </div>
                        <span className="font-mono text-slate-500 tabular-nums">{km.tgl_catat}</span>
                      </div>
                    ))}
                  </div>
                )}

                {detailTab === 'ops' && (
                  <div className="space-y-4 text-xs">
                    {/* Kartu Ringkasan Maintenance per Unit */}
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                      <div className="font-display font-semibold text-slate-900 text-xs">
                        Kartu Riwayat Maintenance Unit ({detailData.vehicle.nomor_polisi})
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Total Servis</div>
                          <div className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                            {detailData.services.length}x
                          </div>
                        </div>
                        <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Akumulasi Biaya</div>
                          <div className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                            {formatRupiah(detailData.services.reduce((acc, s) => acc + Number(s.total_biaya || 0), 0))}
                          </div>
                        </div>
                        <div className="p-2.5 bg-white border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Servis Terakhir</div>
                          <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                            {detailData.services[0]?.tgl_servis || '-'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {detailData.services.length === 0 && detailData.cases.length === 0 && (
                      <p className="py-6 text-center text-slate-500">Belum ada riwayat maintenance atau case untuk unit ini.</p>
                    )}

                    {detailData.services.map((s) => {
                      const items = (detailData.serviceDetails || []).filter((d) => d.service_id === s.service_id);
                      return (
                        <div key={s.service_id} className="p-3.5 border border-slate-200 rounded-lg space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-semibold text-slate-900">
                                {s.kategori} · {s.bengkel}
                              </div>
                              <div className="text-slate-500 mt-0.5 font-mono">
                                {s.tgl_servis} · KM {formatNumberId(s.km_servis)} → Target {formatNumberId(s.km_berikutnya)} km · Status: {s.status_servis}
                              </div>
                            </div>
                            <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                              {formatRupiah(s.total_biaya)}
                            </span>
                          </div>
                          {items.length > 0 && (
                            <div className="pt-2 border-t border-slate-100 space-y-1">
                              {items.map((it) => (
                                <div key={it.detail_id} className="flex items-center justify-between text-[11px] text-slate-600">
                                  <span>
                                    [{it.jenis_item}] {it.nama_item} × {it.qty}
                                  </span>
                                  <span className="font-mono tabular-nums">{formatRupiah(it.subtotal)}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {s.catatan && <p className="text-[11px] text-slate-500">{s.catatan}</p>}
                        </div>
                      );
                    })}

                    {detailData.cases.map((c) => (
                      <div key={c.case_id} className="p-3.5 border border-red-200 bg-red-50/40 rounded-lg space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-red-800">
                            {c.kategori_case === 'PERBAIKAN_CEK_RUTIN' ? 'Perbaikan / Cek Rutin' : c.kategori_case} ({c.tingkat_keparahan}) · {c.status_case}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-700">
                            Vonis HRGA: {c.jalur_penanganan || 'Menunggu Keputusan HRGA'}
                          </span>
                        </div>
                        <p className="text-slate-700">{c.kronologi}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Arsipkan Kendaraan?"
        description={
          archiveTarget
            ? `Unit ${archiveTarget.nomor_polisi} (${archiveTarget.vehicle_id}) akan diarsipkan dari daftar aktif. Seluruh riwayat pemeriksaan, kunci, servis, dan legalitas tetap disimpan untuk jejak audit.`
            : ''
        }
        confirmLabel="Arsipkan Unit"
        tone="danger"
        onCancel={() => setArchiveTarget(null)}
        onConfirm={async () => {
          if (!archiveTarget) return;
          await onUpdateVehicle(archiveTarget.vehicle_id, { is_archived: true });
          setArchiveTarget(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Permanen Armada?"
        description={
          deleteTarget
            ? `Unit ${deleteTarget.nomor_polisi} (${deleteTarget.merk_tipe}) beserta seluruh riwayat inspeksi, pajak, servis, dan case unit ini akan dihapus permanen dari portal.`
            : ''
        }
        confirmLabel="Hapus Armada"
        tone="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget || !onDeleteVehicle) return;
          await onDeleteVehicle(deleteTarget.vehicle_id);
          setDeleteTarget(null);
        }}
      />

      <ConfirmDialog
        open={purgeDummyOpen}
        title="Hapus Semua Data Dummy Bawaan?"
        description={`Tindakan ini akan menghapus permanen ${dummySeedCount} unit contoh bawaan (VH-2026-0001 s/d 0006) beserta contoh inspeksi, pajak, servis, dan case bawaannya. Semua kendaraan asli yang sudah diinput tim, akun login, dan pengaturan WA tetap aman.`}
        confirmLabel="Hapus Semua Data Dummy"
        tone="danger"
        loading={purgingDummy}
        onCancel={() => setPurgeDummyOpen(false)}
        onConfirm={async () => {
          if (!onPurgeDummyData) return;
          setPurgingDummy(true);
          try {
            await onPurgeDummyData();
            setPurgeDummyOpen(false);
          } finally {
            setPurgingDummy(false);
          }
        }}
      />
    </div>
  );
}
