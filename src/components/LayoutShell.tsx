import type { ReactNode } from 'react';
import {
  LayoutDashboard,
  Truck,
  ClipboardCheck,
  Wrench,
  FileCheck2,
  BarChart3,
  Users,
  Settings,
  Database,
  Menu,
  LogOut,
  X,
  ShieldAlert,
} from 'lucide-react';
import type { ActiveModule, UserRole } from '../types/fleet';
import { useState } from 'react';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthenticatedPortalUser {
  user_id: string;
  username: string;
  email: string;
  nama_lengkap: string;
  role: UserRole;
  unit_kerja: string;
}

interface LayoutShellProps {
  activeModule: ActiveModule;
  onSelectModule: (mod: ActiveModule) => void;
  authUser: AuthenticatedPortalUser;
  onPortalLogout: () => void;
  workspaceUserEmail: string | null;
  isSigningIn: boolean;
  onGoogleLogin: () => void;
  onGoogleLogout: () => void;
  appBrandName?: string;
  appLogoUrl?: string;
  children: ReactNode;
}

const ALL_NAV_ITEMS: { id: ActiveModule; label: string; shortLabel: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LayoutDashboard },
  { id: 'armada', label: 'Manajemen Armada', shortLabel: 'Armada', icon: Truck },
  { id: 'pemeriksaan', label: 'Pemeriksaan & Kunci', shortLabel: 'Periksa', icon: ClipboardCheck },
  { id: 'operasional', label: 'Operasional & Servis', shortLabel: 'Servis', icon: Wrench },
  { id: 'legalitas', label: 'Legalitas & Pajak', shortLabel: 'Legalitas', icon: FileCheck2 },
  { id: 'laporan', label: 'Laporan & Rekap', shortLabel: 'Laporan', icon: BarChart3 },
  { id: 'hrga', label: 'HR & Case Umum', shortLabel: 'Case Umum', icon: Users },
  { id: 'driver', label: 'Portal Driver & WA HRGA', shortLabel: 'Driver', icon: ShieldAlert },
  { id: 'pengaturan', label: 'Pengaturan & Akses', shortLabel: 'Pengaturan', icon: Settings },
  { id: 'studio', label: 'Sync Google Sheets & DB', shortLabel: 'Sheets DB', icon: Database },
];

const ALLOWED_MODULES_BY_ROLE: Record<UserRole, ActiveModule[]> = {
  DEVELOPER: ['dashboard', 'armada', 'pemeriksaan', 'operasional', 'legalitas', 'laporan', 'hrga', 'driver', 'pengaturan', 'studio'],
  HRGA: ['dashboard', 'armada', 'pemeriksaan', 'operasional', 'legalitas', 'laporan', 'hrga', 'pengaturan'],
  MANAJEMEN: ['dashboard', 'armada', 'pemeriksaan', 'operasional', 'legalitas', 'laporan', 'hrga'],
  DRIVER: ['driver'],
};

const ROLE_LABELS: Record<UserRole, string> = {
  DEVELOPER: 'Developer (All Access)',
  HRGA: 'HRGA (Operasional & Hapus)',
  MANAJEMEN: 'Manajemen (Lihat Saja)',
  DRIVER: 'Driver (Pinjam & Lapor)',
};

export function LayoutShell({
  activeModule,
  onSelectModule,
  authUser,
  onPortalLogout,
  workspaceUserEmail,
  isSigningIn,
  onGoogleLogin,
  onGoogleLogout,
  appBrandName = 'Fleet & HRGA 2026',
  appLogoUrl = '',
  children,
}: LayoutShellProps) {
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const allowedIds = ALLOWED_MODULES_BY_ROLE[authUser.role] || ['dashboard'];
  const navItems = ALL_NAV_ITEMS.filter((item) => allowedIds.includes(item.id));
  const currentItem = navItems.find((n) => n.id === activeModule) || navItems[0];
  const canUseGoogleSync = authUser.role === 'DEVELOPER';

  const primaryMobileTabs = navItems.slice(0, 3);
  const overflowMobileTabs = navItems.slice(3);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-4 flex items-center gap-2.5 border-b border-slate-200">
          {appLogoUrl && (
            <img
              src={appLogoUrl}
              alt={appBrandName || 'Logo Perusahaan'}
              className="w-8 h-8 object-contain rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
            />
          )}
          <span className="font-display text-base font-bold tracking-tight text-slate-900 truncate">
            {appBrandName || 'Fleet & HRGA 2026'}
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Menu Utama">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectModule(item.id)}
                className={`w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors text-left whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-700' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3 bg-slate-50/70">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-900 truncate">{authUser.nama_lengkap}</div>
            <div className="text-[11px] font-mono text-slate-500 truncate">
              @{authUser.username} · {ROLE_LABELS[authUser.role]}
            </div>
          </div>
          <button
            type="button"
            onClick={onPortalLogout}
            className="w-full min-h-[38px] px-3 text-xs font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar Akun</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: 3 Clean Zones */}
        <header className="sticky top-0 z-20 h-[52px] lg:h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Active Module / Brand Context */}
          <div className="min-w-0 flex items-center gap-2.5">
            {appLogoUrl && (
              <img
                src={appLogoUrl}
                alt={appBrandName || 'Logo Perusahaan'}
                className="lg:hidden w-7 h-7 object-contain rounded-md border border-slate-200 bg-white p-0.5 shrink-0"
              />
            )}
            <h1 className="font-display text-base lg:text-lg font-semibold text-slate-900 truncate whitespace-nowrap">
              {currentItem?.label || 'Portal Armada'}
            </h1>
            {authUser.role === 'MANAJEMEN' && (
              <span className="hidden sm:inline text-xs font-medium text-amber-700">
                (Mode Lihat Saja)
              </span>
            )}
          </div>

          {/* Zone 2: Concise Quick Links (Desktop) */}
          <div className="hidden xl:flex items-center gap-6 text-sm font-medium text-slate-600">
            {allowedIds.includes('pemeriksaan') && (
              <button
                type="button"
                onClick={() => onSelectModule('pemeriksaan')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Ceklis Kunci &amp; STNK
              </button>
            )}
            {allowedIds.includes('legalitas') && (
              <button
                type="button"
                onClick={() => onSelectModule('legalitas')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Jatuh Tempo Pajak
              </button>
            )}
            {allowedIds.includes('studio') && (
              <button
                type="button"
                onClick={() => onSelectModule('studio')}
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Sync Google Sheets
              </button>
            )}
          </div>

          {/* Zone 3: PWA Install + Google Workspace Sync Auth (Developer) or Logout on Mobile */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="compact" brandName={appBrandName} />
            {canUseGoogleSync ? (
              workspaceUserEmail ? (
                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline text-xs font-medium text-slate-600 truncate max-w-[160px]">
                    {workspaceUserEmail}
                  </span>
                  <button
                    type="button"
                    onClick={onGoogleLogout}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar Google</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={onGoogleLogin}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Menghubungkan...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
              )
            ) : (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs font-medium text-slate-600">
                  {authUser.nama_lengkap}
                </span>
                <button
                  type="button"
                  onClick={onPortalLogout}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Keluar</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Scrollable Workspace Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      {navItems.length > 1 && (
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 h-16 pb-safe"
          aria-label="Navigasi Mobile"
        >
          {primaryMobileTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeModule === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  onSelectModule(tab.id);
                }}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] font-medium leading-none">{tab.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileMoreOpen(true)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
              overflowMobileTabs.some((t) => t.id === activeModule) ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <Menu className="w-5 h-5" />
            <span className="text-[11px] font-medium leading-none">Menu Lain</span>
          </button>
        </nav>
      )}

      {/* Mobile Additional Modules Sheet */}
      {mobileMoreOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs flex items-end">
          <div className="w-full bg-white rounded-t-3xl border-t border-slate-200 p-5 pb-8 max-h-[82vh] overflow-y-auto">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-4" />
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">Menu Tambahan Portal</h2>
                <p className="text-xs text-slate-500">
                  {authUser.nama_lengkap} · {ROLE_LABELS[authUser.role]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Tutup menu tambahan"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {overflowMobileTabs.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectModule(item.id);
                      setMobileMoreOpen(false);
                    }}
                    className={`min-h-[48px] px-4 rounded-xl border flex items-center gap-3 text-sm font-medium text-left ${
                      active
                        ? 'bg-blue-50 border-blue-200 text-blue-700'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={onPortalLogout}
                className="w-full min-h-[44px] px-4 text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar dari Akun</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
