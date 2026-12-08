import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, History, KeyRound, Lock, ShieldCheck, Truck, UserCheck, X } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginViewProps {
  needsDeveloperSetup: boolean;
  developerPasscodeEnvSet: boolean;
  appBrandName?: string;
  appLogoUrl?: string;
  loading?: boolean;
  googleLoading?: boolean;
  errorMessage?: string;
  usernameHistory?: string[];
  onRemoveSavedUsername?: (username: string) => void;
  onClearUsernameHistory?: () => void;
  onLogin: (username: string, password: string) => Promise<void>;
  onGoogleDeveloperLogin?: () => Promise<void>;
  onSetupDeveloper: (payload: {
    username: string;
    nama_lengkap: string;
    email: string;
    password: string;
  }) => Promise<void>;
}

export function LoginView({
  needsDeveloperSetup,
  developerPasscodeEnvSet,
  appBrandName = 'Fleet & HRGA 2026',
  appLogoUrl = '',
  loading = false,
  googleLoading = false,
  errorMessage = '',
  usernameHistory = [],
  onRemoveSavedUsername,
  onClearUsernameHistory,
  onLogin,
  onGoogleDeveloperLogin,
  onSetupDeveloper,
}: LoginViewProps) {
  const [username, setUsername] = useState(() => usernameHistory[0] || '');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // First-run Developer activation fields
  const [devUsername, setDevUsername] = useState('developer');
  const [devName, setDevName] = useState('Developer Fleet');
  const [devEmail, setDevEmail] = useState('');
  const [devPassword, setDevPassword] = useState('');
  const [devConfirm, setDevConfirm] = useState('');
  const [localError, setLocalError] = useState('');

  const activeError = localError || errorMessage;

  const handleSubmitLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError('');
    if (!username.trim() || !password) {
      setLocalError('Masukkan username dan password Anda.');
      return;
    }
    await onLogin(username.trim(), password);
  };

  const handleSubmitSetup = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError('');
    if (devUsername.trim().length < 3) {
      setLocalError('Username Developer minimal 3 karakter.');
      return;
    }
    if (devPassword.length < 6) {
      setLocalError('Password minimal 6 karakter.');
      return;
    }
    if (devPassword !== devConfirm) {
      setLocalError('Konfirmasi password tidak cocok.');
      return;
    }
    await onSetupDeveloper({
      username: devUsername.trim(),
      nama_lengkap: devName.trim() || 'Developer Fleet',
      email: devEmail.trim() || 'developer@perusahaan.co.id',
      password: devPassword,
    });
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 sm:p-6 font-sans text-slate-900">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        {/* Left column: System Identity & Access Matrix */}
        <div className="lg:col-span-5 bg-slate-900 text-white p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              {appLogoUrl ? (
                <div className="w-11 h-11 rounded-xl bg-white p-1 flex items-center justify-center shrink-0 overflow-hidden">
                  <img
                    src={appLogoUrl}
                    alt={appBrandName || 'Logo Perusahaan'}
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
                  <Truck className="w-5 h-5 text-white" />
                </div>
              )}
              <div className="min-w-0">
                <div className="font-display font-bold text-sm tracking-tight truncate">
                  {appBrandName || 'FLEET & HRGA 2026'}
                </div>
                <div className="text-xs text-slate-400">Terintegrasi Google Sheets DB_FLEET_HRGA_2026</div>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <h1 className="font-display text-xl font-bold leading-snug">
                Portal Operasional Armada &amp; Kontrol HRGA
              </h1>
              <p className="text-xs text-slate-300 leading-relaxed">
                Akses masuk dibatasi menggunakan akun dan level kewenangan masing-masing tim. Semua perubahan dapat disinkronkan langsung ke Google Sheets perusahaan.
              </p>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-800 text-xs">
              <div className="text-slate-400 font-medium">Hak Akses per Level</div>
              <div className="space-y-2 text-slate-200">
                <div>
                  <span className="font-semibold text-blue-400">Developer</span> — Akses penuh seluruh modul, manajemen akun/password, &amp; konfigurasi sistem.
                </div>
                <div>
                  <span className="font-semibold text-emerald-400">HRGA</span> — Pencatatan operasional, armada, pajak, servis, inspeksi, &amp; arsip/hapus armada.
                </div>
                <div>
                  <span className="font-semibold text-amber-300">Manajemen</span> — Melihat seluruh data &amp; laporan HRGA (mode baca tanpa ubah/hapus data).
                </div>
                <div>
                  <span className="font-semibold text-cyan-300">Driver</span> — Peminjaman unit kendaraan &amp; pelaporan Case / Laka terhubung ke WhatsApp HRGA.
                </div>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-400 flex items-center gap-2 pt-2 border-t border-slate-800">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Sesi diverifikasi di server dengan enkripsi password per akun.</span>
          </div>
        </div>

        {/* Right column: Auth Form */}
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
          {needsDeveloperSetup ? (
            <form onSubmit={handleSubmitSetup} className="space-y-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                  <KeyRound className="w-4 h-4" />
                  <span>Aktivasi Awal Developer (Satu Kali)</span>
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Buat Username &amp; Password Developer
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Jika Anda sudah pernah menyimpan data ke Cloud Database sebelumnya, gunakan tombol <strong>Masuk Cepat Google Developer</strong> di bawah agar tidak perlu membuat akun ulang dan seluruh data tim langsung dipulihkan.
                </p>
              </div>

              {onGoogleDeveloperLogin && (
                <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl space-y-2.5">
                  <button
                    type="button"
                    disabled={loading || googleLoading}
                    onClick={() => void onGoogleDeveloperLogin()}
                    className="w-full min-h-[44px] px-4 bg-white hover:bg-slate-50 border border-slate-300 text-slate-900 text-sm font-semibold rounded-lg flex items-center justify-center gap-2.5 disabled:opacity-50"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                    </svg>
                    <span>
                      {googleLoading ? 'Memverifikasi & Memulihkan Data...' : 'Masuk Cepat dengan Google Developer & Pulihkan Data'}
                    </span>
                  </button>
                  <p className="text-[11px] text-blue-900 leading-relaxed">
                    Khusus akun Google Developer resmi. Sekali klik langsung masuk &amp; memulihkan data kendaraan, case, serta akun/password tim dari Cloud Database.
                  </p>
                </div>
              )}

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink-0 mx-3 text-[11px] font-medium text-slate-400">
                  atau buat akun Developer manual (pertama kali)
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              {activeError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {activeError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Username Developer *</span>
                  <input
                    required
                    value={devUsername}
                    onChange={(e) => setDevUsername(e.target.value)}
                    placeholder="developer"
                    className="w-full min-h-[42px] px-3 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Nama Lengkap *</span>
                  <input
                    required
                    value={devName}
                    onChange={(e) => setDevName(e.target.value)}
                    placeholder="Nama Developer / Admin"
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Email Kerja (Opsional)</span>
                <input
                  type="email"
                  value={devEmail}
                  onChange={(e) => setDevEmail(e.target.value)}
                  placeholder="developer@perusahaan.co.id"
                  className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Password Baru (min. 6 karakter) *</span>
                  <div className="relative">
                    <input
                      required
                      type={showPass ? 'text' : 'password'}
                      value={devPassword}
                      onChange={(e) => setDevPassword(e.target.value)}
                      placeholder="Buat password aman"
                      className="w-full min-h-[42px] pl-3 pr-10 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label="Lihat password"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-700"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">Ulangi Password *</span>
                  <input
                    required
                    type={showPass ? 'text' : 'password'}
                    value={devConfirm}
                    onChange={(e) => setDevConfirm(e.target.value)}
                    placeholder="Ketik ulang password"
                    className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <UserCheck className="w-4 h-4" />
                <span>{loading ? 'Mengaktifkan...' : 'Aktifkan Akun Developer & Masuk'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmitLogin} className="space-y-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <Lock className="w-3.5 h-3.5 text-blue-700" />
                  <span>Autentikasi Portal Armada</span>
                </div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Masuk Sesuai Level Akun Anda
                </h2>
                <p className="text-xs text-slate-600">
                  Gunakan username &amp; password yang dibuat oleh Developer (Developer, HRGA, Manajemen, atau Driver).
                </p>
              </div>

              {developerPasscodeEnvSet && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
                  Developer dapat masuk menggunakan username <strong className="font-mono">developer</strong> dengan passcode environment atau password kustom yang sudah disimpan.
                </div>
              )}

              {activeError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {activeError}
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Username atau Email</span>
                <input
                  required
                  autoFocus={!username}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Contoh: developer / hrga / manajemen / driver"
                  className="w-full min-h-[44px] px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </label>

              {usernameHistory.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <History className="w-3.5 h-3.5 text-slate-400" />
                      <span>Riwayat Username Masuk (password tidak disimpan)</span>
                    </span>
                    {onClearUsernameHistory && (
                      <button
                        type="button"
                        onClick={() => {
                          onClearUsernameHistory();
                          setUsername('');
                        }}
                        className="text-slate-500 hover:text-red-700 underline"
                      >
                        Hapus riwayat
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {usernameHistory.map((saved) => {
                      const isSelected = username.trim().toLowerCase() === saved.toLowerCase();
                      return (
                        <div
                          key={saved}
                          className={`inline-flex items-center rounded-lg border text-xs font-mono transition-colors ${
                            isSelected
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setUsername(saved);
                              setPassword('');
                            }}
                            className="px-2.5 py-1.5 text-left"
                          >
                            {saved}
                          </button>
                          {onRemoveSavedUsername && (
                            <button
                              type="button"
                              aria-label={`Hapus riwayat ${saved}`}
                              onClick={() => {
                                onRemoveSavedUsername(saved);
                                if (isSelected) setUsername('');
                              }}
                              className={`pr-2 pl-0.5 py-1.5 ${
                                isSelected ? 'text-slate-300 hover:text-white' : 'text-slate-400 hover:text-red-600'
                              }`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Password</span>
                <div className="relative">
                  <input
                    required
                    autoFocus={Boolean(username)}
                    autoComplete="current-password"
                    type={showPass ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password akun Anda"
                    className="w-full min-h-[44px] pl-3 pr-10 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label="Tampilkan atau sembunyikan password"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-700"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>

              <button
                type="submit"
                disabled={loading || googleLoading}
                className="w-full min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'Memverifikasi...' : 'Masuk ke Portal'}</span>
              </button>

              {onGoogleDeveloperLogin && (
                <>
                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="shrink-0 mx-3 text-[11px] font-medium text-slate-400">atau khusus Developer</span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>
                  <button
                    type="button"
                    disabled={loading || googleLoading}
                    onClick={() => void onGoogleDeveloperLogin()}
                    className="w-full min-h-[42px] px-4 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                    </svg>
                    <span>
                      {googleLoading ? 'Memverifikasi Google Developer...' : 'Masuk Cepat dengan Google Developer'}
                    </span>
                  </button>
                </>
              )}

              <p className="text-[11px] text-slate-500 leading-relaxed pt-1">
                Belum memiliki akun atau lupa password? Hubungi <strong>Developer</strong> untuk membuat atau menyetel ulang akun Anda pada menu <em>Pengaturan &amp; Akses</em>.
              </p>
            </form>
          )}

          <div className="mt-5 pt-4 border-t border-slate-100">
            <PWAInstallButton variant="banner" brandName={appBrandName} />
          </div>
        </div>
      </div>
    </div>
  );
}
