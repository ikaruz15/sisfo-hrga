import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import type { PortalDatabaseState } from '../data/seedData';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  ActualInspection,
  AuditLogRecord,
  DocumentArchiveRecord,
  GeneralCaseDiscussion,
  GeneralCaseRecord,
  GeneralCaseStatus,
  KeyHistoryLog,
  KmLog,
  LegalityRecord,
  OperationalStatus,
  ReferenceItem,
  ReplacementLoanRecord,
  ServiceDetailItem,
  ServiceRecord,
  SpareKeyStatus,
  SystemConfigItem,
  UserRole,
  UserRoleRecord,
  VehicleCaseRecord,
  VehicleMaster,
  VehicleTaxRecord,
} from '../types/fleet';

export const AUTHORIZED_CLOUD_ADMIN_EMAIL = 'idris.admkantor@gmail.com';

const VALID_OP_STATUSES: OperationalStatus[] = [
  'Aktif',
  'Standby Pool',
  'Bengkel',
  'Bermasalah',
  'Cadangan',
  'Nonaktif',
];

const VALID_KEY_STATUSES: SpareKeyStatus[] = [
  'Tersedia',
  'Tidak tersedia',
  'Dalam proses pengadaan',
  'Hilang',
  'Belum diperiksa',
];

const VALID_ROLES: UserRole[] = ['DEVELOPER', 'HRGA', 'MANAJEMEN', 'DRIVER'];

const VALID_GENERAL_CASE_STATUSES: GeneralCaseStatus[] = [
  'Baru Dicatat',
  'Sedang Diproses',
  'Menunggu Arahan Atasan',
  'Tindak Lanjut',
  'Selesai',
  'Ditutup',
];

const SCRYPT_HASH_REGEX = /^[a-f0-9]{32}:[a-f0-9]{128}$/;

export function isFirebaseCloudAuthorized(): boolean {
  const user = auth.currentUser;
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === AUTHORIZED_CLOUD_ADMIN_EMAIL
  );
}

function toSafeId(raw: unknown, fallbackPrefix: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  if (cleaned.length >= 1) return cleaned.slice(0, 128);
  return `${fallbackPrefix}-${Date.now().toString(36)}`;
}

function clipStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = String(val ?? '').trim();
  if (!s) return fallback;
  return s.slice(0, maxLen);
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function isSameRecord(
  existingData: Record<string, unknown>,
  nextFields: Record<string, unknown>
): boolean {
  const keys = Object.keys(nextFields);
  for (const key of keys) {
    if (existingData[key] !== nextFields[key]) {
      return false;
    }
  }
  return true;
}

type OpItem =
  | {
      type: 'create';
      col: string;
      id: string;
      data: Record<string, unknown>;
    }
  | {
      type: 'update';
      col: string;
      id: string;
      data: Record<string, unknown>;
    }
  | {
      type: 'delete';
      col: string;
      id: string;
    };

async function commitOperationsWave(ops: OpItem[], waveName: string, uid: string): Promise<number> {
  if (ops.length === 0) return 0;
  const CHUNK_SIZE = 400;
  let committed = 0;

  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, op.col, op.id);
      if (op.type === 'create') {
        batch.set(ref, {
          ...op.data,
          ownerUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (op.type === 'update') {
        batch.update(ref, {
          ...op.data,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
      committed += chunk.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, waveName);
    }
  }
  return committed;
}

async function fetchExistingCollectionMap(
  colName: string
): Promise<Map<string, Record<string, unknown>>> {
  const result = new Map<string, Record<string, unknown>>();
  try {
    const q = query(collection(db, colName), limit(500));
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      result.set(docSnap.id, docSnap.data() as Record<string, unknown>);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
  return result;
}

function sanitizeVehicle(v: VehicleMaster): { id: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(v.vehicle_id, 'VH');
  const opStatus = VALID_OP_STATUSES.includes(v.status_operasional) ? v.status_operasional : 'Aktif';
  const keyStatus = VALID_KEY_STATUSES.includes(v.status_kunci_cadangan)
    ? v.status_kunci_cadangan
    : 'Belum diperiksa';
  const nopol = clipStr(v.nomor_polisi, 32, 'TANPA-NOPOL');
  const mutable: Record<string, unknown> = {
    kode_aset: clipStr(v.kode_aset, 64),
    nomor_polisi: nopol.length >= 2 ? nopol : `${nopol}-`,
    nopol_lama: clipStr(v.nopol_lama, 32),
    nama_pt: clipStr(v.nama_pt, 120),
    no_rangka: clipStr(v.no_rangka, 64),
    no_mesin: clipStr(v.no_mesin, 64),
    merk_tipe: clipStr(v.merk_tipe, 160, 'Unit Operasional'),
    jenis_kendaraan: clipStr(v.jenis_kendaraan, 80),
    tahun_pembuatan: safeNum(v.tahun_pembuatan, 2024),
    vendor_karoseri: clipStr(v.vendor_karoseri, 120),
    kapasitas: clipStr(v.kapasitas, 80),
    lokasi_penempatan: clipStr(v.lokasi_penempatan, 120),
    lokasi_fisik: clipStr(v.lokasi_fisik, 120),
    status_distribusi: clipStr(v.status_distribusi, 120),
    posisi_bpkb: clipStr(v.posisi_bpkb, 80),
    pic_nama: clipStr(v.pic_nama, 120),
    pic_jabatan: clipStr(v.pic_jabatan, 120),
    status_operasional: opStatus,
    status_kunci_cadangan: keyStatus,
    lokasi_stnk: clipStr(v.lokasi_stnk, 40, 'Tidak Diketahui'),
    km_terakhir: Math.max(safeNum(v.km_terakhir, 0), 0),
    tgl_periksa_terakhir: clipStr(v.tgl_periksa_terakhir, 32),
    is_archived: Boolean(v.is_archived),
    updated_at: clipStr(v.updated_at, 64, new Date().toISOString()),
  };
  return {
    id,
    full: { vehicle_id: id, ...mutable },
    mutable,
  };
}

function sanitizeInspection(item: ActualInspection): { id: string; vehicleId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.inspect_id, 'INSP');
  const vehicleId = toSafeId(item.vehicle_id, 'VH');
  const tglRaw = clipStr(item.tgl_pemeriksaan, 32, new Date().toISOString().slice(0, 10));
  const mutable: Record<string, unknown> = {
    tgl_pemeriksaan: tglRaw.length >= 4 ? tglRaw : new Date().toISOString().slice(0, 10),
    petugas_email: clipStr(item.petugas_email, 160),
    petugas_nama: clipStr(item.petugas_nama, 120),
    km_aktual: Math.max(safeNum(item.km_aktual, 0), 0),
    kondisi_fisik: clipStr(item.kondisi_fisik, 64, 'Baik'),
    stnk_tersedia: clipStr(item.stnk_tersedia, 32, 'Ada'),
    lokasi_stnk: clipStr(item.lokasi_stnk, 64, 'Tidak Diketahui'),
    kunci_utama_ada: clipStr(item.kunci_utama_ada, 32, 'Ada'),
    kunci_cadangan_ada: clipStr(item.kunci_cadangan_ada, 32, 'Tidak Ada'),
    jumlah_kunci: Math.max(safeNum(item.jumlah_kunci, 1), 0),
    kondisi_kunci: clipStr(item.kondisi_kunci, 64, 'Baik'),
    lokasi_simpan_kunci: clipStr(item.lokasi_simpan_kunci, 160),
    status_kunci_cadangan: clipStr(item.status_kunci_cadangan, 64, 'Belum diperiksa'),
    kondisi_ban: clipStr(item.kondisi_ban, 64),
    kondisi_body: clipStr(item.kondisi_body, 64),
    kondisi_mesin: clipStr(item.kondisi_mesin, 64),
    kondisi_air_radiator: clipStr(item.kondisi_air_radiator, 64),
    kebersihan_mobil: clipStr(item.kebersihan_mobil, 64),
    kondisi_kelistrikan_lampu: clipStr(item.kondisi_kelistrikan_lampu, 64),
    kondisi_rem_kaki: clipStr(item.kondisi_rem_kaki, 64),
    kelengkapan_darurat: clipStr(item.kelengkapan_darurat, 64),
    catatan: clipStr(item.catatan, 2000),
    foto_drive_url: clipStr(item.foto_drive_url, 1000),
    created_at: clipStr(item.created_at, 64, new Date().toISOString()),
  };
  return {
    id,
    vehicleId,
    full: { inspect_id: id, vehicle_id: vehicleId, ...mutable },
    mutable,
  };
}

function sanitizeKeyHistory(item: KeyHistoryLog): { id: string; vehicleId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.key_log_id, 'KEY');
  const vehicleId = toSafeId(item.vehicle_id, 'VH');
  const mutable: Record<string, unknown> = {
    inspect_id: clipStr(item.inspect_id, 64),
    tgl_perubahan: clipStr(item.tgl_perubahan, 64),
    status_sebelumnya: clipStr(item.status_sebelumnya, 64),
    status_baru: clipStr(item.status_baru, 64),
    jumlah_kunci: Math.max(safeNum(item.jumlah_kunci, 1), 0),
    lokasi_penyimpanan: clipStr(item.lokasi_penyimpanan, 160),
    petugas: clipStr(item.petugas, 120),
    keterangan: clipStr(item.keterangan, 2000),
  };
  return {
    id,
    vehicleId,
    full: { key_log_id: id, vehicle_id: vehicleId, ...mutable },
    mutable,
  };
}

function sanitizeKmLog(item: KmLog): { id: string; vehicleId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.km_log_id, 'KM');
  const vehicleId = toSafeId(item.vehicle_id, 'VH');
  const mutable: Record<string, unknown> = {
    tgl_catat: clipStr(item.tgl_catat, 32),
    km_nilai: Math.max(safeNum(item.km_nilai, 0), 0),
    sumber_modul: clipStr(item.sumber_modul, 64, 'MANUAL'),
    ref_transaksi_id: clipStr(item.ref_transaksi_id, 64),
    petugas: clipStr(item.petugas, 120),
  };
  return {
    id,
    vehicleId,
    full: { km_log_id: id, vehicle_id: vehicleId, ...mutable },
    mutable,
  };
}

function sanitizeLegality(item: LegalityRecord): { id: string; vehicleId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.legal_id, 'LEG');
  const vehicleId = toSafeId(item.vehicle_id, 'VH');
  const mutable: Record<string, unknown> = {
    jenis_dokumen: clipStr(item.jenis_dokumen, 64, 'STNK'),
    nomor_dokumen: clipStr(item.nomor_dokumen, 120),
    vendor_penerbit: clipStr(item.vendor_penerbit, 120),
    tgl_terbit: clipStr(item.tgl_terbit, 32),
    tgl_jatuh_tempo: clipStr(item.tgl_jatuh_tempo, 32),
    lokasi_fisik: clipStr(item.lokasi_fisik, 120),
    status_dokumen: clipStr(item.status_dokumen, 64, 'Aktif'),
    drive_file_url: clipStr(item.drive_file_url, 1000),
    catatan: clipStr(item.catatan, 2000),
  };
  return {
    id,
    vehicleId,
    full: { legal_id: id, vehicle_id: vehicleId, ...mutable },
    mutable,
  };
}

function sanitizeTax(item: VehicleTaxRecord): { id: string; vehicleId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.tax_id, 'TAX');
  const vehicleId = toSafeId(item.vehicle_id, 'VH');
  const mutable: Record<string, unknown> = {
    jenis_pajak: clipStr(item.jenis_pajak, 64, 'TAHUNAN'),
    periode_tahun: safeNum(item.periode_tahun, 2026),
    bulan_dana: clipStr(item.bulan_dana, 32),
    tgl_jatuh_tempo: clipStr(item.tgl_jatuh_tempo, 32),
    nominal_estimasi: Math.max(safeNum(item.nominal_estimasi, 0), 0),
    nominal_realisasi: Math.max(safeNum(item.nominal_realisasi, 0), 0),
    status_permintaan_dana: clipStr(item.status_permintaan_dana, 64, 'Belum Diajukan'),
    tgl_bayar: clipStr(item.tgl_bayar, 32),
    bukti_drive_url: clipStr(item.bukti_drive_url, 1000),
  };
  return {
    id,
    vehicleId,
    full: { tax_id: id, vehicle_id: vehicleId, ...mutable },
    mutable,
  };
}

function sanitizeService(item: ServiceRecord): { id: string; vehicleId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.service_id, 'SVC');
  const vehicleId = toSafeId(item.vehicle_id, 'VH');
  const mutable: Record<string, unknown> = {
    tgl_servis: clipStr(item.tgl_servis, 32, new Date().toISOString().slice(0, 10)),
    kategori: clipStr(item.kategori, 64, 'SERVIS_RUTIN'),
    bengkel: clipStr(item.bengkel, 160),
    km_servis: Math.max(safeNum(item.km_servis, 0), 0),
    km_berikutnya: Math.max(safeNum(item.km_berikutnya, 0), 0),
    tgl_servis_berikutnya: clipStr(item.tgl_servis_berikutnya, 32),
    total_biaya: Math.max(safeNum(item.total_biaya, 0), 0),
    status_servis: clipStr(item.status_servis, 64, 'Terjadwal'),
    case_id: clipStr(item.case_id, 64),
    catatan: clipStr(item.catatan, 2000),
  };
  return {
    id,
    vehicleId,
    full: { service_id: id, vehicle_id: vehicleId, ...mutable },
    mutable,
  };
}

function sanitizeServiceDetail(item: ServiceDetailItem): { id: string; serviceId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.detail_id, 'SDT');
  const serviceId = toSafeId(item.service_id, 'SVC');
  const mutable: Record<string, unknown> = {
    jenis_item: clipStr(item.jenis_item, 64, 'JASA'),
    nama_item: clipStr(item.nama_item, 200, 'Item Servis'),
    qty: Math.max(safeNum(item.qty, 1), 0),
    harga_satuan: Math.max(safeNum(item.harga_satuan, 0), 0),
    subtotal: Math.max(safeNum(item.subtotal, 0), 0),
  };
  return {
    id,
    serviceId,
    full: { detail_id: id, service_id: serviceId, ...mutable },
    mutable,
  };
}

function sanitizeCase(item: VehicleCaseRecord): { id: string; vehicleId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.case_id, 'CASE');
  const vehicleId = toSafeId(item.vehicle_id, 'VH');
  const mutable: Record<string, unknown> = {
    tgl_kejadian: clipStr(item.tgl_kejadian, 32, new Date().toISOString().slice(0, 10)),
    kategori_case: clipStr(item.kategori_case, 64, 'KERUSAKAN'),
    jalur_penanganan: clipStr(item.jalur_penanganan, 80, 'Menunggu Keputusan HRGA'),
    pic_driver: clipStr(item.pic_driver, 120),
    kronologi: clipStr(item.kronologi, 2000),
    tingkat_keparahan: clipStr(item.tingkat_keparahan, 64, 'Sedang'),
    status_case: clipStr(item.status_case, 64, 'Terbuka'),
    estimasi_biaya: Math.max(safeNum(item.estimasi_biaya, 0), 0),
    service_id: clipStr(item.service_id, 64),
    foto_drive_url: clipStr(item.foto_drive_url, 1000),
  };
  return {
    id,
    vehicleId,
    full: { case_id: id, vehicle_id: vehicleId, ...mutable },
    mutable,
  };
}

function sanitizeLoan(item: ReplacementLoanRecord): { id: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.loan_id, 'LOAN');
  const mutable: Record<string, unknown> = {
    vehicle_id: clipStr(item.vehicle_id, 64),
    case_id: clipStr(item.case_id, 64),
    unit_pengganti_info: clipStr(item.unit_pengganti_info, 200, 'Unit Pengganti'),
    lokasi_asal: clipStr(item.lokasi_asal, 120),
    lokasi_tujuan: clipStr(item.lokasi_tujuan, 120),
    peminjam_nama: clipStr(item.peminjam_nama, 120),
    tgl_pinjam: clipStr(item.tgl_pinjam, 32),
    tgl_kembali_rencana: clipStr(item.tgl_kembali_rencana, 32),
    tgl_kembali_aktual: clipStr(item.tgl_kembali_aktual, 32),
    km_keluar: Math.max(safeNum(item.km_keluar, 0), 0),
    km_kembali: Math.max(safeNum(item.km_kembali, 0), 0),
    status_pinjam: clipStr(item.status_pinjam, 64, 'Dipinjam'),
    catatan: clipStr(item.catatan, 2000),
  };
  return {
    id,
    full: { loan_id: id, ...mutable },
    mutable,
  };
}

function sanitizeDocument(item: DocumentArchiveRecord): { id: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.doc_id, 'DOC');
  const mutable: Record<string, unknown> = {
    vehicle_id: clipStr(item.vehicle_id, 64),
    ref_modul: clipStr(item.ref_modul, 64),
    ref_id: clipStr(item.ref_id, 64),
    nama_file: clipStr(item.nama_file, 200, 'Dokumen'),
    drive_file_id: clipStr(item.drive_file_id, 128),
    drive_url: clipStr(item.drive_url, 1000),
    mime_type: clipStr(item.mime_type, 80),
    uploaded_by: clipStr(item.uploaded_by, 160),
    uploaded_at: clipStr(item.uploaded_at, 64),
  };
  return {
    id,
    full: { doc_id: id, ...mutable },
    mutable,
  };
}

function sanitizeAuditLog(item: AuditLogRecord): { id: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.audit_id, 'AUD');
  const mutable: Record<string, unknown> = {
    timestamp: clipStr(item.timestamp, 64),
    user_email: clipStr(item.user_email, 160),
    user_role: clipStr(item.user_role, 32, 'DEVELOPER'),
    aksi: clipStr(item.aksi, 32, 'UPDATE'),
    modul: clipStr(item.modul, 64, 'PORTAL'),
    target_id: clipStr(item.target_id, 64),
    ringkasan_perubahan: clipStr(item.ringkasan_perubahan, 2000),
  };
  return {
    id,
    full: { audit_id: id, ...mutable },
    mutable,
  };
}

function sanitizeUser(
  item: UserRoleRecord,
  credentialsMap?: Record<string, string>
): { id: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.user_id, 'USR');
  const role = VALID_ROLES.includes(item.role) ? item.role : 'MANAJEMEN';
  const rawUsername = clipStr(item.username || item.email?.split('@')[0] || id, 64).toLowerCase();
  const candidateHash = clipStr(credentialsMap?.[id] || item.password_hash, 200);
  const mutable: Record<string, unknown> = {
    username: rawUsername.length >= 2 ? rawUsername : `u_${id}`.slice(0, 64),
    email: clipStr(item.email, 160),
    nama_lengkap: clipStr(item.nama_lengkap, 120),
    role,
    unit_kerja: clipStr(item.unit_kerja, 120),
    is_active: Boolean(item.is_active),
    updated_at: clipStr(item.updated_at, 64, new Date().toISOString()),
  };
  if (SCRYPT_HASH_REGEX.test(candidateHash)) {
    mutable.password_hash = candidateHash;
  }
  return {
    id,
    full: { user_id: id, ...mutable },
    mutable,
  };
}

function sanitizeGeneralCase(item: GeneralCaseRecord): { id: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.hr_case_id, 'GC');
  const status = VALID_GENERAL_CASE_STATUSES.includes(item.status_case) ? item.status_case : 'Baru Dicatat';
  const rawDate = clipStr(item.tgl_lapor, 32, new Date().toISOString().slice(0, 10));
  const rawTitle = clipStr(item.judul_case, 200, 'Case Operasional');
  const rawDomain = clipStr(item.bidang, 80, 'Lainnya / Umum');
  const mutable: Record<string, unknown> = {
    tgl_lapor: rawDate.length >= 4 ? rawDate : new Date().toISOString().slice(0, 10),
    judul_case: rawTitle.length >= 2 ? rawTitle : `${rawTitle}-`,
    bidang: rawDomain.length >= 2 ? rawDomain : 'Lainnya / Umum',
    pic_pelapor: clipStr(item.pic_pelapor, 120),
    pihak_terkait: clipStr(item.pihak_terkait, 160),
    deskripsi: clipStr(item.deskripsi, 3000),
    prioritas: clipStr(item.prioritas, 32, 'Sedang'),
    status_case: status,
    progres_terkini: clipStr(item.progres_terkini, 1000),
    target_selesai: clipStr(item.target_selesai, 32),
    created_by: clipStr(item.created_by, 120),
    created_at: clipStr(item.created_at, 64, new Date().toISOString()),
    updated_at: clipStr(item.updated_at, 64, new Date().toISOString()),
  };
  return {
    id,
    full: { hr_case_id: id, ...mutable },
    mutable,
  };
}

function sanitizeGeneralCaseDiscussion(item: GeneralCaseDiscussion): { id: string; hrCaseId: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.disc_id, 'DISC');
  const hrCaseId = toSafeId(item.hr_case_id, 'GC');
  const rawDate = clipStr(item.tgl_diskusi, 32, new Date().toISOString().slice(0, 10));
  const mutable: Record<string, unknown> = {
    tgl_diskusi: rawDate.length >= 4 ? rawDate : new Date().toISOString().slice(0, 10),
    didiskusikan_dengan: clipStr(item.didiskusikan_dengan, 160, 'Atasan / Pimpinan'),
    hasil_diskusi: clipStr(item.hasil_diskusi, 3000, '-'),
    status_saat_itu: clipStr(item.status_saat_itu, 80),
    tindak_lanjut: clipStr(item.tindak_lanjut, 1000),
    dicatat_oleh: clipStr(item.dicatat_oleh, 120),
    created_at: clipStr(item.created_at, 64, new Date().toISOString()),
  };
  return {
    id,
    hrCaseId,
    full: { disc_id: id, hr_case_id: hrCaseId, ...mutable },
    mutable,
  };
}

function sanitizeReference(item: ReferenceItem): { id: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.ref_id, 'REF');
  const mutable: Record<string, unknown> = {
    kategori: clipStr(item.kategori, 64, 'LOKASI_PENEMPATAN'),
    nilai: clipStr(item.nilai, 120, 'Lainnya'),
    urutan: safeNum(item.urutan, 1),
    is_active: Boolean(item.is_active),
  };
  return {
    id,
    full: { ref_id: id, ...mutable },
    mutable,
  };
}

function sanitizeConfig(item: SystemConfigItem): { id: string; full: Record<string, unknown>; mutable: Record<string, unknown> } {
  const id = toSafeId(item.config_key, 'CFG');
  const mutable: Record<string, unknown> = {
    config_value: clipStr(item.config_value, 150000),
    deskripsi: clipStr(item.deskripsi, 1000),
    updated_by: clipStr(item.updated_by, 120),
    updated_at: clipStr(item.updated_at, 64),
  };
  return {
    id,
    full: { config_key: id, ...mutable },
    mutable,
  };
}

function planCollectionDiff(
  colName: string,
  desiredItems: Array<{ id: string; full: Record<string, unknown>; mutable: Record<string, unknown> }>,
  existingMap: Map<string, Record<string, unknown>>
): { writes: OpItem[]; deletes: OpItem[] } {
  const writes: OpItem[] = [];
  const deletes: OpItem[] = [];
  const desiredIds = new Set<string>();

  for (const item of desiredItems) {
    desiredIds.add(item.id);
    const existingData = existingMap.get(item.id);
    if (!existingData) {
      writes.push({ type: 'create', col: colName, id: item.id, data: item.full });
    } else if (!isSameRecord(existingData, item.full)) {
      writes.push({ type: 'update', col: colName, id: item.id, data: item.mutable });
    }
  }

  for (const oldId of existingMap.keys()) {
    if (!desiredIds.has(oldId)) {
      deletes.push({ type: 'delete', col: colName, id: oldId });
    }
  }

  return { writes, deletes };
}

export interface CloudSyncResult {
  writtenOps: number;
  deletedOps: number;
  vehiclesCount: number;
  syncedAt: string;
}

export async function syncPortalSnapshotToFirestore(
  snapshot: PortalDatabaseState,
  actorLabel?: string,
  credentialsMap?: Record<string, string>
): Promise<CloudSyncResult> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Akun Google Developer terverifikasi belum aktif untuk mengakses Cloud Database.');
  }
  const uid = user.uid;

  // Read existing docs across all 18 collections in parallel to minimize writes (quota-efficient diff)
  const [
    exVehicles,
    exServices,
    exReferences,
    exConfigs,
    exUsers,
    exLoans,
    exDocuments,
    exAuditLogs,
    exInspections,
    exKeyHistory,
    exKmLogs,
    exLegalities,
    exTaxes,
    exCases,
    exServiceDetails,
    exHrCases,
    exHrCaseDiscussions,
    exMeta,
  ] = await Promise.all([
    fetchExistingCollectionMap('vehicles'),
    fetchExistingCollectionMap('services'),
    fetchExistingCollectionMap('references'),
    fetchExistingCollectionMap('configs'),
    fetchExistingCollectionMap('portal_users'),
    fetchExistingCollectionMap('loans'),
    fetchExistingCollectionMap('documents'),
    fetchExistingCollectionMap('audit_logs'),
    fetchExistingCollectionMap('inspections'),
    fetchExistingCollectionMap('key_history'),
    fetchExistingCollectionMap('km_logs'),
    fetchExistingCollectionMap('legalities'),
    fetchExistingCollectionMap('taxes'),
    fetchExistingCollectionMap('cases'),
    fetchExistingCollectionMap('service_details'),
    fetchExistingCollectionMap('hr_cases'),
    fetchExistingCollectionMap('hr_case_discussions'),
    fetchExistingCollectionMap('portal_meta'),
  ]);

  const sanitizedVehicles = snapshot.vehicles.map(sanitizeVehicle);
  const validVehicleIds = new Set(sanitizedVehicles.map((v) => v.id));

  const sanitizedServices = snapshot.services
    .map(sanitizeService)
    .filter((s) => validVehicleIds.has(s.vehicleId));
  const validServiceIds = new Set(sanitizedServices.map((s) => s.id));

  const resolvedCreds: Record<string, string> = { ...(credentialsMap || {}) };
  exUsers.forEach((docData, docId) => {
    const existingHash = typeof docData?.password_hash === 'string' ? docData.password_hash.trim() : '';
    if (!resolvedCreds[docId] && SCRYPT_HASH_REGEX.test(existingHash)) {
      resolvedCreds[docId] = existingHash;
    }
  });

  const sanitizedReferences = snapshot.references.map(sanitizeReference);
  const sanitizedConfigs = snapshot.configs.map(sanitizeConfig);
  const sanitizedUsers = snapshot.users.map((u) => sanitizeUser(u, resolvedCreds));
  const sanitizedLoans = snapshot.loans.map(sanitizeLoan);
  const sanitizedDocs = snapshot.documents.map(sanitizeDocument);
  const sanitizedAudits = snapshot.auditLogs.slice(0, 120).map(sanitizeAuditLog);

  const sanitizedHrCases = (snapshot.hrCases || []).map(sanitizeGeneralCase);
  const validHrCaseIds = new Set(sanitizedHrCases.map((hc) => hc.id));
  const sanitizedHrCaseDiscussions = (snapshot.hrCaseDiscussions || [])
    .map(sanitizeGeneralCaseDiscussion)
    .filter((d) => validHrCaseIds.has(d.hrCaseId));

  const sanitizedInspections = snapshot.inspections
    .map(sanitizeInspection)
    .filter((i) => validVehicleIds.has(i.vehicleId));
  const sanitizedKeyHistory = snapshot.keyHistory
    .map(sanitizeKeyHistory)
    .filter((k) => validVehicleIds.has(k.vehicleId));
  const sanitizedKmLogs = snapshot.kmLogs
    .map(sanitizeKmLog)
    .filter((k) => validVehicleIds.has(k.vehicleId));
  const sanitizedLegalities = snapshot.legalities
    .map(sanitizeLegality)
    .filter((l) => validVehicleIds.has(l.vehicleId));
  const sanitizedTaxes = snapshot.taxes
    .map(sanitizeTax)
    .filter((t) => validVehicleIds.has(t.vehicleId));
  const sanitizedCases = snapshot.cases
    .map(sanitizeCase)
    .filter((c) => validVehicleIds.has(c.vehicleId));
  const sanitizedServiceDetails = snapshot.serviceDetails
    .map(sanitizeServiceDetail)
    .filter((d) => validServiceIds.has(d.serviceId));

  const wave1Plans = [
    planCollectionDiff('vehicles', sanitizedVehicles, exVehicles),
    planCollectionDiff('services', sanitizedServices, exServices),
    planCollectionDiff('references', sanitizedReferences, exReferences),
    planCollectionDiff('configs', sanitizedConfigs, exConfigs),
    planCollectionDiff('portal_users', sanitizedUsers, exUsers),
    planCollectionDiff('loans', sanitizedLoans, exLoans),
    planCollectionDiff('documents', sanitizedDocs, exDocuments),
    planCollectionDiff('audit_logs', sanitizedAudits, exAuditLogs),
    planCollectionDiff('hr_cases', sanitizedHrCases, exHrCases),
  ];

  const wave2Plans = [
    planCollectionDiff('inspections', sanitizedInspections, exInspections),
    planCollectionDiff('key_history', sanitizedKeyHistory, exKeyHistory),
    planCollectionDiff('km_logs', sanitizedKmLogs, exKmLogs),
    planCollectionDiff('legalities', sanitizedLegalities, exLegalities),
    planCollectionDiff('taxes', sanitizedTaxes, exTaxes),
    planCollectionDiff('cases', sanitizedCases, exCases),
    planCollectionDiff('service_details', sanitizedServiceDetails, exServiceDetails),
    planCollectionDiff('hr_case_discussions', sanitizedHrCaseDiscussions, exHrCaseDiscussions),
  ];

  const metaMutable = {
    vehiclesCount: sanitizedVehicles.length,
    lastSyncedBy: clipStr(actorLabel || user.email || 'developer', 160),
  };
  const metaPlan = planCollectionDiff(
    'portal_meta',
    [
      {
        id: 'sync_state',
        full: { meta_id: 'sync_state', ...metaMutable },
        mutable: metaMutable,
      },
    ],
    exMeta
  );

  const wave1Writes = wave1Plans.flatMap((p) => p.writes);
  const wave2Writes = wave2Plans.flatMap((p) => p.writes);
  const allDeletes = [
    ...wave2Plans.flatMap((p) => p.deletes),
    ...wave1Plans.flatMap((p) => p.deletes),
  ];

  let writtenOps = 0;
  let deletedOps = 0;

  // Parent collections first so existsAfter() checks succeed cleanly on children
  writtenOps += await commitOperationsWave(wave1Writes, 'wave1_parents', uid);
  writtenOps += await commitOperationsWave(wave2Writes, 'wave2_children', uid);
  deletedOps += await commitOperationsWave(allDeletes, 'wave3_cleanup', uid);

  // Always touch portal_meta/sync_state when initial creation or changes occurred
  if (metaPlan.writes.length > 0 || writtenOps > 0 || deletedOps > 0) {
    const metaOp: OpItem = exMeta.has('sync_state')
      ? { type: 'update', col: 'portal_meta', id: 'sync_state', data: metaMutable }
      : {
          type: 'create',
          col: 'portal_meta',
          id: 'sync_state',
          data: { meta_id: 'sync_state', ...metaMutable },
        };
    writtenOps += await commitOperationsWave([metaOp], 'portal_meta', uid);
  }

  return {
    writtenOps,
    deletedOps,
    vehiclesCount: sanitizedVehicles.length,
    syncedAt: new Date().toISOString(),
  };
}

export async function syncSingleUserCredentialToFirestore(
  userRecord: UserRoleRecord,
  passwordHash: string | undefined,
  vehiclesCount: number,
  actorLabel?: string
): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified || !isFirebaseCloudAuthorized()) {
    return false;
  }

  const uid = currentUser.uid;
  const userId = toSafeId(userRecord.user_id, 'USR');
  const userRef = doc(db, 'portal_users', userId);
  const metaRef = doc(db, 'portal_meta', 'sync_state');

  const [existingUserSnap, existingMetaSnap] = await Promise.all([
    getDoc(userRef),
    getDoc(metaRef),
  ]);

  const existingData = existingUserSnap.exists()
    ? (existingUserSnap.data() as Record<string, unknown>)
    : undefined;
  const existingHash =
    typeof existingData?.password_hash === 'string' ? existingData.password_hash.trim() : '';
  const effectiveHash =
    passwordHash && SCRYPT_HASH_REGEX.test(passwordHash.trim())
      ? passwordHash.trim()
      : existingHash;

  const sanitized = sanitizeUser(
    userRecord,
    effectiveHash ? { [userId]: effectiveHash, [userRecord.user_id]: effectiveHash } : undefined
  );

  const batch = writeBatch(db);
  if (!existingUserSnap.exists()) {
    batch.set(userRef, {
      ...sanitized.full,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(userRef, {
      ...sanitized.mutable,
      updatedAt: serverTimestamp(),
    });
  }

  const metaMutable = {
    vehiclesCount: Math.max(safeNum(vehiclesCount, 0), 0),
    lastSyncedBy: clipStr(actorLabel || currentUser.email || 'developer', 160),
  };
  if (!existingMetaSnap.exists()) {
    batch.set(metaRef, {
      meta_id: 'sync_state',
      ...metaMutable,
      ownerUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(metaRef, {
      ...metaMutable,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `portal_users/${userId}`);
  }
}

function stripFirestoreFields<T>(docData: Record<string, unknown>): T {
  const { ownerUid: _o, createdAt: _c, updatedAt: _u, ...rest } = docData;
  return rest as T;
}

async function listCollectionDocs<T>(colName: string): Promise<T[]> {
  try {
    const snap = await getDocs(query(collection(db, colName), limit(500)));
    return snap.docs.map((d) => stripFirestoreFields<T>(d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

export interface CloudLoadResult {
  hasData: boolean;
  data?: Partial<PortalDatabaseState>;
  vehiclesCount: number;
}

export async function loadPortalFromFirestore(): Promise<CloudLoadResult> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Akun Google Developer terverifikasi belum aktif untuk membaca Cloud Database.');
  }

  let metaExists = false;
  try {
    const metaSnap = await getDoc(doc(db, 'portal_meta', 'sync_state'));
    metaExists = metaSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'portal_meta/sync_state');
  }

  const vehicles = await listCollectionDocs<VehicleMaster>('vehicles');
  if (!metaExists && vehicles.length === 0) {
    return { hasData: false, vehiclesCount: 0 };
  }

  const [
    inspections,
    keyHistory,
    kmLogs,
    legalities,
    taxes,
    services,
    serviceDetails,
    cases,
    loans,
    documents,
    auditLogs,
    users,
    references,
    configs,
    hrCases,
    hrCaseDiscussions,
  ] = await Promise.all([
    listCollectionDocs<ActualInspection>('inspections'),
    listCollectionDocs<KeyHistoryLog>('key_history'),
    listCollectionDocs<KmLog>('km_logs'),
    listCollectionDocs<LegalityRecord>('legalities'),
    listCollectionDocs<VehicleTaxRecord>('taxes'),
    listCollectionDocs<ServiceRecord>('services'),
    listCollectionDocs<ServiceDetailItem>('service_details'),
    listCollectionDocs<VehicleCaseRecord>('cases'),
    listCollectionDocs<ReplacementLoanRecord>('loans'),
    listCollectionDocs<DocumentArchiveRecord>('documents'),
    listCollectionDocs<AuditLogRecord>('audit_logs'),
    listCollectionDocs<UserRoleRecord>('portal_users'),
    listCollectionDocs<ReferenceItem>('references'),
    listCollectionDocs<SystemConfigItem>('configs'),
    listCollectionDocs<GeneralCaseRecord>('hr_cases'),
    listCollectionDocs<GeneralCaseDiscussion>('hr_case_discussions'),
  ]);

  vehicles.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  inspections.sort((a, b) => String(b.created_at || b.tgl_pemeriksaan || '').localeCompare(String(a.created_at || a.tgl_pemeriksaan || '')));
  keyHistory.sort((a, b) => String(b.tgl_perubahan || '').localeCompare(String(a.tgl_perubahan || '')));
  kmLogs.sort((a, b) => String(b.tgl_catat || '').localeCompare(String(a.tgl_catat || '')));
  auditLogs.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
  references.sort((a, b) => Number(a.urutan || 0) - Number(b.urutan || 0));
  hrCases.sort((a, b) => String(b.updated_at || b.tgl_lapor || '').localeCompare(String(a.updated_at || a.tgl_lapor || '')));
  hrCaseDiscussions.sort((a, b) => String(b.tgl_diskusi || b.created_at || '').localeCompare(String(a.tgl_diskusi || a.created_at || '')));

  return {
    hasData: true,
    vehiclesCount: vehicles.length,
    data: {
      vehicles,
      inspections,
      keyHistory,
      kmLogs,
      legalities,
      taxes,
      services,
      serviceDetails,
      cases,
      loans,
      documents,
      auditLogs,
      users,
      references,
      configs,
      hrCases,
      hrCaseDiscussions,
    },
  };
}
