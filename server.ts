import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { DB_SCHEMA_SPECS } from './src/data/schemaDefinition.ts';
import {
  createInitialSeedDatabase,
  OFFICIAL_PLACEMENT_LOCATIONS,
  type PortalDatabaseState,
} from './src/data/seedData.ts';
import type {
  ActualInspection,
  AuditFinding,
  DashboardSummary,
  GeneralCaseDiscussion,
  GeneralCaseDomain,
  GeneralCasePriority,
  GeneralCaseRecord,
  GeneralCaseStatus,
  LegacyAuditReport,
  LegalityRecord,
  MigrationReport,
  MigrationSheetStat,
  ReplacementLoanRecord,
  ServiceDetailItem,
  ServiceRecord,
  SpareKeyStatus,
  StnkLocation,
  UserRole,
  VehicleCaseRecord,
  VehicleMaster,
  VehicleTaxRecord,
} from './src/types/fleet.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE_PATH = path.resolve(DATA_DIR, 'portal-db.json');
const AUTH_FILE_PATH = path.resolve(DATA_DIR, 'portal-auth.json');
const SYNC_FILE_PATH = path.resolve(DATA_DIR, 'sync-state.json');
const LOGIN_HISTORY_FILE_PATH = path.resolve(DATA_DIR, 'login-history.json');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const AUTH_SECRET = process.env.PORTAL_AUTH_SECRET || crypto.randomBytes(32).toString('hex');
const SERVER_LOADED_FROM_DISK = fs.existsSync(DB_FILE_PATH);
const GAS_WEBAPP_URL = String(process.env.GAS_WEBAPP_URL || '').trim();
const GAS_BRIDGE_SECRET = String(process.env.GAS_BRIDGE_SECRET || '').trim();
let hasBeenHydrated = false;
let gasSyncInFlight = false;
let gasSyncQueued = false;
let gasPushTimer: ReturnType<typeof setTimeout> | null = null;
let bootRestorePromise: Promise<void> | null = null;
let lastForcedGasPullAt = 0;

const AUTHORIZED_CLOUD_ADMIN_EMAIL = 'idris.admkantor@gmail.com';
const SCRYPT_HASH_REGEX = /^[a-f0-9]{32}:[a-f0-9]{128}$/;

function loadFirebaseClientConfig(): { projectId: string; databaseId: string; authDomain: string } {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      return {
        projectId: String(parsed?.projectId || process.env.FIREBASE_PROJECT_ID || '').trim(),
        databaseId: String(parsed?.firestoreDatabaseId || process.env.FIREBASE_DATABASE_ID || '').trim(),
        authDomain: String(parsed?.authDomain || '').trim(),
      };
    }
  } catch {
    // ignore read error
  }
  return {
    projectId: String(process.env.FIREBASE_PROJECT_ID || '').trim(),
    databaseId: String(process.env.FIREBASE_DATABASE_ID || '').trim(),
    authDomain: '',
  };
}

const FIREBASE_CONFIG_META = loadFirebaseClientConfig();
const FIREBASE_PROJECT_ID = FIREBASE_CONFIG_META.projectId;
const FIREBASE_DATABASE_ID = FIREBASE_CONFIG_META.databaseId;
const FIREBASE_AUTH_DOMAIN = FIREBASE_CONFIG_META.authDomain;
let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedGoogleCerts && cachedGoogleCerts.expiresAt > now) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Gagal mengambil sertifikat verifikasi Google Firebase.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = String(res.headers.get('cache-control') || '');
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(Math.max(Number(maxAgeMatch[1]), 60), 21600) : 3600;
  cachedGoogleCerts = { certs, expiresAt: now + maxAgeSec * 1000 };
  return certs;
}

async function verifyFirebaseGoogleIdToken(
  idToken: string
): Promise<{ uid: string; email: string; name: string; emailVerified: boolean }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Format token Google tidak valid.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, any>;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Token Google tidak dapat dibaca.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritma tanda tangan token Google tidak valid.');
  }
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Konfigurasi projectId Firebase belum tersedia di server.');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    cachedGoogleCerts = null;
    const freshCerts = await fetchGoogleSecureTokenCerts();
    if (!freshCerts[header.kid]) {
      throw new Error('Sertifikat kunci publik token Google tidak ditemukan.');
    }
    return verifyWithCert(freshCerts[header.kid], headerB64, payloadB64, signatureB64, payload);
  }

  return verifyWithCert(certPem, headerB64, payloadB64, signatureB64, payload);
}

function verifyWithCert(
  certPem: string,
  headerB64: string,
  payloadB64: string,
  signatureB64: string,
  payload: Record<string, any>
): { uid: string; email: string; name: string; emailVerified: boolean } {
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureBuf = Buffer.from(signatureB64, 'base64url');
  if (!verifier.verify(certPem, signatureBuf)) {
    throw new Error('Tanda tangan token Google tidak sah.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== expectedIssuer) {
    throw new Error('Identitas proyek token Google tidak sesuai.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token Google sudah kedaluwarsa. Silakan masuk ulang.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Waktu penerbitan token Google tidak valid.');
  }
  const sub = String(payload.sub || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  const emailVerified = payload.email_verified === true;
  if (!sub || !email || !emailVerified) {
    throw new Error('Akun Google harus memiliki email terverifikasi.');
  }
  return {
    uid: sub,
    email,
    name: sanitize(payload.name) || email.split('@')[0] || 'Developer',
    emailVerified,
  };
}

interface AuthStore {
  credentials: Record<string, string>; // user_id -> salt:scryptHex
  developerClaimed: boolean;
}

interface PortalSyncState {
  dataVersion: number;
  lastSheetSyncedVersion: number;
  lastCloudSyncedVersion: number;
  lastMutationSummary: string;
  lastMutationAt: string;
  lastMutationBy: string;
  lastSyncedAt: string;
  lastSyncedBy: string;
  lastCloudSyncedAt: string;
  lastCloudSyncedBy: string;
}

interface LoginHistoryEntry {
  id: string;
  username: string;
  nama_lengkap: string;
  role: UserRole;
  timestamp: string;
}

const VALID_ROLES: UserRole[] = ['DEVELOPER', 'HRGA', 'MANAJEMEN', 'DRIVER'];
const revokedTokens = new Set<string>();
const migratedHashes = new Set<string>();

function sanitize(val: unknown): string {
  return String(val ?? '')
    .replace(/[<>]/g, '')
    .trim();
}

function normalizeWhatsappDigits(raw: unknown): string {
  let digits = String(raw ?? '').replace(/\D+/g, '');
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }
  return digits;
}

function isValidLogoUrl(raw: string): boolean {
  if (raw === '') return true;
  if (raw.length > 150000) return false;
  if (/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(raw)) return true;
  if (/^https:\/\/[^\s<>]+$/.test(raw)) return true;
  return false;
}

const VALID_HOSTNAME_HEADER_REGEX = /^[a-z0-9.-]+(:\d{1,5})?$/i;

function normalizeHttpOrigin(rawUrl: string): string {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned || cleaned === 'MY_APP_URL') return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function getValidatedRequestOrigin(req: express.Request): string {
  const rawForwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const rawHost = rawForwardedHost || String(req.get('host') || '').trim();
  if (!rawHost || !VALID_HOSTNAME_HEADER_REGEX.test(rawHost)) {
    return '';
  }
  const rawProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const proto = rawProto === 'https' || rawProto === 'http' ? rawProto : req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${rawHost}`;
}

function resolvePublicAppUrl(req?: express.Request): string {
  const explicitPublic = normalizeHttpOrigin(process.env.PUBLIC_APP_URL || '');
  if (explicitPublic) return explicitPublic;

  const explicitApp = normalizeHttpOrigin(process.env.APP_URL || '');
  if (explicitApp) return explicitApp;

  if (req) {
    const fromHeader = getValidatedRequestOrigin(req);
    if (fromHeader) return fromHeader;
  }

  return `http://localhost:${PORT}`;
}

function parseAllowedCorsOrigins(): Set<string> {
  const origins = new Set<string>();
  const candidates = [
    process.env.PUBLIC_APP_URL || '',
    process.env.APP_URL || '',
    ...String(process.env.CORS_ORIGINS || '').split(','),
  ];
  for (const item of candidates) {
    const normalized = normalizeHttpOrigin(item);
    if (normalized) origins.add(normalized);
  }
  return origins;
}

const ALLOWED_CORS_ORIGINS = parseAllowedCorsOrigins();

function makePwaShortName(brandName: string): string {
  const clean = sanitize(brandName);
  if (!clean || clean.toLowerCase() === 'fleet & hrga 2026') {
    return 'Fleet HRGA';
  }
  if (clean.length <= 12) return clean;
  return clean.slice(0, 12).trim();
}

async function checkFirestoreReachability(): Promise<{ reachable: boolean; latencyMs: number | null }> {
  if (!FIREBASE_PROJECT_ID || !FIREBASE_DATABASE_ID) {
    return { reachable: false, latencyMs: null };
  }
  const started = Date.now();
  try {
    const res = await fetch('https://firestore.googleapis.com/', {
      method: 'HEAD',
      signal: AbortSignal.timeout(2000),
    });
    return { reachable: res.status > 0, latencyMs: Date.now() - started };
  } catch {
    return { reachable: false, latencyMs: null };
  }
}

function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyTimingSafeEqualStrings(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function normalizePlacementReferences(refs: PortalDatabaseState['references']): PortalDatabaseState['references'] {
  const legacyOnlyNames = new Set(['Kantor Porong', 'Candi 1', 'Sepande', 'SPPG A']);
  const officialSet = new Set(OFFICIAL_PLACEMENT_LOCATIONS.map((n) => n.toLowerCase()));
  const customLocations = refs.filter(
    (r) =>
      r.kategori === 'LOKASI_PENEMPATAN' &&
      !legacyOnlyNames.has(r.nilai) &&
      !officialSet.has(r.nilai.toLowerCase())
  );
  const nonLocationRefs = refs.filter((r) => r.kategori !== 'LOKASI_PENEMPATAN');

  const officialRefs: PortalDatabaseState['references'] = OFFICIAL_PLACEMENT_LOCATIONS.map((nilai, idx) => ({
    ref_id: `REF-${String(idx + 1).padStart(2, '0')}`,
    kategori: 'LOKASI_PENEMPATAN',
    nilai,
    urutan: idx + 1,
    is_active: true,
  }));

  let nextIdx = officialRefs.length + 1;
  const mergedCustom = customLocations.map((r, i) => ({
    ...r,
    ref_id: `REF-${String(nextIdx++).padStart(2, '0')}`,
    urutan: officialRefs.length + i + 1,
  }));

  const normalizedNonLoc = nonLocationRefs.map((r) => ({
    ...r,
    ref_id: `REF-${String(nextIdx++).padStart(2, '0')}`,
  }));

  return [...officialRefs, ...mergedCustom, ...normalizedNonLoc];
}

function loadPortalDb(): PortalDatabaseState {
  const seed = createInitialSeedDatabase();
  try {
    if (!fs.existsSync(DB_FILE_PATH)) return seed;
    const raw = fs.readFileSync(DB_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PortalDatabaseState>;
    const loadedRefs = Array.isArray(parsed.references) && parsed.references.length > 0 ? parsed.references : seed.references;
    const hydrated: PortalDatabaseState = {
      vehicles: Array.isArray(parsed.vehicles) ? parsed.vehicles : seed.vehicles,
      inspections: Array.isArray(parsed.inspections) ? parsed.inspections : seed.inspections,
      keyHistory: Array.isArray(parsed.keyHistory) ? parsed.keyHistory : seed.keyHistory,
      kmLogs: Array.isArray(parsed.kmLogs) ? parsed.kmLogs : seed.kmLogs,
      legalities: Array.isArray(parsed.legalities) ? parsed.legalities : seed.legalities,
      taxes: Array.isArray(parsed.taxes) ? parsed.taxes : seed.taxes,
      services: Array.isArray(parsed.services) ? parsed.services : seed.services,
      serviceDetails: Array.isArray(parsed.serviceDetails) ? parsed.serviceDetails : seed.serviceDetails,
      cases: Array.isArray(parsed.cases) ? parsed.cases : seed.cases,
      loans: Array.isArray(parsed.loans) ? parsed.loans : seed.loans,
      documents: Array.isArray(parsed.documents) ? parsed.documents : seed.documents,
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : seed.auditLogs,
      users: Array.isArray(parsed.users) && parsed.users.length > 0
        ? parsed.users.map((u) => ({
            ...u,
            username: sanitize(u.username || u.email.split('@')[0] || u.user_id).toLowerCase(),
            role: VALID_ROLES.includes(u.role) ? u.role : 'MANAJEMEN',
          }))
        : seed.users,
      references: normalizePlacementReferences(loadedRefs),
      configs: Array.isArray(parsed.configs) && parsed.configs.length > 0 ? parsed.configs : seed.configs,
      hrCases: Array.isArray(parsed.hrCases) ? parsed.hrCases : seed.hrCases,
      hrCaseDiscussions: Array.isArray(parsed.hrCaseDiscussions) ? parsed.hrCaseDiscussions : seed.hrCaseDiscussions,
    };
    for (const defaultKey of ['HRGA_WHATSAPP_NUMBER', 'APP_BRAND_NAME', 'APP_LOGO_DATA_URL']) {
      if (!hydrated.configs.some((c) => c.config_key === defaultKey)) {
        const seedCfg = seed.configs.find((c) => c.config_key === defaultKey);
        if (seedCfg) hydrated.configs.push(seedCfg);
      }
    }
    return hydrated;
  } catch {
    return seed;
  }
}

function loadAuthStore(): AuthStore {
  try {
    if (!fs.existsSync(AUTH_FILE_PATH)) {
      return { credentials: {}, developerClaimed: false };
    }
    const parsed = JSON.parse(fs.readFileSync(AUTH_FILE_PATH, 'utf8')) as Partial<AuthStore>;
    return {
      credentials: parsed.credentials && typeof parsed.credentials === 'object' ? parsed.credentials : {},
      developerClaimed: Boolean(parsed.developerClaimed),
    };
  } catch {
    return { credentials: {}, developerClaimed: false };
  }
}

function loadSyncState(): PortalSyncState {
  const initial: PortalSyncState = {
    dataVersion: 0,
    lastSheetSyncedVersion: 0,
    lastCloudSyncedVersion: 0,
    lastMutationSummary: '',
    lastMutationAt: '',
    lastMutationBy: '',
    lastSyncedAt: '',
    lastSyncedBy: '',
    lastCloudSyncedAt: '',
    lastCloudSyncedBy: '',
  };
  try {
    if (!fs.existsSync(SYNC_FILE_PATH)) return initial;
    const parsed = JSON.parse(fs.readFileSync(SYNC_FILE_PATH, 'utf8')) as Partial<PortalSyncState>;
    return {
      dataVersion: Math.max(Number(parsed.dataVersion || 0), 0),
      lastSheetSyncedVersion: Math.max(Number(parsed.lastSheetSyncedVersion || 0), 0),
      lastCloudSyncedVersion: Math.max(Number(parsed.lastCloudSyncedVersion || 0), 0),
      lastMutationSummary: sanitize(parsed.lastMutationSummary),
      lastMutationAt: sanitize(parsed.lastMutationAt),
      lastMutationBy: sanitize(parsed.lastMutationBy),
      lastSyncedAt: sanitize(parsed.lastSyncedAt),
      lastSyncedBy: sanitize(parsed.lastSyncedBy),
      lastCloudSyncedAt: sanitize(parsed.lastCloudSyncedAt),
      lastCloudSyncedBy: sanitize(parsed.lastCloudSyncedBy),
    };
  } catch {
    return initial;
  }
}

function loadLoginHistory(): LoginHistoryEntry[] {
  try {
    if (!fs.existsSync(LOGIN_HISTORY_FILE_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(LOGIN_HISTORY_FILE_PATH, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(0, 100)
      .map((item: any) => ({
        id: sanitize(item?.id) || `LOG-${Date.now().toString(36)}`,
        username: sanitize(item?.username).toLowerCase(),
        nama_lengkap: sanitize(item?.nama_lengkap),
        role: VALID_ROLES.includes(item?.role) ? (item.role as UserRole) : 'MANAJEMEN',
        timestamp: sanitize(item?.timestamp),
      }))
      .filter((item) => item.username);
  } catch {
    return [];
  }
}

const db: PortalDatabaseState = loadPortalDb();
const authStore: AuthStore = loadAuthStore();
const syncState: PortalSyncState = loadSyncState();
const loginHistory: LoginHistoryEntry[] = loadLoginHistory();

function applyHydratedSnapshot(
  payload: Partial<PortalDatabaseState>,
  preserveMissingArrays = true,
  extraCredentials?: Record<string, string>,
  extraDeveloperClaimed?: boolean
): void {
  if (Array.isArray(payload.vehicles)) db.vehicles = payload.vehicles;
  if (Array.isArray(payload.inspections)) db.inspections = payload.inspections;
  if (Array.isArray(payload.keyHistory)) db.keyHistory = payload.keyHistory;
  if (Array.isArray(payload.kmLogs)) db.kmLogs = payload.kmLogs;
  if (Array.isArray(payload.legalities)) db.legalities = payload.legalities;
  if (Array.isArray(payload.taxes)) db.taxes = payload.taxes;
  if (Array.isArray(payload.services)) db.services = payload.services;
  if (Array.isArray(payload.serviceDetails)) db.serviceDetails = payload.serviceDetails;
  if (Array.isArray(payload.cases)) db.cases = payload.cases;
  if (Array.isArray(payload.loans)) db.loans = payload.loans;
  if (Array.isArray(payload.documents)) db.documents = payload.documents;
  if (Array.isArray(payload.auditLogs)) db.auditLogs = payload.auditLogs;
  if (Array.isArray(payload.hrCases)) {
    db.hrCases = payload.hrCases;
  } else if (!preserveMissingArrays) {
    db.hrCases = [];
  }
  if (Array.isArray(payload.hrCaseDiscussions)) {
    db.hrCaseDiscussions = payload.hrCaseDiscussions;
  } else if (!preserveMissingArrays) {
    db.hrCaseDiscussions = [];
  }
  if (Array.isArray(payload.references) && (payload.references.length > 0 || !preserveMissingArrays)) {
    db.references = normalizePlacementReferences(payload.references);
  }
  if (Array.isArray(payload.configs) && (payload.configs.length > 0 || !preserveMissingArrays)) {
    db.configs = payload.configs;
  }
  let restoredAnyHash = false;
  let restoredDevClaim = Boolean(extraDeveloperClaimed);

  if (Array.isArray(payload.users) && payload.users.length > 0) {
    db.users = payload.users
      .filter((u: any) => sanitize(u.user_id) && sanitize(u.role))
      .map((u: any) => {
        const userId = sanitize(u.user_id);
        const role = VALID_ROLES.includes(String(u.role).toUpperCase() as UserRole)
          ? (String(u.role).toUpperCase() as UserRole)
          : 'MANAJEMEN';
        const rawHash = typeof u.password_hash === 'string' ? u.password_hash.trim() : '';
        if (SCRYPT_HASH_REGEX.test(rawHash)) {
          authStore.credentials[userId] = rawHash;
          restoredAnyHash = true;
          if (role === 'DEVELOPER') restoredDevClaim = true;
        }
        return {
          user_id: userId,
          username: sanitize(u.username || String(u.email || '').split('@')[0] || userId).toLowerCase(),
          email: sanitize(u.email).toLowerCase(),
          nama_lengkap: sanitize(u.nama_lengkap),
          role,
          unit_kerja: sanitize(u.unit_kerja) || 'Umum',
          is_active: String(u.is_active) !== 'false',
          updated_at: sanitize(u.updated_at) || new Date().toISOString(),
        };
      });
  }

  const candidateCreds = extraCredentials && typeof extraCredentials === 'object' ? extraCredentials : undefined;
  if (candidateCreds) {
    for (const [rawUid, rawHashVal] of Object.entries(candidateCreds)) {
      const cleanUid = sanitize(rawUid);
      const cleanHash = typeof rawHashVal === 'string' ? rawHashVal.trim() : '';
      if (cleanUid && SCRYPT_HASH_REGEX.test(cleanHash)) {
        authStore.credentials[cleanUid] = cleanHash;
        restoredAnyHash = true;
        const matchedUser = db.users.find((u) => u.user_id === cleanUid);
        if (matchedUser?.role === 'DEVELOPER') {
          restoredDevClaim = true;
        }
      }
    }
  }

  if (restoredDevClaim) {
    authStore.developerClaimed = true;
  }
  if (restoredAnyHash || restoredDevClaim) {
    saveAuthStore();
  }
  hasBeenHydrated = true;
}

async function pushSnapshotToGasBridge(): Promise<void> {
  if (!GAS_WEBAPP_URL || !GAS_WEBAPP_URL.startsWith('https://')) return;
  if (gasSyncInFlight) {
    gasSyncQueued = true;
    return;
  }
  gasSyncInFlight = true;
  try {
    const res = await fetch(GAS_WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'syncSnapshot',
        secret: GAS_BRIDGE_SECRET || undefined,
        data: db,
        credentials: authStore.credentials,
        developerClaimed: authStore.developerClaimed,
      }),
    });
    if (res.ok) {
      const json: any = await res.json().catch(() => null);
      if (json?.ok) {
        syncState.lastSheetSyncedVersion = syncState.dataVersion;
        syncState.lastSyncedAt = new Date().toISOString();
        syncState.lastSyncedBy = 'GAS_WEBHOOK';
        saveSyncState();
      }
    }
  } catch (err) {
    console.error('GAS Web App bridge push gagal:', err);
  } finally {
    gasSyncInFlight = false;
    if (gasSyncQueued) {
      gasSyncQueued = false;
      void pushSnapshotToGasBridge();
    }
  }
}

function scheduleGasBridgePush(immediate = false): void {
  if (!GAS_WEBAPP_URL || !GAS_WEBAPP_URL.startsWith('https://')) return;
  if (gasPushTimer) {
    clearTimeout(gasPushTimer);
    gasPushTimer = null;
  }
  if (immediate) {
    void pushSnapshotToGasBridge();
    return;
  }
  gasPushTimer = setTimeout(() => {
    gasPushTimer = null;
    void pushSnapshotToGasBridge();
  }, 1500);
}

async function pullFromGasBridgeOnBoot(force = false): Promise<boolean> {
  if (!GAS_WEBAPP_URL || !GAS_WEBAPP_URL.startsWith('https://')) return false;
  if (!force && SERVER_LOADED_FROM_DISK) return false;
  if (force) {
    const now = Date.now();
    if (now - lastForcedGasPullAt < 5000) return false;
    lastForcedGasPullAt = now;
  }
  try {
    const res = await fetch(GAS_WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        action: 'pullSnapshot',
        secret: GAS_BRIDGE_SECRET || undefined,
      }),
    });
    if (!res.ok) return false;
    const json: any = await res.json().catch(() => null);
    if (json?.ok && json.data) {
      applyHydratedSnapshot(json.data, true, json.credentials, Boolean(json.developerClaimed));
      savePortalDb(true);
      console.log(`Portal DB otomatis dipulihkan dari GAS Web App (${db.vehicles.length} unit).`);
      return true;
    }
    return false;
  } catch (err) {
    console.error('Gagal memulihkan snapshot awal dari GAS Web App:', err);
    return false;
  }
}

async function ensureBootRestored(): Promise<void> {
  if (!bootRestorePromise) return;
  await Promise.race([
    bootRestorePromise,
    new Promise<void>((resolve) => setTimeout(resolve, 3500)),
  ]);
}

function savePortalDb(skipBridgePush = false, immediateBridge = false): void {
  try {
    ensureDataDir();
    fs.writeFileSync(DB_FILE_PATH, JSON.stringify(db, null, 2), 'utf8');
  } catch (err) {
    console.error('Gagal menyimpan portal-db.json:', err);
  }
  if (!skipBridgePush && GAS_WEBAPP_URL) {
    scheduleGasBridgePush(immediateBridge);
  }
}

function saveAuthStore(): void {
  try {
    ensureDataDir();
    fs.writeFileSync(AUTH_FILE_PATH, JSON.stringify(authStore, null, 2), 'utf8');
  } catch (err) {
    console.error('Gagal menyimpan portal-auth.json:', err);
  }
}

function saveSyncState(): void {
  try {
    ensureDataDir();
    fs.writeFileSync(SYNC_FILE_PATH, JSON.stringify(syncState, null, 2), 'utf8');
  } catch (err) {
    console.error('Gagal menyimpan sync-state.json:', err);
  }
}

function recordLoginHistory(user: { username: string; nama_lengkap: string; role: UserRole }): void {
  loginHistory.unshift({
    id: `LGN-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
    username: sanitize(user.username).toLowerCase(),
    nama_lengkap: sanitize(user.nama_lengkap),
    role: user.role,
    timestamp: new Date().toISOString(),
  });
  if (loginHistory.length > 100) {
    loginHistory.length = 100;
  }
  try {
    ensureDataDir();
    fs.writeFileSync(LOGIN_HISTORY_FILE_PATH, JSON.stringify(loginHistory, null, 2), 'utf8');
  } catch (err) {
    console.error('Gagal menyimpan login-history.json:', err);
  }
}

function upsertPortalConfig(key: string, value: string, deskripsi: string, actor: string): void {
  const existing = db.configs.find((c) => c.config_key === key);
  const nowIso = new Date().toISOString();
  if (existing) {
    existing.config_value = value;
    existing.updated_by = actor;
    existing.updated_at = nowIso;
  } else {
    db.configs.push({
      config_key: key,
      config_value: value,
      deskripsi,
      updated_by: actor,
      updated_at: nowIso,
    });
  }
}

function getSyncStatusSnapshot() {
  return {
    dataVersion: syncState.dataVersion,
    lastSheetSyncedVersion: syncState.lastSheetSyncedVersion,
    lastCloudSyncedVersion: syncState.lastCloudSyncedVersion,
    pendingChangesCount: Math.max(syncState.dataVersion - syncState.lastSheetSyncedVersion, 0),
    pendingCloudChangesCount: Math.max(syncState.dataVersion - syncState.lastCloudSyncedVersion, 0),
    lastMutationSummary: syncState.lastMutationSummary,
    lastMutationAt: syncState.lastMutationAt,
    lastMutationBy: syncState.lastMutationBy,
    lastSyncedAt: syncState.lastSyncedAt,
    lastSyncedBy: syncState.lastSyncedBy,
    lastCloudSyncedAt: syncState.lastCloudSyncedAt,
    lastCloudSyncedBy: syncState.lastCloudSyncedBy,
    isFreshServerBoot: !SERVER_LOADED_FROM_DISK && !hasBeenHydrated && syncState.dataVersion === 0,
    gasWebhookConfigured: Boolean(GAS_WEBAPP_URL),
    targetSpreadsheetId: db.configs.find((c) => c.config_key === 'TARGET_SPREADSHEET_ID')?.config_value || '',
    targetSpreadsheetUrl: db.configs.find((c) => c.config_key === 'TARGET_SPREADSHEET_URL')?.config_value || '',
  };
}

function needsDeveloperSetup(): boolean {
  const hasDevHash = db.users.some((u) => u.role === 'DEVELOPER' && Boolean(authStore.credentials[u.user_id]));
  const envPass = String(process.env.DEVELOPER_PASSCODE || '').trim();
  return !authStore.developerClaimed && !hasDevHash && !envPass;
}

function signSessionToken(user: { user_id: string; username: string; role: UserRole }): string {
  const payload = {
    sub: user.user_id,
    username: user.username,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): { user_id: string; username: string; email: string; name: string; role: UserRole; unit_kerja: string } | null {
  if (!token || revokedTokens.has(token)) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(encoded).digest('base64url');
  if (!verifyTimingSafeEqualStrings(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    const user = db.users.find((u) => u.user_id === parsed.sub && u.is_active);
    if (!user) return null;
    return {
      user_id: user.user_id,
      username: user.username,
      email: user.email,
      name: user.nama_lengkap,
      role: user.role,
      unit_kerja: user.unit_kerja,
    };
  } catch {
    return null;
  }
}

function extractBearerToken(req: express.Request): string {
  const header = String(req.header('authorization') || '');
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

function requireAuth(
  req: express.Request,
  res: express.Response
): { user_id: string; username: string; email: string; name: string; role: UserRole; unit_kerja: string } | null {
  const token = extractBearerToken(req);
  const ctx = verifySessionToken(token);
  if (!ctx) {
    res.status(401).json({ error: 'Sesi login tidak valid atau telah berakhir. Silakan masuk ulang.' });
    return null;
  }
  return ctx;
}

function requireRole(
  req: express.Request,
  res: express.Response,
  allowed: UserRole[]
): { user_id: string; username: string; email: string; name: string; role: UserRole; unit_kerja: string } | null {
  const ctx = requireAuth(req, res);
  if (!ctx) return null;
  if (!allowed.includes(ctx.role)) {
    res.status(403).json({
      error: `Akses ditolak. Level ${ctx.role} tidak memiliki izin untuk aksi ini.`,
    });
    return null;
  }
  return ctx;
}

function appendAudit(
  ctx: { email: string; username?: string; role: UserRole },
  aksi: 'CREATE' | 'UPDATE' | 'ARCHIVE' | 'DELETE' | 'MIGRATE',
  modul: string,
  targetId: string,
  summary: string
): void {
  const nowIso = new Date().toISOString();
  db.auditLogs.unshift({
    audit_id: `AUD-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
    timestamp: nowIso,
    user_email: ctx.email || ctx.username || 'system',
    user_role: ctx.role,
    aksi,
    modul,
    target_id: targetId,
    ringkasan_perubahan: summary,
  });

  if (modul !== 'GOOGLE_SHEETS' && modul !== 'CLOUD_FIRESTORE') {
    syncState.dataVersion += 1;
    syncState.lastMutationSummary = summary;
    syncState.lastMutationAt = nowIso;
    syncState.lastMutationBy = ctx.username || ctx.email || ctx.role;
    saveSyncState();
  }
}

function computeDashboardSummary(): DashboardSummary {
  const activeVehicles = db.vehicles.filter((v) => !v.is_archived);
  const now = new Date();
  const alertDays = Number(db.configs.find((c) => c.config_key === 'LEGALITY_ALERT_DAYS')?.config_value || 30);
  const cutoff = new Date(now.getTime() + alertDays * 24 * 60 * 60 * 1000);

  const breakdown: Record<SpareKeyStatus, number> = {
    Tersedia: 0,
    'Tidak tersedia': 0,
    'Dalam proses pengadaan': 0,
    Hilang: 0,
    'Belum diperiksa': 0,
  };

  let activeUnits = 0;
  let workshopUnits = 0;
  let problemUnits = 0;
  let missingSpareKeys = 0;
  let uninspectedVehicles = 0;

  for (const v of activeVehicles) {
    if (v.status_operasional === 'Aktif') activeUnits++;
    if (v.status_operasional === 'Bengkel') workshopUnits++;
    if (v.status_operasional === 'Bermasalah') problemUnits++;
    breakdown[v.status_kunci_cadangan] = (breakdown[v.status_kunci_cadangan] || 0) + 1;
    if (v.status_kunci_cadangan === 'Tidak tersedia' || v.status_kunci_cadangan === 'Hilang') {
      missingSpareKeys++;
    }
    if (!v.tgl_periksa_terakhir || v.status_kunci_cadangan === 'Belum diperiksa') {
      uninspectedVehicles++;
    }
  }

  const expiringLegalities = db.legalities.filter((l) => {
    const due = new Date(l.tgl_jatuh_tempo);
    return !Number.isNaN(due.getTime()) && due <= cutoff;
  }).length;

  const serviceReminders = db.services.filter((s) => s.status_servis === 'Terjadwal').length;

  return {
    totalVehicles: activeVehicles.length,
    activeUnits,
    workshopUnits,
    problemUnits,
    missingSpareKeys,
    uninspectedVehicles,
    expiringLegalities,
    serviceReminders,
    spareKeyBreakdown: breakdown,
  };
}

function analyzeLegacySystem(codeGs: string, indexHtml: string, sheetHeadersText: string): LegacyAuditReport {
  const findings: AuditFinding[] = [];
  const fnRegex = /function\s+([a-zA-Z0-9_]+)\s*\(/g;
  const fnCounts = new Map<string, number>();
  let match: RegExpExecArray | null;

  while ((match = fnRegex.exec(codeGs)) !== null) {
    const name = match[1];
    fnCounts.set(name, (fnCounts.get(name) || 0) + 1);
  }

  const detectedFunctions = Array.from(fnCounts.keys());
  const duplicateFunctions = detectedFunctions.filter((fn) => (fnCounts.get(fn) || 0) > 1);
  const combinedSource = `${codeGs}\n${indexHtml}`;
  const unusedFunctions = detectedFunctions.filter((fn) => {
    if (fn === 'doGet' || fn === 'doPost' || fn === 'onOpen' || fn === 'onEdit') return false;
    const callMatches = combinedSource.match(new RegExp(`\\b${fn}\\b`, 'g'));
    return !callMatches || callMatches.length <= 1;
  });

  if (duplicateFunctions.length > 0) {
    findings.push({
      id: 'AUD-DUP-FN',
      severity: 'KRITIS',
      category: 'FUNGSI_DUPLIKAT',
      title: `${duplicateFunctions.length} fungsi terdeklarasi ganda di Code.gs`,
      description: `Google Apps Script menimpa fungsi bernama sama secara diam-diam: ${duplicateFunctions.join(', ')}.`,
      recommendation: 'Gabungkan atau pisahkan ke modul dengan nama unik sebelum migrasi.',
      lineOrTarget: duplicateFunctions.join(', '),
    });
  }

  if (unusedFunctions.length > 0) {
    findings.push({
      id: 'AUD-UNUSED-FN',
      severity: 'INFO',
      category: 'FUNGSI_TIDAK_TERPAKAI',
      title: `${unusedFunctions.length} kandidat fungsi tidak dipanggil dari UI/backend`,
      description: `Fungsi berikut hanya muncul di deklarasi: ${unusedFunctions.slice(0, 8).join(', ')}.`,
      recommendation: 'Verifikasi apakah dipanggil via Time-driven Trigger sebelum dihapus.',
    });
  }

  const getDataRangeMatches = codeGs.match(/getDataRange\(\)|getDisplayValues\(\)/g) || [];
  const loopAppendMatches = codeGs.match(/for\s*\([^)]*\)[\s\S]{0,200}appendRow\(/g) || [];
  const forEachAppendMatches = codeGs.match(/forEach\([^)]*=>[\s\S]{0,80}appendRow\(/g) || [];
  const cellSetValueLoops = codeGs.match(/for\s*\([^)]*\)[\s\S]{0,450}setValue\(/g) || [];
  const slowPatternsCount =
    getDataRangeMatches.length +
    loopAppendMatches.length +
    forEachAppendMatches.length +
    cellSetValueLoops.length;

  // Detect broken google.script.run calls from Index.html to Code.gs
  if (indexHtml.trim().length > 0 && codeGs.trim().length > 0) {
    const gsrCalls = new Set<string>();
    const gsrRegex = /google\.script\.run[\s\S]{0,260}?\.([a-zA-Z0-9_]+)\s*\(/g;
    let gMatch: RegExpExecArray | null;
    while ((gMatch = gsrRegex.exec(indexHtml)) !== null) {
      const fnName = gMatch[1];
      if (fnName !== 'withSuccessHandler' && fnName !== 'withFailureHandler' && fnName !== 'withUserObject') {
        gsrCalls.add(fnName);
      }
    }
    const missingBackendFns = Array.from(gsrCalls).filter((fn) => !fnCounts.has(fn));
    if (missingBackendFns.length > 0) {
      findings.push({
        id: 'AUD-BROKEN-GSR',
        severity: 'KRITIS',
        category: 'FUNGSI_TIDAK_TERPAKAI',
        title: `${missingBackendFns.length} fungsi dipanggil frontend tetapi TIDAK ADA di Code.gs`,
        description: `Index.html memanggil google.script.run.${missingBackendFns.join('(), .')}() yang belum didefinisikan di Code.gs sehingga menyebabkan error saat dijalankan.`,
        recommendation: 'Tambahkan handler pada script baru atau pastikan seluruh kontrak RPC frontend-backend sinkron.',
        lineOrTarget: missingBackendFns.join(', '),
      });
    }
  }

  // Detect hardcoded SPREADSHEET_ID or ADMIN_PIN
  if (/SPREADSHEET_ID\s*=\s*['"][^'"]+['"]/i.test(codeGs) || /ADMIN_PIN\s*=\s*['"][^'"]+['"]/i.test(codeGs)) {
    findings.push({
      id: 'AUD-HARDCODED-SECRET',
      severity: 'KRITIS',
      category: 'KEAMANAN_LOCK',
      title: 'SPREADSHEET_ID atau PIN Admin ditulis langsung (hardcoded) di kode',
      description: 'Menyimpan ID spreadsheet lama dan ADMIN_PIN plaintext di source code berisiko salah tulis ke database lama dan lemah dari sisi otorisasi.',
      recommendation: 'Hapus link spreadsheet lama, simpan ID baru via PropertiesService, dan ganti PIN dengan RBAC berbasis email Google Workspace (DB_User_Role).',
    });
  }

  // Detect single huge CacheService payload
  if (/CacheService\.getScriptCache\(\)[\s\S]{0,400}JSON\.stringify\(payload\)/i.test(codeGs)) {
    findings.push({
      id: 'AUD-CACHE-LIMIT',
      severity: 'PERINGATAN',
      category: 'PERFORMA_LAMBAT',
      title: 'CacheService 1-key untuk seluruh tabel berisiko melewati batas 100KB',
      description: 'Menyatukan 9 sheet dalam satu cache.put() akan diam-diam gagal saat data bertambah dan memaksa scan ulang spreadsheet di perangkat HP.',
      recommendation: 'Gunakan pembacaan terarah per modul dengan pagination dan cache khusus master referensi ringan.',
    });
  }

  // Detect destructive deleteRow without archive/audit log
  if (/\.deleteRow\(/i.test(codeGs)) {
    findings.push({
      id: 'AUD-DESTRUCTIVE-DELETE',
      severity: 'PERINGATAN',
      category: 'RISIKO_PK_NOPOL',
      title: 'Operasi deleteRow() permanen tanpa soft-archive & audit log',
      description: 'Menghapus baris langsung menghilangkan jejak historis transaksi dan menggeser indeks baris.',
      recommendation: 'Gunakan flag is_archived = true dan catat setiap penghapusan/arsip ke DB_Audit_Log.',
    });
  }

  if (getDataRangeMatches.length > 2) {
    findings.push({
      id: 'AUD-SLOW-READ',
      severity: 'PERINGATAN',
      category: 'PERFORMA_LAMBAT',
      title: `${getDataRangeMatches.length} pembacaan sheet penuh terdeteksi`,
      description: 'Membaca seluruh sheet setiap kali halaman dibuka membuat loading di browser HP lambat.',
      recommendation: 'Gunakan pembacaan terarah per modul, CacheService untuk referensi, dan pagination.',
    });
  }

  if (loopAppendMatches.length > 0 || forEachAppendMatches.length > 0 || cellSetValueLoops.length > 0) {
    findings.push({
      id: 'AUD-SLOW-WRITE',
      severity: 'PERINGATAN',
      category: 'PERFORMA_LAMBAT',
      title: 'Penulisan baris/sel satu per satu di dalam loop terdeteksi',
      description: 'Menulis appendRow() atau setValue() berulang di dalam loop memicu kuota I/O dan memperlambat waktu simpan.',
      recommendation: 'Gunakan batch write range.setValues(matrix) untuk rincian servis, migrasi, dan sinkronisasi.',
    });
  }

  if (codeGs.trim().length > 0 && !codeGs.includes('LockService')) {
    findings.push({
      id: 'AUD-NO-LOCK',
      severity: 'KRITIS',
      category: 'KEAMANAN_LOCK',
      title: 'LockService tidak ditemukan pada operasi tulis',
      description: 'Petugas lapangan yang menyimpan ceklis secara bersamaan berisiko menimpa baris atau membuat ID ganda.',
      recommendation: 'Bungkus seluruh transaksi tulis dengan LockService.getScriptLock().',
    });
  }

  if (codeGs.trim().length > 0 && !codeGs.includes('Utilities.formatDate') && !codeGs.includes('toISOString')) {
    findings.push({
      id: 'AUD-DATE-FMT',
      severity: 'PERINGATAN',
      category: 'FORMAT_TANGGAL_ANGKA',
      title: 'Normalisasi format tanggal belum konsisten',
      description: 'Objek Date Google Sheets sering berubah saat diserialisasi melalui google.script.run.',
      recommendation: 'Selalu konversi tanggal ke string ISO YYYY-MM-DD dengan timezone Asia/Jakarta.',
    });
  }

  if (/nopol|nomor_polisi/i.test(codeGs) && !/vehicle_id|id_kendaraan/i.test(codeGs)) {
    findings.push({
      id: 'AUD-PK-NOPOL',
      severity: 'KRITIS',
      category: 'RISIKO_PK_NOPOL',
      title: 'Identitas kendaraan masih bergantung pada Nomor Polisi',
      description: 'Menggunakan nomor polisi sebagai primary key memutus riwayat servis & pajak saat mutasi atau perpanjangan 5 tahunan.',
      recommendation: 'Gunakan vehicle_id permanen (VH-2026-XXXX) di DB_Master_Kendaraan dan seluruh transaksi.',
    });
  }

  // Parse pasted sheet headers (Format: "SheetName: col1, col2, col3" or real 9 legacy sheets from Code_8a08e236.gs)
  const defaultLegacySheets = [
    { sheetName: 'GA_Master_Kendaraan', columns: ['Nopol_Aktif', 'Nopol_Lama', 'Nama_PT', 'Kategori_Unit', 'Merk_Tipe', 'Tahun', 'Vendor_Karoseri', 'Lokasi_Penempatan', 'Status_Unit', 'Nama_Pemegang_PIC', 'Posisi_BPKB', 'Status_Distribusi', 'Lokasi_Fisik', 'KM_Terkini', 'Kunci_Cadangan'] },
    { sheetName: 'GA_Ceklis_Aktual', columns: ['ID_Ceklis', 'Tanggal_Cek', 'Nopol_Aktif', 'Lokasi_Aktual', 'Status_Operasional', 'Cek_Lokasi', 'Cek_Fisik_Kondisi', 'Cek_Kelengkapan', 'KM_Aktual', 'Petugas_Cek', 'Status_Kesesuaian', 'Catatan_Temuan'] },
    { sheetName: 'GA_Log_KM', columns: ['ID_Log_KM', 'Tanggal_Update', 'Nopol_Aktif', 'KM_Sebelumnya', 'KM_Baru', 'Selisih_KM', 'Sumber_Menu', 'Petugas', 'Catatan'] },
    { sheetName: 'GA_Legalitas_Dokumen', columns: ['ID_Legalitas', 'Nopol_Aktif', 'Vendor_Asuransi', 'Tgl_STNK_Tahunan', 'Tgl_Nopol_5_Tahunan', 'Tgl_KIR', 'Tgl_Asuransi', 'Biaya_STNK', 'Biaya_Pajak', 'Akumulasi_Budget', 'Permintaan_Dana'] },
    { sheetName: 'GA_Servis_dan_Ganti_Oli', columns: ['ID_Servis', 'Tanggal_Servis', 'Nopol_Aktif', 'Kategori_Perawatan', 'KM_Saat_Ini', 'Target_KM_Berikutnya', 'Target_Tgl_Ganti_Oli_Berikutnya', 'Status_Jadwal', 'Bengkel', 'Total_Biaya'] },
    { sheetName: 'GA_Detail_Servis', columns: ['ID_Detail', 'ID_Servis', 'Tanggal_Servis', 'Nopol_Aktif', 'KM_Wkt_Service', 'Uraian_Pekerjaan', 'Sparepart_Diganti', 'Jumlah', 'Merk_Type', 'Harga_Satuan', 'Harga', 'Keterangan'] },
    { sheetName: 'GA_Case_Kendaraan', columns: ['ID_Case', 'Tanggal_Kejadian', 'Nopol_Aktif', 'PIC_Driver', 'Jenis_Case', 'Jalur_Penanganan', 'Kronologi', 'Bengkel_Tujuan', 'Estimasi_Biaya', 'Status_Case'] },
    { sheetName: 'GA_Peminjaman_Spare', columns: ['ID_Pinjam', 'Tanggal_Mulai', 'Tanggal_Kembali', 'Nopol_Spare', 'Lokasi_Asal_Spare', 'Nopol_Digantikan', 'Lokasi_Tujuan', 'PIC_Peminjam', 'KM_Keluar', 'KM_Kembali', 'Status_Pinjam', 'Keterangan'] },
    { sheetName: 'HR_Dashboard_SOON', columns: ['Evaluasi Dapur (2 Mingguan)', 'Tracking Case MBG', 'Notulensi Meeting Direksi'] },
  ];

  const detectedSheets: { sheetName: string; columns: string[]; mappedTarget: string }[] = [];
  const lines = sheetHeadersText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length > 0) {
    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const name = line.slice(0, colonIdx).trim();
        const cols = line
          .slice(colonIdx + 1)
          .split(/[,\t|]/)
          .map((c) => c.trim())
          .filter(Boolean);
        const mapped =
          DB_SCHEMA_SPECS.find((s) => name.toLowerCase().includes(s.sheetName.replace('DB_', '').toLowerCase().split('_')[0]))
            ?.sheetName || 'Evaluasi Manual';
        detectedSheets.push({ sheetName: name, columns: cols, mappedTarget: mapped });
      }
    }
  }

  if (detectedSheets.length === 0) {
    for (const s of defaultLegacySheets) {
      detectedSheets.push({
        sheetName: s.sheetName,
        columns: s.columns,
        mappedTarget:
          s.sheetName === 'HR_Dashboard_SOON'
            ? 'HRGA Staging / DB_Config'
            : s.sheetName === 'GA_Legalitas_Dokumen'
            ? 'DB_Legalitas + DB_Pajak_Kendaraan'
            : s.sheetName === 'GA_Ceklis_Aktual'
            ? 'DB_Pemeriksaan_Aktual + DB_Riwayat_Kunci'
            : s.sheetName.replace('GA_', 'DB_'),
      });
    }
  }

  if (codeGs.trim().length === 0 && indexHtml.trim().length === 0) {
    findings.push({
      id: 'AUD-READY-INPUT',
      severity: 'INFO',
      category: 'HEADER_TIDAK_SESUAI',
      title: 'Menunggu tempelan kode Code.gs / Index.html lama',
      description:
        'Audit awal menampilkan daftar periksa struktural untuk 9 sheet lama. Tempelkan isi Code.gs, Index.html, dan header sheet lama Anda untuk analisis mendalam per baris fungsi.',
      recommendation: 'Tempelkan kode pada editor audit lalu klik Jalankan Audit Lengkap.',
    });
  }

  const criticalCount = findings.filter((f) => f.severity === 'KRITIS').length;
  return {
    analyzedAt: new Date().toISOString(),
    detectedFunctions,
    duplicateFunctions,
    unusedFunctions,
    slowPatternsCount,
    detectedSheets,
    findings,
    readinessScoreLabel:
      criticalCount > 0 ? `Perlu Refaktor (${criticalCount} temuan kritis)` : 'Siap Dimigrasi Terkontrol',
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.use('/api', (req, res, next) => {
    const originHeader = String(req.headers.origin || '').trim();
    if (originHeader) {
      const normalizedOrigin = normalizeHttpOrigin(originHeader);
      const selfOrigin = getValidatedRequestOrigin(req);
      const isAllowed =
        Boolean(normalizedOrigin) &&
        (normalizedOrigin === selfOrigin ||
          ALLOWED_CORS_ORIGINS.has(normalizedOrigin) ||
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(normalizedOrigin));
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
      if (req.method === 'OPTIONS') {
        res.status(isAllowed ? 204 : 403).end();
        return;
      }
    }
    next();
  });

  app.get('/api/health', async (req, res) => {
    const syncSnapshot = getSyncStatusSnapshot();
    const firestoreNet = await checkFirestoreReachability();
    res.json({
      ok: true,
      service: 'Fleet & HRGA Management Portal 2026',
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
      dataVersion: syncSnapshot.dataVersion,
      isFreshServerBoot: syncSnapshot.isFreshServerBoot,
      publicAppUrl: resolvePublicAppUrl(req),
      persistence: {
        localDiskLoaded: SERVER_LOADED_FROM_DISK,
        hasBeenHydrated,
        gasWebhookConfigured: syncSnapshot.gasWebhookConfigured,
        envAuthSecretSet: Boolean(String(process.env.PORTAL_AUTH_SECRET || '').trim()),
        envDeveloperPasscodeSet: Boolean(String(process.env.DEVELOPER_PASSCODE || '').trim()),
      },
      firestore: {
        configured: Boolean(FIREBASE_PROJECT_ID && FIREBASE_DATABASE_ID),
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIREBASE_DATABASE_ID,
        authDomain: FIREBASE_AUTH_DOMAIN,
        reachable: firestoreNet.reachable,
        latencyMs: firestoreNet.latencyMs,
        syncMode: 'client_firebase_id_token_and_optional_gas_boot',
        lastCloudSyncedVersion: syncSnapshot.lastCloudSyncedVersion,
        lastCloudSyncedAt: syncSnapshot.lastCloudSyncedAt,
        pendingCloudChangesCount: syncSnapshot.pendingCloudChangesCount,
      },
    });
  });

  const serveManifest = (_req: express.Request, res: express.Response) => {
    const appBrandName =
      sanitize(db.configs.find((c) => c.config_key === 'APP_BRAND_NAME')?.config_value) ||
      'Fleet & HRGA Management Portal 2026';
    const rawLogo = String(db.configs.find((c) => c.config_key === 'APP_LOGO_DATA_URL')?.config_value || '').trim();
    const customPngMatch = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.test(rawLogo);

    const icons: Array<{ src: string; sizes: string; type: string; purpose: string }> = [
      { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ];
    if (customPngMatch) {
      icons.unshift({ src: '/api/branding/favicon', sizes: 'any', type: 'image/png', purpose: 'any' });
    }

    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.json({
      id: '/',
      name: appBrandName,
      short_name: makePwaShortName(appBrandName),
      description:
        'Portal operasional manajemen armada kendaraan, pemeriksaan kunci & STNK lapangan, operasional perawatan, legalitas pajak, dan case umum HRGA.',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      lang: 'id',
      theme_color: '#1d4ed8',
      background_color: '#f8fafc',
      icons,
    });
  };

  app.get('/manifest.webmanifest', serveManifest);
  app.get('/manifest.json', serveManifest);

  const serveFavicon = (_req: express.Request, res: express.Response) => {
    const rawLogo = String(db.configs.find((c) => c.config_key === 'APP_LOGO_DATA_URL')?.config_value || '').trim();
    const dataMatch = rawLogo.match(/^data:image\/(png|jpeg|webp|svg\+xml)(?:;charset=[^;]+)?;base64,([A-Za-z0-9+/=]+)$/);
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (dataMatch) {
      const mime = `image/${dataMatch[1]}`;
      const buf = Buffer.from(dataMatch[2], 'base64');
      if (dataMatch[1] === 'svg+xml') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
      }
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
      return;
    }

    if (/^https:\/\/[^\s<>]+$/.test(rawLogo)) {
      res.redirect(302, rawLogo);
      return;
    }

    const defaultSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2563EB"/><path d="M14 22h22v18H14zM36 28h10l4 5v7H36z" fill="none" stroke="#ffffff" stroke-width="3.5" stroke-linejoin="round"/><circle cx="22" cy="44" r="4" fill="#ffffff"/><circle cx="43" cy="44" r="4" fill="#ffffff"/></svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    res.send(defaultSvg);
  };

  app.get('/api/branding/favicon', serveFavicon);
  app.get('/favicon.ico', serveFavicon);

  app.get('/api/auth/status', async (req, res) => {
    await ensureBootRestored();
    const waDigits = normalizeWhatsappDigits(
      db.configs.find((c) => c.config_key === 'HRGA_WHATSAPP_NUMBER')?.config_value || ''
    );
    const appBrandName =
      sanitize(db.configs.find((c) => c.config_key === 'APP_BRAND_NAME')?.config_value) || 'Fleet & HRGA 2026';
    const rawLogo = String(db.configs.find((c) => c.config_key === 'APP_LOGO_DATA_URL')?.config_value || '').trim();
    const appLogoUrl = isValidLogoUrl(rawLogo) ? rawLogo : '';
    const publicAppUrl = resolvePublicAppUrl(req);
    const syncSnapshot = getSyncStatusSnapshot();
    res.json({
      needsDeveloperSetup: needsDeveloperSetup(),
      developerPasscodeEnvSet: Boolean(String(process.env.DEVELOPER_PASSCODE || '').trim()),
      hrgaWhatsappConfigured: waDigits.length >= 10,
      userCount: db.users.filter((u) => u.is_active).length,
      appBrandName,
      appLogoUrl,
      publicAppUrl,
      isFreshServerBoot: syncSnapshot.isFreshServerBoot,
    });
  });

  app.post('/api/auth/setup-developer', (req, res) => {
    if (!needsDeveloperSetup()) {
      res.status(409).json({ error: 'Akun Developer sudah diaktivasi sebelumnya. Silakan masuk dengan username & password.' });
      return;
    }
    const username = sanitize(req.body.username || 'developer').toLowerCase().replace(/\s+/g, '');
    const nama = sanitize(req.body.nama_lengkap || 'Developer System Fleet');
    const email = sanitize(req.body.email || 'developer@perusahaan.co.id').toLowerCase();
    const password = String(req.body.password || '');

    if (username.length < 3) {
      res.status(400).json({ error: 'Username minimal 3 karakter.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password minimal 6 karakter.' });
      return;
    }

    let devUser = db.users.find((u) => u.role === 'DEVELOPER');
    const nowIso = new Date().toISOString();
    if (!devUser) {
      devUser = {
        user_id: 'USR-001',
        username,
        email,
        nama_lengkap: nama,
        role: 'DEVELOPER',
        unit_kerja: 'IT & System Admin',
        is_active: true,
        updated_at: nowIso,
      };
      db.users.unshift(devUser);
    } else {
      devUser.username = username;
      devUser.nama_lengkap = nama;
      devUser.email = email;
      devUser.is_active = true;
      devUser.updated_at = nowIso;
    }

    authStore.credentials[devUser.user_id] = hashPassword(password);
    authStore.developerClaimed = true;
    saveAuthStore();

    const token = signSessionToken(devUser);
    recordLoginHistory(devUser);
    appendAudit({ email: devUser.email, role: devUser.role }, 'CREATE', 'DB_User_Role', devUser.user_id, `Aktivasi awal akun Developer (${devUser.username})`);
    savePortalDb(false, true);

    res.status(201).json({
      token,
      user: {
        user_id: devUser.user_id,
        username: devUser.username,
        email: devUser.email,
        nama_lengkap: devUser.nama_lengkap,
        role: devUser.role,
        unit_kerja: devUser.unit_kerja,
      },
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    await ensureBootRestored();

    if (needsDeveloperSetup() && GAS_WEBAPP_URL) {
      await pullFromGasBridgeOnBoot(true);
    }
    if (needsDeveloperSetup()) {
      res.status(409).json({ error: 'Akun Developer belum diaktivasi. Lengkapi formulir aktivasi awal terlebih dahulu.' });
      return;
    }

    const identifier = sanitize(req.body?.username).toLowerCase();
    const password = String(req.body?.password || '');
    if (!identifier || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const findUserByIdentifier = () =>
      db.users.find(
        (u) =>
          String(u.username || '').toLowerCase() === identifier ||
          String(u.email || '').toLowerCase() === identifier
      );

    let user = findUserByIdentifier();
    if (!user && GAS_WEBAPP_URL) {
      await pullFromGasBridgeOnBoot(true);
      user = findUserByIdentifier();
    }
    if (!user) {
      res.status(401).json({ error: 'Username atau password tidak sesuai.' });
      return;
    }
    if (!user.is_active) {
      res.status(403).json({
        error: `Akun @${user.username} berstatus Nonaktif. Minta Developer klik tombol Aktifkan di menu Pengaturan & Akses.`,
      });
      return;
    }

    let storedHash = authStore.credentials[user.user_id];
    const envDevPass = String(process.env.DEVELOPER_PASSCODE || '').trim();
    if (!storedHash && !(user.role === 'DEVELOPER' && envDevPass) && GAS_WEBAPP_URL) {
      await pullFromGasBridgeOnBoot(true);
      user = findUserByIdentifier() || user;
      storedHash = authStore.credentials[user.user_id];
    }

    let valid = false;

    if (storedHash) {
      valid = verifyPassword(password, storedHash);
    } else if (user.role === 'DEVELOPER' && envDevPass) {
      valid = verifyTimingSafeEqualStrings(password, envDevPass);
    }

    if (!valid) {
      const freshBoot = getSyncStatusSnapshot().isFreshServerBoot;
      res.status(401).json({
        error: !storedHash && user.role !== 'DEVELOPER'
          ? freshBoot
            ? 'Server baru menyala ulang dan data password belum dipulihkan dari Cloud Database. Minta Developer membuka portal dengan Google Admin (atau aktifkan GAS_WEBAPP_URL) lalu coba masuk ulang.'
            : 'Akun ini belum diberi password oleh Developer. Hubungi Developer untuk menyetel password.'
          : 'Username atau password tidak sesuai.',
      });
      return;
    }

    const token = signSessionToken(user);
    recordLoginHistory(user);
    res.json({
      token,
      user: {
        user_id: user.user_id,
        username: user.username,
        email: user.email,
        nama_lengkap: user.nama_lengkap,
        role: user.role,
        unit_kerja: user.unit_kerja,
      },
    });
  });

  app.post('/api/auth/google-developer-login', async (req, res) => {
    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken) {
      res.status(400).json({ error: 'Token Google tidak disertakan.' });
      return;
    }

    try {
      const verified = await verifyFirebaseGoogleIdToken(idToken);
      if (verified.email !== AUTHORIZED_CLOUD_ADMIN_EMAIL) {
        res.status(403).json({
          error: `Akun Google ${verified.email} bukan admin Developer resmi (${AUTHORIZED_CLOUD_ADMIN_EMAIL}).`,
        });
        return;
      }

      let devUser = db.users.find((u) => u.role === 'DEVELOPER');
      const nowIso = new Date().toISOString();
      const wasSetupNeeded = needsDeveloperSetup();
      if (!devUser) {
        devUser = {
          user_id: 'USR-001',
          username: 'developer',
          email: verified.email,
          nama_lengkap: verified.name || 'Developer System Fleet',
          role: 'DEVELOPER',
          unit_kerja: 'IT & System Admin',
          is_active: true,
          updated_at: nowIso,
        };
        db.users.unshift(devUser);
      } else {
        devUser.is_active = true;
        if (!devUser.email || devUser.email === 'developer@perusahaan.co.id') {
          devUser.email = verified.email;
        }
        devUser.updated_at = nowIso;
      }

      authStore.developerClaimed = true;
      saveAuthStore();
      if (wasSetupNeeded) {
        appendAudit(
          { email: verified.email, role: 'DEVELOPER' },
          'CREATE',
          'DB_User_Role',
          devUser.user_id,
          `Aktivasi & masuk cepat Developer via Google (${verified.email})`
        );
      }
      savePortalDb(false, true);

      const token = signSessionToken(devUser);
      recordLoginHistory(devUser);
      res.json({
        token,
        user: {
          user_id: devUser.user_id,
          username: devUser.username,
          email: devUser.email,
          nama_lengkap: devUser.nama_lengkap,
          role: devUser.role,
          unit_kerja: devUser.unit_kerja,
        },
      });
    } catch (err: any) {
      res.status(401).json({ error: err?.message || 'Verifikasi Google Developer gagal.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokedTokens.add(token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    res.json({
      user: {
        user_id: ctx.user_id,
        username: ctx.username,
        email: ctx.email,
        nama_lengkap: ctx.name,
        role: ctx.role,
        unit_kerja: ctx.unit_kerja,
      },
    });
  });

  app.get('/api/driver/summary', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA', 'DRIVER']);
    if (!ctx) return;
    const hrgaWhatsappNumber = normalizeWhatsappDigits(
      db.configs.find((c) => c.config_key === 'HRGA_WHATSAPP_NUMBER')?.config_value || ''
    );
    res.json({
      hrgaWhatsappNumber,
      vehicles: db.vehicles.filter((v) => !v.is_archived),
      cases: db.cases,
      loans: db.loans,
    });
  });

  app.post('/api/portal/hydrate', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const source = sanitize(req.body?.source || 'GOOGLE_SHEETS').toUpperCase();
    const payload = req.body?.data || req.body || {};
    applyHydratedSnapshot(payload, source !== 'FIRESTORE');

    const nowIso = new Date().toISOString();
    if (source === 'FIRESTORE') {
      appendAudit(ctx, 'MIGRATE', 'CLOUD_FIRESTORE', 'HYDRATE', 'Pulihkan data portal dari Cloud Database permanen (Firestore)');
      syncState.lastCloudSyncedVersion = syncState.dataVersion;
      syncState.lastCloudSyncedAt = nowIso;
      syncState.lastCloudSyncedBy = ctx.username || ctx.email;
    } else {
      appendAudit(ctx, 'MIGRATE', 'GOOGLE_SHEETS', 'HYDRATE', 'Tarik & muat data portal dari DB_FLEET_HRGA_2026');
      syncState.lastSheetSyncedVersion = syncState.dataVersion;
      syncState.lastSyncedAt = nowIso;
      syncState.lastSyncedBy = ctx.username || ctx.email;
    }
    saveSyncState();
    savePortalDb(true);
    res.json({ ok: true, vehiclesCount: db.vehicles.length, casesCount: db.cases.length, syncStatus: getSyncStatusSnapshot() });
  });

  app.post('/api/portal/mark-cloud-synced', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER']);
    if (!ctx) return;

    const requestedVersion = Number(req.body?.syncedVersion);
    const targetVersion = Number.isFinite(requestedVersion)
      ? Math.max(Math.min(requestedVersion, syncState.dataVersion), syncState.lastCloudSyncedVersion)
      : syncState.dataVersion;

    syncState.lastCloudSyncedVersion = targetVersion;
    syncState.lastCloudSyncedAt = new Date().toISOString();
    syncState.lastCloudSyncedBy = ctx.username || ctx.email;
    saveSyncState();
    res.json(getSyncStatusSnapshot());
  });

  app.get('/api/portal/cloud-credentials', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER']);
    if (!ctx) return;
    res.json({ credentials: authStore.credentials });
  });

  app.get('/api/portal/export-snapshot', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER']);
    if (!ctx) return;
    res.json({
      exportedAt: new Date().toISOString(),
      exportedBy: ctx.username,
      app: 'Fleet & HRGA Management Portal 2026',
      data: db,
    });
  });

  app.post('/api/portal/import-snapshot', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER']);
    if (!ctx) return;
    const payload = req.body?.data || req.body || {};
    if (!Array.isArray(payload.vehicles)) {
      res.status(400).json({ error: 'Format file backup snapshot tidak valid (harus berisi array vehicles).' });
      return;
    }
    applyHydratedSnapshot(payload, false);
    appendAudit(ctx, 'MIGRATE', 'PORTAL_BACKUP', 'RESTORE_JSON', `Pulihkan snapshot JSON (${db.vehicles.length} armada)`);
    savePortalDb();
    res.json({ ok: true, vehiclesCount: db.vehicles.length, syncStatus: getSyncStatusSnapshot() });
  });

  app.get('/api/portal/sync-status', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;
    res.json(getSyncStatusSnapshot());
  });

  app.post('/api/portal/spreadsheet-target', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER']);
    if (!ctx) return;

    const spreadsheetId = sanitize(req.body.spreadsheetId);
    const rawUrl = sanitize(req.body.spreadsheetUrl);
    const safeUrl = rawUrl && rawUrl.startsWith('https://docs.google.com/') ? rawUrl : '';

    upsertPortalConfig(
      'TARGET_SPREADSHEET_ID',
      spreadsheetId,
      'ID Google Spreadsheet DB_FLEET_HRGA_2026 aktif untuk sinkronisasi otomatis',
      ctx.username
    );
    if (safeUrl || req.body.spreadsheetUrl === '') {
      upsertPortalConfig(
        'TARGET_SPREADSHEET_URL',
        safeUrl,
        'URL Google Spreadsheet DB_FLEET_HRGA_2026 aktif',
        ctx.username
      );
    }
    savePortalDb();
    res.json(getSyncStatusSnapshot());
  });

  app.post('/api/portal/mark-sheet-synced', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const requestedVersion = Number(req.body.syncedVersion);
    const targetVersion = Number.isFinite(requestedVersion)
      ? Math.max(Math.min(requestedVersion, syncState.dataVersion), syncState.lastSheetSyncedVersion)
      : syncState.dataVersion;

    syncState.lastSheetSyncedVersion = targetVersion;
    syncState.lastSyncedAt = new Date().toISOString();
    syncState.lastSyncedBy = ctx.username || ctx.email;
    saveSyncState();

    const spreadsheetId = sanitize(req.body.spreadsheetId);
    const rawUrl = sanitize(req.body.spreadsheetUrl);
    if (spreadsheetId) {
      upsertPortalConfig(
        'TARGET_SPREADSHEET_ID',
        spreadsheetId,
        'ID Google Spreadsheet DB_FLEET_HRGA_2026 aktif untuk sinkronisasi otomatis',
        ctx.username
      );
    }
    if (rawUrl && rawUrl.startsWith('https://docs.google.com/')) {
      upsertPortalConfig(
        'TARGET_SPREADSHEET_URL',
        rawUrl,
        'URL Google Spreadsheet DB_FLEET_HRGA_2026 aktif',
        ctx.username
      );
    }
    if (spreadsheetId || rawUrl) {
      savePortalDb();
    }

    res.json(getSyncStatusSnapshot());
  });

  app.get('/api/portal/bootstrap', (req, res) => {
    const caller = requireAuth(req, res);
    if (!caller) return;
    res.json({
      caller,
      dashboard: computeDashboardSummary(),
      references: db.references.filter((r) => r.is_active),
      configs: db.configs,
      recentInspections: db.inspections.slice(0, 5),
      upcomingTaxes: db.taxes.filter((t) => t.status_permintaan_dana !== 'Sudah Dibayar').slice(0, 5),
      upcomingServices: db.services.filter((s) => s.status_servis !== 'Selesai').slice(0, 5),
    });
  });

  app.get('/api/vehicles', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const query = sanitize(req.query.q).toLowerCase();
    const keyFilter = sanitize(req.query.keyStatus || 'ALL');
    const opFilter = sanitize(req.query.opStatus || 'ALL');
    const page = Math.max(Number(req.query.page || 1), 1);
    const pageSize = Math.min(Math.max(Number(req.query.pageSize || 12), 1), 500);

    const filtered = db.vehicles.filter((v) => {
      if (v.is_archived) return false;
      if (keyFilter !== 'ALL' && v.status_kunci_cadangan !== keyFilter) return false;
      if (opFilter !== 'ALL' && v.status_operasional !== opFilter) return false;
      if (!query) return true;
      return (
        v.vehicle_id.toLowerCase().includes(query) ||
        v.kode_aset.toLowerCase().includes(query) ||
        v.nomor_polisi.toLowerCase().includes(query) ||
        String(v.nopol_lama || '').toLowerCase().includes(query) ||
        String(v.nama_pt || '').toLowerCase().includes(query) ||
        v.merk_tipe.toLowerCase().includes(query) ||
        v.pic_nama.toLowerCase().includes(query) ||
        v.lokasi_penempatan.toLowerCase().includes(query) ||
        String(v.vendor_karoseri || '').toLowerCase().includes(query)
      );
    });

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    res.json({
      items: filtered.slice(start, start + pageSize),
      total,
      page,
      pageSize,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
      allCompact: db.vehicles
        .filter((v) => !v.is_archived)
        .map((v) => ({
          vehicle_id: v.vehicle_id,
          nomor_polisi: v.nomor_polisi,
          merk_tipe: v.merk_tipe,
          lokasi_penempatan: v.lokasi_penempatan,
          pic_nama: v.pic_nama,
          status_kunci_cadangan: v.status_kunci_cadangan,
          lokasi_stnk: v.lokasi_stnk,
          km_terakhir: v.km_terakhir,
        })),
    });
  });

  app.post('/api/vehicles', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const nopol = sanitize(req.body.nomor_polisi).toUpperCase();
    const merkTipe = sanitize(req.body.merk_tipe);
    if (!nopol || !merkTipe) {
      res.status(400).json({ error: 'Nomor polisi dan merk/tipe kendaraan wajib diisi.' });
      return;
    }

    const dup = db.vehicles.find(
      (v) => !v.is_archived && v.nomor_polisi.replace(/\s+/g, '') === nopol.replace(/\s+/g, '')
    );
    if (dup) {
      res.status(409).json({ error: `Kendaraan dengan nomor polisi ${nopol} sudah terdaftar (${dup.vehicle_id}).` });
      return;
    }

    const maxVehSeq = db.vehicles.reduce((max, v) => {
      const m = String(v.vehicle_id || '').match(/VH-2026-(\d+)/i);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const maxAssetSeq = db.vehicles.reduce((max, v) => {
      const m = String(v.kode_aset || '').match(/AST-GA-(\d+)/i);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const newId = `VH-2026-${String(Math.max(maxVehSeq, db.vehicles.length) + 1).padStart(4, '0')}`;
    const autoAssetCode = `AST-GA-${String(Math.max(maxAssetSeq, db.vehicles.length) + 1).padStart(3, '0')}`;
    const nowIso = new Date().toISOString();
    const newVehicle: VehicleMaster = {
      vehicle_id: newId,
      kode_aset: sanitize(req.body.kode_aset) || autoAssetCode,
      nomor_polisi: nopol,
      nopol_lama: sanitize(req.body.nopol_lama).toUpperCase(),
      nama_pt: sanitize(req.body.nama_pt) || 'PT GII',
      no_rangka: sanitize(req.body.no_rangka),
      no_mesin: sanitize(req.body.no_mesin),
      merk_tipe: merkTipe,
      jenis_kendaraan: sanitize(req.body.jenis_kendaraan) || 'Mobil Operasional',
      tahun_pembuatan: Number(req.body.tahun_pembuatan || 2024),
      vendor_karoseri: sanitize(req.body.vendor_karoseri),
      kapasitas: sanitize(req.body.kapasitas),
      lokasi_penempatan: sanitize(req.body.lokasi_penempatan) || 'Sunbiz Porong',
      lokasi_fisik: sanitize(req.body.lokasi_fisik) || sanitize(req.body.lokasi_penempatan) || 'Sunbiz Porong',
      status_distribusi: sanitize(req.body.status_distribusi) || 'Terkirim / Aktif di Dapur',
      posisi_bpkb: sanitize(req.body.posisi_bpkb) || 'Kantor',
      pic_nama: sanitize(req.body.pic_nama) || '-',
      pic_jabatan: sanitize(req.body.pic_jabatan) || '-',
      status_operasional: (sanitize(req.body.status_operasional) || 'Aktif') as VehicleMaster['status_operasional'],
      status_kunci_cadangan: (sanitize(req.body.status_kunci_cadangan) || 'Belum diperiksa') as SpareKeyStatus,
      lokasi_stnk: (sanitize(req.body.lokasi_stnk) || 'Tidak Diketahui') as StnkLocation,
      km_terakhir: Math.max(Number(req.body.km_terakhir || 0), 0),
      tgl_periksa_terakhir: '',
      is_archived: false,
      updated_at: nowIso,
    };

    db.vehicles.unshift(newVehicle);
    appendAudit(ctx, 'CREATE', 'DB_Master_Kendaraan', newId, `Tambah kendaraan baru ${nopol} (${merkTipe})`);
    savePortalDb();
    res.status(201).json(newVehicle);
  });

  app.post('/api/vehicles/import', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const rawRows = Array.isArray(req.body?.vehicles) ? req.body.vehicles : [];
    const mode = req.body?.mode === 'skip_existing' ? 'skip_existing' : 'upsert';
    if (rawRows.length === 0) {
      res.status(400).json({ error: 'Tidak ada data kendaraan yang dikirim untuk diimpor.' });
      return;
    }
    if (rawRows.length > 500) {
      res.status(400).json({ error: 'Maksimal 500 unit kendaraan per sekali unggah file.' });
      return;
    }

    const validOpStatuses: VehicleMaster['status_operasional'][] = [
      'Aktif',
      'Standby Pool',
      'Bengkel',
      'Bermasalah',
      'Cadangan',
      'Nonaktif',
    ];
    const validKeyStatuses: SpareKeyStatus[] = [
      'Tersedia',
      'Tidak tersedia',
      'Dalam proses pengadaan',
      'Hilang',
      'Belum diperiksa',
    ];
    const validStnkLocs: StnkLocation[] = ['Kantor', 'Manajemen', 'SPPI', 'Dibawa Unit', 'Tidak Diketahui'];

    let maxVehSeq = db.vehicles.reduce((max, v) => {
      const m = String(v.vehicle_id || '').match(/VH-2026-(\d+)/i);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    let maxAssetSeq = db.vehicles.reduce((max, v) => {
      const m = String(v.kode_aset || '').match(/(?:AST-GA|GA)-(\d+)/i);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);

    const existingLocSet = new Set(
      db.references.filter((r) => r.kategori === 'LOKASI_PENEMPATAN').map((r) => r.nilai.toLowerCase())
    );

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const nowIso = new Date().toISOString();

    for (const raw of rawRows) {
      const nopol = sanitize(raw?.nomor_polisi).toUpperCase().slice(0, 32);
      const merkTipe = sanitize(raw?.merk_tipe).slice(0, 160);
      if (!nopol || !merkTipe) {
        skippedCount++;
        continue;
      }

      const normNopol = nopol.replace(/\s+/g, '');
      const rawId = sanitize(raw?.vehicle_id).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);

      const existing = db.vehicles.find(
        (v) =>
          !v.is_archived &&
          ((rawId && v.vehicle_id.toLowerCase() === rawId.toLowerCase()) ||
            v.nomor_polisi.replace(/\s+/g, '') === normNopol)
      );

      const reqStatusOp = sanitize(raw?.status_operasional) as VehicleMaster['status_operasional'];
      const statusOp: VehicleMaster['status_operasional'] = validOpStatuses.includes(reqStatusOp)
        ? reqStatusOp
        : 'Aktif';
      const lokasiPenempatan = sanitize(raw?.lokasi_penempatan).slice(0, 120) || 'Sunbiz Porong';

      if (lokasiPenempatan && !existingLocSet.has(lokasiPenempatan.toLowerCase())) {
        existingLocSet.add(lokasiPenempatan.toLowerCase());
        db.references.push({
          ref_id: `REF-${String(db.references.length + 1).padStart(2, '0')}`,
          kategori: 'LOKASI_PENEMPATAN',
          nilai: lokasiPenempatan,
          urutan: db.references.length + 1,
          is_active: true,
        });
      }

      if (existing) {
        if (mode === 'skip_existing') {
          skippedCount++;
          continue;
        }
        existing.nomor_polisi = nopol;
        if (raw?.kode_aset) existing.kode_aset = sanitize(raw.kode_aset).slice(0, 64);
        if (raw?.nopol_lama !== undefined) existing.nopol_lama = sanitize(raw.nopol_lama).toUpperCase().slice(0, 32);
        if (raw?.nama_pt) existing.nama_pt = sanitize(raw.nama_pt).slice(0, 120);
        if (raw?.no_rangka) existing.no_rangka = sanitize(raw.no_rangka).slice(0, 64);
        if (raw?.no_mesin) existing.no_mesin = sanitize(raw.no_mesin).slice(0, 64);
        existing.merk_tipe = merkTipe;
        if (raw?.jenis_kendaraan) existing.jenis_kendaraan = sanitize(raw.jenis_kendaraan).slice(0, 80);
        if (raw?.tahun_pembuatan && Number.isFinite(Number(raw.tahun_pembuatan))) {
          existing.tahun_pembuatan = Number(raw.tahun_pembuatan);
        }
        if (raw?.vendor_karoseri !== undefined) existing.vendor_karoseri = sanitize(raw.vendor_karoseri).slice(0, 120);
        if (raw?.kapasitas !== undefined) existing.kapasitas = sanitize(raw.kapasitas).slice(0, 80);
        existing.lokasi_penempatan = lokasiPenempatan;
        existing.lokasi_fisik = sanitize(raw?.lokasi_fisik).slice(0, 120) || lokasiPenempatan;
        if (raw?.status_distribusi) existing.status_distribusi = sanitize(raw.status_distribusi).slice(0, 120);
        if (raw?.posisi_bpkb) existing.posisi_bpkb = sanitize(raw.posisi_bpkb).slice(0, 80);
        if (raw?.pic_nama) existing.pic_nama = sanitize(raw.pic_nama).slice(0, 120);
        if (raw?.pic_jabatan) existing.pic_jabatan = sanitize(raw.pic_jabatan).slice(0, 120);
        if (validOpStatuses.includes(reqStatusOp)) existing.status_operasional = statusOp;
        const reqKey = sanitize(raw?.status_kunci_cadangan) as SpareKeyStatus;
        if (validKeyStatuses.includes(reqKey)) existing.status_kunci_cadangan = reqKey;
        const reqStnk = sanitize(raw?.lokasi_stnk) as StnkLocation;
        if (validStnkLocs.includes(reqStnk)) existing.lokasi_stnk = reqStnk;
        if (raw?.km_terakhir !== undefined && Number.isFinite(Number(raw.km_terakhir)) && Number(raw.km_terakhir) > 0) {
          existing.km_terakhir = Math.max(existing.km_terakhir, Number(raw.km_terakhir));
        }
        existing.updated_at = nowIso;
        updatedCount++;
      } else {
        maxVehSeq = Math.max(maxVehSeq, db.vehicles.length) + 1;
        maxAssetSeq = Math.max(maxAssetSeq, db.vehicles.length) + 1;
        const idAvailable = rawId.length >= 2 && !db.vehicles.some((v) => v.vehicle_id.toLowerCase() === rawId.toLowerCase());
        const newId = idAvailable ? rawId : `VH-2026-${String(maxVehSeq).padStart(4, '0')}`;
        const kodeAset = sanitize(raw?.kode_aset).slice(0, 64) || (idAvailable ? rawId : `AST-GA-${String(maxAssetSeq).padStart(3, '0')}`);

        const reqKey = sanitize(raw?.status_kunci_cadangan) as SpareKeyStatus;
        const reqStnk = sanitize(raw?.lokasi_stnk) as StnkLocation;
        const tahun = Number(raw?.tahun_pembuatan);

        const created: VehicleMaster = {
          vehicle_id: newId,
          kode_aset: kodeAset,
          nomor_polisi: nopol,
          nopol_lama: sanitize(raw?.nopol_lama).toUpperCase().slice(0, 32),
          nama_pt: sanitize(raw?.nama_pt).slice(0, 120) || 'PT. Gresik Industri Investama',
          no_rangka: sanitize(raw?.no_rangka).slice(0, 64),
          no_mesin: sanitize(raw?.no_mesin).slice(0, 64),
          merk_tipe: merkTipe,
          jenis_kendaraan: sanitize(raw?.jenis_kendaraan).slice(0, 80) || 'Mobil Operasional',
          tahun_pembuatan: Number.isFinite(tahun) && tahun >= 1980 && tahun <= 2035 ? tahun : 2024,
          vendor_karoseri: sanitize(raw?.vendor_karoseri).slice(0, 120) || '-',
          kapasitas: sanitize(raw?.kapasitas).slice(0, 80),
          lokasi_penempatan: lokasiPenempatan,
          lokasi_fisik: sanitize(raw?.lokasi_fisik).slice(0, 120) || lokasiPenempatan,
          status_distribusi: sanitize(raw?.status_distribusi).slice(0, 120) || 'Terkirim / Aktif di Dapur',
          posisi_bpkb: sanitize(raw?.posisi_bpkb).slice(0, 80) || 'Kantor',
          pic_nama: sanitize(raw?.pic_nama).slice(0, 120) || '-',
          pic_jabatan: sanitize(raw?.pic_jabatan).slice(0, 120) || '-',
          status_operasional: statusOp,
          status_kunci_cadangan: validKeyStatuses.includes(reqKey) ? reqKey : 'Belum diperiksa',
          lokasi_stnk: validStnkLocs.includes(reqStnk) ? reqStnk : 'Tidak Diketahui',
          km_terakhir: Math.max(Number(raw?.km_terakhir || 0), 0),
          tgl_periksa_terakhir: '',
          is_archived: false,
          updated_at: nowIso,
        };
        db.vehicles.push(created);
        insertedCount++;

        const noBpkb = sanitize(raw?.no_bpkb).slice(0, 120);
        if (
          noBpkb &&
          noBpkb.toLowerCase() !== 'leasing' &&
          !db.legalities.some((l) => l.vehicle_id === newId && l.jenis_dokumen === 'BPKB')
        ) {
          db.legalities.push({
            legal_id: `LEG-BPKB-${newId}`.slice(0, 64),
            vehicle_id: newId,
            jenis_dokumen: 'BPKB',
            nomor_dokumen: noBpkb,
            vendor_penerbit: created.posisi_bpkb || 'Leasing / Finance',
            tgl_terbit: `${created.tahun_pembuatan}-01-01`,
            tgl_jatuh_tempo: `${created.tahun_pembuatan + 5}-01-01`,
            lokasi_fisik: created.posisi_bpkb || 'Kantor',
            status_dokumen: 'Aktif',
            drive_file_url: '',
            catatan: `${created.nama_pt} · Impor file (${created.nomor_polisi})`,
          });
        }
      }
    }

    appendAudit(
      ctx,
      'MIGRATE',
      'DB_Master_Kendaraan',
      'IMPORT_FILE',
      `Impor file armada (${mode}): ${insertedCount} unit baru, ${updatedCount} diperbarui, ${skippedCount} dilewati`
    );
    savePortalDb();
    res.status(201).json({
      ok: true,
      insertedCount,
      updatedCount,
      skippedCount,
      totalActiveVehicles: db.vehicles.filter((v) => !v.is_archived).length,
    });
  });

  app.patch('/api/vehicles/:id', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const unit = db.vehicles.find((v) => v.vehicle_id === req.params.id);
    if (!unit) {
      res.status(404).json({ error: 'Kendaraan tidak ditemukan.' });
      return;
    }

    if (req.body.is_archived === true) {
      unit.is_archived = true;
      unit.updated_at = new Date().toISOString();
      appendAudit(ctx, 'ARCHIVE', 'DB_Master_Kendaraan', unit.vehicle_id, `Arsipkan unit ${unit.nomor_polisi}`);
      savePortalDb();
      res.json(unit);
      return;
    }

    if (req.body.nomor_polisi) unit.nomor_polisi = sanitize(req.body.nomor_polisi).toUpperCase();
    if (req.body.nopol_lama !== undefined) unit.nopol_lama = sanitize(req.body.nopol_lama).toUpperCase();
    if (req.body.nama_pt !== undefined) unit.nama_pt = sanitize(req.body.nama_pt);
    if (req.body.kode_aset !== undefined) unit.kode_aset = sanitize(req.body.kode_aset);
    if (req.body.merk_tipe !== undefined) unit.merk_tipe = sanitize(req.body.merk_tipe);
    if (req.body.jenis_kendaraan !== undefined) unit.jenis_kendaraan = sanitize(req.body.jenis_kendaraan);
    if (req.body.tahun_pembuatan !== undefined) unit.tahun_pembuatan = Number(req.body.tahun_pembuatan);
    if (req.body.vendor_karoseri !== undefined) unit.vendor_karoseri = sanitize(req.body.vendor_karoseri);
    if (req.body.kapasitas !== undefined) unit.kapasitas = sanitize(req.body.kapasitas);
    if (req.body.lokasi_penempatan !== undefined) unit.lokasi_penempatan = sanitize(req.body.lokasi_penempatan);
    if (req.body.lokasi_fisik !== undefined) unit.lokasi_fisik = sanitize(req.body.lokasi_fisik);
    if (req.body.status_distribusi !== undefined) unit.status_distribusi = sanitize(req.body.status_distribusi);
    if (req.body.posisi_bpkb !== undefined) unit.posisi_bpkb = sanitize(req.body.posisi_bpkb);
    if (req.body.pic_nama !== undefined) unit.pic_nama = sanitize(req.body.pic_nama);
    if (req.body.pic_jabatan !== undefined) unit.pic_jabatan = sanitize(req.body.pic_jabatan);
    if (req.body.status_operasional !== undefined) {
      unit.status_operasional = sanitize(req.body.status_operasional) as VehicleMaster['status_operasional'];
    }
    if (req.body.lokasi_stnk !== undefined) {
      unit.lokasi_stnk = sanitize(req.body.lokasi_stnk) as StnkLocation;
    }
    unit.updated_at = new Date().toISOString();

    appendAudit(ctx, 'UPDATE', 'DB_Master_Kendaraan', unit.vehicle_id, `Perbarui master ${unit.nomor_polisi}`);
    savePortalDb();
    res.json(unit);
  });

  app.delete('/api/vehicles/:id', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const idx = db.vehicles.findIndex((v) => v.vehicle_id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Kendaraan tidak ditemukan.' });
      return;
    }
    const [removed] = db.vehicles.splice(idx, 1);
    const removedVehicleId = removed.vehicle_id;

    // Cascade-remove related operational records for this vehicle so no orphan dummy/deleted data remains
    const removedServiceIds = new Set(
      db.services.filter((s) => s.vehicle_id === removedVehicleId).map((s) => s.service_id)
    );
    db.inspections = db.inspections.filter((i) => i.vehicle_id !== removedVehicleId);
    db.keyHistory = db.keyHistory.filter((k) => k.vehicle_id !== removedVehicleId);
    db.kmLogs = db.kmLogs.filter((k) => k.vehicle_id !== removedVehicleId);
    db.legalities = db.legalities.filter((l) => l.vehicle_id !== removedVehicleId);
    db.taxes = db.taxes.filter((t) => t.vehicle_id !== removedVehicleId);
    db.services = db.services.filter((s) => s.vehicle_id !== removedVehicleId);
    db.serviceDetails = db.serviceDetails.filter((d) => !removedServiceIds.has(d.service_id));
    db.cases = db.cases.filter((c) => c.vehicle_id !== removedVehicleId);
    db.loans = db.loans.filter((l) => l.vehicle_id !== removedVehicleId);
    db.documents = db.documents.filter((d) => d.vehicle_id !== removedVehicleId);

    appendAudit(ctx, 'DELETE', 'DB_Master_Kendaraan', removedVehicleId, `Hapus permanen armada ${removed.nomor_polisi} (${removed.merk_tipe}) beserta riwayatnya`);
    savePortalDb();
    res.json({ ok: true, deletedId: removedVehicleId });
  });

  app.post('/api/portal/purge-dummy', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER']);
    if (!ctx) return;

    const seed = createInitialSeedDatabase();
    const seedVehIds = new Set(seed.vehicles.map((v) => v.vehicle_id));
    const seedInspIds = new Set(seed.inspections.map((i) => i.inspect_id));
    const seedKeyIds = new Set(seed.keyHistory.map((k) => k.key_log_id));
    const seedKmIds = new Set(seed.kmLogs.map((k) => k.km_log_id));
    const seedLegIds = new Set(seed.legalities.map((l) => l.legal_id));
    const seedTaxIds = new Set(seed.taxes.map((t) => t.tax_id));
    const seedSvcIds = new Set(seed.services.map((s) => s.service_id));
    const seedSvcDetIds = new Set(seed.serviceDetails.map((d) => d.detail_id));
    const seedCaseIds = new Set(seed.cases.map((c) => c.case_id));
    const seedLoanIds = new Set(seed.loans.map((l) => l.loan_id));
    const seedDocIds = new Set(seed.documents.map((d) => d.doc_id));
    const seedAuditIds = new Set(seed.auditLogs.map((a) => a.audit_id));

    const prevVehCount = db.vehicles.length;
    db.vehicles = db.vehicles.filter((v) => !seedVehIds.has(v.vehicle_id));
    db.inspections = db.inspections.filter((i) => !seedInspIds.has(i.inspect_id) && !seedVehIds.has(i.vehicle_id));
    db.keyHistory = db.keyHistory.filter((k) => !seedKeyIds.has(k.key_log_id) && !seedVehIds.has(k.vehicle_id));
    db.kmLogs = db.kmLogs.filter((k) => !seedKmIds.has(k.km_log_id) && !seedVehIds.has(k.vehicle_id));
    db.legalities = db.legalities.filter((l) => !seedLegIds.has(l.legal_id) && !seedVehIds.has(l.vehicle_id));
    db.taxes = db.taxes.filter((t) => !seedTaxIds.has(t.tax_id) && !seedVehIds.has(t.vehicle_id));
    db.services = db.services.filter((s) => !seedSvcIds.has(s.service_id) && !seedVehIds.has(s.vehicle_id));
    db.serviceDetails = db.serviceDetails.filter((d) => !seedSvcDetIds.has(d.detail_id) && !seedSvcIds.has(d.service_id));
    db.cases = db.cases.filter((c) => !seedCaseIds.has(c.case_id) && !seedVehIds.has(c.vehicle_id));
    db.loans = db.loans.filter((l) => !seedLoanIds.has(l.loan_id) && !seedVehIds.has(l.vehicle_id));
    db.documents = db.documents.filter((d) => !seedDocIds.has(d.doc_id) && !seedVehIds.has(d.vehicle_id));
    db.auditLogs = db.auditLogs.filter((a) => !seedAuditIds.has(a.audit_id));

    const removedVehiclesCount = prevVehCount - db.vehicles.length;
    hasBeenHydrated = true;
    appendAudit(
      ctx,
      'DELETE',
      'PORTAL_SEED',
      'DUMMY_CLEANUP',
      `Hapus permanen ${removedVehiclesCount} unit data dummy bawaan (data input asli, akun, & pengaturan tetap aman)`
    );
    savePortalDb();
    res.json({
      ok: true,
      removedVehiclesCount,
      remainingVehiclesCount: db.vehicles.length,
    });
  });

  app.get('/api/vehicles/:id/detail', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const id = req.params.id;
    const vehicle = db.vehicles.find((v) => v.vehicle_id === id);
    if (!vehicle) {
      res.status(404).json({ error: 'Kendaraan tidak ditemukan.' });
      return;
    }
    const vehicleServices = db.services.filter((s) => s.vehicle_id === id);
    const vehicleServiceIds = new Set(vehicleServices.map((s) => s.service_id));
    res.json({
      vehicle,
      inspections: db.inspections.filter((i) => i.vehicle_id === id),
      keyHistory: db.keyHistory.filter((k) => k.vehicle_id === id),
      kmLogs: db.kmLogs.filter((k) => k.vehicle_id === id),
      services: vehicleServices,
      serviceDetails: db.serviceDetails.filter((d) => vehicleServiceIds.has(d.service_id)),
      cases: db.cases.filter((c) => c.vehicle_id === id),
      legalities: db.legalities.filter((l) => l.vehicle_id === id),
      taxes: db.taxes.filter((t) => t.vehicle_id === id),
      loans: db.loans.filter((l) => l.vehicle_id === id),
    });
  });

  app.get('/api/inspections', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const vehicleId = sanitize(req.query.vehicleId);
    const items = vehicleId
      ? db.inspections.filter((i) => i.vehicle_id === vehicleId)
      : db.inspections;
    res.json({ items, keyHistory: db.keyHistory, kmLogs: db.kmLogs });
  });

  app.post('/api/inspections', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA', 'DRIVER']);
    if (!ctx) return;

    const vehicleId = sanitize(req.body.vehicle_id);
    const unit = db.vehicles.find((v) => v.vehicle_id === vehicleId && !v.is_archived);
    if (!unit) {
      res.status(404).json({ error: 'Kendaraan tidak ditemukan.' });
      return;
    }

    const kmAktual = Number(req.body.km_aktual);
    if (Number.isNaN(kmAktual) || kmAktual < 0) {
      res.status(400).json({ error: 'Nilai odometer KM aktual tidak valid.' });
      return;
    }

    const validKeyStatuses: SpareKeyStatus[] = [
      'Tersedia',
      'Tidak tersedia',
      'Dalam proses pengadaan',
      'Hilang',
      'Belum diperiksa',
    ];
    const statusKunciCadangan = sanitize(req.body.status_kunci_cadangan) as SpareKeyStatus;
    if (!validKeyStatuses.includes(statusKunciCadangan)) {
      res.status(400).json({ error: 'Status kunci cadangan tidak valid.' });
      return;
    }

    const validStnkLocs: StnkLocation[] = ['Kantor', 'Manajemen', 'SPPI', 'Dibawa Unit', 'Tidak Diketahui'];
    const lokasiStnk = validStnkLocs.includes(req.body.lokasi_stnk)
      ? (req.body.lokasi_stnk as StnkLocation)
      : 'Tidak Diketahui';

    const tglPeriksa = sanitize(req.body.tgl_pemeriksaan) || new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const inspectId = `INSP-${tglPeriksa.replace(/-/g, '')}-${String(db.inspections.length + 1).padStart(3, '0')}`;
    const prevKeyStatus = unit.status_kunci_cadangan;

    const newInspection: ActualInspection = {
      inspect_id: inspectId,
      vehicle_id: vehicleId,
      tgl_pemeriksaan: tglPeriksa,
      petugas_email: ctx.email,
      petugas_nama: sanitize(req.body.petugas_nama) || ctx.name,
      km_aktual: kmAktual,
      kondisi_fisik: (sanitize(req.body.kondisi_fisik) || 'Baik') as ActualInspection['kondisi_fisik'],
      stnk_tersedia: req.body.stnk_tersedia === 'Tidak Ada' ? 'Tidak Ada' : 'Ada',
      lokasi_stnk: lokasiStnk,
      kunci_utama_ada: req.body.kunci_utama_ada === 'Tidak Ada' ? 'Tidak Ada' : 'Ada',
      kunci_cadangan_ada: req.body.kunci_cadangan_ada === 'Tidak Ada' ? 'Tidak Ada' : 'Ada',
      jumlah_kunci: Math.max(Number(req.body.jumlah_kunci || 1), 0),
      kondisi_kunci: (sanitize(req.body.kondisi_kunci) || 'Baik') as ActualInspection['kondisi_kunci'],
      lokasi_simpan_kunci: sanitize(req.body.lokasi_simpan_kunci) || 'Brankas GA',
      status_kunci_cadangan: statusKunciCadangan,
      kondisi_ban: sanitize(req.body.kondisi_ban).slice(0, 64) || 'Baik & Tebal',
      kondisi_body: sanitize(req.body.kondisi_body).slice(0, 64) || 'Mulus / Baik',
      kondisi_mesin: sanitize(req.body.kondisi_mesin).slice(0, 64) || 'Halus & Normal',
      kondisi_air_radiator: sanitize(req.body.kondisi_air_radiator).slice(0, 64) || 'Penuh & Bersih',
      kebersihan_mobil: sanitize(req.body.kebersihan_mobil).slice(0, 64) || 'Bersih (Kabin & Body)',
      kondisi_kelistrikan_lampu: sanitize(req.body.kondisi_kelistrikan_lampu).slice(0, 64) || 'Normal Semua',
      kondisi_rem_kaki: sanitize(req.body.kondisi_rem_kaki).slice(0, 64) || 'Pakem & Stabil',
      kelengkapan_darurat: sanitize(req.body.kelengkapan_darurat).slice(0, 64) || 'Lengkap',
      catatan: sanitize(req.body.catatan),
      foto_drive_url: sanitize(req.body.foto_drive_url),
      created_at: nowIso,
    };

    // Append-only inserts (never overwrite prior records)
    db.inspections.unshift(newInspection);
    db.keyHistory.unshift({
      key_log_id: `KEY-${Date.now().toString(36).toUpperCase()}`,
      vehicle_id: vehicleId,
      inspect_id: inspectId,
      tgl_perubahan: nowIso,
      status_sebelumnya: prevKeyStatus,
      status_baru: statusKunciCadangan,
      jumlah_kunci: newInspection.jumlah_kunci,
      lokasi_penyimpanan: newInspection.lokasi_simpan_kunci,
      petugas: newInspection.petugas_nama,
      keterangan: newInspection.catatan || 'Pemeriksaan lapangan terbaru',
    });
    db.kmLogs.unshift({
      km_log_id: `KM-${Date.now().toString(36).toUpperCase()}`,
      vehicle_id: vehicleId,
      tgl_catat: tglPeriksa,
      km_nilai: kmAktual,
      sumber_modul: 'INSPEKSI',
      ref_transaksi_id: inspectId,
      petugas: newInspection.petugas_nama,
    });

    if (newInspection.foto_drive_url) {
      db.documents.unshift({
        doc_id: `DOC-${Date.now().toString(36).toUpperCase()}`,
        vehicle_id: vehicleId,
        ref_modul: 'PEMERIKSAAN',
        ref_id: inspectId,
        nama_file: sanitize(req.body.foto_nama_file) || `Foto_${inspectId}.jpg`,
        drive_file_id: sanitize(req.body.drive_file_id) || 'LOCAL_PREVIEW',
        drive_url: newInspection.foto_drive_url,
        mime_type: 'image/jpeg',
        uploaded_by: ctx.email,
        uploaded_at: nowIso,
      });
    }

    // Atomic snapshot sync on master vehicle
    unit.status_kunci_cadangan = statusKunciCadangan;
    unit.lokasi_stnk = lokasiStnk;
    unit.km_terakhir = Math.max(unit.km_terakhir, kmAktual);
    unit.tgl_periksa_terakhir = tglPeriksa;
    unit.updated_at = nowIso;

    appendAudit(
      ctx,
      'CREATE',
      'DB_Pemeriksaan_Aktual',
      inspectId,
      `Inspeksi ${unit.nomor_polisi}: Kunci Cadangan ${prevKeyStatus} -> ${statusKunciCadangan}, STNK di ${lokasiStnk}`
    );
    savePortalDb();

    res.status(201).json({ inspection: newInspection, updatedVehicle: unit });
  });

  app.get('/api/operations', (req, res) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    res.json({
      services: db.services,
      serviceDetails: db.serviceDetails,
      cases: db.cases,
      loans: db.loans,
    });
  });

  app.post('/api/services', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const vehicleId = sanitize(req.body.vehicle_id);
    const unit = db.vehicles.find((v) => v.vehicle_id === vehicleId);
    if (!unit) {
      res.status(404).json({ error: 'Kendaraan tidak ditemukan.' });
      return;
    }

    const serviceId = `SVC-2026-${String(db.services.length + 1).padStart(3, '0')}`;
    const rawItems = Array.isArray(req.body.items) ? req.body.items : [];
    const details: ServiceDetailItem[] = rawItems.map((it: any, idx: number) => {
      const qty = Math.max(Number(it.qty || 1), 1);
      const harga = Math.max(Number(it.harga_satuan || 0), 0);
      return {
        detail_id: `SDT-${Date.now().toString(36).toUpperCase()}-${idx + 1}`,
        service_id: serviceId,
        jenis_item: (sanitize(it.jenis_item) || 'JASA') as ServiceDetailItem['jenis_item'],
        nama_item: sanitize(it.nama_item) || 'Item Perawatan',
        qty,
        harga_satuan: harga,
        subtotal: qty * harga,
      };
    });

    const computedTotal =
      details.length > 0
        ? details.reduce((acc, d) => acc + d.subtotal, 0)
        : Math.max(Number(req.body.total_biaya || 0), 0);

    const kmServis = Math.max(Number(req.body.km_servis || unit.km_terakhir), 0);
    const svc: ServiceRecord = {
      service_id: serviceId,
      vehicle_id: vehicleId,
      tgl_servis: sanitize(req.body.tgl_servis) || new Date().toISOString().slice(0, 10),
      kategori: (sanitize(req.body.kategori) || 'SERVIS_RUTIN') as ServiceRecord['kategori'],
      bengkel: sanitize(req.body.bengkel) || 'Bengkel Rekanan',
      km_servis: kmServis,
      km_berikutnya: Number(req.body.km_berikutnya || kmServis + 10000),
      tgl_servis_berikutnya: sanitize(req.body.tgl_servis_berikutnya),
      total_biaya: computedTotal,
      status_servis: (sanitize(req.body.status_servis) || 'Terjadwal') as ServiceRecord['status_servis'],
      case_id: sanitize(req.body.case_id),
      catatan: sanitize(req.body.catatan),
    };

    db.services.unshift(svc);
    db.serviceDetails.unshift(...details);
    db.kmLogs.unshift({
      km_log_id: `KM-${Date.now().toString(36).toUpperCase()}`,
      vehicle_id: vehicleId,
      tgl_catat: svc.tgl_servis,
      km_nilai: kmServis,
      sumber_modul: 'SERVIS',
      ref_transaksi_id: serviceId,
      petugas: ctx.name,
    });

    if (svc.status_servis === 'Sedang Dikerjakan') {
      unit.status_operasional = 'Bengkel';
    }
    unit.km_terakhir = Math.max(unit.km_terakhir, kmServis);
    unit.updated_at = new Date().toISOString();

    if (svc.case_id) {
      const linkedCase = db.cases.find((c) => c.case_id === svc.case_id);
      if (linkedCase) linkedCase.service_id = serviceId;
    }

    appendAudit(ctx, 'CREATE', 'DB_Servis', serviceId, `Catat servis ${unit.nomor_polisi} di ${svc.bengkel}`);
    savePortalDb();
    res.status(201).json({ service: svc, details });
  });

  app.patch('/api/services/:id', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const svc = db.services.find((s) => s.service_id === req.params.id);
    if (!svc) {
      res.status(404).json({ error: 'Data servis tidak ditemukan.' });
      return;
    }
    if (req.body.status_servis) {
      svc.status_servis = sanitize(req.body.status_servis) as ServiceRecord['status_servis'];
      const unit = db.vehicles.find((v) => v.vehicle_id === svc.vehicle_id);
      if (unit) {
        unit.status_operasional = svc.status_servis === 'Selesai' ? 'Aktif' : svc.status_servis === 'Sedang Dikerjakan' ? 'Bengkel' : unit.status_operasional;
      }
    }
    appendAudit(ctx, 'UPDATE', 'DB_Servis', svc.service_id, `Status servis -> ${svc.status_servis}`);
    savePortalDb();
    res.json(svc);
  });

  app.post('/api/cases', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA', 'DRIVER']);
    if (!ctx) return;

    const vehicleId = sanitize(req.body.vehicle_id);
    const unit = db.vehicles.find((v) => v.vehicle_id === vehicleId);
    if (!unit) {
      res.status(404).json({ error: 'Kendaraan tidak ditemukan.' });
      return;
    }

    const validCategories: VehicleCaseRecord['kategori_case'][] = [
      'KECELAKAAN',
      'KERUSAKAN',
      'KEHILANGAN',
      'PERBAIKAN_CEK_RUTIN',
    ];
    const requestedCategory = sanitize(req.body.kategori_case) as VehicleCaseRecord['kategori_case'];
    const kategoriCase: VehicleCaseRecord['kategori_case'] = validCategories.includes(requestedCategory)
      ? requestedCategory
      : 'KERUSAKAN';

    const validJalur: NonNullable<VehicleCaseRecord['jalur_penanganan']>[] = [
      'Menunggu Keputusan HRGA',
      'Klaim Asuransi',
      'Non-Asuransi (Mandiri)',
    ];
    const requestedJalur = sanitize(req.body.jalur_penanganan) as NonNullable<VehicleCaseRecord['jalur_penanganan']>;
    // Driver cannot decide insurance path — only HRGA or Developer may issue insurance verdict
    const jalurPenanganan: NonNullable<VehicleCaseRecord['jalur_penanganan']> =
      ctx.role === 'DRIVER'
        ? 'Menunggu Keputusan HRGA'
        : validJalur.includes(requestedJalur)
        ? requestedJalur
        : 'Menunggu Keputusan HRGA';

    const caseId = `CASE-2026-${String(db.cases.length + 1).padStart(3, '0')}`;
    const newCase: VehicleCaseRecord = {
      case_id: caseId,
      vehicle_id: vehicleId,
      tgl_kejadian: sanitize(req.body.tgl_kejadian) || new Date().toISOString().slice(0, 10),
      kategori_case: kategoriCase,
      jalur_penanganan: jalurPenanganan,
      pic_driver: sanitize(req.body.pic_driver) || ctx.name || unit.pic_nama,
      kronologi: sanitize(req.body.kronologi),
      tingkat_keparahan: (sanitize(req.body.tingkat_keparahan) || 'Sedang') as VehicleCaseRecord['tingkat_keparahan'],
      status_case: 'Terbuka',
      estimasi_biaya: Math.max(Number(req.body.estimasi_biaya || 0), 0),
      service_id: sanitize(req.body.service_id),
      foto_drive_url: sanitize(req.body.foto_drive_url),
    };

    db.cases.unshift(newCase);
    if (newCase.tingkat_keparahan === 'Berat') {
      unit.status_operasional = 'Bermasalah';
    }
    appendAudit(ctx, 'CREATE', 'DB_Case_Kendaraan', caseId, `Laporan case ${newCase.kategori_case} unit ${unit.nomor_polisi} (${newCase.jalur_penanganan})`);
    savePortalDb();
    res.status(201).json(newCase);
  });

  app.patch('/api/cases/:id', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;
    const item = db.cases.find((c) => c.case_id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Case tidak ditemukan.' });
      return;
    }

    const changes: string[] = [];
    const validStatuses: VehicleCaseRecord['status_case'][] = [
      'Terbuka',
      'Proses Perbaikan',
      'Menunggu Sparepart',
      'Selesai',
    ];
    if (req.body.status_case) {
      const nextStatus = sanitize(req.body.status_case) as VehicleCaseRecord['status_case'];
      if (!validStatuses.includes(nextStatus)) {
        res.status(400).json({ error: 'Status case tidak valid.' });
        return;
      }
      item.status_case = nextStatus;
      changes.push(`Status -> ${nextStatus}`);
    }

    const validJalur: NonNullable<VehicleCaseRecord['jalur_penanganan']>[] = [
      'Menunggu Keputusan HRGA',
      'Klaim Asuransi',
      'Non-Asuransi (Mandiri)',
    ];
    if (req.body.jalur_penanganan) {
      const nextJalur = sanitize(req.body.jalur_penanganan) as NonNullable<VehicleCaseRecord['jalur_penanganan']>;
      if (!validJalur.includes(nextJalur)) {
        res.status(400).json({ error: 'Vonis jalur penanganan asuransi tidak valid.' });
        return;
      }
      item.jalur_penanganan = nextJalur;
      changes.push(`Vonis Asuransi HRGA -> ${nextJalur}`);
    }

    if (req.body.estimasi_biaya !== undefined) {
      const nextCost = Number(req.body.estimasi_biaya);
      if (Number.isFinite(nextCost) && nextCost >= 0) {
        item.estimasi_biaya = nextCost;
        changes.push(`Estimasi -> ${nextCost}`);
      }
    }

    appendAudit(
      ctx,
      'UPDATE',
      'DB_Case_Kendaraan',
      item.case_id,
      changes.length > 0 ? changes.join('; ') : `Pembaruan case ${item.case_id}`
    );
    savePortalDb();
    res.json(item);
  });

  app.post('/api/loans', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA', 'DRIVER']);
    if (!ctx) return;

    const loanId = `LOAN-2026-${String(db.loans.length + 1).padStart(3, '0')}`;
    const newLoan: ReplacementLoanRecord = {
      loan_id: loanId,
      vehicle_id: sanitize(req.body.vehicle_id),
      case_id: sanitize(req.body.case_id),
      unit_pengganti_info: sanitize(req.body.unit_pengganti_info),
      lokasi_asal: sanitize(req.body.lokasi_asal) || 'Sunbiz Porong',
      lokasi_tujuan: sanitize(req.body.lokasi_tujuan),
      peminjam_nama: sanitize(req.body.peminjam_nama) || ctx.name,
      tgl_pinjam: sanitize(req.body.tgl_pinjam) || new Date().toISOString().slice(0, 10),
      tgl_kembali_rencana: sanitize(req.body.tgl_kembali_rencana),
      tgl_kembali_aktual: '',
      km_keluar: Math.max(Number(req.body.km_keluar || 0), 0),
      km_kembali: 0,
      status_pinjam: 'Dipinjam',
      catatan: sanitize(req.body.catatan),
    };
    db.loans.unshift(newLoan);
    appendAudit(ctx, 'CREATE', 'DB_Peminjaman_Unit', loanId, `Peminjaman unit ${newLoan.unit_pengganti_info} oleh ${newLoan.peminjam_nama}`);
    savePortalDb();
    res.status(201).json(newLoan);
  });

  app.patch('/api/loans/:id', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA', 'DRIVER']);
    if (!ctx) return;
    const loan = db.loans.find((l) => l.loan_id === req.params.id);
    if (!loan) {
      res.status(404).json({ error: 'Data peminjaman tidak ditemukan.' });
      return;
    }
    if (req.body.status_pinjam) {
      loan.status_pinjam = sanitize(req.body.status_pinjam) as ReplacementLoanRecord['status_pinjam'];
      if (loan.status_pinjam === 'Dikembalikan') {
        loan.tgl_kembali_aktual = new Date().toISOString().slice(0, 10);
      }
    }
    if (req.body.km_kembali !== undefined) {
      loan.km_kembali = Math.max(Number(req.body.km_kembali || 0), 0);
    }
    appendAudit(ctx, 'UPDATE', 'DB_Peminjaman_Unit', loan.loan_id, `Status peminjaman -> ${loan.status_pinjam}`);
    savePortalDb();
    res.json(loan);
  });

  app.get('/api/legalities', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA', 'MANAJEMEN']);
    if (!ctx) return;
    res.json({ legalities: db.legalities, taxes: db.taxes });
  });

  app.post('/api/legalities', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;
    const legalId = `LEG-2026-${String(db.legalities.length + 1).padStart(3, '0')}`;
    const record: LegalityRecord = {
      legal_id: legalId,
      vehicle_id: sanitize(req.body.vehicle_id),
      jenis_dokumen: (sanitize(req.body.jenis_dokumen) || 'STNK') as LegalityRecord['jenis_dokumen'],
      nomor_dokumen: sanitize(req.body.nomor_dokumen),
      vendor_penerbit: sanitize(req.body.vendor_penerbit),
      tgl_terbit: sanitize(req.body.tgl_terbit),
      tgl_jatuh_tempo: sanitize(req.body.tgl_jatuh_tempo),
      lokasi_fisik: sanitize(req.body.lokasi_fisik) || 'Kantor',
      status_dokumen: (sanitize(req.body.status_dokumen) || 'Aktif') as LegalityRecord['status_dokumen'],
      drive_file_url: sanitize(req.body.drive_file_url),
      catatan: sanitize(req.body.catatan),
    };
    db.legalities.unshift(record);
    appendAudit(ctx, 'CREATE', 'DB_Legalitas', legalId, `Tambah dokumen ${record.jenis_dokumen} (${record.nomor_dokumen})`);
    savePortalDb();
    res.status(201).json(record);
  });

  app.post('/api/taxes', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;
    const taxId = `TAX-2026-${String(db.taxes.length + 1).padStart(3, '0')}`;
    const record: VehicleTaxRecord = {
      tax_id: taxId,
      vehicle_id: sanitize(req.body.vehicle_id),
      jenis_pajak: (sanitize(req.body.jenis_pajak) || 'TAHUNAN') as VehicleTaxRecord['jenis_pajak'],
      periode_tahun: Number(req.body.periode_tahun || 2026),
      bulan_dana: sanitize(req.body.bulan_dana) || 'Desember',
      tgl_jatuh_tempo: sanitize(req.body.tgl_jatuh_tempo),
      nominal_estimasi: Math.max(Number(req.body.nominal_estimasi || 0), 0),
      nominal_realisasi: Math.max(Number(req.body.nominal_realisasi || 0), 0),
      status_permintaan_dana: (sanitize(req.body.status_permintaan_dana) || 'Belum Diajukan') as VehicleTaxRecord['status_permintaan_dana'],
      tgl_bayar: sanitize(req.body.tgl_bayar),
      bukti_drive_url: sanitize(req.body.bukti_drive_url),
    };
    db.taxes.unshift(record);
    appendAudit(ctx, 'CREATE', 'DB_Pajak_Kendaraan', taxId, `Catat pajak ${record.jenis_pajak} tahun ${record.periode_tahun}`);
    savePortalDb();
    res.status(201).json(record);
  });

  app.patch('/api/taxes/:id', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;
    const item = db.taxes.find((t) => t.tax_id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Data pajak tidak ditemukan.' });
      return;
    }
    if (req.body.status_permintaan_dana) {
      item.status_permintaan_dana = sanitize(req.body.status_permintaan_dana) as VehicleTaxRecord['status_permintaan_dana'];
      if (item.status_permintaan_dana === 'Sudah Dibayar' && !item.tgl_bayar) {
        item.tgl_bayar = new Date().toISOString().slice(0, 10);
        if (!item.nominal_realisasi) item.nominal_realisasi = item.nominal_estimasi;
      }
    }
    appendAudit(ctx, 'UPDATE', 'DB_Pajak_Kendaraan', item.tax_id, `Status dana pajak -> ${item.status_permintaan_dana}`);
    savePortalDb();
    res.json(item);
  });

  app.get('/api/hr-cases', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA', 'MANAJEMEN']);
    if (!ctx) return;
    res.json({
      hrCases: db.hrCases,
      hrCaseDiscussions: db.hrCaseDiscussions,
    });
  });

  app.post('/api/hr-cases', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const judulCase = sanitize(req.body.judul_case);
    if (judulCase.length < 3) {
      res.status(400).json({ error: 'Judul case minimal 3 karakter.' });
      return;
    }

    const validDomains: GeneralCaseDomain[] = [
      'HRD & Kepegawaian',
      'GA & Fasilitas',
      'Operasional & Dapur',
      'Armada & Distribusi',
      'Finance & Legal',
      'IT & Sistem',
      'Lainnya / Umum',
    ];
    const reqDomain = sanitize(req.body.bidang) as GeneralCaseDomain;
    const bidang: GeneralCaseDomain = validDomains.includes(reqDomain) ? reqDomain : 'Lainnya / Umum';

    const validPriorities: GeneralCasePriority[] = ['Rendah', 'Sedang', 'Tinggi', 'Mendesak'];
    const reqPrio = sanitize(req.body.prioritas) as GeneralCasePriority;
    const prioritas: GeneralCasePriority = validPriorities.includes(reqPrio) ? reqPrio : 'Sedang';

    const validStatuses: GeneralCaseStatus[] = [
      'Baru Dicatat',
      'Sedang Diproses',
      'Menunggu Arahan Atasan',
      'Tindak Lanjut',
      'Selesai',
      'Ditutup',
    ];
    const reqStatus = sanitize(req.body.status_case) as GeneralCaseStatus;
    const statusCase: GeneralCaseStatus = validStatuses.includes(reqStatus) ? reqStatus : 'Baru Dicatat';

    const maxSeq = db.hrCases.reduce((max, item) => {
      const m = String(item.hr_case_id || '').match(/GC-2026-(\d+)/i);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);
    const hrCaseId = `GC-2026-${String(Math.max(maxSeq, db.hrCases.length) + 1).padStart(3, '0')}`;
    const nowIso = new Date().toISOString();

    const newCase: GeneralCaseRecord = {
      hr_case_id: hrCaseId,
      tgl_lapor: sanitize(req.body.tgl_lapor) || nowIso.slice(0, 10),
      judul_case: judulCase.slice(0, 200),
      bidang,
      pic_pelapor: sanitize(req.body.pic_pelapor).slice(0, 120) || ctx.name,
      pihak_terkait: sanitize(req.body.pihak_terkait).slice(0, 160),
      deskripsi: sanitize(req.body.deskripsi).slice(0, 3000),
      prioritas,
      status_case: statusCase,
      progres_terkini: sanitize(req.body.progres_terkini).slice(0, 1000) || 'Baru dicatat, menunggu peninjauan awal',
      target_selesai: sanitize(req.body.target_selesai).slice(0, 32),
      created_by: ctx.name || ctx.username,
      created_at: nowIso,
      updated_at: nowIso,
    };

    db.hrCases.unshift(newCase);
    appendAudit(ctx, 'CREATE', 'DB_Case_Umum', hrCaseId, `Catat case umum (${bidang}): ${newCase.judul_case}`);
    savePortalDb();
    res.status(201).json(newCase);
  });

  app.patch('/api/hr-cases/:id', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const item = db.hrCases.find((c) => c.hr_case_id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Data case umum tidak ditemukan.' });
      return;
    }

    const validDomains: GeneralCaseDomain[] = [
      'HRD & Kepegawaian',
      'GA & Fasilitas',
      'Operasional & Dapur',
      'Armada & Distribusi',
      'Finance & Legal',
      'IT & Sistem',
      'Lainnya / Umum',
    ];
    const validPriorities: GeneralCasePriority[] = ['Rendah', 'Sedang', 'Tinggi', 'Mendesak'];
    const validStatuses: GeneralCaseStatus[] = [
      'Baru Dicatat',
      'Sedang Diproses',
      'Menunggu Arahan Atasan',
      'Tindak Lanjut',
      'Selesai',
      'Ditutup',
    ];

    const changes: string[] = [];
    if (req.body.judul_case !== undefined) {
      const nextTitle = sanitize(req.body.judul_case).slice(0, 200);
      if (nextTitle.length >= 3) {
        item.judul_case = nextTitle;
        changes.push('Judul diperbarui');
      }
    }
    if (req.body.bidang !== undefined) {
      const nextDomain = sanitize(req.body.bidang) as GeneralCaseDomain;
      if (validDomains.includes(nextDomain)) item.bidang = nextDomain;
    }
    if (req.body.prioritas !== undefined) {
      const nextPrio = sanitize(req.body.prioritas) as GeneralCasePriority;
      if (validPriorities.includes(nextPrio)) item.prioritas = nextPrio;
    }
    if (req.body.status_case !== undefined) {
      const nextStatus = sanitize(req.body.status_case) as GeneralCaseStatus;
      if (!validStatuses.includes(nextStatus)) {
        res.status(400).json({ error: 'Status case umum tidak valid.' });
        return;
      }
      item.status_case = nextStatus;
      changes.push(`Status -> ${nextStatus}`);
    }
    if (req.body.progres_terkini !== undefined) {
      item.progres_terkini = sanitize(req.body.progres_terkini).slice(0, 1000);
      changes.push(`Progres -> ${item.progres_terkini.slice(0, 80)}`);
    }
    if (req.body.pihak_terkait !== undefined) item.pihak_terkait = sanitize(req.body.pihak_terkait).slice(0, 160);
    if (req.body.pic_pelapor !== undefined) item.pic_pelapor = sanitize(req.body.pic_pelapor).slice(0, 120);
    if (req.body.deskripsi !== undefined) item.deskripsi = sanitize(req.body.deskripsi).slice(0, 3000);
    if (req.body.target_selesai !== undefined) item.target_selesai = sanitize(req.body.target_selesai).slice(0, 32);

    item.updated_at = new Date().toISOString();
    appendAudit(
      ctx,
      'UPDATE',
      'DB_Case_Umum',
      item.hr_case_id,
      changes.length > 0 ? `${item.judul_case}: ${changes.join('; ')}` : `Perbarui ${item.hr_case_id}`
    );
    savePortalDb();
    res.json(item);
  });

  app.post('/api/hr-cases/:id/discussions', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const item = db.hrCases.find((c) => c.hr_case_id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Data case umum tidak ditemukan.' });
      return;
    }

    const withPerson = sanitize(req.body.didiskusikan_dengan).slice(0, 160);
    const resultText = sanitize(req.body.hasil_diskusi).slice(0, 3000);
    if (!withPerson || !resultText) {
      res.status(400).json({ error: 'Nama atasan/pihak diskusi dan hasil diskusi wajib diisi.' });
      return;
    }

    const validStatuses: GeneralCaseStatus[] = [
      'Baru Dicatat',
      'Sedang Diproses',
      'Menunggu Arahan Atasan',
      'Tindak Lanjut',
      'Selesai',
      'Ditutup',
    ];
    const requestedNextStatus = sanitize(req.body.status_case) as GeneralCaseStatus;
    if (requestedNextStatus && validStatuses.includes(requestedNextStatus)) {
      item.status_case = requestedNextStatus;
    }
    if (req.body.progres_terkini !== undefined && sanitize(req.body.progres_terkini)) {
      item.progres_terkini = sanitize(req.body.progres_terkini).slice(0, 1000);
    }

    const nowIso = new Date().toISOString();
    const discId = `DISC-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
    const tglDiskusi = sanitize(req.body.tgl_diskusi).slice(0, 32) || nowIso.slice(0, 10);

    const newDisc: GeneralCaseDiscussion = {
      disc_id: discId,
      hr_case_id: item.hr_case_id,
      tgl_diskusi: tglDiskusi,
      didiskusikan_dengan: withPerson,
      hasil_diskusi: resultText,
      status_saat_itu: item.status_case,
      tindak_lanjut: sanitize(req.body.tindak_lanjut).slice(0, 1000),
      dicatat_oleh: ctx.name || ctx.username,
      created_at: nowIso,
    };

    item.updated_at = nowIso;
    db.hrCaseDiscussions.unshift(newDisc);
    appendAudit(
      ctx,
      'CREATE',
      'DB_Diskusi_Case',
      discId,
      `Catatan diskusi ${item.hr_case_id} dengan ${withPerson} (${tglDiskusi})`
    );
    savePortalDb();
    res.status(201).json({ discussion: newDisc, updatedCase: item });
  });

  app.get('/api/reports/summary', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA', 'MANAJEMEN']);
    if (!ctx) return;
    const totalServiceCost = db.services.reduce((acc, s) => acc + s.total_biaya, 0);
    const totalTaxEstimate = db.taxes.reduce((acc, t) => acc + t.nominal_estimasi, 0);
    const totalTaxPaid = db.taxes.reduce((acc, t) => acc + t.nominal_realisasi, 0);
    res.json({
      dashboard: computeDashboardSummary(),
      vehicles: db.vehicles.filter((v) => !v.is_archived),
      inspections: db.inspections,
      services: db.services,
      legalities: db.legalities,
      taxes: db.taxes,
      totals: {
        totalServiceCost,
        totalTaxEstimate,
        totalTaxPaid,
      },
    });
  });

  app.get('/api/settings', (req, res) => {
    const ctx = requireAuth(req, res);
    if (!ctx) return;
    const canSeeAudit = ctx.role === 'DEVELOPER' || ctx.role === 'HRGA';
    const sanitizedUsers = db.users.map((u) => ({
      ...u,
      has_password: Boolean(authStore.credentials[u.user_id]) || (u.role === 'DEVELOPER' && Boolean(process.env.DEVELOPER_PASSCODE)),
    }));
    res.json({
      users: ctx.role === 'DEVELOPER' ? sanitizedUsers : [],
      references: db.references,
      configs: db.configs,
      auditLogs: canSeeAudit ? db.auditLogs : [],
      loginHistory: ctx.role === 'DEVELOPER' ? loginHistory : [],
      documents: db.documents,
    });
  });

  app.post('/api/settings/users', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER']);
    if (!ctx) return;

    const username = sanitize(req.body.username).toLowerCase().replace(/\s+/g, '');
    const email = sanitize(req.body.email).toLowerCase() || `${username}@perusahaan.co.id`;
    const nama = sanitize(req.body.nama_lengkap);
    const role = sanitize(req.body.role).toUpperCase() as UserRole;
    const password = String(req.body.password || '');

    if (!username || !nama) {
      res.status(400).json({ error: 'Username dan nama lengkap wajib diisi.' });
      return;
    }
    if (!VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Level role tidak valid.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password awal akun baru minimal 6 karakter.' });
      return;
    }
    if (db.users.some((u) => u.username.toLowerCase() === username)) {
      res.status(409).json({ error: `Username "${username}" sudah digunakan.` });
      return;
    }

    const maxUserSeq = db.users.reduce((acc, u) => {
      const match = String(u.user_id || '').match(/USR-(\d+)/i);
      return match ? Math.max(acc, Number(match[1])) : acc;
    }, db.users.length);
    let nextSeq = maxUserSeq + 1;
    let nextUserId = `USR-${String(nextSeq).padStart(3, '0')}`;
    while (db.users.some((u) => u.user_id === nextUserId)) {
      nextSeq += 1;
      nextUserId = `USR-${String(nextSeq).padStart(3, '0')}`;
    }

    const newUser = {
      user_id: nextUserId,
      username,
      email,
      nama_lengkap: nama,
      role,
      unit_kerja: sanitize(req.body.unit_kerja) || 'Kantor Pusat',
      is_active: true,
      updated_at: new Date().toISOString(),
    };
    db.users.push(newUser);
    authStore.credentials[newUser.user_id] = hashPassword(password);
    appendAudit(ctx, 'CREATE', 'DB_User_Role', newUser.user_id, `Tambah akun ${username} (${role})`);
    saveAuthStore();
    savePortalDb(false, true);
    res.status(201).json({ ...newUser, has_password: true });
  });

  app.patch('/api/settings/users/:id', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER']);
    if (!ctx) return;
    const user = db.users.find((u) => u.user_id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    if (req.body.username) {
      const nextUsername = sanitize(req.body.username).toLowerCase().replace(/\s+/g, '');
      if (nextUsername && !db.users.some((u) => u.user_id !== user.user_id && u.username.toLowerCase() === nextUsername)) {
        user.username = nextUsername;
      }
    }
    if (req.body.nama_lengkap) user.nama_lengkap = sanitize(req.body.nama_lengkap);
    if (req.body.role && VALID_ROLES.includes(String(req.body.role).toUpperCase() as UserRole)) {
      user.role = sanitize(req.body.role).toUpperCase() as UserRole;
    }
    if (req.body.is_active !== undefined) user.is_active = Boolean(req.body.is_active);
    if (req.body.password) {
      const nextPassword = String(req.body.password);
      if (nextPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }
      authStore.credentials[user.user_id] = hashPassword(nextPassword);
      saveAuthStore();
    }
    user.updated_at = new Date().toISOString();
    appendAudit(ctx, 'UPDATE', 'DB_User_Role', user.user_id, `Perbarui akun ${user.username} (${user.role})`);
    savePortalDb(false, true);
    res.json({ ...user, has_password: Boolean(authStore.credentials[user.user_id]) });
  });

  app.post('/api/settings/references', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;
    const kategori = sanitize(req.body.kategori) as any;
    const rawNilai = sanitize(req.body.nilai);
    if (!rawNilai) {
      res.status(400).json({ error: 'Nilai referensi wajib diisi.' });
      return;
    }
    const items = rawNilai
      .split(',')
      .map((s) => sanitize(s))
      .filter(Boolean);

    const created: any[] = [];
    for (const nilai of items) {
      const exists = db.references.some(
        (r) => r.kategori === kategori && r.nilai.toLowerCase() === nilai.toLowerCase()
      );
      if (exists) continue;
      const newRef = {
        ref_id: `REF-${String(db.references.length + 1).padStart(2, '0')}`,
        kategori,
        nilai,
        urutan: db.references.length + 1,
        is_active: true,
      };
      db.references.push(newRef);
      created.push(newRef);
      appendAudit(ctx, 'CREATE', 'DB_Referensi', newRef.ref_id, `Tambah dropdown ${kategori}: ${nilai}`);
    }
    if (created.length === 0) {
      res.status(409).json({ error: 'Pilihan tersebut sudah terdaftar di daftar referensi.' });
      return;
    }
    savePortalDb();
    res.status(201).json(created.length === 1 ? created[0] : created);
  });

  app.patch('/api/settings/config', (req, res) => {
    const key = sanitize(req.body.config_key);
    const hrgaAllowedKeys = new Set(['HRGA_WHATSAPP_NUMBER', 'APP_BRAND_NAME', 'APP_LOGO_DATA_URL']);
    const allowedRoles: UserRole[] = hrgaAllowedKeys.has(key) ? ['DEVELOPER', 'HRGA'] : ['DEVELOPER'];
    const ctx = requireRole(req, res, allowedRoles);
    if (!ctx) return;

    let val = key === 'APP_LOGO_DATA_URL' ? String(req.body.config_value ?? '').trim() : sanitize(req.body.config_value);
    if (key === 'HRGA_WHATSAPP_NUMBER') {
      val = normalizeWhatsappDigits(val);
    } else if (key === 'APP_BRAND_NAME') {
      val = val.slice(0, 80) || 'Fleet & HRGA 2026';
    } else if (key === 'APP_LOGO_DATA_URL') {
      if (!isValidLogoUrl(val)) {
        res.status(400).json({
          error: 'Format logo tidak valid. Gunakan gambar PNG, JPG, WebP, atau SVG (maks. ~100 KB).',
        });
        return;
      }
    }

    const upsertDescriptions: Record<string, string> = {
      HRGA_WHATSAPP_NUMBER: 'Nomor WhatsApp resmi HRGA untuk notifikasi laporan Case/Laka Driver',
      APP_BRAND_NAME: 'Nama perusahaan atau judul portal pada halaman login dan header aplikasi',
      APP_LOGO_DATA_URL: 'Logo perusahaan (PNG/JPG/WebP/SVG) untuk halaman login dan sidebar aplikasi',
    };

    let item = db.configs.find((c) => c.config_key === key);
    if (!item) {
      if (key in upsertDescriptions) {
        item = {
          config_key: key,
          config_value: val,
          deskripsi: upsertDescriptions[key],
          updated_by: ctx.username,
          updated_at: new Date().toISOString(),
        };
        db.configs.push(item);
      } else {
        res.status(404).json({ error: 'Kunci konfigurasi tidak ditemukan.' });
        return;
      }
    } else {
      item.config_value = val;
      item.updated_by = ctx.username;
      item.updated_at = new Date().toISOString();
    }
    const auditSummary =
      key === 'APP_LOGO_DATA_URL'
        ? val
          ? 'Perbarui logo kustom aplikasi'
          : 'Reset logo aplikasi ke ikon bawaan'
        : `Ubah ${key} = ${val.slice(0, 180)}`;
    appendAudit(ctx, 'UPDATE', 'DB_Config', key, auditSummary);
    savePortalDb();
    res.json(item);
  });

  app.post('/api/audit/analyze', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;
    const codeGs = String(req.body.codeGs || '');
    const indexHtml = String(req.body.indexHtml || '');
    const sheetHeaders = String(req.body.sheetHeaders || '');
    const report = analyzeLegacySystem(codeGs, indexHtml, sheetHeaders);
    res.json(report);
  });

  app.post('/api/migration/dry-run', (req, res) => {
    const ctx = requireRole(req, res, ['DEVELOPER', 'HRGA']);
    if (!ctx) return;

    const mode: 'DRY_RUN' | 'COMMIT' = req.body.mode === 'COMMIT' ? 'COMMIT' : 'DRY_RUN';
    const rawMasterCsv = String(req.body.masterRowsText || '').trim();
    const sheetStats: MigrationSheetStat[] = [];
    const manualReviewItems: MigrationReport['manualReviewItems'] = [];

    const parsedLines = rawMasterCsv
      ? rawMasterCsv
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
      : [
          'W 8279 QJ | Suzuki Carry Box | Mobil Box Dapur | SPPG Pekarungan | Hendra | Aktif | PT GII | Kantor | Ada / Lengkap',
          'W 7710 WQA | Mitsubishi L300 Box | Mobil Box Dapur | SPPG Candi 1 | Hendri | Aktif | PT GII | Leasing | Tersedia',
          'W 9901 TRK | Daihatsu Gran Max Box | Mobil Box Dapur | Sunbiz Porong | Supri | Standby Pool | PT GII | Kantor | Belum diperiksa',
          'TANPA_NOPOL | Unit Inventaris Lama | Pick Up | Gudang Lama | - | Perlu Cek | PT GII | Kantor | -',
        ];

    let migratedCount = 0;
    let skippedDup = 0;
    let manualReview = 0;
    const existingNopols = new Set(db.vehicles.map((v) => v.nomor_polisi.replace(/\s+/g, '').toUpperCase()));

    parsedLines.forEach((line, idx) => {
      const cols = line.split(/[|,;\t]/).map((c) => c.trim());
      const rawNopol = (cols[0] || '').toUpperCase();
      const normNopol = rawNopol.replace(/\s+/g, '');
      const hash = crypto.createHash('sha1').update(`GA_Master_Kendaraan:${normNopol}:${cols[1] || ''}`).digest('hex');

      if (!normNopol || normNopol === 'TANPA_NOPOL' || normNopol.length < 4) {
        manualReview++;
        manualReviewItems.push({
          legacySheet: 'GA_Master_Kendaraan',
          rowIndex: idx + 2,
          rawIdentifier: rawNopol || '(kosong)',
          reason: 'Nomor polisi kosong atau tidak sesuai format standar; memerlukan verifikasi fisik/STNK.',
        });
        return;
      }

      if (existingNopols.has(normNopol) || migratedHashes.has(hash)) {
        skippedDup++;
        return;
      }

      migratedCount++;
      if (mode === 'COMMIT') {
        migratedHashes.add(hash);
        existingNopols.add(normNopol);
        const newId = `VH-2026-${String(db.vehicles.length + 1).padStart(4, '0')}`;
        const rawKey = (cols[8] || '').toLowerCase();
        const mappedKey: SpareKeyStatus = rawKey.includes('ada') || rawKey.includes('tersedia')
          ? 'Tersedia'
          : rawKey.includes('hilang')
          ? 'Hilang'
          : 'Belum diperiksa';
        db.vehicles.unshift({
          vehicle_id: newId,
          kode_aset: `MIG-${String(db.vehicles.length + 1).padStart(3, '0')}`,
          nomor_polisi: rawNopol,
          nopol_lama: '',
          nama_pt: cols[6] || 'PT GII',
          no_rangka: '',
          no_mesin: '',
          merk_tipe: cols[1] || 'Unit Migrasi',
          jenis_kendaraan: cols[2] || 'Mobil Operasional',
          tahun_pembuatan: 2022,
          vendor_karoseri: '',
          kapasitas: '',
          lokasi_penempatan: cols[3] || 'Sunbiz Porong',
          lokasi_fisik: cols[3] || 'Sunbiz Porong',
          status_distribusi: cols[5] === 'Standby Pool' ? 'Standby Pool / Belum Terkirim' : 'Terkirim / Aktif di Dapur',
          posisi_bpkb: cols[7] || 'Kantor',
          pic_nama: cols[4] || '-',
          pic_jabatan: 'Migrasi Legacy',
          status_operasional: (cols[5] === 'Standby Pool' ? 'Standby Pool' : 'Aktif') as VehicleMaster['status_operasional'],
          status_kunci_cadangan: mappedKey,
          lokasi_stnk: 'Tidak Diketahui',
          km_terakhir: 0,
          tgl_periksa_terakhir: '',
          is_archived: false,
          updated_at: new Date().toISOString(),
        });
      }
    });

    sheetStats.push({
      legacySheet: 'GA_Master_Kendaraan',
      targetSheet: 'DB_Master_Kendaraan',
      sourceCount: parsedLines.length,
      migratedCount,
      skippedDuplicateCount: skippedDup,
      manualReviewCount: manualReview,
      notes: 'Deduplikasi berbasis nomor polisi normalisasi & SHA-1 legacy_hash.',
    });

    const secondaryMappings = [
      ['GA_Ceklis_Aktual', 'DB_Pemeriksaan_Aktual + DB_Riwayat_Kunci'],
      ['GA_Log_KM', 'DB_Log_KM'],
      ['GA_Legalitas_Dokumen', 'DB_Legalitas + DB_Pajak_Kendaraan'],
      ['GA_Servis_dan_Ganti_Oli', 'DB_Servis'],
      ['GA_Detail_Servis', 'DB_Detail_Servis'],
      ['GA_Case_Kendaraan', 'DB_Case_Kendaraan'],
      ['GA_Peminjaman_Spare', 'DB_Peminjaman_Unit'],
      ['HR_Dashboard_SOON', 'Evaluasi HRGA Staging'],
    ];

    secondaryMappings.forEach(([src, dst]) => {
      sheetStats.push({
        legacySheet: src,
        targetSheet: dst,
        sourceCount: 0,
        migratedCount: 0,
        skippedDuplicateCount: 0,
        manualReviewCount: 0,
        notes: 'Siap menerima baris dari Spreadsheet ID lama saat dijalankan via Google OAuth atau GAS.',
      });
    });

    if (mode === 'COMMIT' && migratedCount > 0) {
      appendAudit(ctx, 'MIGRATE', 'DB_Master_Kendaraan', 'BATCH', `Migrasi terkontrol berhasil memindahkan ${migratedCount} unit (${skippedDup} duplikat dilewati).`);
      savePortalDb();
    }

    const report: MigrationReport = {
      runId: `MIG-${Date.now().toString(36).toUpperCase()}`,
      executedAt: new Date().toISOString(),
      mode,
      totalSourceRows: parsedLines.length,
      totalMigratedRows: migratedCount,
      totalSkippedDuplicates: skippedDup,
      totalManualReview: manualReview,
      sheetStats,
      manualReviewItems,
    };

    res.json(report);
  });

  // Explicit 404 for unknown /api/* routes so SPA fallback never masks API typos
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Vite dev middleware or production static assets
  const distDir = path.resolve(process.cwd(), 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const hmrEnabled = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrEnabled ? true : false,
        ws: hmrEnabled ? undefined : false,
      },
      appType: 'spa',
    });

    if (!hmrEnabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          const patchedCode = result.code.replace(
            /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
            'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
          );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(patchedCode);
        } catch {
          next();
        }
      });
    }

    app.use(vite.middlewares);
  }

  bootRestorePromise = pullFromGasBridgeOnBoot(false).then(() => undefined);
  await ensureBootRestored();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fleet & HRGA Portal 2026 running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
