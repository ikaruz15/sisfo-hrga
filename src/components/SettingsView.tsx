import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Building2,
  History,
  ImageUp,
  KeyRound,
  MessageCircle,
  Plus,
  RotateCcw,
  Settings2,
  Shield,
  Tag,
  Truck,
} from 'lucide-react';
import type {
  AuditLogRecord,
  ReferenceItem,
  SystemConfigItem,
  UserRole,
  UserRoleRecord,
} from '../types/fleet';

export interface LoginHistoryItem {
  id: string;
  username: string;
  nama_lengkap: string;
  role: UserRole;
  timestamp: string;
}

interface SettingsViewProps {
  users: UserRoleRecord[];
  references: ReferenceItem[];
  configs: SystemConfigItem[];
  auditLogs: AuditLogRecord[];
  loginHistory?: LoginHistoryItem[];
  activeRole: UserRole;
  firebaseCloudEmail?: string | null;
  onConnectGoogleAdmin?: () => Promise<void>;
  onAddUser: (payload: {
    username: string;
    email: string;
    nama_lengkap: string;
    role: UserRole;
    unit_kerja: string;
    password: string;
  }) => Promise<void>;
  onUpdateUser: (
    userId: string,
    payload: { role?: UserRole; is_active?: boolean; password?: string }
  ) => Promise<void>;
  onAddReference: (payload: { kategori: ReferenceItem['kategori']; nilai: string }) => Promise<void>;
  onUpdateConfig: (configKey: string, configValue: string) => Promise<void>;
}

const ROLE_MATRIX: {
  modul: string;
  DEVELOPER: string;
  HRGA: string;
  MANAJEMEN: string;
  DRIVER: string;
}[] = [
  { modul: 'Dashboard, Laporan & HRGA', DEVELOPER: 'Penuh', HRGA: 'Penuh', MANAJEMEN: 'Lihat Saja', DRIVER: 'Tidak Ada' },
  { modul: 'Master Armada (Tambah / Edit / Hapus / Arsip)', DEVELOPER: 'Penuh', HRGA: 'Penuh + Hapus', MANAJEMEN: 'Lihat Saja', DRIVER: 'Tidak Ada' },
  { modul: 'Pemeriksaan Kunci & STNK', DEVELOPER: 'Penuh', HRGA: 'Penuh', MANAJEMEN: 'Lihat Saja', DRIVER: 'Tidak Ada' },
  { modul: 'Servis, Legalitas & Pajak', DEVELOPER: 'Penuh', HRGA: 'Penuh', MANAJEMEN: 'Lihat Saja', DRIVER: 'Tidak Ada' },
  { modul: 'Peminjaman Unit & Lapor Case / Laka + WA', DEVELOPER: 'Penuh', HRGA: 'Penuh', MANAJEMEN: 'Lihat Saja', DRIVER: 'Pinjam & Lapor' },
  { modul: 'Manajemen Akun, Password & Konfigurasi Sistem', DEVELOPER: 'Penuh', HRGA: 'WA HRGA & Ref', MANAJEMEN: 'Tidak Ada', DRIVER: 'Tidak Ada' },
];

export function SettingsView({
  users,
  references,
  configs,
  auditLogs,
  loginHistory = [],
  activeRole,
  firebaseCloudEmail = null,
  onConnectGoogleAdmin,
  onAddUser,
  onUpdateUser,
  onAddReference,
  onUpdateConfig,
}: SettingsViewProps) {
  const isDeveloper = activeRole === 'DEVELOPER';
  const canEditRefs = activeRole === 'DEVELOPER' || activeRole === 'HRGA';
  const canManageBranding = activeRole === 'DEVELOPER' || activeRole === 'HRGA';

  const [tab, setTab] = useState<'rbac' | 'refs' | 'config' | 'audit'>(isDeveloper ? 'rbac' : 'config');

  // Create User State (Developer only)
  const [uUsername, setUUsername] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uNama, setUNama] = useState('');
  const [uRole, setURole] = useState<UserRole>('HRGA');
  const [uUnit, setUUnit] = useState('Sunbiz Porong');

  // Reset Password inline modal/state
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

  // References State
  const [rKategori, setRKategori] = useState<ReferenceItem['kategori']>('LOKASI_PENEMPATAN');
  const [rNilai, setRNilai] = useState('');

  // HRGA WhatsApp config state
  const currentWa = configs.find((c) => c.config_key === 'HRGA_WHATSAPP_NUMBER')?.config_value || '';
  const [waNumberDraft, setWaNumberDraft] = useState(currentWa);

  // Company Branding & Logo state
  const currentBrandName =
    configs.find((c) => c.config_key === 'APP_BRAND_NAME')?.config_value || 'Fleet & HRGA 2026';
  const currentLogoUrl = configs.find((c) => c.config_key === 'APP_LOGO_DATA_URL')?.config_value || '';
  const [brandNameDraft, setBrandNameDraft] = useState(currentBrandName);
  const [logoSaving, setLogoSaving] = useState(false);
  const [logoError, setLogoError] = useState('');
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setWaNumberDraft(currentWa);
  }, [currentWa]);

  useEffect(() => {
    setBrandNameDraft(currentBrandName);
  }, [currentBrandName]);

  const processAndUploadLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canManageBranding) return;
    setLogoError('');

    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
    if (!allowedTypes.includes(file.type)) {
      setLogoError('Format file harus PNG, JPG, WebP, atau SVG.');
      return;
    }

    setLogoSaving(true);
    try {
      let dataUrl = '';
      if (file.type === 'image/svg+xml') {
        dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Gagal membaca file SVG.'));
          reader.readAsDataURL(file);
        });
        if (dataUrl.length > 140000) {
          throw new Error('Ukuran file SVG terlalu besar. Gunakan SVG sederhana di bawah 100 KB.');
        }
      } else {
        const objectUrl = URL.createObjectURL(file);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error('Gagal memproses file gambar logo.'));
            image.src = objectUrl;
          });
          const maxDim = 240;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const width = Math.max(1, Math.round((img.width || maxDim) * scale));
          const height = Math.max(1, Math.round((img.height || maxDim) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Browser tidak mendukung pemrosesan kanvas logo.');
          ctx.drawImage(img, 0, 0, width, height);

          dataUrl = canvas.toDataURL('image/png');
          if (dataUrl.length > 140000) {
            dataUrl = canvas.toDataURL('image/webp', 0.88);
          }
          if (dataUrl.length > 140000) {
            dataUrl = canvas.toDataURL('image/webp', 0.72);
          }
          if (dataUrl.length > 140000) {
            throw new Error('Ukuran gambar masih terlalu besar setelah kompresi. Gunakan logo yang lebih sederhana.');
          }
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      }

      await onUpdateConfig('APP_LOGO_DATA_URL', dataUrl);
    } catch (err: any) {
      setLogoError(err?.message || 'Gagal mengunggah logo.');
    } finally {
      setLogoSaving(false);
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!isDeveloper) return;
    await onAddUser({
      username: uUsername.trim(),
      email: uEmail.trim(),
      nama_lengkap: uNama.trim(),
      role: uRole,
      unit_kerja: uUnit.trim(),
      password: uPassword,
    });
    setUUsername('');
    setUPassword('');
    setUEmail('');
    setUNama('');
  };

  const handleCreateRef = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEditRefs) return;
    await onAddReference({ kategori: rKategori, nilai: rNilai });
    setRNilai('');
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-1 overflow-x-auto">
        {[
          { id: 'rbac', label: isDeveloper ? 'Akun, Password & RBAC' : 'Matriks Hak Akses', icon: Shield },
          { id: 'config', label: 'Logo, WA HRGA & Konfigurasi', icon: Settings2 },
          { id: 'refs', label: 'Referensi Cabang & Dropdown', icon: Tag },
          { id: 'audit', label: `Riwayat Aktivitas (${auditLogs.length})`, icon: History },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap ${
                tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'rbac' && (
        <div className="space-y-5">
          {isDeveloper && (
            <div
              className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                firebaseCloudEmail
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-sm">
                  {firebaseCloudEmail
                    ? `Cloud Database Aktif (${firebaseCloudEmail})`
                    : 'Mode Lokal Server — Hubungkan Google Admin untuk Persistensi Cloud Permanen'}
                </div>
                <p className={firebaseCloudEmail ? 'text-emerald-900' : 'text-amber-900'}>
                  {firebaseCloudEmail
                    ? 'Setiap pembuatan akun baru atau reset password langsung menyimpan salted scrypt hash ke Firestore secara real-time dan ikut dipulihkan saat server restart.'
                    : 'Saat ini aplikasi berjalan di paket gratis (Starter Tier). Hubungkan akun Google Admin sebelum menambah/mereset password agar password hash tersimpan permanen di Firestore.'}
                </p>
              </div>
              {!firebaseCloudEmail && onConnectGoogleAdmin && (
                <button
                  type="button"
                  onClick={() => void onConnectGoogleAdmin()}
                  className="min-h-[38px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
                >
                  Hubungkan Google Admin
                </button>
              )}
            </div>
          )}

          {isDeveloper && (
            <form onSubmit={handleCreateUser} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Tambah Akun Pengguna Baru (Developer Only)
                </h3>
                <p className="text-xs text-slate-500">
                  Buat username dan password sesuai level kewenangan untuk HRGA, Manajemen, atau Driver.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Username Login *</label>
                  <input
                    required
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    placeholder="Contoh: driver_budi / hrga_ani"
                    className="w-full min-h-[42px] px-3 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Password Awal (min. 6) *</label>
                  <input
                    required
                    type="password"
                    minLength={6}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Nama Lengkap *</label>
                  <input
                    required
                    value={uNama}
                    onChange={(e) => setUNama(e.target.value)}
                    placeholder="Nama karyawan"
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Email (Opsional)</label>
                  <input
                    type="email"
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                    placeholder="nama@perusahaan.co.id"
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Unit / Cabang Kerja</label>
                  <input
                    value={uUnit}
                    onChange={(e) => setUUnit(e.target.value)}
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-slate-600 mb-1">Level Akses</label>
                    <select
                      value={uRole}
                      onChange={(e) => setURole(e.target.value as UserRole)}
                      className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="HRGA">HRGA</option>
                      <option value="MANAJEMEN">MANAJEMEN</option>
                      <option value="DRIVER">DRIVER</option>
                      <option value="DEVELOPER">DEVELOPER</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    className="self-end min-h-[42px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Simpan Akun</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {isDeveloper && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">
                Daftar Akun Login Portal ({users.length})
              </div>
              <div className="divide-y divide-slate-100">
                {users.map((u) => (
                  <div key={u.user_id} className="p-4 flex flex-col gap-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">{u.nama_lengkap}</span>
                          <span className="font-mono text-xs text-blue-700 font-semibold">@{u.username}</span>
                          {!u.has_password && (
                            <span className="text-[11px] font-medium text-amber-700">
                              (Belum ada password — klik Set Password)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono">
                          {u.email} · {u.unit_kerja} · {u.is_active ? 'Aktif' : 'Nonaktif'}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={u.role}
                          onChange={(e) => onUpdateUser(u.user_id, { role: e.target.value as UserRole })}
                          className="min-h-[38px] px-3 text-xs font-medium border border-slate-200 rounded-lg bg-slate-50"
                        >
                          <option value="DEVELOPER">DEVELOPER</option>
                          <option value="HRGA">HRGA</option>
                          <option value="MANAJEMEN">MANAJEMEN</option>
                          <option value="DRIVER">DRIVER</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            setResetUserId(resetUserId === u.user_id ? null : u.user_id);
                            setResetPasswordVal('');
                          }}
                          className="min-h-[38px] px-3 text-xs font-medium bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>{u.has_password ? 'Reset Password' : 'Set Password'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateUser(u.user_id, { is_active: !u.is_active })}
                          className="min-h-[38px] px-3 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50"
                        >
                          {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </div>
                    </div>

                    {resetUserId === u.user_id && (
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row gap-2 items-center">
                        <input
                          type="password"
                          minLength={6}
                          value={resetPasswordVal}
                          onChange={(e) => setResetPasswordVal(e.target.value)}
                          placeholder={`Password baru untuk @${u.username} (min. 6 karakter)`}
                          className="flex-1 min-h-[38px] px-3 text-xs border border-slate-200 rounded-lg bg-white"
                        />
                        <button
                          type="button"
                          disabled={resetPasswordVal.length < 6}
                          onClick={async () => {
                            await onUpdateUser(u.user_id, { password: resetPasswordVal });
                            setResetUserId(null);
                            setResetPasswordVal('');
                          }}
                          className="min-h-[38px] px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                        >
                          Simpan Password
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 font-display text-sm font-semibold text-slate-900">
              Matriks Hak Akses per Level (Divalidasi di Server)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4">Modul Portal</th>
                    <th className="py-2.5 px-4">Developer</th>
                    <th className="py-2.5 px-4">HRGA</th>
                    <th className="py-2.5 px-4">Manajemen</th>
                    <th className="py-2.5 px-4">Driver</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ROLE_MATRIX.map((r) => (
                    <tr key={r.modul}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{r.modul}</td>
                      <td className="py-2.5 px-4 text-blue-700 font-semibold">{r.DEVELOPER}</td>
                      <td className="py-2.5 px-4 text-emerald-700 font-medium">{r.HRGA}</td>
                      <td className="py-2.5 px-4 text-amber-700">{r.MANAJEMEN}</td>
                      <td className="py-2.5 px-4 text-slate-700">{r.DRIVER}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'refs' && (
        <div className="space-y-4">
          {canEditRefs && (
            <form onSubmit={handleCreateRef} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
              <select value={rKategori} onChange={(e) => setRKategori(e.target.value as any)} className="min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white">
                <option value="LOKASI_PENEMPATAN">Lokasi Penempatan</option>
                <option value="JENIS_KENDARAAN">Jenis Kendaraan</option>
                <option value="LOKASI_STNK">Lokasi STNK</option>
              </select>
              <input
                required
                value={rNilai}
                onChange={(e) => setRNilai(e.target.value)}
                placeholder="Nama cabang baru (bisa banyak sekaligus dipisah koma, mis: SPPG B, Cabang Malang, Sidoarjo)"
                className="flex-1 min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
              />
              <button type="submit" className="min-h-[42px] px-4 bg-blue-700 text-white text-xs font-medium rounded-lg whitespace-nowrap">
                Tambah Referensi
              </button>
            </form>
          )}
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {references.map((r) => (
              <div key={r.ref_id} className="px-4 py-3 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono text-slate-500">{r.kategori}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="font-medium text-slate-900">{r.nilai}</span>
                </div>
                <span className="font-mono text-slate-400">{r.ref_id}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'config' && (
        <div className="space-y-4">
          {canManageBranding && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <Building2 className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Logo &amp; Nama Perusahaan (Developer &amp; HRGA)
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Unggah logo perusahaan sebelum portal diserahkan ke HRGA. Logo otomatis tampil di Ikon Tab / Jendela Browser (Favicon), Halaman Login, Sidebar Portal, dan tersimpan ke Cloud Database.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="w-16 h-16 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden p-1.5">
                  {currentLogoUrl ? (
                    <img
                      src={currentLogoUrl}
                      alt="Logo Perusahaan"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center">
                      <Truck className="w-5 h-5 text-white" />
                    </div>
                  )}
                </div>

                <div className="flex-1 space-y-2">
                  <div className="text-xs font-medium text-slate-700">
                    {currentLogoUrl
                      ? 'Logo kustom aktif dan tampil untuk seluruh user.'
                      : 'Saat ini menggunakan ikon default bawaan portal.'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={processAndUploadLogo}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={logoSaving}
                      onClick={() => logoInputRef.current?.click()}
                      className="min-h-[38px] px-3.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <ImageUp className="w-4 h-4" />
                      <span>{logoSaving ? 'Mengunggah Logo...' : 'Unggah Logo Perusahaan'}</span>
                    </button>
                    {currentLogoUrl && (
                      <button
                        type="button"
                        disabled={logoSaving}
                        onClick={async () => {
                          setLogoError('');
                          setLogoSaving(true);
                          try {
                            await onUpdateConfig('APP_LOGO_DATA_URL', '');
                          } finally {
                            setLogoSaving(false);
                          }
                        }}
                        className="min-h-[38px] px-3.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Kembalikan Logo Default</span>
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Mendukung PNG (disarankan transparan), JPG, WebP, atau SVG. Gambar otomatis diperkecil ke ukuran optimal header &amp; login. Ikon tab browser tampil saat portal dibuka langsung di tab/jendela tersendiri (bukan di dalam frame pratinjau).
                  </p>
                  {logoError && (
                    <div className="text-xs text-red-700 font-medium">{logoError}</div>
                  )}
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onUpdateConfig('APP_BRAND_NAME', brandNameDraft.trim() || 'Fleet & HRGA 2026');
                }}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <div className="flex-1">
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nama Perusahaan / Judul Portal
                  </label>
                  <input
                    value={brandNameDraft}
                    maxLength={80}
                    onChange={(e) => setBrandNameDraft(e.target.value)}
                    placeholder="Contoh: PT Sunbiz Logistics — Fleet & HRGA"
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  className="self-end min-h-[42px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                >
                  Simpan Nama Portal
                </button>
              </form>
            </section>
          )}

          {/* WhatsApp HRGA Dedicated Card */}
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <MessageCircle className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Nomor WhatsApp HRGA untuk Notifikasi Case / Laka Driver
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Setiap kali Driver mengisi pelaporan Case / Laka atau peminjaman kendaraan, sistem akan menyiapkan pesan WhatsApp langsung ke nomor HRGA ini.
                </p>
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!canEditRefs) return;
                onUpdateConfig('HRGA_WHATSAPP_NUMBER', waNumberDraft);
              }}
              className="flex flex-col sm:flex-row gap-2.5 pt-1"
            >
              <input
                value={waNumberDraft}
                disabled={!canEditRefs}
                onChange={(e) => setWaNumberDraft(e.target.value)}
                placeholder="Contoh: 6281234567890 atau 081234567890"
                className="flex-1 min-h-[42px] px-3 text-sm font-mono border border-slate-200 rounded-lg"
              />
              {canEditRefs && (
                <button
                  type="submit"
                  className="min-h-[42px] px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                >
                  Simpan Nomor WA HRGA
                </button>
              )}
            </form>
          </section>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {configs
              .filter(
                (c) =>
                  c.config_key !== 'HRGA_WHATSAPP_NUMBER' &&
                  c.config_key !== 'APP_BRAND_NAME' &&
                  c.config_key !== 'APP_LOGO_DATA_URL'
              )
              .map((c) => (
                <div key={c.config_key} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-mono text-xs font-semibold text-slate-900">{c.config_key}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{c.deskripsi}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      defaultValue={c.config_value}
                      disabled={!isDeveloper}
                      onBlur={(e) => {
                        if (isDeveloper && e.target.value !== c.config_value) {
                          onUpdateConfig(c.config_key, e.target.value);
                        }
                      }}
                      className="min-h-[38px] px-3 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50"
                    />
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-4">
          {isDeveloper && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Riwayat Login User (Hanya Username &amp; Waktu Masuk)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Mencatat username, nama, level akses, dan waktu login tanpa menyimpan password.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums">{loginHistory.length} sesi</span>
              </div>
              {loginHistory.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">Belum ada riwayat login yang tercatat.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {loginHistory.map((item) => (
                    <div key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-900">@{item.username}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="text-slate-700">{item.nama_lengkap}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span className="font-medium text-blue-700">{item.role}</span>
                      </div>
                      <span className="font-mono text-slate-500 tabular-nums shrink-0">
                        {new Date(item.timestamp).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {auditLogs.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                Riwayat aktivitas hanya dapat dilihat oleh Developer atau HRGA.
              </p>
            ) : (
              auditLogs.map((a) => (
                <div key={a.audit_id} className="p-4 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      {a.aksi} · {a.modul} ({a.target_id})
                    </span>
                    <span className="font-mono text-slate-500 tabular-nums">{a.timestamp.slice(0, 19).replace('T', ' ')}</span>
                  </div>
                  <div className="text-slate-600">{a.ringkasan_perubahan}</div>
                  <div className="text-slate-400 font-mono">{a.user_email} · {a.user_role}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
