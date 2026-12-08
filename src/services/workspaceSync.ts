import { DB_SCHEMA_SPECS, DB_SPREADSHEET_NAME } from '../data/schemaDefinition';
import type { PortalDatabaseState } from '../data/seedData';
import { getAccessToken } from './googleAuth';

export interface ProvisionedSpreadsheetResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetsCount: number;
}

export interface LegacySpreadsheetInspectResult {
  spreadsheetId: string;
  title: string;
  sheets: { title: string; headers: string[]; rowCount: number }[];
}

async function parseGoogleApiError(res: Response, fallbackPrefix: string): Promise<string> {
  const raw = await res.text();
  try {
    const parsed = JSON.parse(raw);
    const err = parsed?.error || {};
    const msg = String(err.message || raw);
    const status = String(err.status || '');
    const code = Number(err.code || res.status);

    if (code === 401) {
      return `${fallbackPrefix}: Sesi izin Google sudah kedaluwarsa. Klik "Keluar Google" lalu "Sign in with Google" lagi.`;
    }
    if (msg.includes('has not been used in project') || msg.includes('it is disabled') || status === 'PERMISSION_DENIED') {
      return `${fallbackPrefix}: Google Sheets API belum aktif atau izin akses belum dicentang (${msg}). Alternatif tercepat tanpa konfigurasi Cloud: buka Tab 4 → salin Code.gs Baru ke script.google.com dan jalankan setupNewDatabaseSpreadsheet().`;
    }
    if (msg.includes('insufficient authentication scopes') || code === 403) {
      return `${fallbackPrefix}: Izin Google Sheets/Drive belum dicentang saat login (${msg}). Silakan keluar lalu login ulang dan centang semua izin akses.`;
    }
    return `${fallbackPrefix} (${code}): ${msg}`;
  } catch {
    return `${fallbackPrefix} (${res.status}): ${raw}`;
  }
}

export async function provisionNewGoogleSpreadsheet(): Promise<ProvisionedSpreadsheetResult> {
  const token = getAccessToken();
  if (!token) throw new Error('Silakan masuk dengan Google terlebih dahulu.');

  const body = {
    properties: {
      title: DB_SPREADSHEET_NAME,
      timeZone: 'Asia/Jakarta',
    },
    sheets: DB_SCHEMA_SPECS.map((spec, idx) => ({
      properties: {
        sheetId: idx + 1,
        title: spec.sheetName,
        gridProperties: { frozenRowCount: 1 },
      },
    })),
  };

  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!createRes.ok) {
    throw new Error(await parseGoogleApiError(createRes, 'Gagal membuat DB_FLEET_HRGA_2026 di Google Sheets'));
  }

  const created = await createRes.json();
  const spreadsheetId = created.spreadsheetId as string;

  // Populate header rows across all 15 sheets in one batch call
  const headerData = DB_SCHEMA_SPECS.map((spec) => ({
    range: `'${spec.sheetName}'!A1`,
    values: [spec.columns.map((c) => c.name)],
  }));

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: headerData,
      }),
    }
  );

  if (!batchRes.ok) {
    throw new Error(await parseGoogleApiError(batchRes, 'Spreadsheet dibuat, namun gagal mengisi header'));
  }

  return {
    spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl as string,
    sheetsCount: DB_SCHEMA_SPECS.length,
  };
}

async function getExistingSheetTitles(spreadsheetId: string, token: string): Promise<Set<string>> {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties.title`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!metaRes.ok) {
    throw new Error(await parseGoogleApiError(metaRes, 'Gagal membaca struktur tab Google Sheets'));
  }
  const meta = await metaRes.json();
  const titles = (meta.sheets || []).map((s: any) => String(s?.properties?.title || '').trim()).filter(Boolean);
  return new Set(titles);
}

async function ensureMissingTabsExist(spreadsheetId: string, token: string, requiredTabs: string[]): Promise<void> {
  const existing = await getExistingSheetTitles(spreadsheetId, token);
  const missing = requiredTabs.filter((name) => !existing.has(name));
  if (missing.length === 0) return;

  const requests = missing.map((title) => ({
    addSheet: {
      properties: {
        title,
        gridProperties: { frozenRowCount: 1 },
      },
    },
  }));

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests }),
    }
  );
  if (!res.ok) {
    throw new Error(await parseGoogleApiError(res, 'Gagal menambahkan tab baru ke Google Sheets'));
  }
}

export async function syncPortalSnapshotToSheet(
  spreadsheetId: string,
  state: Pick<
    PortalDatabaseState,
    | 'vehicles'
    | 'inspections'
    | 'keyHistory'
    | 'kmLogs'
    | 'legalities'
    | 'taxes'
    | 'services'
    | 'serviceDetails'
    | 'cases'
    | 'loans'
    | 'documents'
    | 'auditLogs'
    | 'users'
    | 'references'
    | 'configs'
    | 'hrCases'
    | 'hrCaseDiscussions'
  >
): Promise<{ updatedCells: number }> {
  const token = getAccessToken();
  if (!token) throw new Error('Silakan masuk dengan Google terlebih dahulu.');

  await ensureMissingTabsExist(
    spreadsheetId,
    token,
    DB_SCHEMA_SPECS.map((s) => s.sheetName)
  );

  const toRows = (sheetName: string, records: Record<string, any>[]) => {
    const spec = DB_SCHEMA_SPECS.find((s) => s.sheetName === sheetName);
    if (!spec) return [];
    const header = spec.columns.map((c) => c.name);
    const body = records.map((rec) =>
      spec.columns.map((c) => (rec[c.name] === undefined || rec[c.name] === null ? '' : String(rec[c.name])))
    );
    return [header, ...body];
  };

  const data = [
    { range: 'DB_Master_Kendaraan!A1', values: toRows('DB_Master_Kendaraan', state.vehicles) },
    { range: 'DB_Pemeriksaan_Aktual!A1', values: toRows('DB_Pemeriksaan_Aktual', state.inspections) },
    { range: 'DB_Riwayat_Kunci!A1', values: toRows('DB_Riwayat_Kunci', state.keyHistory) },
    { range: 'DB_Log_KM!A1', values: toRows('DB_Log_KM', state.kmLogs) },
    { range: 'DB_Legalitas!A1', values: toRows('DB_Legalitas', state.legalities) },
    { range: 'DB_Pajak_Kendaraan!A1', values: toRows('DB_Pajak_Kendaraan', state.taxes) },
    { range: 'DB_Servis!A1', values: toRows('DB_Servis', state.services) },
    { range: 'DB_Detail_Servis!A1', values: toRows('DB_Detail_Servis', state.serviceDetails) },
    { range: 'DB_Case_Kendaraan!A1', values: toRows('DB_Case_Kendaraan', state.cases) },
    { range: 'DB_Peminjaman_Unit!A1', values: toRows('DB_Peminjaman_Unit', state.loans) },
    { range: 'DB_Dokumen!A1', values: toRows('DB_Dokumen', state.documents) },
    { range: 'DB_Audit_Log!A1', values: toRows('DB_Audit_Log', state.auditLogs) },
    { range: 'DB_User_Role!A1', values: toRows('DB_User_Role', state.users) },
    { range: 'DB_Referensi!A1', values: toRows('DB_Referensi', state.references) },
    { range: 'DB_Config!A1', values: toRows('DB_Config', state.configs) },
    { range: 'DB_Case_Umum!A1', values: toRows('DB_Case_Umum', state.hrCases || []) },
    { range: 'DB_Diskusi_Case!A1', values: toRows('DB_Diskusi_Case', state.hrCaseDiscussions || []) },
  ];

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }),
    }
  );

  if (!res.ok) {
    throw new Error(await parseGoogleApiError(res, 'Sinkronisasi ke Google Sheets gagal'));
  }

  const json = await res.json();

  // Clear trailing stale rows left over if rows were deleted on the portal
  const clearRanges = data.map((entry) => {
    const sheetTitle = entry.range.split('!')[0];
    const startRow = entry.values.length + 1;
    return `'${sheetTitle}'!A${startRow}:Z5000`;
  });
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ranges: clearRanges }),
    }
  ).catch(() => {
    // Non-fatal if clear fails; written cells above are already up to date
  });

  return { updatedCells: Number(json.totalUpdatedCells || 0) };
}

export async function pullPortalFromSheet(
  spreadsheetId: string
): Promise<Partial<PortalDatabaseState>> {
  const token = getAccessToken();
  if (!token) throw new Error('Silakan masuk dengan Google terlebih dahulu.');

  const existingTitles = await getExistingSheetTitles(spreadsheetId, token);
  const availableSpecs = DB_SCHEMA_SPECS.filter((s) => existingTitles.has(s.sheetName));
  if (availableSpecs.length === 0) {
    return {};
  }

  const ranges = availableSpecs.map((s) => encodeURIComponent(`'${s.sheetName}'!A1:Z2000`)).join('&ranges=');
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?ranges=${ranges}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    throw new Error(await parseGoogleApiError(res, 'Gagal membaca data dari Google Sheets'));
  }

  const json = await res.json();
  const valueRanges: { range?: string; values?: string[][] }[] = json.valueRanges || [];

  const parseSheetRows = (sheetName: string, values?: string[][]) => {
    const spec = DB_SCHEMA_SPECS.find((s) => s.sheetName === sheetName);
    if (!spec || !values || values.length < 2) return [];
    const headers = values[0].map((h) => String(h || '').trim());
    const colTypes = new Map(spec.columns.map((c) => [c.name, c.type]));
    const rows: Record<string, any>[] = [];

    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      if (!row || row.join('').trim() === '') continue;
      const obj: Record<string, any> = {};
      headers.forEach((header, idx) => {
        if (!header) return;
        const raw = row[idx] ?? '';
        const type = colTypes.get(header);
        if (type === 'NUMBER') {
          const num = Number(String(raw).replace(/[^0-9.-]/g, ''));
          obj[header] = Number.isFinite(num) ? num : 0;
        } else if (type === 'BOOLEAN') {
          const lowered = String(raw).trim().toLowerCase();
          obj[header] = lowered === 'true' || lowered === 'ya' || lowered === '1';
        } else {
          obj[header] = String(raw);
        }
      });
      rows.push(obj);
    }
    return rows;
  };

  const sheetMap = new Map<string, Record<string, any>[]>();
  availableSpecs.forEach((spec, idx) => {
    sheetMap.set(spec.sheetName, parseSheetRows(spec.sheetName, valueRanges[idx]?.values));
  });

  const out: Partial<PortalDatabaseState> = {};
  const setIfAny = (key: keyof PortalDatabaseState, sheetName: string) => {
    const rows = sheetMap.get(sheetName);
    if (rows && rows.length > 0) {
      (out as any)[key] = rows;
    }
  };

  setIfAny('vehicles', 'DB_Master_Kendaraan');
  setIfAny('inspections', 'DB_Pemeriksaan_Aktual');
  setIfAny('keyHistory', 'DB_Riwayat_Kunci');
  setIfAny('kmLogs', 'DB_Log_KM');
  setIfAny('legalities', 'DB_Legalitas');
  setIfAny('taxes', 'DB_Pajak_Kendaraan');
  setIfAny('services', 'DB_Servis');
  setIfAny('serviceDetails', 'DB_Detail_Servis');
  setIfAny('cases', 'DB_Case_Kendaraan');
  setIfAny('loans', 'DB_Peminjaman_Unit');
  setIfAny('documents', 'DB_Dokumen');
  setIfAny('auditLogs', 'DB_Audit_Log');
  setIfAny('users', 'DB_User_Role');
  setIfAny('references', 'DB_Referensi');
  setIfAny('configs', 'DB_Config');
  setIfAny('hrCases', 'DB_Case_Umum');
  setIfAny('hrCaseDiscussions', 'DB_Diskusi_Case');

  return out;
}

export async function inspectLegacySpreadsheet(spreadsheetId: string): Promise<LegacySpreadsheetInspectResult> {
  const token = getAccessToken();
  if (!token) throw new Error('Silakan masuk dengan Google terlebih dahulu.');

  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!metaRes.ok) {
    const errText = await metaRes.text();
    throw new Error(`Gagal membaca spreadsheet lama: ${errText}`);
  }

  const meta = await metaRes.json();
  const sheetProps = (meta.sheets || []).map((s: any) => s.properties);
  const ranges = sheetProps.map((p: any) => encodeURIComponent(`'${p.title}'!1:1`)).join('&ranges=');

  const valuesRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?ranges=${ranges}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  const valueRanges = valuesRes.ok ? (await valuesRes.json()).valueRanges || [] : [];
  const sheets = sheetProps.map((p: any, idx: number) => ({
    title: String(p.title),
    headers: ((valueRanges[idx]?.values || [[]])[0] || []).map((h: any) => String(h)),
    rowCount: Number(p.gridProperties?.rowCount || 0),
  }));

  return {
    spreadsheetId,
    title: String(meta.properties?.title || 'Spreadsheet Lama'),
    sheets,
  };
}

export async function uploadInspectionPhotoToDrive(
  file: File,
  vehicleId: string
): Promise<{ driveFileId: string; driveUrl: string }> {
  const token = getAccessToken();
  if (!token) throw new Error('Silakan masuk dengan Google untuk mengunggah foto ke Drive.');

  const metadata = {
    name: `INSP_${vehicleId}_${new Date().toISOString().slice(0, 10)}_${file.name}`,
    mimeType: file.type || 'image/jpeg',
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal mengunggah ke Google Drive: ${errText}`);
  }

  const data = await res.json();
  return {
    driveFileId: data.id as string,
    driveUrl: (data.webViewLink as string) || `https://drive.google.com/file/d/${data.id}/view`,
  };
}
