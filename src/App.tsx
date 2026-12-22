import { useCallback, useEffect, useRef, useState } from 'react';
import { AuditMigrationStudio, type PortalSyncStatusInfo } from './components/AuditMigrationStudio';
import { DashboardView } from './components/DashboardView';
import { DriverView } from './components/DriverView';
import { FleetView } from './components/FleetView';
import { HrgaView } from './components/HrgaView';
import { InspectionView } from './components/InspectionView';
import { LayoutShell } from './components/LayoutShell';
import { LegalityTaxView } from './components/LegalityTaxView';
import { LoginView } from './components/LoginView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OperationsView } from './components/OperationsView';
import { ReportsView } from './components/ReportsView';
import { SettingsView, type LoginHistoryItem } from './components/SettingsView';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { createInitialSeedDatabase, type PortalDatabaseState } from './data/seedData';
import {
  isFirebaseCloudAuthorized,
  loadPortalFromFirestore,
  syncPortalSnapshotToFirestore,
  syncSingleUserCredentialToFirestore,
} from './services/firestoreSync';
import {
  getAccessToken,
  getFirebaseIdToken,
  googleSignIn,
  initAuth,
  logoutWorkspace,
} from './services/googleAuth';
import { pullPortalFromSheet, syncPortalSnapshotToSheet } from './services/workspaceSync';
import type { ActiveModule, DashboardSummary, SpareKeyStatus, UserRole } from './types/fleet';
import { apiUrl } from './utils/api';

interface AuthenticatedUser {
  user_id: string;
  username: string;
  email: string;
  nama_lengkap: string;
  role: UserRole;
  unit_kerja: string;
}

export default function App() {
  // Portal Authentication (Bearer token stored strictly in React memory)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [authStatusLoading, setAuthStatusLoading] = useState(true);
  const [needsDeveloperSetup, setNeedsDeveloperSetup] = useState(false);
  const [serverIsFreshBoot, setServerIsFreshBoot] = useState(false);
  const [developerPasscodeEnvSet, setDeveloperPasscodeEnvSet] = useState(false);
  const [authActionLoading, setAuthActionLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  const [activeModule, setActiveModule] = useState<ActiveModule>('dashboard');
  const [workspaceEmail, setWorkspaceEmail] = useState<string | null>(null);
  const [firebaseCloudEmail, setFirebaseCloudEmail] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [fleetKeyFilter, setFleetKeyFilter] = useState<SpareKeyStatus | 'ALL'>('ALL');
  const [preselectedVehicleId, setPreselectedVehicleId] = useState<string | undefined>(undefined);
  const [newSpreadsheetId, setNewSpreadsheetId] = useState<string>(() => {
    try {
      return localStorage.getItem('fleet_hrga_new_sheet_id') || '';
    } catch {
      return '';
    }
  });
  const [newSpreadsheetUrl, setNewSpreadsheetUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('fleet_hrga_new_sheet_url') || '';
    } catch {
      return '';
    }
  });
  const [autoSyncSheets, setAutoSyncSheets] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fleet_hrga_auto_sync') !== 'false';
    } catch {
      return true;
    }
  });
  const [syncStatus, setSyncStatus] = useState<PortalSyncStatusInfo | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);
  const syncStatusRef = useRef<PortalSyncStatusInfo | null>(null);
  syncStatusRef.current = syncStatus;
  const syncInFlightRef = useRef(false);
  const cloudSyncInFlightRef = useRef(false);
  const cloudSyncQueuedRef = useRef(false);
  const sheetSyncQueuedRef = useRef(false);
  const bgSyncTimerRef = useRef<number | null>(null);
  const autoRestoredBootRef = useRef(false);
  const autoBootSignInAttemptedRef = useRef(false);
  const manualLogoutRef = useRef(false);
  const lastAutoErrorToastRef = useRef(0);

  const [usernameHistory, setUsernameHistory] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('fleet_hrga_username_history');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.map((u) => String(u || '').trim().toLowerCase()).filter(Boolean).slice(0, 6)
        : [];
    } catch {
      return [];
    }
  });
  const [loginHistory, setLoginHistory] = useState<LoginHistoryItem[]>([]);

  const [hrgaWhatsappNumber, setHrgaWhatsappNumber] = useState('');
  const [appBrandName, setAppBrandName] = useState('Fleet & HRGA 2026');
  const [appLogoUrl, setAppLogoUrl] = useState('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [loading, setLoading] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardSummary>({
    totalVehicles: 0,
    activeUnits: 0,
    workshopUnits: 0,
    problemUnits: 0,
    missingSpareKeys: 0,
    uninspectedVehicles: 0,
    expiringLegalities: 0,
    serviceReminders: 0,
    spareKeyBreakdown: {
      Tersedia: 0,
      'Tidak tersedia': 0,
      'Dalam proses pengadaan': 0,
      Hilang: 0,
      'Belum diperiksa': 0,
    },
  });
  const [portalState, setPortalState] = useState<PortalDatabaseState>(createInitialSeedDatabase);
  const portalStateRef = useRef<PortalDatabaseState>(portalState);
  portalStateRef.current = portalState;

  const rememberUsername = useCallback((rawUsername: string) => {
    const clean = String(rawUsername || '').trim().toLowerCase();
    if (!clean) return;
    setUsernameHistory((prev) => {
      const next = [clean, ...prev.filter((u) => u !== clean)].slice(0, 6);
      try {
        localStorage.setItem('fleet_hrga_username_history', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const removeSavedUsername = useCallback((target: string) => {
    const clean = target.trim().toLowerCase();
    setUsernameHistory((prev) => {
      const next = prev.filter((u) => u !== clean);
      try {
        localStorage.setItem('fleet_hrga_username_history', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const clearUsernameHistory = useCallback(() => {
    setUsernameHistory([]);
    try {
      localStorage.removeItem('fleet_hrga_username_history');
    } catch {
      // ignore storage errors
    }
  }, []);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, type === 'error' ? 9000 : 4500);
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    setAuthStatusLoading(true);
    try {
      const res = await fetch(apiUrl('/api/auth/status'));
      const json = await res.json();
      setNeedsDeveloperSetup(Boolean(json.needsDeveloperSetup));
      setServerIsFreshBoot(Boolean(json.isFreshServerBoot));
      setDeveloperPasscodeEnvSet(Boolean(json.developerPasscodeEnvSet));
      if (typeof json.appBrandName === 'string' && json.appBrandName.trim()) {
        setAppBrandName(json.appBrandName.trim());
      }
      if (typeof json.appLogoUrl === 'string') {
        setAppLogoUrl(json.appLogoUrl);
      }
    } catch {
      // Keep defaults on transient load error
    } finally {
      setAuthStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = appBrandName ? `${appBrandName} — Portal Manajemen Armada` : 'Fleet & HRGA 2026';
  }, [appBrandName]);

  useEffect(() => {
    if (authStatusLoading && !appLogoUrl) return;

    let versionTag = 'default';
    let mimeType = 'image/svg+xml';
    if (appLogoUrl) {
      let hash = 2166136261;
      for (let i = 0; i < appLogoUrl.length; i++) {
        hash ^= appLogoUrl.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      versionTag = `c_${(hash >>> 0).toString(36)}`;
      if (appLogoUrl.startsWith('data:image/png')) mimeType = 'image/png';
      else if (appLogoUrl.startsWith('data:image/webp')) mimeType = 'image/webp';
      else if (appLogoUrl.startsWith('data:image/jpeg')) mimeType = 'image/jpeg';
      else if (appLogoUrl.startsWith('data:image/svg+xml')) mimeType = 'image/svg+xml';
      else mimeType = '';
    }

    const iconHref = appLogoUrl
      ? apiUrl(`/api/branding/favicon?v=${versionTag}`)
      : '/pwa-192x192.png';
    const existingLinks = document.head.querySelectorAll(
      'link[rel="icon"], link[rel="shortcut icon"]'
    );
    existingLinks.forEach((node) => node.parentNode?.removeChild(node));

    const defs: Array<{ id: string; rel: string }> = [
      { id: 'app-favicon', rel: 'icon' },
      { id: 'app-shortcut-icon', rel: 'shortcut icon' },
    ];
    for (const def of defs) {
      const link = document.createElement('link');
      link.id = def.id;
      link.rel = def.rel;
      if (appLogoUrl && mimeType) {
        link.type = mimeType;
      } else if (!appLogoUrl) {
        link.type = 'image/png';
      }
      link.href = iconHref;
      document.head.appendChild(link);
    }
  }, [appLogoUrl, authStatusLoading]);

  useEffect(() => {
    refreshAuthStatus();
    const unsub = initAuth(
      (user) => setWorkspaceEmail(user.email),
      () => setWorkspaceEmail(null),
      (user) => {
        if (user && user.emailVerified && isFirebaseCloudAuthorized()) {
          setFirebaseCloudEmail(user.email);
        } else {
          setFirebaseCloudEmail(null);
        }
      }
    );
    return () => unsub();
  }, [refreshAuthStatus]);

  const apiFetch = useCallback(
    async (url: string, opts: RequestInit = {}) => {
      const res = await fetch(apiUrl(url), {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          ...(opts.headers || {}),
        },
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setAuthToken(null);
        setAuthUser(null);
        throw new Error(json.error || 'Sesi login telah berakhir. Silakan masuk kembali.');
      }
      if (!res.ok) {
        throw new Error(json.error || `Permintaan gagal (${res.status})`);
      }
      return json;
    },
    [authToken]
  );

  const markSheetSyncedOnServer = useCallback(
    async (
      spreadsheetId: string,
      spreadsheetUrl?: string,
      syncedVersion?: number,
      overrideToken?: string
    ) => {
      const token = overrideToken || authToken;
      if (!token) return;
      const res = await fetch(apiUrl('/api/portal/mark-sheet-synced'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          spreadsheetId: spreadsheetId.trim(),
          spreadsheetUrl: spreadsheetUrl || '',
          syncedVersion,
        }),
      });
      if (res.ok) {
        const updatedStatus: PortalSyncStatusInfo = await res.json();
        setSyncStatus(updatedStatus);
      }
    },
    [authToken]
  );

  const markCloudSyncedOnServer = useCallback(
    async (syncedVersion?: number, overrideToken?: string) => {
      const token = overrideToken || authToken;
      if (!token) return;
      const res = await fetch(apiUrl('/api/portal/mark-cloud-synced'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ syncedVersion }),
      });
      if (res.ok) {
        const updatedStatus: PortalSyncStatusInfo = await res.json();
        setSyncStatus(updatedStatus);
      }
    },
    [authToken]
  );

  const fetchFullPortalSnapshot = useCallback(async (token: string) => {
    const authedFetch = async (url: string) => {
      const res = await fetch(apiUrl(url), {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Gagal memuat ${url}`);
      return json;
    };

    const [statusRes, boot, veh, insp, ops, leg, setRes, hrCaseRes] = await Promise.all([
      authedFetch('/api/portal/sync-status'),
      authedFetch('/api/portal/bootstrap'),
      authedFetch('/api/vehicles?pageSize=500'),
      authedFetch('/api/inspections'),
      authedFetch('/api/operations'),
      authedFetch('/api/legalities'),
      authedFetch('/api/settings'),
      authedFetch('/api/hr-cases').catch(() => ({ hrCases: [], hrCaseDiscussions: [] })),
    ]);

    const cfgs: any[] = setRes.configs || [];
    const brandCfg = cfgs.find((c) => c.config_key === 'APP_BRAND_NAME')?.config_value;
    if (typeof brandCfg === 'string' && brandCfg.trim()) setAppBrandName(brandCfg.trim());
    const logoCfg = cfgs.find((c) => c.config_key === 'APP_LOGO_DATA_URL')?.config_value;
    if (typeof logoCfg === 'string') setAppLogoUrl(logoCfg);

    const prev = portalStateRef.current;
    const freshSnapshot: PortalDatabaseState = {
      ...prev,
      vehicles: veh.items,
      inspections: insp.items,
      keyHistory: insp.keyHistory,
      kmLogs: insp.kmLogs,
      services: ops.services,
      serviceDetails: ops.serviceDetails,
      cases: ops.cases,
      loans: ops.loans,
      legalities: leg.legalities,
      taxes: leg.taxes,
      users: setRes.users || [],
      references: setRes.references || [],
      configs: cfgs,
      auditLogs: setRes.auditLogs || [],
      documents: setRes.documents || [],
      hrCases: hrCaseRes.hrCases || [],
      hrCaseDiscussions: hrCaseRes.hrCaseDiscussions || [],
    };
    setDashboard(boot.dashboard);
    portalStateRef.current = freshSnapshot;
    setPortalState(freshSnapshot);
    return { statusRes: statusRes as PortalSyncStatusInfo, freshSnapshot };
  }, []);

  const runCloudDatabaseSync = useCallback(
    async (reason: 'manual' | 'auto', opts?: { overrideToken?: string }) => {
      const token = opts?.overrideToken || authToken;
      if (!token || !isFirebaseCloudAuthorized()) return;
      if (cloudSyncInFlightRef.current) {
        cloudSyncQueuedRef.current = true;
        return;
      }
      if (reason === 'auto' && syncStatusRef.current?.isFreshServerBoot) return;

      cloudSyncInFlightRef.current = true;
      setCloudSyncBusy(true);
      try {
        const [{ statusRes, freshSnapshot }, credRes] = await Promise.all([
          fetchFullPortalSnapshot(token),
          fetch(apiUrl('/api/portal/cloud-credentials'), {
            headers: { Authorization: `Bearer ${token}` },
          })
            .then((r) => (r.ok ? r.json() : { credentials: {} }))
            .catch(() => ({ credentials: {} })),
        ]);
        const result = await syncPortalSnapshotToFirestore(
          freshSnapshot,
          authUser?.username || firebaseCloudEmail || 'developer',
          credRes?.credentials || {}
        );
        await markCloudSyncedOnServer(statusRes.dataVersion, token);
        if (reason === 'manual' || result.writtenOps > 0 || result.deletedOps > 0) {
          notify(
            'success',
            reason === 'auto'
              ? `Cloud Database diperbarui otomatis (${result.vehiclesCount} unit aman permanen).`
              : `Cloud Database berhasil disimpan (${result.writtenOps} tulis, ${result.deletedOps} hapus).`
          );
        }
      } catch (err: any) {
        const now = Date.now();
        if (reason === 'manual' || now - lastAutoErrorToastRef.current > 60000) {
          lastAutoErrorToastRef.current = now;
          notify('error', err?.message || 'Gagal menyimpan data ke Cloud Database (Firestore).');
        }
      } finally {
        cloudSyncInFlightRef.current = false;
        setCloudSyncBusy(false);
        if (cloudSyncQueuedRef.current) {
          cloudSyncQueuedRef.current = false;
          window.setTimeout(() => {
            void runCloudDatabaseSync('auto', { overrideToken: token });
          }, 400);
        }
      }
    },
    [authToken, authUser?.username, fetchFullPortalSnapshot, firebaseCloudEmail, markCloudSyncedOnServer, notify]
  );

  const runDeveloperSheetSync = useCallback(
    async (
      reason: 'manual' | 'auto',
      opts?: { overrideToken?: string; sheetIdOverride?: string; sheetUrlOverride?: string }
    ) => {
      const token = opts?.overrideToken || authToken;
      const sheetId = (opts?.sheetIdOverride ?? newSpreadsheetId).trim();
      const sheetUrl = opts?.sheetUrlOverride ?? newSpreadsheetUrl;
      if (!token || !sheetId || !getAccessToken()) return;
      if (syncInFlightRef.current) {
        sheetSyncQueuedRef.current = true;
        return;
      }
      if (reason === 'auto' && syncStatusRef.current?.isFreshServerBoot) return;

      syncInFlightRef.current = true;
      setSyncBusy(true);
      try {
        const { statusRes, freshSnapshot } = await fetchFullPortalSnapshot(token);
        const result = await syncPortalSnapshotToSheet(sheetId, freshSnapshot);
        await markSheetSyncedOnServer(sheetId, sheetUrl, statusRes.dataVersion, token);
        notify(
          'success',
          reason === 'auto'
            ? `Auto-sinkron selesai (${result.updatedCells} sel) — data tim masuk ke DB_FLEET_HRGA_2026.`
            : `Sinkronisasi selesai (${result.updatedCells} sel) ke DB_FLEET_HRGA_2026.`
        );
      } catch (err: any) {
        const now = Date.now();
        if (reason === 'manual' || now - lastAutoErrorToastRef.current > 60000) {
          lastAutoErrorToastRef.current = now;
          notify('error', err?.message || 'Sinkronisasi ke Google Sheets gagal. Cek login Google Workspace Anda.');
        }
      } finally {
        syncInFlightRef.current = false;
        setSyncBusy(false);
        if (sheetSyncQueuedRef.current) {
          sheetSyncQueuedRef.current = false;
          window.setTimeout(() => {
            void runDeveloperSheetSync('auto', {
              overrideToken: token,
              sheetIdOverride: sheetId,
              sheetUrlOverride: sheetUrl,
            });
          }, 400);
        }
      }
    },
    [authToken, fetchFullPortalSnapshot, markSheetSyncedOnServer, newSpreadsheetId, newSpreadsheetUrl, notify]
  );

  const scheduleBackgroundSync = useCallback(
    (opts?: {
      immediate?: boolean;
      overrideToken?: string;
      sheetIdOverride?: string;
      sheetUrlOverride?: string;
    }) => {
      if (bgSyncTimerRef.current !== null) {
        window.clearTimeout(bgSyncTimerRef.current);
        bgSyncTimerRef.current = null;
      }
      const flush = () => {
        bgSyncTimerRef.current = null;
        if (isFirebaseCloudAuthorized()) {
          void runCloudDatabaseSync('auto', { overrideToken: opts?.overrideToken });
        }
        const sheetId = (opts?.sheetIdOverride ?? newSpreadsheetId).trim();
        if (autoSyncSheets && sheetId && getAccessToken()) {
          void runDeveloperSheetSync('auto', {
            overrideToken: opts?.overrideToken,
            sheetIdOverride: sheetId,
            sheetUrlOverride: opts?.sheetUrlOverride ?? newSpreadsheetUrl,
          });
        }
      };
      if (opts?.immediate) {
        flush();
      } else {
        bgSyncTimerRef.current = window.setTimeout(flush, 1200);
      }
    },
    [autoSyncSheets, newSpreadsheetId, newSpreadsheetUrl, runCloudDatabaseSync, runDeveloperSheetSync]
  );

  useEffect(() => {
    return () => {
      if (bgSyncTimerRef.current !== null) {
        window.clearTimeout(bgSyncTimerRef.current);
      }
    };
  }, []);

  const loadAllPortalData = useCallback(
    async (overrideUser?: AuthenticatedUser, overrideToken?: string, syncAfterLoad = false) => {
      const user = overrideUser || authUser;
      const token = overrideToken || authToken;
      if (!user || !token) return;

      const authedFetch = async (url: string) => {
        const res = await fetch(apiUrl(url), {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `Gagal memuat ${url}`);
        return json;
      };

      setLoading(true);
      try {
        const prev = portalStateRef.current;
        let nextStateSnapshot: PortalDatabaseState = prev;
        let activeTargetId = newSpreadsheetId.trim();
        let activeTargetUrl = newSpreadsheetUrl;

        if (user.role === 'DRIVER') {
          const [drv, setRes] = await Promise.all([
            authedFetch('/api/driver/summary'),
            authedFetch('/api/settings'),
          ]);
          const drvCfgs: any[] = setRes.configs || [];
          const drvBrandCfg = drvCfgs.find((c) => c.config_key === 'APP_BRAND_NAME')?.config_value;
          if (typeof drvBrandCfg === 'string' && drvBrandCfg.trim()) setAppBrandName(drvBrandCfg.trim());
          const drvLogoCfg = drvCfgs.find((c) => c.config_key === 'APP_LOGO_DATA_URL')?.config_value;
          if (typeof drvLogoCfg === 'string') setAppLogoUrl(drvLogoCfg);
          const drvWaCfg = drvCfgs.find((c) => c.config_key === 'HRGA_WHATSAPP_NUMBER')?.config_value || '';
          setHrgaWhatsappNumber(drv.hrgaWhatsappNumber || drvWaCfg || '');
          nextStateSnapshot = {
            ...prev,
            vehicles: drv.vehicles,
            cases: drv.cases,
            loans: drv.loans,
            references: setRes.references || prev.references,
            configs: drvCfgs.length > 0 ? drvCfgs : prev.configs,
          };
          portalStateRef.current = nextStateSnapshot;
          setPortalState(nextStateSnapshot);
        } else {
          const [boot, veh, insp, ops, leg, setRes, syncRes, hrCaseRes] = await Promise.all([
            authedFetch('/api/portal/bootstrap'),
            authedFetch('/api/vehicles?pageSize=500'),
            authedFetch('/api/inspections'),
            authedFetch('/api/operations'),
            authedFetch('/api/legalities'),
            authedFetch('/api/settings'),
            user.role === 'DEVELOPER' || user.role === 'HRGA'
              ? authedFetch('/api/portal/sync-status').catch(() => null)
              : Promise.resolve(null),
            authedFetch('/api/hr-cases').catch(() => ({ hrCases: [], hrCaseDiscussions: [] })),
          ]);
          setDashboard(boot.dashboard);
          const cfgs: any[] = setRes.configs || [];
          const waCfg = cfgs.find((c) => c.config_key === 'HRGA_WHATSAPP_NUMBER')?.config_value || '';
          setHrgaWhatsappNumber(waCfg);
          const brandCfg = cfgs.find((c) => c.config_key === 'APP_BRAND_NAME')?.config_value;
          if (typeof brandCfg === 'string' && brandCfg.trim()) setAppBrandName(brandCfg.trim());
          const logoCfg = cfgs.find((c) => c.config_key === 'APP_LOGO_DATA_URL')?.config_value;
          if (typeof logoCfg === 'string') setAppLogoUrl(logoCfg);

          const serverSheetId = cfgs.find((c) => c.config_key === 'TARGET_SPREADSHEET_ID')?.config_value || '';
          const serverSheetUrl = cfgs.find((c) => c.config_key === 'TARGET_SPREADSHEET_URL')?.config_value || '';
          if (!activeTargetId && serverSheetId) {
            activeTargetId = serverSheetId;
            activeTargetUrl = serverSheetUrl;
            setNewSpreadsheetId(serverSheetId);
            setNewSpreadsheetUrl(serverSheetUrl);
            try {
              localStorage.setItem('fleet_hrga_new_sheet_id', serverSheetId);
              if (serverSheetUrl) localStorage.setItem('fleet_hrga_new_sheet_url', serverSheetUrl);
            } catch {
              // ignore storage errors
            }
          }
          if (syncRes) {
            syncStatusRef.current = syncRes;
            setSyncStatus(syncRes);
          }
          if (Array.isArray(setRes.loginHistory)) {
            setLoginHistory(setRes.loginHistory);
          }

          nextStateSnapshot = {
            ...prev,
            vehicles: veh.items,
            inspections: insp.items,
            keyHistory: insp.keyHistory,
            kmLogs: insp.kmLogs,
            services: ops.services,
            serviceDetails: ops.serviceDetails,
            cases: ops.cases,
            loans: ops.loans,
            legalities: leg.legalities,
            taxes: leg.taxes,
            users: setRes.users || [],
            references: setRes.references || [],
            configs: cfgs,
            auditLogs: setRes.auditLogs || [],
            documents: setRes.documents || [],
            hrCases: hrCaseRes.hrCases || [],
            hrCaseDiscussions: hrCaseRes.hrCaseDiscussions || [],
          };
          portalStateRef.current = nextStateSnapshot;
          setPortalState(nextStateSnapshot);
        }

        if (user.role === 'DEVELOPER' && syncAfterLoad) {
          scheduleBackgroundSync({
            overrideToken: token,
            sheetIdOverride: activeTargetId,
            sheetUrlOverride: activeTargetUrl,
          });
        }
      } catch (err: any) {
        notify('error', err.message || 'Gagal memuat data portal.');
      } finally {
        setLoading(false);
      }
    },
    [authToken, authUser, newSpreadsheetId, newSpreadsheetUrl, notify, scheduleBackgroundSync]
  );

  const runCloudDatabaseRestore = useCallback(
    async (opts?: { overrideToken?: string; silent?: boolean }) => {
      const token = opts?.overrideToken || authToken;
      if (!token || !isFirebaseCloudAuthorized() || cloudSyncInFlightRef.current) return false;

      cloudSyncInFlightRef.current = true;
      setCloudSyncBusy(true);
      try {
        const cloudResult = await loadPortalFromFirestore();
        if (!cloudResult.hasData || !cloudResult.data) {
          if (!opts?.silent) {
            notify('error', 'Cloud Database masih kosong. Simpan data terlebih dahulu atau tarik dari Sheets.');
          }
          return false;
        }
        const hydrateRes = await fetch(apiUrl('/api/portal/hydrate'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ source: 'FIRESTORE', data: cloudResult.data }),
        });
        const hydrateJson = await hydrateRes.json().catch(() => ({}));
        if (!hydrateRes.ok) {
          throw new Error(hydrateJson.error || 'Gagal memuat data dari Cloud Database ke portal.');
        }
        if (hydrateJson.syncStatus) {
          setSyncStatus(hydrateJson.syncStatus);
        }
        autoRestoredBootRef.current = true;
        await loadAllPortalData(authUser || undefined, token, false);
        notify(
          'success',
          `Data berhasil dipulihkan dari Cloud Database (${hydrateJson.vehiclesCount ?? 0} unit).`
        );
        return true;
      } catch (err: any) {
        if (!opts?.silent) {
          notify('error', err?.message || 'Gagal memulihkan data dari Cloud Database.');
        }
        return false;
      } finally {
        cloudSyncInFlightRef.current = false;
        setCloudSyncBusy(false);
      }
    },
    [authToken, authUser, loadAllPortalData, notify]
  );

  const runDeveloperSheetRestore = useCallback(
    async (opts?: { overrideToken?: string; sheetIdOverride?: string; silent?: boolean }) => {
      const token = opts?.overrideToken || authToken;
      const sheetId = (opts?.sheetIdOverride ?? newSpreadsheetId).trim();
      if (!token || !sheetId || !getAccessToken() || syncInFlightRef.current) return false;

      syncInFlightRef.current = true;
      setSyncBusy(true);
      try {
        const pulled = await pullPortalFromSheet(sheetId);
        const hydrateRes = await fetch(apiUrl('/api/portal/hydrate'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ source: 'GOOGLE_SHEETS', data: pulled }),
        });
        const hydrateJson = await hydrateRes.json().catch(() => ({}));
        if (!hydrateRes.ok) {
          throw new Error(hydrateJson.error || 'Gagal memuat data dari Google Sheets ke server.');
        }
        if (hydrateJson.syncStatus) {
          setSyncStatus(hydrateJson.syncStatus);
        }
        autoRestoredBootRef.current = true;
        await loadAllPortalData(authUser || undefined, token, false);
        notify(
          'success',
          `Data berhasil dipulihkan dari DB_FLEET_HRGA_2026 (${hydrateJson.vehiclesCount ?? 0} unit).`
        );
        return true;
      } catch (err: any) {
        if (!opts?.silent) {
          notify('error', err?.message || 'Gagal memulihkan data dari DB_FLEET_HRGA_2026.');
        }
        return false;
      } finally {
        syncInFlightRef.current = false;
        setSyncBusy(false);
      }
    },
    [authToken, authUser, loadAllPortalData, newSpreadsheetId, notify]
  );

  // Poll sync-status every 10s when Developer is logged in so HRGA/Driver writes sync automatically to Cloud DB & Google Sheets
  useEffect(() => {
    if (!authToken || authUser?.role !== 'DEVELOPER') return;

    let cancelled = false;
    const checkSyncBridge = async () => {
      try {
        const res = await fetch(apiUrl('/api/portal/sync-status'), {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!res.ok || cancelled) return;
        const latest: PortalSyncStatusInfo = await res.json();
        const prev = syncStatusRef.current;
        setSyncStatus(latest);

        const sheetId = newSpreadsheetId.trim() || latest.targetSpreadsheetId;
        const sheetUrl = newSpreadsheetUrl || latest.targetSpreadsheetUrl;
        if (!newSpreadsheetId.trim() && latest.targetSpreadsheetId) {
          setNewSpreadsheetId(latest.targetSpreadsheetId);
          setNewSpreadsheetUrl(latest.targetSpreadsheetUrl || '');
          try {
            localStorage.setItem('fleet_hrga_new_sheet_id', latest.targetSpreadsheetId);
            if (latest.targetSpreadsheetUrl) {
              localStorage.setItem('fleet_hrga_new_sheet_url', latest.targetSpreadsheetUrl);
            }
          } catch {
            // ignore storage errors
          }
        }

        if (latest.isFreshServerBoot && !autoRestoredBootRef.current) {
          if (isFirebaseCloudAuthorized() && !cloudSyncInFlightRef.current) {
            autoRestoredBootRef.current = true;
            const restored = await runCloudDatabaseRestore({ overrideToken: authToken, silent: true });
            if (restored) return;
          }
          if (sheetId && getAccessToken() && !syncInFlightRef.current) {
            autoRestoredBootRef.current = true;
            await runDeveloperSheetRestore({ overrideToken: authToken, sheetIdOverride: sheetId });
            return;
          }
        }

        if (
          !latest.isFreshServerBoot &&
          (latest.pendingCloudChangesCount ?? 0) > 0 &&
          isFirebaseCloudAuthorized() &&
          !cloudSyncInFlightRef.current
        ) {
          await runCloudDatabaseSync('auto', { overrideToken: authToken });
        }

        if (!latest.isFreshServerBoot && latest.pendingChangesCount > 0 && autoSyncSheets && sheetId && getAccessToken() && !syncInFlightRef.current) {
          await runDeveloperSheetSync('auto', {
            overrideToken: authToken,
            sheetIdOverride: sheetId,
            sheetUrlOverride: sheetUrl,
          });
        } else if (prev && latest.dataVersion > prev.dataVersion && !syncInFlightRef.current && !cloudSyncInFlightRef.current) {
          // Refresh Developer UI cleanly when HRGA or Driver adds data on another device
          await loadAllPortalData(authUser, authToken, false);
        }
      } catch {
        // Ignore transient network poll error
      }
    };

    checkSyncBridge();
    const timer = window.setInterval(checkSyncBridge, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    authToken,
    authUser,
    autoSyncSheets,
    firebaseCloudEmail,
    loadAllPortalData,
    newSpreadsheetId,
    newSpreadsheetUrl,
    runCloudDatabaseRestore,
    runCloudDatabaseSync,
    runDeveloperSheetRestore,
    runDeveloperSheetSync,
  ]);

  // Auto-restore Cloud Database seamlessly after server redeploy/restart when Firebase Developer session is already authorized
  useEffect(() => {
    if (
      authStatusLoading ||
      authToken ||
      manualLogoutRef.current ||
      autoBootSignInAttemptedRef.current ||
      !firebaseCloudEmail ||
      (!serverIsFreshBoot && !needsDeveloperSetup)
    ) {
      return;
    }

    autoBootSignInAttemptedRef.current = true;
    let cancelled = false;

    const autoRecoverAfterBoot = async () => {
      try {
        const idToken = await getFirebaseIdToken();
        if (!idToken || cancelled) return;

        const authRes = await fetch(apiUrl('/api/auth/google-developer-login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        });
        const json = await authRes.json().catch(() => ({}));
        if (!authRes.ok || !json?.token || !json?.user || cancelled) return;

        setNeedsDeveloperSetup(false);
        setServerIsFreshBoot(false);
        rememberUsername(json.user.username);
        setAuthToken(json.token);
        setAuthUser(json.user);
        setActiveModule('dashboard');

        let restored = false;
        if (isFirebaseCloudAuthorized()) {
          restored = await runCloudDatabaseRestore({ overrideToken: json.token, silent: true });
        }
        if (!restored && !cancelled) {
          await loadAllPortalData(json.user, json.token);
        } else if (restored && !cancelled) {
          notify('success', 'Server baru menyala ulang — data Cloud Database dipulihkan otomatis.');
        }
      } catch {
        // Silent fallback: user can still log in manually via LoginView
      }
    };

    void autoRecoverAfterBoot();
    return () => {
      cancelled = true;
    };
  }, [
    authStatusLoading,
    authToken,
    firebaseCloudEmail,
    loadAllPortalData,
    needsDeveloperSetup,
    notify,
    rememberUsername,
    runCloudDatabaseRestore,
    serverIsFreshBoot,
  ]);

  const handleSetupDeveloper = async (payload: {
    username: string;
    nama_lengkap: string;
    email: string;
    password: string;
  }) => {
    manualLogoutRef.current = false;
    setAuthActionLoading(true);
    setAuthError('');
    try {
      const res = await fetch(apiUrl('/api/auth/setup-developer'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const rawText = await res.text();
      let json: any = {};
      try {
        json = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(
          res.ok
            ? 'Server sedang memulai ulang. Muat ulang halaman lalu coba lagi.'
            : `Server gagal merespons (${res.status}). Silakan coba lagi.`
        );
      }
      if (!res.ok) throw new Error(json.error || 'Aktivasi Developer gagal.');
      if (!json?.token || !json?.user?.username) {
        throw new Error('Respons aktivasi dari server tidak lengkap. Muat ulang halaman dan coba lagi.');
      }

      setNeedsDeveloperSetup(false);
      rememberUsername(json.user.username);
      setAuthToken(json.token);
      setAuthUser(json.user);
      setActiveModule('dashboard');
      await loadAllPortalData(json.user, json.token);
      if (isFirebaseCloudAuthorized()) {
        try {
          const credRes = await fetch(apiUrl('/api/portal/cloud-credentials'), {
            headers: { Authorization: `Bearer ${json.token}` },
          }).then((r) => (r.ok ? r.json() : { credentials: {} }));
          await syncSingleUserCredentialToFirestore(
            { ...json.user, is_active: true, updated_at: new Date().toISOString(), has_password: true },
            credRes?.credentials?.[json.user.user_id],
            portalStateRef.current.vehicles.length,
            json.user.username
          );
        } catch {
          // Will also retry via background sync
        }
      }
      notify('success', `Akun Developer @${json.user.username} berhasil diaktivasi.`);
    } catch (err: any) {
      setAuthError(err.message || 'Aktivasi gagal.');
    } finally {
      setAuthActionLoading(false);
    }
  };

  const handlePortalLogin = async (username: string, password: string) => {
    manualLogoutRef.current = false;
    setAuthActionLoading(true);
    setAuthError('');
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const rawText = await res.text();
      let json: any = {};
      try {
        json = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(
          res.ok
            ? 'Server sedang memulai ulang atau merespons format tidak valid. Muat ulang halaman lalu coba masuk lagi.'
            : `Server gagal merespons (${res.status}). Silakan coba masuk lagi.`
        );
      }
      if (!res.ok) throw new Error(json.error || 'Login gagal.');
      if (!json?.token || !json?.user?.username) {
        throw new Error('Respons login dari server tidak lengkap. Muat ulang halaman lalu coba lagi.');
      }

      rememberUsername(json.user.username);
      setAuthToken(json.token);
      setAuthUser(json.user);
      setActiveModule(json.user.role === 'DRIVER' ? 'driver' : 'dashboard');
      await loadAllPortalData(json.user, json.token);
      notify('success', `Selamat datang, ${json.user.nama_lengkap} (${json.user.role}).`);
    } catch (err: any) {
      setAuthError(err.message || 'Username atau password salah.');
    } finally {
      setAuthActionLoading(false);
    }
  };

  const handleGoogleDeveloperLogin = async () => {
    manualLogoutRef.current = false;
    setIsSigningIn(true);
    setAuthError('');
    try {
      const res = await googleSignIn();
      if (!res?.idToken || !res.user.email) {
        throw new Error('Gagal mendapatkan verifikasi Google.');
      }

      const authRes = await fetch(apiUrl('/api/auth/google-developer-login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: res.idToken }),
      });
      const json = await authRes.json().catch(() => ({}));
      if (!authRes.ok || !json?.token || !json?.user) {
        throw new Error(json.error || 'Masuk Google Developer ditolak oleh server.');
      }

      setWorkspaceEmail(res.user.email);
      if (res.user.emailVerified && isFirebaseCloudAuthorized()) {
        setFirebaseCloudEmail(res.user.email);
      }

      setNeedsDeveloperSetup(false);
      setServerIsFreshBoot(false);
      rememberUsername(json.user.username);
      setAuthToken(json.token);
      setAuthUser(json.user);
      setActiveModule('dashboard');

      // Check whether server freshly booted and restore Cloud Database automatically
      let restoredFromCloud = false;
      try {
        const statusResp = await fetch(apiUrl('/api/portal/sync-status'), {
          headers: { Authorization: `Bearer ${json.token}` },
        });
        if (statusResp.ok) {
          const latestStatus: PortalSyncStatusInfo = await statusResp.json();
          setSyncStatus(latestStatus);
          if (latestStatus.isFreshServerBoot && isFirebaseCloudAuthorized()) {
            autoRestoredBootRef.current = true;
            restoredFromCloud = await runCloudDatabaseRestore({
              overrideToken: json.token,
              silent: true,
            });
          }
        }
      } catch {
        // Fallback to standard portal data load below
      }

      if (!restoredFromCloud) {
        await loadAllPortalData(json.user, json.token);
      }
      notify(
        'success',
        restoredFromCloud
          ? `Masuk Google Developer (${res.user.email}) & data Cloud berhasil dipulihkan otomatis.`
          : `Selamat datang kembali, ${json.user.nama_lengkap} via Google Developer.`
      );
    } catch (err: any) {
      setAuthError(err.message || 'Masuk dengan Google Developer dibatalkan atau gagal.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handlePortalLogout = async () => {
    manualLogoutRef.current = true;
    try {
      if (authToken) {
        await fetch(apiUrl('/api/auth/logout'), {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
        });
      }
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setAuthUser(null);
    setAuthError('');
    setSyncStatus(null);
    setLoginHistory([]);
    setActiveModule('dashboard');
    await refreshAuthStatus();
  };

  const handleGoogleLogin = async () => {
    setIsSigningIn(true);
    try {
      const res = await googleSignIn();
      if (res?.user.email) {
        setWorkspaceEmail(res.user.email);
        if (res.user.emailVerified && isFirebaseCloudAuthorized()) {
          setFirebaseCloudEmail(res.user.email);
        }
        notify('success', `Terhubung ke Google & Cloud Database sebagai ${res.user.email}`);
        const sheetId = newSpreadsheetId.trim() || syncStatusRef.current?.targetSpreadsheetId || '';
        if (authUser?.role === 'DEVELOPER' && authToken) {
          if (syncStatusRef.current?.isFreshServerBoot) {
            autoRestoredBootRef.current = true;
            let restoredFromCloud = false;
            if (isFirebaseCloudAuthorized()) {
              restoredFromCloud = await runCloudDatabaseRestore({ overrideToken: authToken, silent: true });
            }
            if (!restoredFromCloud && sheetId) {
              await runDeveloperSheetRestore({ overrideToken: authToken, sheetIdOverride: sheetId });
            }
          } else {
            if (isFirebaseCloudAuthorized() && (syncStatusRef.current?.pendingCloudChangesCount ?? 0) > 0) {
              void runCloudDatabaseSync('auto');
            }
            if (sheetId && autoSyncSheets && (syncStatusRef.current?.pendingChangesCount ?? 0) > 0) {
              void runDeveloperSheetSync('auto');
            }
          }
        }
      }
    } catch (err: any) {
      notify('error', err.message || 'Login Google Workspace dibatalkan atau gagal.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logoutWorkspace();
    setWorkspaceEmail(null);
    setFirebaseCloudEmail(null);
    notify('success', 'Sesi Google Workspace telah keluar.');
  };

  const handleNavigate = (
    mod: ActiveModule,
    opts?: { keyFilter?: SpareKeyStatus | 'ALL'; vehicleId?: string }
  ) => {
    if (opts?.keyFilter) setFleetKeyFilter(opts.keyFilter);
    if (opts?.vehicleId) setPreselectedVehicleId(opts.vehicleId);
    setActiveModule(mod);
  };

  if (authStatusLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-sm text-slate-600 font-medium">Memuat autentikasi portal...</div>
      </div>
    );
  }

  if (!authUser || !authToken) {
    return (
      <>
        <OfflineIndicator />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
        <LoginView
          needsDeveloperSetup={needsDeveloperSetup}
          developerPasscodeEnvSet={developerPasscodeEnvSet}
          appBrandName={appBrandName}
          appLogoUrl={appLogoUrl}
          loading={authActionLoading}
          googleLoading={isSigningIn}
          errorMessage={authError}
          usernameHistory={usernameHistory}
          onRemoveSavedUsername={removeSavedUsername}
          onClearUsernameHistory={clearUsernameHistory}
          onLogin={handlePortalLogin}
          onGoogleDeveloperLogin={handleGoogleDeveloperLogin}
          onSetupDeveloper={handleSetupDeveloper}
        />
      </>
    );
  }

  const activeRole = authUser.role;

  return (
    <LayoutShell
      activeModule={activeModule}
      onSelectModule={setActiveModule}
      authUser={authUser}
      onPortalLogout={handlePortalLogout}
      workspaceUserEmail={workspaceEmail}
      isSigningIn={isSigningIn}
      onGoogleLogin={handleGoogleLogin}
      onGoogleLogout={handleGoogleLogout}
      appBrandName={appBrandName}
      appLogoUrl={appLogoUrl}
    >
      <OfflineIndicator />
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      {loading ? (
        <div className="space-y-4">
          <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
            ))}
          </div>
        </div>
      ) : (
        <>
          {activeRole === 'DEVELOPER' && syncStatus?.isFreshServerBoot && (
            <div className="mb-5 p-4 bg-blue-50 border border-blue-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs text-blue-950">
                <div className="font-semibold text-sm text-blue-950">
                  Server Portal Baru Dimulai Ulang — Siap Pulihkan Data Permanen
                </div>
                <div className="text-blue-900">
                  {firebaseCloudEmail
                    ? 'Cloud Database permanen terhubung. Anda dapat memulihkan snapshot Cloud Database atau DB_FLEET_HRGA_2026 sekarang.'
                    : 'Hubungkan akun Google Developer agar data terakhir dipulihkan otomatis dari Cloud Database permanen (Firestore) atau Google Sheets.'}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!firebaseCloudEmail ? (
                  <button
                    type="button"
                    disabled={isSigningIn || syncBusy || cloudSyncBusy}
                    onClick={handleGoogleLogin}
                    className="min-h-[40px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                  >
                    {isSigningIn ? 'Menghubungkan...' : 'Sign in Google & Pulihkan Data'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={cloudSyncBusy || syncBusy}
                      onClick={() => void runCloudDatabaseRestore()}
                      className="min-h-[40px] px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap"
                    >
                      {cloudSyncBusy ? 'Memulihkan...' : 'Pulihkan Cloud Database'}
                    </button>
                    <button
                      type="button"
                      disabled={cloudSyncBusy || syncBusy}
                      onClick={() => void runCloudDatabaseSync('manual')}
                      className="min-h-[40px] px-4 bg-white border border-blue-300 hover:bg-blue-100 text-blue-900 text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap"
                    >
                      Simpan Data Saat Ini ke Cloud
                    </button>
                    {newSpreadsheetId.trim() && workspaceEmail && (
                      <button
                        type="button"
                        disabled={syncBusy || cloudSyncBusy}
                        onClick={() => runDeveloperSheetRestore()}
                        className="min-h-[40px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap"
                      >
                        {syncBusy ? 'Memulihkan...' : 'Pulihkan dari Sheets'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {activeRole === 'DEVELOPER' && syncStatus && syncStatus.pendingChangesCount > 0 && (
            <div className="mb-5 p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs text-amber-950">
                <div className="font-semibold text-sm text-amber-950">
                  Ada {syncStatus.pendingChangesCount} perubahan data portal belum masuk ke Google Sheets
                </div>
                <div className="text-amber-900">
                  {syncStatus.lastMutationBy ? `Terakhir oleh @${syncStatus.lastMutationBy}: ` : ''}
                  {syncStatus.lastMutationSummary || 'Pembaruan data oleh tim'}
                  {!workspaceEmail && ' · Hubungkan Google Workspace agar otomatis tersinkron ke DB_FLEET_HRGA_2026.'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!workspaceEmail ? (
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={handleGoogleLogin}
                    className="min-h-[40px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                  >
                    {isSigningIn ? 'Menghubungkan...' : 'Sign in Google untuk Sinkronkan'}
                  </button>
                ) : !newSpreadsheetId.trim() ? (
                  <button
                    type="button"
                    onClick={() => setActiveModule('studio')}
                    className="min-h-[40px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                  >
                    Hubungkan DB_FLEET_HRGA_2026
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={() => runDeveloperSheetSync('manual')}
                    className="min-h-[40px] px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    {syncBusy ? 'Menyinkronkan...' : 'Sinkronkan ke Sheets Sekarang'}
                  </button>
                )}
              </div>
            </div>
          )}

          {activeModule === 'driver' && (activeRole === 'DRIVER' || activeRole === 'DEVELOPER') && (
            <DriverView
              driverName={authUser.nama_lengkap}
              vehicles={portalState.vehicles}
              references={portalState.references}
              cases={portalState.cases}
              loans={portalState.loans}
              hrgaWhatsappNumber={hrgaWhatsappNumber}
              onCreateCase={async (payload) => {
                try {
                  const created = await apiFetch('/api/cases', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', `Laporan ${created.case_id} berhasil dicatat.`);
                  return created;
                } catch (err: any) {
                  notify('error', err.message);
                  return null;
                }
              }}
              onCreateLoan={async (payload) => {
                try {
                  const created = await apiFetch('/api/loans', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', `Peminjaman unit ${created.loan_id} berhasil dicatat.`);
                  return created;
                } catch (err: any) {
                  notify('error', err.message);
                  return null;
                }
              }}
              onReturnLoan={async (loanId) => {
                try {
                  await apiFetch(`/api/loans/${loanId}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status_pinjam: 'Dikembalikan' }),
                  });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Unit ditandai telah dikembalikan.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
            />
          )}

          {activeModule === 'dashboard' && activeRole !== 'DRIVER' && (
            <DashboardView
              summary={dashboard}
              vehicles={portalState.vehicles}
              recentInspections={portalState.inspections.slice(0, 5)}
              upcomingTaxes={portalState.taxes.filter((t) => t.status_permintaan_dana !== 'Sudah Dibayar').slice(0, 5)}
              upcomingServices={portalState.services.filter((s) => s.status_servis !== 'Selesai').slice(0, 5)}
              onNavigate={handleNavigate}
            />
          )}

          {activeModule === 'armada' && activeRole !== 'DRIVER' && (
            <FleetView
              vehicles={portalState.vehicles}
              references={portalState.references}
              activeRole={activeRole}
              initialKeyFilter={fleetKeyFilter}
              onStartInspection={(vehicleId) => {
                setPreselectedVehicleId(vehicleId);
                setActiveModule('pemeriksaan');
              }}
              onCreateVehicle={async (payload) => {
                try {
                  await apiFetch('/api/vehicles', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Kendaraan baru berhasil didaftarkan.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onUpdateVehicle={async (vehicleId, payload) => {
                try {
                  await apiFetch(`/api/vehicles/${vehicleId}`, { method: 'PATCH', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Data kendaraan berhasil diperbarui.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onDeleteVehicle={async (vehicleId) => {
                try {
                  await apiFetch(`/api/vehicles/${vehicleId}`, { method: 'DELETE' });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Armada berhasil dihapus permanen dari daftar master.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onPurgeDummyData={
                activeRole === 'DEVELOPER'
                  ? async () => {
                      try {
                        const res = await apiFetch('/api/portal/purge-dummy', { method: 'POST' });
                        await loadAllPortalData(undefined, undefined, true);
                        notify(
                          'success',
                          `${res.removedVehiclesCount} unit data dummy berhasil dihapus permanen.`
                        );
                      } catch (err: any) {
                        notify('error', err.message);
                      }
                    }
                  : undefined
              }
              onAddLocation={async (nilai) => {
                try {
                  await apiFetch('/api/settings/references', {
                    method: 'POST',
                    body: JSON.stringify({ kategori: 'LOKASI_PENEMPATAN', nilai }),
                  });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', `Cabang/lokasi "${nilai}" ditambahkan ke daftar pilihan.`);
                } catch (err: any) {
                  notify('error', err.message);
                  throw err;
                }
              }}
              onImportVehicles={async (vehicles, mode) => {
                try {
                  const res = await apiFetch('/api/vehicles/import', {
                    method: 'POST',
                    body: JSON.stringify({ vehicles, mode }),
                  });
                  await loadAllPortalData(undefined, undefined, true);
                  notify(
                    'success',
                    `Impor selesai: ${res.insertedCount} unit baru, ${res.updatedCount} diperbarui, ${res.skippedCount} dilewati.`
                  );
                  return res;
                } catch (err: any) {
                  notify('error', err.message);
                  throw err;
                }
              }}
              onFetchVehicleDetail={(vehicleId) => apiFetch(`/api/vehicles/${vehicleId}/detail`)}
            />
          )}

          {activeModule === 'pemeriksaan' && activeRole !== 'DRIVER' && (
            <InspectionView
              vehicles={portalState.vehicles}
              inspections={portalState.inspections}
              keyHistory={portalState.keyHistory}
              preselectedVehicleId={preselectedVehicleId}
              activeRole={activeRole}
              inspectorName={authUser.nama_lengkap}
              onSubmitInspection={async (payload) => {
                try {
                  await apiFetch('/api/inspections', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Pemeriksaan disimpan ke riwayat & status kunci/STNK master diperbarui.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
            />
          )}

          {activeModule === 'operasional' && activeRole !== 'DRIVER' && (
            <OperationsView
              vehicles={portalState.vehicles}
              services={portalState.services}
              serviceDetails={portalState.serviceDetails}
              cases={portalState.cases}
              loans={portalState.loans}
              activeRole={activeRole}
              onCreateService={async (payload) => {
                try {
                  await apiFetch('/api/services', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Transaksi servis & sparepart berhasil disimpan.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onUpdateServiceStatus={async (id, status_servis) => {
                try {
                  await apiFetch(`/api/services/${id}`, { method: 'PATCH', body: JSON.stringify({ status_servis }) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Status servis diperbarui.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onCreateCase={async (payload) => {
                try {
                  await apiFetch('/api/cases', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Laporan case kendaraan berhasil dicatat.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onUpdateCase={async (id, payload) => {
                try {
                  await apiFetch(`/api/cases/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify(
                    'success',
                    payload.jalur_penanganan
                      ? `Vonis HRGA disimpan: ${payload.jalur_penanganan}.`
                      : 'Data case berhasil diperbarui.'
                  );
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onCreateLoan={async (payload) => {
                try {
                  await apiFetch('/api/loans', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Peminjaman unit pengganti tercatat.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onReturnLoan={async (id) => {
                try {
                  await apiFetch(`/api/loans/${id}`, { method: 'PATCH', body: JSON.stringify({ status_pinjam: 'Dikembalikan' }) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Unit pengganti ditandai telah dikembalikan.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
            />
          )}

          {activeModule === 'legalitas' && activeRole !== 'DRIVER' && (
            <LegalityTaxView
              vehicles={portalState.vehicles}
              legalities={portalState.legalities}
              taxes={portalState.taxes}
              activeRole={activeRole}
              onCreateLegality={async (payload) => {
                try {
                  await apiFetch('/api/legalities', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Dokumen legalitas berhasil ditambahkan.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onCreateTax={async (payload) => {
                try {
                  await apiFetch('/api/taxes', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Jadwal pajak kendaraan berhasil ditambahkan.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onUpdateTaxStatus={async (id, status_permintaan_dana) => {
                try {
                  await apiFetch(`/api/taxes/${id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ status_permintaan_dana }),
                  });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Status permintaan dana pajak diperbarui.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
            />
          )}

          {activeModule === 'laporan' && activeRole !== 'DRIVER' && (
            <ReportsView
              vehicles={portalState.vehicles}
              inspections={portalState.inspections}
              services={portalState.services}
              legalities={portalState.legalities}
              taxes={portalState.taxes}
            />
          )}

          {activeModule === 'hrga' && activeRole !== 'DRIVER' && (
            <HrgaView
              cases={portalState.hrCases || []}
              discussions={portalState.hrCaseDiscussions || []}
              activeRole={activeRole}
              currentUserName={authUser.nama_lengkap}
              onCreateCase={async (payload) => {
                try {
                  const created = await apiFetch('/api/hr-cases', {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', `Case ${created.hr_case_id} berhasil dicatat.`);
                  return created;
                } catch (err: any) {
                  notify('error', err.message);
                  return null;
                }
              }}
              onUpdateCase={async (id, payload) => {
                try {
                  await apiFetch(`/api/hr-cases/${id}`, {
                    method: 'PATCH',
                    body: JSON.stringify(payload),
                  });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Status & progres case berhasil diperbarui.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onAddDiscussion={async (caseId, payload) => {
                try {
                  await apiFetch(`/api/hr-cases/${caseId}/discussions`, {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', `Catatan diskusi dengan ${payload.didiskusikan_dengan} berhasil disimpan.`);
                  return true;
                } catch (err: any) {
                  notify('error', err.message);
                  return false;
                }
              }}
            />
          )}

          {activeModule === 'pengaturan' && (activeRole === 'DEVELOPER' || activeRole === 'HRGA') && (
            <SettingsView
              users={portalState.users}
              references={portalState.references}
              configs={portalState.configs}
              auditLogs={portalState.auditLogs}
              loginHistory={loginHistory}
              activeRole={activeRole}
              firebaseCloudEmail={firebaseCloudEmail}
              onConnectGoogleAdmin={handleGoogleLogin}
              onAddUser={async (payload) => {
                try {
                  const createdUser = await apiFetch('/api/settings/users', { method: 'POST', body: JSON.stringify(payload) });
                  let syncedToCloud = false;
                  if (isFirebaseCloudAuthorized() && authToken) {
                    const credRes = await fetch(apiUrl('/api/portal/cloud-credentials'), {
                      headers: { Authorization: `Bearer ${authToken}` },
                    })
                      .then((r) => (r.ok ? r.json() : { credentials: {} }))
                      .catch(() => ({ credentials: {} }));
                    syncedToCloud = await syncSingleUserCredentialToFirestore(
                      createdUser,
                      credRes?.credentials?.[createdUser.user_id],
                      portalStateRef.current.vehicles.length,
                      authUser.username
                    );
                  }
                  await loadAllPortalData(undefined, undefined, true);
                  notify(
                    'success',
                    syncedToCloud
                      ? `Akun @${payload.username} (${payload.role}) & password hash tersimpan permanen ke Cloud Database.`
                      : `Akun @${payload.username} (${payload.role}) disimpan di server. Hubungkan Google Admin agar password ikut tersimpan ke Cloud Database.`
                  );
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onUpdateUser={async (id, payload) => {
                try {
                  const updatedUser = await apiFetch(`/api/settings/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
                  let syncedToCloud = false;
                  if (isFirebaseCloudAuthorized() && authToken) {
                    const credRes = await fetch(apiUrl('/api/portal/cloud-credentials'), {
                      headers: { Authorization: `Bearer ${authToken}` },
                    })
                      .then((r) => (r.ok ? r.json() : { credentials: {} }))
                      .catch(() => ({ credentials: {} }));
                    syncedToCloud = await syncSingleUserCredentialToFirestore(
                      updatedUser,
                      credRes?.credentials?.[updatedUser.user_id],
                      portalStateRef.current.vehicles.length,
                      authUser.username
                    );
                  }
                  await loadAllPortalData(undefined, undefined, true);
                  notify(
                    'success',
                    syncedToCloud
                      ? `Akun @${updatedUser.username} & password hash tersinkron permanen ke Cloud Database.`
                      : 'Pengaturan akun & password diperbarui di server. Hubungkan Google Admin agar tersimpan ke Cloud Database.'
                  );
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onAddReference={async (payload) => {
                try {
                  await apiFetch('/api/settings/references', { method: 'POST', body: JSON.stringify(payload) });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', 'Pilihan referensi dropdown ditambahkan.');
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
              onUpdateConfig={async (config_key, config_value) => {
                try {
                  await apiFetch('/api/settings/config', {
                    method: 'PATCH',
                    body: JSON.stringify({ config_key, config_value }),
                  });
                  await loadAllPortalData(undefined, undefined, true);
                  notify('success', `Konfigurasi ${config_key} diperbarui.`);
                } catch (err: any) {
                  notify('error', err.message);
                }
              }}
            />
          )}

          {activeModule === 'studio' && activeRole === 'DEVELOPER' && (
            <AuditMigrationStudio
              activeRole={activeRole}
              portalState={portalState}
              newSpreadsheetId={newSpreadsheetId}
              newSpreadsheetUrl={newSpreadsheetUrl}
              autoSyncSheets={autoSyncSheets}
              syncStatus={syncStatus}
              firebaseCloudEmail={firebaseCloudEmail}
              cloudSyncBusy={cloudSyncBusy}
              onSyncCloudDb={() => runCloudDatabaseSync('manual')}
              onRestoreCloudDb={() => runCloudDatabaseRestore()}
              onGoogleLogin={handleGoogleLogin}
              onToggleAutoSyncSheets={(enabled) => {
                setAutoSyncSheets(enabled);
                try {
                  localStorage.setItem('fleet_hrga_auto_sync', enabled ? 'true' : 'false');
                } catch {
                  // ignore storage errors
                }
                notify(
                  'success',
                  enabled
                    ? 'Auto-simpan ke Google Sheets diaktifkan dan diingat di browser ini.'
                    : 'Auto-simpan ke Google Sheets dimatikan.'
                );
                if (enabled && newSpreadsheetId.trim() && getAccessToken() && (syncStatus?.pendingChangesCount ?? 0) > 0) {
                  runDeveloperSheetSync('auto');
                }
              }}
              onChangeSpreadsheetTarget={(id, url, persistToServer) => {
                setNewSpreadsheetId(id);
                if (url !== undefined) setNewSpreadsheetUrl(url);
                try {
                  localStorage.setItem('fleet_hrga_new_sheet_id', id);
                  if (url !== undefined) localStorage.setItem('fleet_hrga_new_sheet_url', url);
                } catch {
                  // ignore storage errors
                }
                if (persistToServer && id.trim()) {
                  apiFetch('/api/portal/spreadsheet-target', {
                    method: 'POST',
                    body: JSON.stringify({ spreadsheetId: id.trim(), spreadsheetUrl: url || '' }),
                  })
                    .then((updated) => {
                      if (updated) setSyncStatus(updated);
                      notify('success', 'ID Spreadsheet target tersimpan ke konfigurasi server.');
                    })
                    .catch((err: any) => notify('error', err.message));
                }
              }}
              onMarkSheetSynced={markSheetSyncedOnServer}
              onNotify={notify}
              onRefreshPortal={() => loadAllPortalData()}
              apiFetch={apiFetch}
            />
          )}
        </>
      )}
    </LayoutShell>
  );
}
