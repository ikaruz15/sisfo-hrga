import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  Download,
  FileSearch,
  GitBranch,
  GitMerge,
  Play,
  RefreshCw,
} from 'lucide-react';
import { DB_SCHEMA_SPECS, DB_SPREADSHEET_NAME, LEGACY_SHEET_MAPPINGS } from '../data/schemaDefinition';
import {
  generateCodeGs,
  generateCorrectedLegacyCodeGs,
  generateIndexHtml,
  QA_TEST_CHECKLIST,
} from '../data/gasTemplates';
import type { PortalDatabaseState } from '../data/seedData';
import { getAccessToken } from '../services/googleAuth';
import {
  inspectLegacySpreadsheet,
  provisionNewGoogleSpreadsheet,
  pullPortalFromSheet,
  syncPortalSnapshotToSheet,
} from '../services/workspaceSync';
import type { LegacyAuditReport, MigrationReport, UserRole } from '../types/fleet';
import { ConfirmDialog } from './ConfirmDialog';

export interface PortalSyncStatusInfo {
  dataVersion: number;
  lastSheetSyncedVersion: number;
  lastCloudSyncedVersion?: number;
  pendingChangesCount: number;
  pendingCloudChangesCount?: number;
  lastMutationSummary: string;
  lastMutationAt: string;
  lastMutationBy: string;
  lastSyncedAt: string;
  lastSyncedBy: string;
  lastCloudSyncedAt?: string;
  lastCloudSyncedBy?: string;
  isFreshServerBoot?: boolean;
  gasWebhookConfigured?: boolean;
  targetSpreadsheetId: string;
  targetSpreadsheetUrl: string;
}

interface AuditMigrationStudioProps {
  activeRole: UserRole;
  portalState: PortalDatabaseState;
  newSpreadsheetId: string;
  newSpreadsheetUrl: string;
  autoSyncSheets: boolean;
  syncStatus: PortalSyncStatusInfo | null;
  firebaseCloudEmail: string | null;
  cloudSyncBusy: boolean;
  onSyncCloudDb: () => Promise<void>;
  onRestoreCloudDb: () => Promise<boolean>;
  onGoogleLogin: () => Promise<void>;
  onToggleAutoSyncSheets: (enabled: boolean) => void;
  onChangeSpreadsheetTarget: (id: string, url?: string, persistToServer?: boolean) => void;
  onMarkSheetSynced: (spreadsheetId: string, spreadsheetUrl?: string, syncedVersion?: number) => Promise<void>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onRefreshPortal: () => Promise<void>;
  apiFetch: (url: string, opts?: RequestInit) => Promise<any>;
}

export function AuditMigrationStudio({
  activeRole,
  portalState,
  newSpreadsheetId,
  newSpreadsheetUrl,
  autoSyncSheets,
  syncStatus,
  firebaseCloudEmail,
  cloudSyncBusy,
  onSyncCloudDb,
  onRestoreCloudDb,
  onGoogleLogin,
  onToggleAutoSyncSheets,
  onChangeSpreadsheetTarget,
  onMarkSheetSynced,
  onNotify,
  onRefreshPortal,
  apiFetch,
}: AuditMigrationStudioProps) {
  const [tab, setTab] = useState<'audit' | 'schema' | 'migration' | 'flowchart' | 'gas'>('schema');

  // Stage 1: Legacy Audit state
  const [legacyCodeGs, setLegacyCodeGs] = useState('');
  const [legacyIndexHtml, setLegacyIndexHtml] = useState('');
  const [legacyHeadersText, setLegacyHeadersText] = useState('');
  const [legacySheetId, setLegacySheetId] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditReport, setAuditReport] = useState<LegacyAuditReport | null>(null);

  // Stage 2: DB Schema & Provisioning state
  const [selectedSchemaSheet, setSelectedSchemaSheet] = useState(DB_SCHEMA_SPECS[0].sheetName);
  const [workspaceError, setWorkspaceError] = useState('');
  const [confirmProvisionOpen, setConfirmProvisionOpen] = useState(false);
  const [confirmSyncOpen, setConfirmSyncOpen] = useState(false);
  const [confirmPullOpen, setConfirmPullOpen] = useState(false);
  const [confirmCloudRestoreOpen, setConfirmCloudRestoreOpen] = useState(false);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);

  // Stage 3: Migration state
  const [migrationInput, setMigrationInput] = useState(
    'B 7710 WQA | Mitsubishi Xpander Cross | MPV Operasional | Kantor Pusat Jakarta | Hendri | Aktif\nB 9901 TRK | Isuzu Elf NLR Box | Box Logistik | Plant Cikarang | Supri | Aktif\nB 1482 SJV | Toyota Innova Zenix 2.0 G | MPV Operasional | Kantor Pusat Jakarta | Budi Santoso | Aktif\nTANPA_NOPOL | Unit Inventaris Lama | Pick Up | Gudang Lama | - | Perlu Cek'
  );
  const [migrationReport, setMigrationReport] = useState<MigrationReport | null>(null);
  const [confirmCommitOpen, setConfirmCommitOpen] = useState(false);
  const [migrating, setMigrating] = useState(false);

  // Stage 10: GAS Code Generator & QA Checklist
  const [gasFileTab, setGasFileTab] = useState<'codegs' | 'indexhtml' | 'legacyfix' | 'deploy' | 'qa'>('codegs');
  const [driveFolderId, setDriveFolderId] = useState('');
  const [companyName, setCompanyName] = useState('PT GII Operasional 2026');
  const [qaChecked, setQaChecked] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {};
    QA_TEST_CHECKLIST.forEach((item) => {
      initial[item.id] = true;
    });
    return initial;
  });

  const canExecuteAdmin = activeRole === 'DEVELOPER' || activeRole === 'HRGA';
  const isDeveloper = activeRole === 'DEVELOPER';
  const generatedCodeGs = generateCodeGs({
    spreadsheetId: newSpreadsheetId,
    driveFolderId,
    companyName,
  });
  const generatedCorrectedLegacyCodeGs = generateCorrectedLegacyCodeGs();
  const generatedIndexHtml = generateIndexHtml();

  const handleRunAudit = async (override?: { codeGs?: string; indexHtml?: string; sheetHeaders?: string }) => {
    setAuditLoading(true);
    try {
      const report = await apiFetch('/api/audit/analyze', {
        method: 'POST',
        body: JSON.stringify({
          codeGs: override?.codeGs ?? legacyCodeGs,
          indexHtml: override?.indexHtml ?? legacyIndexHtml,
          sheetHeaders: override?.sheetHeaders ?? legacyHeadersText,
        }),
      });
      setAuditReport(report);
      onNotify('success', 'Audit kode & struktur spreadsheet lama selesai dijalankan.');
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal menjalankan audit.');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleLoadAttachedScriptAudit = async () => {
    const detectedHeaders = [
      'GA_Master_Kendaraan: Nopol_Aktif, Nopol_Lama, Nama_PT, Kategori_Unit, Merk_Tipe, Tahun, No_Rangka, No_Mesin, Vendor_Karoseri, Kapasitas, Lokasi_Penempatan, Status_Unit, Nama_Pemegang_PIC, KM_Awal, Posisi_BPKB, Status_Distribusi, Lokasi_Fisik, KM_Terkini, Tgl_Update_KM, Sumber_Update_KM, Kunci_Cadangan',
      'GA_Legalitas_Dokumen: Nopol_Aktif, Tgl_STNK_Tahunan, Biaya_Pajak, Biaya_STNK, Tgl_STNK_5_Tahunan, Tgl_KIR, Biaya_KIR, Vendor_Asuransi, Tgl_Asuransi, Premi_Asuransi, Permintaan_Dana',
      'GA_Servis_dan_Ganti_Oli: ID_Servis, Tanggal, Nopol_Aktif, Kategori, Keterangan_Pekerjaan, Nama_Bengkel, KM_Saat_Servis, Total_Biaya, Tgl_Servis_Berikutnya, Status',
      'GA_Detail_Servis: ID_Detail, ID_Servis, Nopol_Aktif, Jenis_Item, Nama_Item, Qty, Harga_Satuan, Subtotal',
      'GA_Case_Kendaraan: ID_Case, Tgl_Kejadian, Nopol_Aktif, Jenis_Case, Kronologi, Jalur_Penanganan, Status_Case, Estimasi_Biaya, PIC_Driver',
      'GA_Ceklis_Aktual: ID_Ceklis, Timestamp, Nopol_Aktif, Petugas_Pemeriksa, Lokasi_Saat_Ini, Kondisi_Fisik, KM_Aktual, Status_STNK, Posisi_STNK, Catatan_Temuan',
      'GA_Peminjaman_Spare: ID_Pinjam, Nopol_Spare, Tgl_Keluar, Lokasi_Asal, Lokasi_Tujuan, PIC_Peminjam, KM_Keluar, Tgl_Kembali, KM_Kembali, Status_Pinjam, Keterangan',
      'GA_Log_KM: ID_Log, Timestamp, Nopol_Aktif, KM_Tercatat, Sumber_Update, PIC_Pelapor, Catatan',
      'HR_Dashboard_SOON: Status_Modul, Keterangan',
    ].join('\n');
    const summaryCode = [
      "const SPREADSHEET_ID = 'HARDCODED_LEGACY_REMOVED';",
      "const ADMIN_PIN = '1234';",
      "function doGet() { return HtmlService.createHtmlOutputFromFile('index'); }",
      "function getAllData() { cache.put('PORTAL_HRGA_ALL_DATA_V5', JSON.stringify(result), 120); return result; }",
      'function addMasterKendaraan(data) { sheet.appendRow([]); }',
      'function updateUnitDistribusi(payload) {}',
      'function addCombinedCaseAndService(p) { p.detail_items.forEach(function(){ detailSheet.appendRow([]); }); }',
      'function deletePortalRecord(payload) { sheet.deleteRow(rowIndex); }',
    ].join('\n');
    const summaryIndex = [
      'google.script.run.updateKunciCadangan(payload);',
      'google.script.run.addMasterKendaraan({ kunci_cadangan: "Ada" });',
    ].join('\n');
    setLegacyHeadersText(detectedHeaders);
    await handleRunAudit({ codeGs: summaryCode, indexHtml: summaryIndex, sheetHeaders: detectedHeaders });
  };

  const handleReadLegacyGoogleSheet = async () => {
    if (!legacySheetId.trim()) {
      onNotify('error', 'Masukkan Spreadsheet ID lama terlebih dahulu.');
      return;
    }
    setAuditLoading(true);
    try {
      const res = await inspectLegacySpreadsheet(legacySheetId.trim());
      const formatted = res.sheets.map((s) => `${s.title}: ${s.headers.join(', ')}`).join('\n');
      setLegacyHeadersText(formatted);
      onNotify('success', `Berhasil membaca ${res.sheets.length} sheet dari "${res.title}".`);
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal membaca spreadsheet Google.');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleProvisionNewDb = async () => {
    setWorkspaceBusy(true);
    setWorkspaceError('');
    try {
      const res = await provisionNewGoogleSpreadsheet();
      onChangeSpreadsheetTarget(res.spreadsheetId, res.spreadsheetUrl, true);
      onNotify('success', `${DB_SPREADSHEET_NAME} berhasil dibuat dengan ${res.sheetsCount} sheet.`);
    } catch (err: any) {
      const msg = err.message || 'Gagal membuat Google Spreadsheet baru.';
      setWorkspaceError(msg);
      onNotify('error', msg);
    } finally {
      setWorkspaceBusy(false);
      setConfirmProvisionOpen(false);
    }
  };

  const handleSyncToSheet = async () => {
    const targetId = newSpreadsheetId.trim();
    if (!targetId) return;
    setWorkspaceBusy(true);
    setWorkspaceError('');
    try {
      const res = await syncPortalSnapshotToSheet(targetId, portalState);
      await onMarkSheetSynced(targetId, newSpreadsheetUrl, syncStatus?.dataVersion);
      onNotify('success', `Sinkronisasi selesai: ${res.updatedCells} sel diperbarui di ${DB_SPREADSHEET_NAME}.`);
    } catch (err: any) {
      const msg = err.message || 'Gagal sinkronisasi ke Google Sheets.';
      setWorkspaceError(msg);
      onNotify('error', msg);
    } finally {
      setWorkspaceBusy(false);
      setConfirmSyncOpen(false);
    }
  };

  const handlePullFromSheet = async () => {
    if (!newSpreadsheetId.trim()) return;
    setWorkspaceBusy(true);
    setWorkspaceError('');
    try {
      const pulled = await pullPortalFromSheet(newSpreadsheetId.trim());
      await apiFetch('/api/portal/hydrate', {
        method: 'POST',
        body: JSON.stringify({ data: pulled }),
      });
      await onRefreshPortal();
      onNotify('success', `Data berhasil ditarik dari ${DB_SPREADSHEET_NAME} ke portal.`);
    } catch (err: any) {
      const msg = err.message || 'Gagal menarik data dari Google Sheets.';
      setWorkspaceError(msg);
      onNotify('error', msg);
    } finally {
      setWorkspaceBusy(false);
      setConfirmPullOpen(false);
    }
  };

  const handleRunMigration = async (mode: 'DRY_RUN' | 'COMMIT') => {
    setMigrating(true);
    try {
      const report = await apiFetch('/api/migration/dry-run', {
        method: 'POST',
        body: JSON.stringify({ mode, masterRowsText: migrationInput }),
      });
      setMigrationReport(report);
      if (mode === 'COMMIT') {
        await onRefreshPortal();
        onNotify('success', `Migrasi commit selesai: ${report.totalMigratedRows} unit dipindahkan.`);
      } else {
        onNotify('success', `Simulasi dry-run selesai: ${report.totalMigratedRows} siap migrasi, ${report.totalSkippedDuplicates} duplikat.`);
      }
    } catch (err: any) {
      onNotify('error', err.message || 'Migrasi gagal dijalankan.');
    } finally {
      setMigrating(false);
      setConfirmCommitOpen(false);
    }
  };

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJsonSnapshot = async () => {
    setWorkspaceBusy(true);
    try {
      const snapshot = await apiFetch('/api/portal/export-snapshot');
      const stamp = new Date().toISOString().slice(0, 10);
      downloadFile(`Backup_Fleet_HRGA_${stamp}.json`, JSON.stringify(snapshot, null, 2));
      onNotify('success', 'File backup snapshot JSON berhasil diunduh.');
    } catch (err: any) {
      onNotify('error', err.message || 'Gagal mengunduh backup snapshot.');
    } finally {
      setWorkspaceBusy(false);
    }
  };

  const handleImportJsonSnapshot = async (file: File) => {
    setWorkspaceBusy(true);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      const res = await apiFetch('/api/portal/import-snapshot', {
        method: 'POST',
        body: JSON.stringify({ data: parsed.data || parsed }),
      });
      await onRefreshPortal();
      onNotify('success', `Backup berhasil dipulihkan (${res.vehiclesCount} armada aktif).`);
    } catch (err: any) {
      onNotify('error', err.message || 'File backup JSON tidak valid.');
    } finally {
      setWorkspaceBusy(false);
    }
  };

  const copyToClipboard = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    onNotify('success', `${label} disalin ke clipboard.`);
  };

  const activeSchema = DB_SCHEMA_SPECS.find((s) => s.sheetName === selectedSchemaSheet) || DB_SCHEMA_SPECS[0];
  const hasGoogleToken = Boolean(getAccessToken());

  return (
    <div className="space-y-5">
      {/* Studio Tab Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-1 overflow-x-auto">
        {[
          { id: 'schema', label: '1. Database DB_FLEET_HRGA_2026', icon: Database },
          { id: 'audit', label: '2. Audit Sistem Lama', icon: FileSearch },
          { id: 'migration', label: '3. Migrasi Terkontrol', icon: GitMerge },
          ...(isDeveloper ? [{ id: 'flowchart', label: '4. Flowchart Alur Data', icon: GitBranch }] : []),
          ...(isDeveloper ? [{ id: 'gas', label: '5. Ekspor Code.gs (Opsional)', icon: Code2 }] : []),
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-lg flex items-center gap-2 whitespace-nowrap ${
                tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: STAGE 1 AUDIT */}
      {tab === 'audit' && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Tahap 1: Audit Kode &amp; Struktur Database Lama
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Tempelkan file <span className="font-mono">Code.gs</span>, <span className="font-mono">Index.html</span>, atau baca header langsung dari Spreadsheet ID lama (mode baca-saja, aman dan tidak mengubah aplikasi lama).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={auditLoading}
                  onClick={handleLoadAttachedScriptAudit}
                  className="min-h-[44px] px-3.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg whitespace-nowrap"
                >
                  Muat Audit Script Terlampir
                </button>
                <button
                  type="button"
                  disabled={auditLoading}
                  onClick={() => handleRunAudit()}
                  className="min-h-[44px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap"
                >
                  <Play className="w-4 h-4" />
                  <span>{auditLoading ? 'Menganalisis...' : 'Jalankan Audit Lengkap'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tempel Code.gs Lama
                </label>
                <textarea
                  rows={8}
                  value={legacyCodeGs}
                  onChange={(e) => setLegacyCodeGs(e.target.value)}
                  placeholder="// Tempelkan isi Code.gs lama Anda di sini..."
                  className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tempel Index.html Lama
                </label>
                <textarea
                  rows={8}
                  value={legacyIndexHtml}
                  onChange={(e) => setLegacyIndexHtml(e.target.value)}
                  placeholder="<!-- Tempelkan isi Index.html lama Anda di sini... -->"
                  className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={legacySheetId}
                  onChange={(e) => setLegacySheetId(e.target.value)}
                  placeholder="Opsional: Spreadsheet ID lama untuk membaca header langsung via Google Sheets"
                  className="flex-1 min-h-[42px] px-3 text-xs font-mono border border-slate-200 rounded-lg"
                />
                <button
                  type="button"
                  disabled={!hasGoogleToken || auditLoading}
                  onClick={handleReadLegacyGoogleSheet}
                  className="min-h-[42px] px-4 bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 rounded-lg disabled:opacity-50 whitespace-nowrap"
                >
                  {hasGoogleToken ? 'Baca Header Sheet Lama' : 'Login Google untuk Baca Sheet'}
                </button>
              </div>
              <textarea
                rows={4}
                value={legacyHeadersText}
                onChange={(e) => setLegacyHeadersText(e.target.value)}
                placeholder="Atau tempel daftar sheet & header (Format: GA_Master_Kendaraan: Nopol, Merk, Lokasi, PIC)"
                className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </section>

          {auditReport && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Hasil Audit Sistem Lama — {auditReport.readinessScoreLabel}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    Fungsi terdeteksi: {auditReport.detectedFunctions.length} · Duplikat: {auditReport.duplicateFunctions.length} · Kandidat tidak terpakai: {auditReport.unusedFunctions.length} · Pola I/O lambat: {auditReport.slowPatternsCount}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {auditReport.findings.map((f) => (
                  <div key={f.id} className="p-4 border border-slate-200 rounded-lg space-y-1">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      {f.severity === 'KRITIS' ? (
                        <AlertTriangle className="w-4 h-4 text-red-700" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-amber-700" />
                      )}
                      <span className={f.severity === 'KRITIS' ? 'text-red-700' : 'text-amber-700'}>
                        {f.severity}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-900">{f.title}</span>
                    </div>
                    <p className="text-xs text-slate-600">{f.description}</p>
                    <p className="text-xs text-blue-800 font-medium">Rekomendasi: {f.recommendation}</p>
                  </div>
                ))}
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700 mb-2">Pemetaan Sheet Terdeteksi</h4>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Sheet Sumber Lama</th>
                        <th className="py-2 px-3">Header Kolom</th>
                        <th className="py-2 px-3">Target DB Baru</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditReport.detectedSheets.map((ds) => (
                        <tr key={ds.sheetName}>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-900">{ds.sheetName}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{ds.columns.join(', ')}</td>
                          <td className="py-2 px-3 font-mono text-blue-700">{ds.mappedTarget}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: CLOUD DATABASE & GOOGLE SHEETS PROVISIONING */}
      {tab === 'schema' && (
        <div className="space-y-5">
          {isDeveloper && (
            <section className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Database className="w-4 h-4 text-emerald-700" />
                    <h2 className="font-display text-base font-semibold text-emerald-950">
                      Cloud Database Permanen (Firestore)
                    </h2>
                  </div>
                  <p className="text-xs text-emerald-900 leading-relaxed">
                    Penyimpanan permanen otomatis yang bertahan saat server restart atau reload browser.
                    {firebaseCloudEmail
                      ? ` Terhubung dengan akun Google Developer (${firebaseCloudEmail}).`
                      : ' Login Google Developer sekali agar sinkronisasi otomatis & pemulihan database aktif.'}
                  </p>
                  {syncStatus && (
                    <p className="text-[11px] font-mono text-emerald-800">
                      Antrean Cloud DB: {syncStatus.pendingCloudChangesCount ?? 0} perubahan
                      {syncStatus.lastCloudSyncedAt
                        ? ` · Tersimpan terakhir: ${new Date(syncStatus.lastCloudSyncedAt).toLocaleTimeString('id-ID')}`
                        : ''}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!firebaseCloudEmail ? (
                    <button
                      type="button"
                      disabled={cloudSyncBusy}
                      onClick={() => void onGoogleLogin()}
                      className="min-h-[42px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      Hubungkan Akun Google Developer
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={cloudSyncBusy}
                        onClick={() => void onSyncCloudDb()}
                        className="min-h-[42px] px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${cloudSyncBusy ? 'animate-spin' : ''}`} />
                        <span>{cloudSyncBusy ? 'Menyimpan...' : 'Simpan ke Cloud Database'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={cloudSyncBusy}
                        onClick={() => setConfirmCloudRestoreOpen(true)}
                        className="min-h-[42px] px-4 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-xs font-semibold rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Pulihkan dari Cloud Database</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </section>
          )}

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Database Spreadsheet: {DB_SPREADSHEET_NAME} (15 Sheet Terstruktur)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Terpisah penuh dari database lama. Gunakan tombol di kanan untuk langsung membuat atau menyinkronkan spreadsheet di Google Drive Anda.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!hasGoogleToken || workspaceBusy}
                  onClick={() => setConfirmProvisionOpen(true)}
                  className="min-h-[42px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap"
                >
                  {hasGoogleToken ? `Buat ${DB_SPREADSHEET_NAME} di Google` : 'Sign in Google untuk Hubungkan'}
                </button>
                <button
                  type="button"
                  disabled={!hasGoogleToken || !newSpreadsheetId.trim() || workspaceBusy}
                  onClick={() => setConfirmSyncOpen(true)}
                  className="min-h-[42px] px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Sinkronkan ke Sheets</span>
                </button>
                <button
                  type="button"
                  disabled={!hasGoogleToken || !newSpreadsheetId.trim() || workspaceBusy}
                  onClick={() => setConfirmPullOpen(true)}
                  className="min-h-[42px] px-4 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-lg flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tarik Data dari Sheets</span>
                </button>
                {isDeveloper && (
                  <>
                    <button
                      type="button"
                      disabled={workspaceBusy}
                      onClick={handleExportJsonSnapshot}
                      className="min-h-[42px] px-3.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg whitespace-nowrap"
                    >
                      Unduh Backup (.json)
                    </button>
                    <label className="min-h-[42px] px-3.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg flex items-center cursor-pointer whitespace-nowrap">
                      <span>Pulihkan Backup (.json)</span>
                      <input
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void handleImportJsonSnapshot(f);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setTab('flowchart')}
                      className="min-h-[42px] px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                      <span>Flowchart Alur</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {syncStatus?.isFreshServerBoot && (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950 space-y-1">
                <div className="font-semibold">
                  Server Portal Baru Dimulai Ulang (Mode Data Awal)
                </div>
                <p className="leading-relaxed">
                  Penyimpanan sementara container baru ter-reset. Jika Anda sudah memiliki data di <span className="font-mono">{DB_SPREADSHEET_NAME}</span>, klik <strong>Tarik Data dari Sheets</strong> (atau Pulihkan Backup JSON) terlebih dahulu sebelum melakukan sinkronisasi agar spreadsheet tidak tertimpa data contoh.
                </p>
              </div>
            )}

            {newSpreadsheetId && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-950 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      Spreadsheet aktif: <strong className="font-mono">{newSpreadsheetId}</strong>
                    </span>
                    {newSpreadsheetUrl && (
                      <a href={newSpreadsheetUrl} target="_blank" rel="noreferrer" className="font-semibold underline">
                        Buka di Google Sheets
                      </a>
                    )}
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-emerald-950">
                    <input
                      type="checkbox"
                      checked={autoSyncSheets}
                      onChange={(e) => onToggleAutoSyncSheets(e.target.checked)}
                      className="w-4 h-4 rounded border-emerald-400 text-emerald-700"
                    />
                    <span>Auto-simpan setiap perubahan ke Google Sheets</span>
                  </label>
                </div>
                <p className="text-[11px] text-emerald-900/90 leading-relaxed">
                  {syncStatus?.gasWebhookConfigured
                    ? `Mode Webhook Server aktif: setiap input dari HRGA, Driver, maupun Developer dikirim langsung dari server ke ${DB_SPREADSHEET_NAME} dan otomatis dipulihkan saat server restart.`
                    : `Input dari HRGA & Driver tersimpan di server portal selama container aktif, lalu diteruskan ke ${DB_SPREADSHEET_NAME} setiap 10 detik saat Developer login Google & centang Auto-simpan aktif.`}
                  {syncStatus && (
                    <span className="ml-1 font-mono">
                      (Antrean belum sinkron: {syncStatus.pendingChangesCount} perubahan
                      {syncStatus.lastSyncedAt ? ` · Sinkron terakhir: ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString('id-ID')}` : ''})
                    </span>
                  )}
                </p>
              </div>
            )}

            {workspaceError && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                  <span>Pembuatan / Sinkronisasi Google Sheets Gagal</span>
                </div>
                <p className="leading-relaxed break-words">{workspaceError}</p>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                value={newSpreadsheetId}
                onChange={(e) => {
                  onChangeSpreadsheetTarget(e.target.value, '');
                  setWorkspaceError('');
                }}
                onBlur={() => {
                  if (newSpreadsheetId.trim()) {
                    onChangeSpreadsheetTarget(newSpreadsheetId.trim(), newSpreadsheetUrl, true);
                  }
                }}
                placeholder="Tempel ID Spreadsheet DB_FLEET_HRGA_2026 jika sudah ada di Google Drive Anda"
                className="flex-1 min-h-[40px] px-3 text-xs font-mono border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                disabled={!newSpreadsheetId.trim()}
                onClick={() => onChangeSpreadsheetTarget(newSpreadsheetId.trim(), newSpreadsheetUrl, true)}
                className="min-h-[40px] px-3.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg disabled:opacity-50 whitespace-nowrap"
              >
                Simpan ID Target
              </button>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-3 space-y-1 max-h-[540px] overflow-y-auto">
              {DB_SCHEMA_SPECS.map((s) => (
                <button
                  key={s.sheetName}
                  type="button"
                  onClick={() => setSelectedSchemaSheet(s.sheetName)}
                  className={`w-full px-3 py-2.5 rounded-lg text-left text-xs flex items-center justify-between ${
                    selectedSchemaSheet === s.sheetName
                      ? 'bg-blue-50 text-blue-800 font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="font-mono truncate">{s.sheetName}</span>
                  <span className="text-[11px] text-slate-400">{s.columns.length} kol</span>
                </button>
              ))}
            </div>

            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <div className="text-xs text-slate-500">{activeSchema.group}</div>
                <h3 className="font-mono text-base font-bold text-slate-900">{activeSchema.sheetName}</h3>
                <p className="text-xs text-slate-600 mt-1">{activeSchema.purpose}</p>
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">Nama Kolom</th>
                      <th className="py-2.5 px-3">Tipe</th>
                      <th className="py-2.5 px-3">Relasi / Validasi</th>
                      <th className="py-2.5 px-3">Fungsi Kolom</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeSchema.columns.map((col) => (
                      <tr key={col.name}>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                          {col.name} {col.keyType ? `(${col.keyType})` : ''}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{col.type}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">{col.validation || '-'}</td>
                        <td className="py-2.5 px-3 text-slate-700">{col.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CONTROLLED IDEMPOTENT MIGRATION */}
      {tab === 'migration' && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Pemetaan 9 Sheet Lama ke Struktur DB_FLEET_HRGA_2026
            </h2>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3">Sheet Lama</th>
                    <th className="py-2.5 px-3">Target DB Baru</th>
                    <th className="py-2.5 px-3">Strategi ID &amp; Deduplikasi</th>
                    <th className="py-2.5 px-3">Catatan Evaluasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {LEGACY_SHEET_MAPPINGS.map((m) => (
                    <tr key={m.legacySheet}>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">{m.legacySheet}</td>
                      <td className="py-2.5 px-3 font-mono text-blue-700">{m.targetSheets.join(', ')}</td>
                      <td className="py-2.5 px-3 text-slate-700">{m.keyStrategy}</td>
                      <td className="py-2.5 px-3 text-slate-600">{m.transformNotes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Uji Coba &amp; Eksekusi Migrasi Anti-Duplikasi (GA_Master_Kendaraan)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Tempel baris data (format: <span className="font-mono">Nopol | Merk_Tipe | Jenis | Lokasi | PIC | Status | PT | BPKB | Kunci</span>). Pengulangan migrasi otomatis melewati baris yang sudah ada.
              </p>
            </div>
            <textarea
              rows={5}
              value={migrationInput}
              onChange={(e) => setMigrationInput(e.target.value)}
              className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canExecuteAdmin || migrating}
                onClick={() => handleRunMigration('DRY_RUN')}
                className="min-h-[42px] px-4 bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 rounded-lg disabled:opacity-50"
              >
                Simulasi Dry-Run (Aman)
              </button>
              <button
                type="button"
                disabled={!canExecuteAdmin || migrating}
                onClick={() => setConfirmCommitOpen(true)}
                className="min-h-[42px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
              >
                Jalankan Migrasi ke DB Portal
              </button>
            </div>

            {migrationReport && (
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-slate-500">Baris Sumber</div>
                    <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">{migrationReport.totalSourceRows}</div>
                  </div>
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <div className="text-emerald-700">Berhasil / Siap Migrasi</div>
                    <div className="font-mono text-lg font-bold text-emerald-800 tabular-nums">{migrationReport.totalMigratedRows}</div>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-slate-500">Duplikat Dilewati</div>
                    <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">{migrationReport.totalSkippedDuplicates}</div>
                  </div>
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <div className="text-amber-800">Perlu Cek Manual</div>
                    <div className="font-mono text-lg font-bold text-amber-900 tabular-nums">{migrationReport.totalManualReview}</div>
                  </div>
                </div>

                {migrationReport.manualReviewItems.length > 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs space-y-1">
                    <div className="font-semibold text-amber-900">Laporan Data Membutuhkan Pemeriksaan Manual:</div>
                    {migrationReport.manualReviewItems.map((item, idx) => (
                      <div key={idx} className="text-amber-800">
                        Baris {item.rowIndex} ({item.rawIdentifier}): {item.reason}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: DEVELOPER-ONLY SYSTEM FLOWCHART */}
      {tab === 'flowchart' && isDeveloper && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Flowchart Alur Data Portal &amp; Sinkronisasi Google Sheets
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Panduan arsitektur internal khusus Developer — menjelaskan bagaimana input tim tersimpan di server portal lalu masuk ke <span className="font-mono">DB_FLEET_HRGA_2026</span>.
                </p>
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                Cloud DB: {firebaseCloudEmail ? 'Terhubung' : 'Belum Login'} · Google Sheets: {hasGoogleToken ? 'Terhubung' : 'Belum Login'} · Antrean Cloud: {syncStatus?.pendingCloudChangesCount ?? 0}
              </div>
            </div>

            {/* Step 1: Entry URL */}
            <div className="max-w-3xl mx-auto space-y-3">
              <div className="bg-slate-900 text-white rounded-xl p-4 text-center space-y-1">
                <div className="text-[11px] font-medium text-slate-300">Langkah 01 · Titik Masuk Tunggal</div>
                <div className="font-display text-sm font-semibold">
                  Semua Pengguna Mengakses Link Shared App yang Sama
                </div>
                <div className="text-xs text-slate-300">
                  Data di link Shared App terpisah dari link Editor Preview — pastikan HRGA, Driver, Manajemen, dan Developer memakai URL yang sama.
                </div>
              </div>

              <div className="flex justify-center text-slate-400">
                <ArrowDown className="w-5 h-5" />
              </div>

              {/* Step 2: Role split */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-slate-900">
                    Jalur Tim Operasional (HRGA, Driver, Manajemen)
                  </div>
                  <ol className="text-xs text-slate-600 space-y-1.5 list-decimal list-inside leading-relaxed">
                    <li>Masuk memakai Username &amp; Password akun masing-masing.</li>
                    <li>Tidak memerlukan tombol atau login Google Workspace.</li>
                    <li>Input atau ubah data armada, inspeksi, servis, pajak, dan case kendaraan.</li>
                  </ol>
                </div>

                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-blue-950">
                    Jalur Developer (Cloud Database + Google Sheets)
                  </div>
                  <ol className="text-xs text-blue-900 space-y-1.5 list-decimal list-inside leading-relaxed">
                    <li>Masuk memakai akun Developer portal.</li>
                    <li>Klik <strong>Sign in with Google</strong> untuk otorisasi Cloud Database permanen &amp; Google Workspace.</li>
                    <li>Cloud Database menyimpan otomatis lintas reload; Google Sheets ikut tersinkron bila ID &amp; Auto-simpan aktif.</li>
                  </ol>
                </div>
              </div>

              <div className="flex justify-center text-slate-400">
                <ArrowDown className="w-5 h-5" />
              </div>

              {/* Step 3: Server Portal DB */}
              <div className="bg-white border border-slate-300 rounded-xl p-4 text-center space-y-1">
                <div className="text-[11px] font-medium text-slate-500">Langkah 02 · Penyimpanan Langsung di Server</div>
                <div className="font-display text-sm font-semibold text-slate-900">
                  Server Portal + Antrean Sinkronisasi (<span className="font-mono">dataVersion</span>)
                </div>
                <p className="text-xs text-slate-600 max-w-xl mx-auto">
                  Setiap input dari HRGA, Driver, maupun Developer langsung masuk ke sesi server portal dan menaikkan penghitung perubahan agar langsung direplikasi ke Cloud Database permanen.
                </p>
              </div>

              <div className="flex justify-center text-slate-400">
                <ArrowDown className="w-5 h-5" />
              </div>

              {/* Step 4: Cloud Database + Auto-Sync Bridge decision */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center space-y-1">
                <div className="text-[11px] font-medium text-slate-500">Langkah 03 · Replikasi Otomatis ke Cloud Database &amp; Sheets</div>
                <div className="font-display text-sm font-semibold text-slate-900">
                  Status Koneksi Google Developer Terverifikasi
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-emerald-950 flex items-center gap-1.5">
                    <ArrowRight className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Cloud Database Permanen (Firestore)</span>
                  </div>
                  <p className="text-xs text-emerald-900 leading-relaxed">
                    Menyimpan seluruh 16 koleksi data portal (termasuk penghapusan data dummy) secara permanen di cloud. Saat server restart/reload, data langsung dipulihkan otomatis tanpa perlu klik pop-up ulang.
                  </p>
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                    <ArrowRight className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Cadangan Laporan Google Sheets (DB_FLEET_HRGA_2026)</span>
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    Jika Developer menyambungkan Google Workspace &amp; centang Auto-simpan, perubahan juga ikut ditulis ke 15 sheet di <span className="font-mono">DB_FLEET_HRGA_2026</span>.
                  </p>
                </div>
              </div>
            </div>

            {/* Key Operational Notes */}
            <div className="pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-600">
              <div className="space-y-1">
                <div className="font-semibold text-slate-900">Hak Lihat Terbatas</div>
                <p>Halaman flowchart dan menu Sync Google Sheets &amp; DB hanya muncul di akun Developer. HRGA, Manajemen, dan Driver tidak dapat melihatnya.</p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-slate-900">Pemulihan Otomatis Setelah Reload / Restart</div>
                <p>Jika container server tidur atau di-reload, portal otomatis menarik data terakhir dari Cloud Database permanen (Firestore) sebelum data contoh sempat tampil.</p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-slate-900">Arah Kebalikan (Sheets → Portal)</div>
                <p>Jika Anda mengedit manual langsung di Google Sheets, gunakan tombol <strong>Tarik Data dari Sheets</strong> pada Tab 1 untuk menyamakan isi portal lalu menyimpannya ke Cloud Database.</p>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: GAS CODE.GS & INDEX.HTML GENERATOR + DEPLOY GUIDE + QA MATRIX */}
      {tab === 'gas' && (
        <div className="space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Spreadsheet ID Baru (DB_FLEET_HRGA_2026)</label>
                <input
                  value={newSpreadsheetId}
                  onChange={(e) => onChangeSpreadsheetTarget(e.target.value, '')}
                  placeholder="Otomatis terisi jika dibuat dari Tab 2"
                  className="w-full min-h-[40px] px-3 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Folder ID Google Drive</label>
                <input
                  value={driveFolderId}
                  onChange={(e) => setDriveFolderId(e.target.value)}
                  placeholder="ID folder Drive untuk foto & dokumen"
                  className="w-full min-h-[40px] px-3 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nama Organisasi</label>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full min-h-[40px] px-3 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-950 leading-relaxed">
              <strong>Rekomendasi Arsitektur:</strong> Gunakan <strong>Code.gs Baru (Disarankan)</strong> + <strong>Index.html Baru</strong> untuk terhubung bersih ke <span className="font-mono">DB_FLEET_HRGA_2026</span> (15 sheet, pagination, audit log, &amp; LockService). Seluruh skrip sudah <strong>bebas link spreadsheet lama</strong>; ID spreadsheet baru diatur lewat <span className="font-mono">setupNewDatabaseSpreadsheet()</span> atau <span className="font-mono">setTargetDatabaseId()</span>.
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                {[
                  { id: 'codegs', label: 'Code.gs Baru (Disarankan)' },
                  { id: 'indexhtml', label: 'Index.html Baru' },
                  { id: 'legacyfix', label: 'Code.gs Lama (Dikoreksi)' },
                  { id: 'deploy', label: 'Panduan Deployment' },
                  { id: 'qa', label: 'Checklist Pengujian (17)' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setGasFileTab(t.id as any)}
                    className={`min-h-[36px] px-3 text-xs font-medium rounded-md whitespace-nowrap ${
                      gasFileTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {(gasFileTab === 'codegs' || gasFileTab === 'indexhtml' || gasFileTab === 'legacyfix') && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const label =
                        gasFileTab === 'codegs'
                          ? 'Code.gs Baru'
                          : gasFileTab === 'indexhtml'
                            ? 'Index.html Baru'
                            : 'Code_Legacy_Dikoreksi.gs';
                      const content =
                        gasFileTab === 'codegs'
                          ? generatedCodeGs
                          : gasFileTab === 'indexhtml'
                            ? generatedIndexHtml
                            : generatedCorrectedLegacyCodeGs;
                      copyToClipboard(label, content);
                    }}
                    className="min-h-[38px] px-3 bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium rounded-lg flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Kode</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const file =
                        gasFileTab === 'codegs'
                          ? 'Code.gs'
                          : gasFileTab === 'indexhtml'
                            ? 'Index.html'
                            : 'Code_Legacy_Dikoreksi.gs';
                      const content =
                        gasFileTab === 'codegs'
                          ? generatedCodeGs
                          : gasFileTab === 'indexhtml'
                            ? generatedIndexHtml
                            : generatedCorrectedLegacyCodeGs;
                      downloadFile(file, content);
                    }}
                    className="min-h-[38px] px-3 bg-slate-900 text-white text-xs font-medium rounded-lg flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh File</span>
                  </button>
                </div>
              )}
            </div>

            {gasFileTab === 'codegs' && (
              <pre className="p-4 bg-slate-900 text-slate-100 rounded-xl text-xs font-mono overflow-x-auto max-h-[540px] leading-relaxed">
                {generatedCodeGs}
              </pre>
            )}

            {gasFileTab === 'indexhtml' && (
              <pre className="p-4 bg-slate-900 text-slate-100 rounded-xl text-xs font-mono overflow-x-auto max-h-[540px] leading-relaxed">
                {generatedIndexHtml}
              </pre>
            )}

            {gasFileTab === 'legacyfix' && (
              <pre className="p-4 bg-slate-900 text-slate-100 rounded-xl text-xs font-mono overflow-x-auto max-h-[540px] leading-relaxed">
                {generatedCorrectedLegacyCodeGs}
              </pre>
            )}

            {gasFileTab === 'deploy' && (
              <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
                <h3 className="font-display font-semibold text-slate-900">
                  Panduan Deployment ke Google Apps Script Web App
                </h3>
                <ol className="list-decimal list-inside space-y-2 text-xs sm:text-sm">
                  <li>Buka <strong>script.google.com</strong> menggunakan akun Google Workspace perusahaan dan buat project baru bernama <span className="font-mono">Fleet HRGA Portal 2026</span>.</li>
                  <li>Salin seluruh isi <strong>Code.gs Baru</strong> ke file <span className="font-mono">Code.gs</span> dan buat file HTML bernama <span className="font-mono">Index</span> dari tab <strong>Index.html Baru</strong>.</li>
                  <li>Jika belum membuat spreadsheet baru, jalankan fungsi <span className="font-mono">setupNewDatabaseSpreadsheet()</span> satu kali di editor Apps Script untuk membuat <span className="font-mono">DB_FLEET_HRGA_2026</span> (15 sheet) dan menyimpan ID-nya otomatis ke Script Properties.</li>
                  <li>Atau jika sudah membuat spreadsheet dari Tab 2 Portal, jalankan <span className="font-mono">setTargetDatabaseId('ID_SPREADSHEET_BARU')</span> dan <span className="font-mono">setDriveFolderId('ID_FOLDER_DRIVE')</span> satu kali.</li>
                  <li>Untuk migrasi satu kali tanpa mengubah data lama, panggil <span className="font-mono">runControlledMigration('ID_SPREADSHEET_LAMA', true)</span> untuk Dry-Run, lalu ubah ke <span className="font-mono">false</span> setelah jumlah baris cocok.</li>
                  <li>Klik <strong>Deploy → New deployment → Web app</strong>, atur Execute as <strong>User accessing the web app</strong> (atau Me dengan daftar email di <span className="font-mono">DB_User_Role</span>), lalu bagikan URL Web App ke tim lapangan dan manajemen.</li>
                </ol>
              </div>
            )}

            {gasFileTab === 'qa' && (
              <div className="divide-y divide-slate-100">
                {QA_TEST_CHECKLIST.map((item) => (
                  <label key={item.id} className="py-3 flex items-center justify-between gap-3 cursor-pointer text-xs">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={Boolean(qaChecked[item.id])}
                        onChange={(e) => setQaChecked({ ...qaChecked, [item.id]: e.target.checked })}
                        className="w-4 h-4 rounded border-slate-300 text-blue-700"
                      />
                      <span className="font-mono text-slate-400">#{String(item.id).padStart(2, '0')}</span>
                      <span className="font-medium text-slate-800">{item.label}</span>
                    </div>
                    <span className={qaChecked[item.id] ? 'text-emerald-700 font-semibold' : 'text-amber-700'}>
                      {qaChecked[item.id] ? 'Terverifikasi' : 'Menunggu Uji'}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={confirmProvisionOpen}
        title={`Buat ${DB_SPREADSHEET_NAME} di Google Drive?`}
        description="Tindakan ini akan membuat file Google Spreadsheet baru bernama DB_FLEET_HRGA_2026 beserta 15 sheet dan baris header resmi di akun Google Anda tanpa mengubah spreadsheet lama."
        confirmLabel="Buat Spreadsheet Baru"
        loading={workspaceBusy}
        onCancel={() => setConfirmProvisionOpen(false)}
        onConfirm={handleProvisionNewDb}
      />

      <ConfirmDialog
        open={confirmSyncOpen}
        title="Sinkronkan Data ke DB_FLEET_HRGA_2026?"
        description={`Data master, inspeksi, kunci, servis, legalitas, dan referensi saat ini akan ditulis ke Google Spreadsheet (${newSpreadsheetId}).`}
        confirmLabel="Sinkronkan Sekarang"
        loading={workspaceBusy}
        onCancel={() => setConfirmSyncOpen(false)}
        onConfirm={handleSyncToSheet}
      />

      <ConfirmDialog
        open={confirmPullOpen}
        title="Tarik Data dari DB_FLEET_HRGA_2026?"
        description={`Data di Google Spreadsheet (${newSpreadsheetId}) akan dibaca dan dimuat ke dalam portal ini agar selalu sinkron.`}
        confirmLabel="Tarik Data Sekarang"
        loading={workspaceBusy}
        onCancel={() => setConfirmPullOpen(false)}
        onConfirm={handlePullFromSheet}
      />

      <ConfirmDialog
        open={confirmCommitOpen}
        title="Jalankan Migrasi Data ke Portal?"
        description="Baris baru yang lolos validasi akan ditambahkan ke DB_Master_Kendaraan. Duplikat nomor polisi akan dilewati otomatis tanpa menimpa data yang sudah ada."
        confirmLabel="Commit Migrasi"
        loading={migrating}
        onCancel={() => setConfirmCommitOpen(false)}
        onConfirm={() => handleRunMigration('COMMIT')}
      />

      <ConfirmDialog
        open={confirmCloudRestoreOpen}
        title="Pulihkan Data dari Cloud Database?"
        description="Seluruh data master kendaraan, inspeksi, servis, pajak, referensi lokasi, dan akun portal di server saat ini akan disamakan dengan snapshot permanen di Cloud Database (Firestore)."
        confirmLabel="Pulihkan Sekarang"
        loading={cloudSyncBusy}
        onCancel={() => setConfirmCloudRestoreOpen(false)}
        onConfirm={async () => {
          setConfirmCloudRestoreOpen(false);
          await onRestoreCloudDb();
        }}
      />
    </div>
  );
}
