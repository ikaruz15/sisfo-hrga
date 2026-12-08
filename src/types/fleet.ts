export type UserRole = 'DEVELOPER' | 'HRGA' | 'MANAJEMEN' | 'DRIVER';

export type OperationalStatus = 'Aktif' | 'Bengkel' | 'Bermasalah' | 'Cadangan' | 'Standby Pool' | 'Nonaktif';

export type SpareKeyStatus =
  | 'Tersedia'
  | 'Tidak tersedia'
  | 'Dalam proses pengadaan'
  | 'Hilang'
  | 'Belum diperiksa';

export type StnkLocation = 'Kantor' | 'Manajemen' | 'SPPI' | 'Dibawa Unit' | 'Tidak Diketahui';

export type YesNoStatus = 'Ada' | 'Tidak Ada';

export interface VehicleMaster {
  vehicle_id: string;
  kode_aset: string;
  nomor_polisi: string;
  nopol_lama?: string;
  nama_pt?: string;
  no_rangka: string;
  no_mesin: string;
  merk_tipe: string;
  jenis_kendaraan: string;
  tahun_pembuatan: number;
  vendor_karoseri?: string;
  kapasitas?: string;
  lokasi_penempatan: string;
  lokasi_fisik?: string;
  status_distribusi?: string;
  posisi_bpkb?: string;
  pic_nama: string;
  pic_jabatan: string;
  status_operasional: OperationalStatus;
  status_kunci_cadangan: SpareKeyStatus;
  lokasi_stnk: StnkLocation;
  km_terakhir: number;
  tgl_periksa_terakhir: string;
  is_archived: boolean;
  updated_at: string;
}

export interface ActualInspection {
  inspect_id: string;
  vehicle_id: string;
  tgl_pemeriksaan: string;
  petugas_email: string;
  petugas_nama: string;
  km_aktual: number;
  kondisi_fisik: 'Baik' | 'Perlu Perhatian' | 'Rusak Ringan' | 'Rusak Berat';
  stnk_tersedia: YesNoStatus;
  lokasi_stnk: StnkLocation;
  kunci_utama_ada: YesNoStatus;
  kunci_cadangan_ada: YesNoStatus;
  jumlah_kunci: number;
  kondisi_kunci: 'Baik' | 'Aus / Retak' | 'Baterai Lemah' | 'Rusak';
  lokasi_simpan_kunci: string;
  status_kunci_cadangan: SpareKeyStatus;
  kondisi_ban?: string;
  kondisi_body?: string;
  kondisi_mesin?: string;
  kondisi_air_radiator?: string;
  kebersihan_mobil?: string;
  kondisi_kelistrikan_lampu?: string;
  kondisi_rem_kaki?: string;
  kelengkapan_darurat?: string;
  catatan: string;
  foto_drive_url: string;
  created_at: string;
}

export interface KeyHistoryLog {
  key_log_id: string;
  vehicle_id: string;
  inspect_id: string;
  tgl_perubahan: string;
  status_sebelumnya: SpareKeyStatus;
  status_baru: SpareKeyStatus;
  jumlah_kunci: number;
  lokasi_penyimpanan: string;
  petugas: string;
  keterangan: string;
}

export interface KmLog {
  km_log_id: string;
  vehicle_id: string;
  tgl_catat: string;
  km_nilai: number;
  sumber_modul: 'INSPEKSI' | 'SERVIS' | 'MANUAL';
  ref_transaksi_id: string;
  petugas: string;
}

export interface LegalityRecord {
  legal_id: string;
  vehicle_id: string;
  jenis_dokumen: 'STNK' | 'BPKB' | 'KIR' | 'ASURANSI';
  nomor_dokumen: string;
  vendor_penerbit?: string;
  tgl_terbit: string;
  tgl_jatuh_tempo: string;
  lokasi_fisik: string;
  status_dokumen: 'Aktif' | 'Mendekati Jatuh Tempo' | 'Jatuh Tempo' | 'Proses Perpanjangan';
  drive_file_url: string;
  catatan: string;
}

export interface VehicleTaxRecord {
  tax_id: string;
  vehicle_id: string;
  jenis_pajak: 'TAHUNAN' | 'LIMA_TAHUNAN';
  periode_tahun: number;
  bulan_dana?: string;
  tgl_jatuh_tempo: string;
  nominal_estimasi: number;
  nominal_realisasi: number;
  status_permintaan_dana: 'Belum Diajukan' | 'Menunggu Approval' | 'Dana Disetujui' | 'Sudah Dibayar';
  tgl_bayar: string;
  bukti_drive_url: string;
}

export interface ServiceRecord {
  service_id: string;
  vehicle_id: string;
  tgl_servis: string;
  kategori: 'SERVIS_RUTIN' | 'GANTI_OLI' | 'PERBAIKAN_CASE' | 'MODIFIKASI_KAROSERI' | 'PEMASANGAN_STIKER' | 'GANTI_BAN';
  bengkel: string;
  km_servis: number;
  km_berikutnya: number;
  tgl_servis_berikutnya?: string;
  total_biaya: number;
  status_servis: 'Terjadwal' | 'Sedang Dikerjakan' | 'Selesai';
  case_id: string;
  catatan: string;
}

export interface ServiceDetailItem {
  detail_id: string;
  service_id: string;
  jenis_item: 'JASA' | 'SPAREPART' | 'OLI';
  nama_item: string;
  qty: number;
  harga_satuan: number;
  subtotal: number;
}

export interface VehicleCaseRecord {
  case_id: string;
  vehicle_id: string;
  tgl_kejadian: string;
  kategori_case: 'KECELAKAAN' | 'KERUSAKAN' | 'KEHILANGAN' | 'PERBAIKAN_CEK_RUTIN';
  jalur_penanganan?: 'Menunggu Keputusan HRGA' | 'Klaim Asuransi' | 'Non-Asuransi (Mandiri)';
  pic_driver?: string;
  kronologi: string;
  tingkat_keparahan: 'Ringan' | 'Sedang' | 'Berat';
  status_case: 'Terbuka' | 'Proses Perbaikan' | 'Menunggu Sparepart' | 'Selesai';
  estimasi_biaya: number;
  service_id: string;
  foto_drive_url: string;
}

export interface ReplacementLoanRecord {
  loan_id: string;
  vehicle_id: string;
  case_id: string;
  unit_pengganti_info: string;
  lokasi_asal?: string;
  lokasi_tujuan?: string;
  peminjam_nama: string;
  tgl_pinjam: string;
  tgl_kembali_rencana: string;
  tgl_kembali_aktual: string;
  km_keluar?: number;
  km_kembali?: number;
  status_pinjam: 'Dipinjam' | 'Dikembalikan' | 'Terlambat';
  catatan: string;
}

export interface DocumentArchiveRecord {
  doc_id: string;
  vehicle_id: string;
  ref_modul: string;
  ref_id: string;
  nama_file: string;
  drive_file_id: string;
  drive_url: string;
  mime_type: string;
  uploaded_by: string;
  uploaded_at: string;
}

export interface AuditLogRecord {
  audit_id: string;
  timestamp: string;
  user_email: string;
  user_role: UserRole;
  aksi: 'CREATE' | 'UPDATE' | 'ARCHIVE' | 'DELETE' | 'MIGRATE';
  modul: string;
  target_id: string;
  ringkasan_perubahan: string;
}

export interface UserRoleRecord {
  user_id: string;
  username: string;
  email: string;
  nama_lengkap: string;
  role: UserRole;
  unit_kerja: string;
  is_active: boolean;
  updated_at: string;
  has_password?: boolean;
  password_hash?: string;
}

export type GeneralCaseDomain =
  | 'HRD & Kepegawaian'
  | 'GA & Fasilitas'
  | 'Operasional & Dapur'
  | 'Armada & Distribusi'
  | 'Finance & Legal'
  | 'IT & Sistem'
  | 'Lainnya / Umum';

export type GeneralCasePriority = 'Rendah' | 'Sedang' | 'Tinggi' | 'Mendesak';

export type GeneralCaseStatus =
  | 'Baru Dicatat'
  | 'Sedang Diproses'
  | 'Menunggu Arahan Atasan'
  | 'Tindak Lanjut'
  | 'Selesai'
  | 'Ditutup';

export interface GeneralCaseRecord {
  hr_case_id: string;
  tgl_lapor: string;
  judul_case: string;
  bidang: GeneralCaseDomain;
  pic_pelapor: string;
  pihak_terkait: string;
  deskripsi: string;
  prioritas: GeneralCasePriority;
  status_case: GeneralCaseStatus;
  progres_terkini: string;
  target_selesai?: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface GeneralCaseDiscussion {
  disc_id: string;
  hr_case_id: string;
  tgl_diskusi: string;
  didiskusikan_dengan: string;
  hasil_diskusi: string;
  status_saat_itu: string;
  tindak_lanjut: string;
  dicatat_oleh: string;
  created_at: string;
}

export interface ReferenceItem {
  ref_id: string;
  kategori: 'LOKASI_PENEMPATAN' | 'JENIS_KENDARAAN' | 'LOKASI_STNK' | 'STATUS_KUNCI' | 'STATUS_UNIT';
  nilai: string;
  urutan: number;
  is_active: boolean;
}

export interface SystemConfigItem {
  config_key: string;
  config_value: string;
  deskripsi: string;
  updated_by: string;
  updated_at: string;
}

export interface DashboardSummary {
  totalVehicles: number;
  activeUnits: number;
  workshopUnits: number;
  problemUnits: number;
  missingSpareKeys: number;
  uninspectedVehicles: number;
  expiringLegalities: number;
  serviceReminders: number;
  spareKeyBreakdown: Record<SpareKeyStatus, number>;
}

export interface AuditFinding {
  id: string;
  severity: 'KRITIS' | 'PERINGATAN' | 'INFO';
  category:
    | 'FUNGSI_DUPLIKAT'
    | 'FUNGSI_TIDAK_TERPAKAI'
    | 'PERFORMA_LAMBAT'
    | 'KEAMANAN_LOCK'
    | 'HEADER_TIDAK_SESUAI'
    | 'FORMAT_TANGGAL_ANGKA'
    | 'RISIKO_PK_NOPOL';
  title: string;
  description: string;
  recommendation: string;
  lineOrTarget?: string;
}

export interface LegacyAuditReport {
  analyzedAt: string;
  detectedFunctions: string[];
  duplicateFunctions: string[];
  unusedFunctions: string[];
  slowPatternsCount: number;
  detectedSheets: { sheetName: string; columns: string[]; mappedTarget: string }[];
  findings: AuditFinding[];
  readinessScoreLabel: string;
}

export interface MigrationSheetStat {
  legacySheet: string;
  targetSheet: string;
  sourceCount: number;
  migratedCount: number;
  skippedDuplicateCount: number;
  manualReviewCount: number;
  notes: string;
}

export interface MigrationReport {
  runId: string;
  executedAt: string;
  mode: 'DRY_RUN' | 'COMMIT';
  totalSourceRows: number;
  totalMigratedRows: number;
  totalSkippedDuplicates: number;
  totalManualReview: number;
  sheetStats: MigrationSheetStat[];
  manualReviewItems: {
    legacySheet: string;
    rowIndex: number;
    rawIdentifier: string;
    reason: string;
  }[];
}

export type ActiveModule =
  | 'dashboard'
  | 'armada'
  | 'pemeriksaan'
  | 'operasional'
  | 'legalitas'
  | 'laporan'
  | 'hrga'
  | 'driver'
  | 'pengaturan'
  | 'studio';
