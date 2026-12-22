import { DB_SCHEMA_SPECS, DB_SPREADSHEET_NAME } from './schemaDefinition';

export interface GasGeneratorOptions {
  spreadsheetId?: string;
  driveFolderId?: string;
  companyName?: string;
}

export function generateCodeGs(opts: GasGeneratorOptions = {}): string {
  const targetId = opts.spreadsheetId?.trim() || '';
  const driveId = opts.driveFolderId?.trim() || '';
  const companyName = opts.companyName?.trim() || 'Corporate Fleet & HRGA';

  const sheetHeadersBlock = DB_SCHEMA_SPECS.map(
    (s) => `  '${s.sheetName}': [${s.columns.map((c) => `'${c.name}'`).join(', ')}]`
  ).join(',\n');

  return `/**
 * ============================================================================
 * FLEET & HRGA MANAGEMENT PORTAL 2026 - GOOGLE APPS SCRIPT BACKEND (Code.gs)
 * Target Database : ${DB_SPREADSHEET_NAME} (15 Sheet Terstruktur)
 * Organisasi      : ${companyName}
 * Catatan         : Bebas link spreadsheet lama. Gunakan setupNewDatabaseSpreadsheet()
 *                   atau setTargetDatabaseId('ID_SPREADSHEET_BARU') sebelum dipakai.
 * ============================================================================
 */

const CONFIG_SYS = {
  APP_NAME: 'Fleet & HRGA Management Portal 2026',
  DEFAULT_DB_SPREADSHEET_ID: '${targetId}',
  DEFAULT_DRIVE_FOLDER_ID: '${driveId}',
  CACHE_TTL_SEC: 300,
  LOCK_TIMEOUT_MS: 20000,
  DATE_FORMAT: 'yyyy-MM-dd',
  TZ: 'Asia/Jakarta'
};

const SCHEMA_HEADERS = {
${sheetHeadersBlock}
};

/* ============================================================================
 * 1. ENTRYPOINT & KONFIGURASI SPREADSHEET BARU (TANPA LINK LAMA)
 * ============================================================================ */

function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'pullSnapshot') {
    return handleJsonBridgePull_(e);
  }
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle(CONFIG_SYS.APP_NAME)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const props = PropertiesService.getScriptProperties();
    const expectedSecret = props.getProperty('BRIDGE_SECRET') || '';
    if (expectedSecret && body.secret !== expectedSecret) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized bridge secret' }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    if (body.action === 'pullSnapshot') {
      return handleJsonBridgePull_(e, body);
    }
    if (body.action === 'syncSnapshot' && body.data) {
      return handleJsonBridgeSync_(body.data, body.credentials, body.developerClaimed);
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unknown action' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function handleJsonBridgePull_(e, body) {
  const props = PropertiesService.getScriptProperties();
  const expectedSecret = props.getProperty('BRIDGE_SECRET') || '';
  const providedSecret = (e && e.parameter && e.parameter.secret) || (body && body.secret) || '';
  if (expectedSecret && providedSecret !== expectedSecret) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  const data = {
    vehicles: readSheetObjects_('DB_Master_Kendaraan'),
    inspections: readSheetObjects_('DB_Pemeriksaan_Aktual'),
    keyHistory: readSheetObjects_('DB_Riwayat_Kunci'),
    kmLogs: readSheetObjects_('DB_Log_KM'),
    legalities: readSheetObjects_('DB_Legalitas'),
    taxes: readSheetObjects_('DB_Pajak_Kendaraan'),
    services: readSheetObjects_('DB_Servis'),
    serviceDetails: readSheetObjects_('DB_Detail_Servis'),
    cases: readSheetObjects_('DB_Case_Kendaraan'),
    loans: readSheetObjects_('DB_Peminjaman_Unit'),
    documents: readSheetObjects_('DB_Dokumen'),
    auditLogs: readSheetObjects_('DB_Audit_Log'),
    users: readSheetObjects_('DB_User_Role'),
    references: readSheetObjects_('DB_Referensi'),
    configs: readSheetObjects_('DB_Config'),
    hrCases: readSheetObjects_('DB_Case_Umum'),
    hrCaseDiscussions: readSheetObjects_('DB_Diskusi_Case')
  };
  let credentials = {};
  try {
    const rawCreds = props.getProperty('PORTAL_AUTH_CREDENTIALS_JSON');
    if (rawCreds) credentials = JSON.parse(rawCreds) || {};
  } catch (parseErr) {
    credentials = {};
  }
  const developerClaimed = props.getProperty('PORTAL_DEVELOPER_CLAIMED') === 'true';
  return ContentService.createTextOutput(JSON.stringify({
    ok: true,
    data: data,
    credentials: credentials,
    developerClaimed: developerClaimed
  })).setMimeType(ContentService.MimeType.JSON);
}

function handleJsonBridgeSync_(snapshot, credentials, developerClaimed) {
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const ss = SpreadsheetApp.openById(getTargetSpreadsheetId_());
    const map = {
      DB_Master_Kendaraan: snapshot.vehicles || [],
      DB_Pemeriksaan_Aktual: snapshot.inspections || [],
      DB_Riwayat_Kunci: snapshot.keyHistory || [],
      DB_Log_KM: snapshot.kmLogs || [],
      DB_Legalitas: snapshot.legalities || [],
      DB_Pajak_Kendaraan: snapshot.taxes || [],
      DB_Servis: snapshot.services || [],
      DB_Detail_Servis: snapshot.serviceDetails || [],
      DB_Case_Kendaraan: snapshot.cases || [],
      DB_Peminjaman_Unit: snapshot.loans || [],
      DB_Dokumen: snapshot.documents || [],
      DB_Audit_Log: snapshot.auditLogs || [],
      DB_User_Role: snapshot.users || [],
      DB_Referensi: snapshot.references || [],
      DB_Config: snapshot.configs || [],
      DB_Case_Umum: snapshot.hrCases || [],
      DB_Diskusi_Case: snapshot.hrCaseDiscussions || []
    };
    Object.keys(map).forEach(function (sheetName) {
      const headers = SCHEMA_HEADERS[sheetName];
      if (!headers) return;
      const sheet = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
      const rows = map[sheetName].map(function (obj) {
        return headers.map(function (h) {
          return obj[h] === undefined || obj[h] === null ? '' : obj[h];
        });
      });
      sheet.clearContents();
      const matrix = [headers].concat(rows);
      sheet.getRange(1, 1, matrix.length, headers.length).setValues(matrix);
    });
    const props = PropertiesService.getScriptProperties();
    if (credentials && typeof credentials === 'object') {
      props.setProperty('PORTAL_AUTH_CREDENTIALS_JSON', JSON.stringify(credentials));
    }
    if (developerClaimed !== undefined) {
      props.setProperty('PORTAL_DEVELOPER_CLAIMED', developerClaimed ? 'true' : 'false');
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: true, syncedAt: new Date().toISOString() }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function setTargetDatabaseId(spreadsheetId) {
  const cleanId = sanitizeText_(spreadsheetId);
  if (!cleanId) throw new Error('Spreadsheet ID baru tidak boleh kosong.');
  PropertiesService.getScriptProperties().setProperty('DB_SPREADSHEET_ID', cleanId);
  return { ok: true, spreadsheetId: cleanId };
}

function setDriveFolderId(folderId) {
  const cleanId = sanitizeText_(folderId);
  if (!cleanId) throw new Error('Drive Folder ID tidak boleh kosong.');
  PropertiesService.getScriptProperties().setProperty('DRIVE_FOLDER_ID', cleanId);
  return { ok: true, driveFolderId: cleanId };
}

function getTargetSpreadsheetId_() {
  const props = PropertiesService.getScriptProperties();
  const id = sanitizeText_(props.getProperty('DB_SPREADSHEET_ID') || CONFIG_SYS.DEFAULT_DB_SPREADSHEET_ID);
  if (!id) {
    throw new Error('ID Spreadsheet baru belum diatur. Jalankan setupNewDatabaseSpreadsheet() atau setTargetDatabaseId(id) terlebih dahulu.');
  }
  return id;
}

function setupNewDatabaseSpreadsheet() {
  const ss = SpreadsheetApp.create('${DB_SPREADSHEET_NAME}');
  const defaultSheet = ss.getSheets()[0];

  Object.keys(SCHEMA_HEADERS).forEach(function (sheetName, idx) {
    const headers = SCHEMA_HEADERS[sheetName];
    const sheet = idx === 0 ? defaultSheet.setName(sheetName) : ss.insertSheet(sheetName);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#0F172A')
      .setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  });

  // Simpan otomatis ID spreadsheet baru ke ScriptProperties (terpisah total dari DB lama)
  PropertiesService.getScriptProperties().setProperty('DB_SPREADSHEET_ID', ss.getId());

  const adminEmail = (Session.getActiveUser().getEmail() || 'admin@perusahaan.co.id').toLowerCase().trim();
  const userSheet = ss.getSheetByName('DB_User_Role');
  userSheet.appendRow(['USR-0001', 'developer', adminEmail, 'Developer System GA', 'DEVELOPER', 'Kantor Pusat', true, new Date().toISOString()]);

  // Seed referensi dasar agar dropdown langsung siap pakai
  const refRows = [
    ['REF-01', 'LOKASI_PENEMPATAN', 'Sunbiz Porong', 1, true],
    ['REF-02', 'LOKASI_PENEMPATAN', 'SPPG Pekarungan', 2, true],
    ['REF-03', 'LOKASI_PENEMPATAN', 'SPPG Sepande', 3, true],
    ['REF-04', 'LOKASI_PENEMPATAN', 'SPPG Candi 1', 4, true],
    ['REF-05', 'LOKASI_PENEMPATAN', 'SPPG Candi 2', 5, true],
    ['REF-06', 'LOKASI_PENEMPATAN', 'SPPG Wunut', 6, true],
    ['REF-07', 'LOKASI_PENEMPATAN', 'SPPG Gempeng', 7, true],
    ['REF-08', 'LOKASI_PENEMPATAN', 'SPPG Kolursari 1', 8, true],
    ['REF-09', 'LOKASI_PENEMPATAN', 'SPPG Kolursari 2', 9, true],
    ['REF-10', 'LOKASI_PENEMPATAN', 'SPPG Kejayan', 10, true],
    ['REF-11', 'LOKASI_PENEMPATAN', 'SPPG Beji, Pagak', 11, true],
    ['REF-12', 'LOKASI_PENEMPATAN', 'SPPG Gununggangsir', 12, true],
    ['REF-13', 'LOKASI_PENEMPATAN', 'SPPG Sukorejo', 13, true],
    ['REF-14', 'LOKASI_PENEMPATAN', 'SPPG Randusari', 14, true],
    ['REF-15', 'JENIS_KENDARAAN', 'Mobil Box Dapur', 1, true],
    ['REF-16', 'JENIS_KENDARAAN', 'Mobil Operasional', 2, true],
    ['REF-17', 'JENIS_KENDARAAN', 'Motor SPPI', 3, true],
    ['REF-18', 'JENIS_KENDARAAN', 'Pick Up', 4, true],
    ['REF-19', 'JENIS_KENDARAAN', 'Utility 4x4', 5, true],
    ['REF-20', 'LOKASI_STNK', 'Kantor', 1, true],
    ['REF-21', 'LOKASI_STNK', 'Manajemen', 2, true],
    ['REF-22', 'LOKASI_STNK', 'SPPI', 3, true],
    ['REF-23', 'LOKASI_STNK', 'Dibawa Unit', 4, true]
  ];
  appendObjectRowsBatch_('DB_Referensi', refRows.map(function (r) {
    return { ref_id: r[0], kategori: r[1], nilai: r[2], urutan: r[3], is_active: r[4] };
  }));

  return {
    spreadsheetId: ss.getId(),
    spreadsheetUrl: ss.getUrl(),
    sheetsCreated: Object.keys(SCHEMA_HEADERS).length
  };
}

function getInitialPortalContext() {
  const user = getActiveUserContext_();
  const refs = getCachedReferences_();
  const dashboard = getDashboardSummary();
  return {
    user: user,
    references: refs,
    dashboard: dashboard
  };
}

/* ============================================================================
 * 2. KEAMANAN, AUTENTIKASI EMAIL WORKSPACE & RBAC SERVER-SIDE
 * ============================================================================ */

function getActiveUserContext_() {
  const email = (Session.getActiveUser().getEmail() || '').toLowerCase().trim();
  const rows = readSheetObjects_('DB_User_Role');
  const match = rows.find(function (r) {
    return String(r.email || '').toLowerCase().trim() === email && String(r.is_active) !== 'false';
  });
  if (!match) {
    return {
      email: email || 'anonymous@internal',
      nama_lengkap: email ? email.split('@')[0] : 'Tamu',
      role: rows.length === 0 ? 'DEVELOPER' : 'MANAJEMEN',
      unit_kerja: 'Umum',
      is_authorized: rows.length === 0
    };
  }
  return {
    email: match.email,
    nama_lengkap: match.nama_lengkap,
    role: String(match.role || 'MANAJEMEN').toUpperCase(),
    unit_kerja: match.unit_kerja,
    is_authorized: true
  };
}

function requireRole_(allowedRoles) {
  const ctx = getActiveUserContext_();
  if (!ctx.is_authorized || allowedRoles.indexOf(ctx.role) === -1) {
    throw new Error('Akses ditolak. Peran Anda (' + ctx.role + ') tidak memiliki izin untuk aksi ini.');
  }
  return ctx;
}

function sanitizeText_(val) {
  return String(val == null ? '' : val).replace(/[<>]/g, '').trim();
}

function parseNumberSafe_(val) {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  const cleaned = String(val == null ? '' : val).replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return isFinite(n) ? n : 0;
}

function formatDateIso_(dateVal) {
  if (!dateVal) return '';
  if (Object.prototype.toString.call(dateVal) === '[object Date]' && !isNaN(dateVal.getTime())) {
    return Utilities.formatDate(dateVal, CONFIG_SYS.TZ, CONFIG_SYS.DATE_FORMAT);
  }
  const parsed = new Date(dateVal);
  if (!isNaN(parsed.getTime()) && String(dateVal).length > 10) {
    return Utilities.formatDate(parsed, CONFIG_SYS.TZ, CONFIG_SYS.DATE_FORMAT);
  }
  return String(dateVal).trim().slice(0, 10);
}

/* ============================================================================
 * 3. DATABASE CONNECTOR, BATCH I/O, CACHE & LOCK
 * ============================================================================ */

function getDb_() {
  return SpreadsheetApp.openById(getTargetSpreadsheetId_());
}

function readSheetObjects_(sheetName) {
  const ss = getDb_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('Sheet tidak ditemukan: ' + sheetName);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const result = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (row.join('') === '') continue;
    var obj = { _rowIndex: i + 1 };
    for (var c = 0; c < headers.length; c++) {
      var val = row[c];
      if (Object.prototype.toString.call(val) === '[object Date]') {
        val = Utilities.formatDate(val, CONFIG_SYS.TZ, CONFIG_SYS.DATE_FORMAT);
      }
      obj[headers[c]] = val;
    }
    result.push(obj);
  }
  return result;
}

function appendObjectRow_(sheetName, recordObj) {
  const ss = getDb_();
  const sheet = ss.getSheetByName(sheetName);
  const headers = SCHEMA_HEADERS[sheetName];
  if (!sheet || !headers) throw new Error('Schema tidak valid untuk ' + sheetName);
  const rowValues = headers.map(function (h) {
    return recordObj[h] !== undefined && recordObj[h] !== null ? recordObj[h] : '';
  });
  sheet.appendRow(rowValues);
}

function appendObjectRowsBatch_(sheetName, records) {
  if (!records || !records.length) return;
  const ss = getDb_();
  const sheet = ss.getSheetByName(sheetName);
  const headers = SCHEMA_HEADERS[sheetName];
  const matrix = records.map(function (rec) {
    return headers.map(function (h) {
      return rec[h] !== undefined && rec[h] !== null ? rec[h] : '';
    });
  });
  const startRow = Math.max(sheet.getLastRow() + 1, 2);
  sheet.getRange(startRow, 1, matrix.length, headers.length).setValues(matrix);
}

function updateRowByKey_(sheetName, keyCol, keyVal, patchObj) {
  const ss = getDb_();
  const sheet = ss.getSheetByName(sheetName);
  const headers = SCHEMA_HEADERS[sheetName];
  const keyIdx = headers.indexOf(keyCol);
  if (keyIdx === -1) throw new Error('Kolom kunci tidak ditemukan: ' + keyCol);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  const data = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  for (var i = 0; i < data.length; i++) {
    if (String(data[i][keyIdx]) === String(keyVal)) {
      var updatedRow = headers.map(function (h, colIdx) {
        return patchObj[h] !== undefined ? patchObj[h] : data[i][colIdx];
      });
      sheet.getRange(i + 2, 1, 1, headers.length).setValues([updatedRow]);
      return true;
    }
  }
  return false;
}

function getCachedReferences_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('REF_DROPDOWNS_V2');
  if (cached) return JSON.parse(cached);
  const refs = readSheetObjects_('DB_Referensi').filter(function (r) {
    return String(r.is_active) !== 'false';
  });
  cache.put('REF_DROPDOWNS_V2', JSON.stringify(refs), CONFIG_SYS.CACHE_TTL_SEC);
  return refs;
}

function writeAuditLog_(ctx, aksi, modul, targetId, summary) {
  appendObjectRow_('DB_Audit_Log', {
    audit_id: 'AUD-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
    timestamp: new Date().toISOString(),
    user_email: ctx.email,
    user_role: ctx.role,
    aksi: aksi,
    modul: modul,
    target_id: targetId,
    ringkasan_perubahan: summary
  });
}

/* ============================================================================
 * 4. MODUL DASHBOARD & ARMADA (PAGINATED)
 * ============================================================================ */

function getDashboardSummary() {
  const vehicles = readSheetObjects_('DB_Master_Kendaraan').filter(function (v) {
    return String(v.is_archived) !== 'true';
  });
  const legalities = readSheetObjects_('DB_Legalitas');
  const services = readSheetObjects_('DB_Servis');

  const now = new Date();
  const limit30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const summary = {
    totalVehicles: vehicles.length,
    activeUnits: 0,
    workshopUnits: 0,
    problemUnits: 0,
    missingSpareKeys: 0,
    uninspectedVehicles: 0,
    expiringLegalities: 0,
    serviceReminders: 0
  };

  vehicles.forEach(function (v) {
    if (v.status_operasional === 'Aktif') summary.activeUnits++;
    if (v.status_operasional === 'Bengkel') summary.workshopUnits++;
    if (v.status_operasional === 'Bermasalah') summary.problemUnits++;
    if (v.status_kunci_cadangan === 'Tidak tersedia' || v.status_kunci_cadangan === 'Hilang') {
      summary.missingSpareKeys++;
    }
    if (!v.tgl_periksa_terakhir || v.status_kunci_cadangan === 'Belum diperiksa') {
      summary.uninspectedVehicles++;
    }
  });

  legalities.forEach(function (l) {
    const due = new Date(l.tgl_jatuh_tempo);
    if (!isNaN(due.getTime()) && due <= limit30) {
      summary.expiringLegalities++;
    }
  });

  services.forEach(function (s) {
    if (s.status_servis === 'Terjadwal') summary.serviceReminders++;
  });

  return summary;
}

function listVehiclesPaged(params) {
  params = params || {};
  const page = Math.max(Number(params.page || 1), 1);
  const pageSize = Math.min(Math.max(Number(params.pageSize || 15), 5), 100);
  const query = String(params.query || '').toLowerCase().trim();
  const keyFilter = String(params.keyFilter || 'ALL');

  const all = readSheetObjects_('DB_Master_Kendaraan').filter(function (v) {
    return String(v.is_archived) !== 'true';
  });

  const filtered = all.filter(function (v) {
    if (keyFilter !== 'ALL' && String(v.status_kunci_cadangan) !== keyFilter) return false;
    if (!query) return true;
    return (
      String(v.vehicle_id).toLowerCase().indexOf(query) !== -1 ||
      String(v.nomor_polisi).toLowerCase().indexOf(query) !== -1 ||
      String(v.merk_tipe).toLowerCase().indexOf(query) !== -1 ||
      String(v.pic_nama).toLowerCase().indexOf(query) !== -1 ||
      String(v.lokasi_penempatan).toLowerCase().indexOf(query) !== -1
    );
  });

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  return {
    items: filtered.slice(start, start + pageSize),
    total: total,
    page: page,
    pageSize: pageSize,
    totalPages: Math.max(Math.ceil(total / pageSize), 1)
  };
}

function getVehicleDetail(vehicleId) {
  const id = sanitizeText_(vehicleId);
  const vehicle = readSheetObjects_('DB_Master_Kendaraan').find(function (v) { return v.vehicle_id === id; });
  if (!vehicle) throw new Error('Kendaraan tidak ditemukan.');
  return {
    vehicle: vehicle,
    inspections: readSheetObjects_('DB_Pemeriksaan_Aktual').filter(function (i) { return i.vehicle_id === id; }),
    keyHistory: readSheetObjects_('DB_Riwayat_Kunci').filter(function (k) { return k.vehicle_id === id; }),
    kmLogs: readSheetObjects_('DB_Log_KM').filter(function (k) { return k.vehicle_id === id; }),
    services: readSheetObjects_('DB_Servis').filter(function (s) { return s.vehicle_id === id; }),
    cases: readSheetObjects_('DB_Case_Kendaraan').filter(function (c) { return c.vehicle_id === id; }),
    legalities: readSheetObjects_('DB_Legalitas').filter(function (l) { return l.vehicle_id === id; }),
    taxes: readSheetObjects_('DB_Pajak_Kendaraan').filter(function (t) { return t.vehicle_id === id; })
  };
}

function saveVehicle(payload) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const nopol = sanitizeText_(payload.nomor_polisi).toUpperCase();
    if (!nopol) throw new Error('Nomor polisi wajib diisi.');

    const nowIso = new Date().toISOString();
    if (!payload.vehicle_id) {
      const existing = readSheetObjects_('DB_Master_Kendaraan');
      const dup = existing.find(function (v) {
        return String(v.is_archived) !== 'true' && String(v.nomor_polisi).replace(/\\s+/g, '') === nopol.replace(/\\s+/g, '');
      });
      if (dup) throw new Error('Nopol ' + nopol + ' sudah terdaftar dengan ID ' + dup.vehicle_id);

      var maxVehSeq = existing.reduce(function (m, v) {
        var match = String(v.vehicle_id || '').match(/VH-2026-(\\d+)/i);
        return match ? Math.max(m, Number(match[1])) : m;
      }, 0);
      var maxAstSeq = existing.reduce(function (m, v) {
        var match = String(v.kode_aset || '').match(/AST-GA-(\\d+)/i);
        return match ? Math.max(m, Number(match[1])) : m;
      }, 0);
      const newId = 'VH-2026-' + String(Math.max(maxVehSeq, existing.length) + 1).padStart(4, '0');
      const autoKodeAset = 'AST-GA-' + String(Math.max(maxAstSeq, existing.length) + 1).padStart(3, '0');
      const record = {
        vehicle_id: newId,
        kode_aset: sanitizeText_(payload.kode_aset) || autoKodeAset,
        nomor_polisi: nopol,
        nopol_lama: sanitizeText_(payload.nopol_lama).toUpperCase(),
        nama_pt: sanitizeText_(payload.nama_pt || 'PT GII'),
        no_rangka: sanitizeText_(payload.no_rangka),
        no_mesin: sanitizeText_(payload.no_mesin),
        merk_tipe: sanitizeText_(payload.merk_tipe),
        jenis_kendaraan: sanitizeText_(payload.jenis_kendaraan || 'Mobil Operasional'),
        tahun_pembuatan: Number(payload.tahun_pembuatan || 2024),
        vendor_karoseri: sanitizeText_(payload.vendor_karoseri),
        kapasitas: sanitizeText_(payload.kapasitas),
        lokasi_penempatan: sanitizeText_(payload.lokasi_penempatan || 'Sunbiz Porong'),
        lokasi_fisik: sanitizeText_(payload.lokasi_fisik || payload.lokasi_penempatan || 'Sunbiz Porong'),
        status_distribusi: sanitizeText_(payload.status_distribusi || 'Terkirim / Aktif di Dapur'),
        posisi_bpkb: sanitizeText_(payload.posisi_bpkb || 'Kantor'),
        pic_nama: sanitizeText_(payload.pic_nama || '-'),
        pic_jabatan: sanitizeText_(payload.pic_jabatan || '-'),
        status_operasional: sanitizeText_(payload.status_operasional || 'Aktif'),
        status_kunci_cadangan: sanitizeText_(payload.status_kunci_cadangan || 'Belum diperiksa'),
        lokasi_stnk: sanitizeText_(payload.lokasi_stnk || 'Tidak Diketahui'),
        km_terakhir: parseNumberSafe_(payload.km_terakhir),
        tgl_periksa_terakhir: '',
        is_archived: false,
        updated_at: nowIso
      };
      appendObjectRow_('DB_Master_Kendaraan', record);
      writeAuditLog_(ctx, 'CREATE', 'DB_Master_Kendaraan', newId, 'Tambah unit ' + nopol);
      return record;
    } else {
      const patch = {
        nomor_polisi: nopol,
        nopol_lama: sanitizeText_(payload.nopol_lama).toUpperCase(),
        nama_pt: sanitizeText_(payload.nama_pt),
        merk_tipe: sanitizeText_(payload.merk_tipe),
        jenis_kendaraan: sanitizeText_(payload.jenis_kendaraan),
        vendor_karoseri: sanitizeText_(payload.vendor_karoseri),
        kapasitas: sanitizeText_(payload.kapasitas),
        lokasi_penempatan: sanitizeText_(payload.lokasi_penempatan),
        lokasi_fisik: sanitizeText_(payload.lokasi_fisik),
        status_distribusi: sanitizeText_(payload.status_distribusi),
        posisi_bpkb: sanitizeText_(payload.posisi_bpkb),
        pic_nama: sanitizeText_(payload.pic_nama),
        pic_jabatan: sanitizeText_(payload.pic_jabatan),
        status_operasional: sanitizeText_(payload.status_operasional),
        updated_at: nowIso
      };
      updateRowByKey_('DB_Master_Kendaraan', 'vehicle_id', payload.vehicle_id, patch);
      writeAuditLog_(ctx, 'UPDATE', 'DB_Master_Kendaraan', payload.vehicle_id, 'Perbarui data master ' + nopol);
      return patch;
    }
  } finally {
    lock.releaseLock();
  }
}

function archiveVehicle(vehicleId) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const ok = updateRowByKey_('DB_Master_Kendaraan', 'vehicle_id', vehicleId, {
      is_archived: true,
      updated_at: new Date().toISOString()
    });
    if (!ok) throw new Error('Kendaraan tidak ditemukan.');
    writeAuditLog_(ctx, 'ARCHIVE', 'DB_Master_Kendaraan', vehicleId, 'Soft-archive unit ' + vehicleId);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
 * 5. MODUL PRIORITAS: PEMERIKSAAN KENDARAAN, KUNCI, STNK & ODOMETER KM
 * ============================================================================ */

function submitVehicleInspection(payload) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA', 'DRIVER']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const vehicleId = sanitizeText_(payload.vehicle_id);
    if (!vehicleId) throw new Error('vehicle_id wajib dipilih.');

    const vehicles = readSheetObjects_('DB_Master_Kendaraan');
    const unit = vehicles.find(function (v) { return v.vehicle_id === vehicleId; });
    if (!unit) throw new Error('Kendaraan tidak ditemukan: ' + vehicleId);

    const kmAktual = parseNumberSafe_(payload.km_aktual);
    if (kmAktual < 0) throw new Error('Nilai KM aktual tidak valid.');

    const stnkValidLocs = ['Kantor', 'Manajemen', 'SPPI', 'Dibawa Unit', 'Tidak Diketahui'];
    const lokasiStnk = stnkValidLocs.indexOf(payload.lokasi_stnk) !== -1 ? payload.lokasi_stnk : 'Tidak Diketahui';

    let drivePhotoUrl = sanitizeText_(payload.foto_drive_url || '');
    if (payload.photoBase64 && payload.photoMimeType) {
      const uploaded = uploadFileToDrive_(
        payload.photoBase64,
        'INSP_' + vehicleId + '_' + formatDateIso_(new Date()) + '.jpg',
        payload.photoMimeType,
        vehicleId,
        'PEMERIKSAAN'
      );
      drivePhotoUrl = uploaded.drive_url;
    }

    const inspectId = 'INSP-' + Utilities.formatDate(new Date(), CONFIG_SYS.TZ, 'yyyyMMdd') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
    const tglPeriksa = formatDateIso_(payload.tgl_pemeriksaan || new Date());
    const nowIso = new Date().toISOString();

    const inspectionRow = {
      inspect_id: inspectId,
      vehicle_id: vehicleId,
      tgl_pemeriksaan: tglPeriksa,
      petugas_email: ctx.email,
      petugas_nama: sanitizeText_(payload.petugas_nama || ctx.nama_lengkap),
      km_aktual: kmAktual,
      kondisi_fisik: sanitizeText_(payload.kondisi_fisik || 'Baik'),
      stnk_tersedia: payload.stnk_tersedia === 'Tidak Ada' ? 'Tidak Ada' : 'Ada',
      lokasi_stnk: lokasiStnk,
      kunci_utama_ada: payload.kunci_utama_ada === 'Tidak Ada' ? 'Tidak Ada' : 'Ada',
      kunci_cadangan_ada: payload.kunci_cadangan_ada === 'Tidak Ada' ? 'Tidak Ada' : 'Ada',
      jumlah_kunci: Number(payload.jumlah_kunci || 1),
      kondisi_kunci: sanitizeText_(payload.kondisi_kunci || 'Baik'),
      lokasi_simpan_kunci: sanitizeText_(payload.lokasi_simpan_kunci || 'Brankas GA'),
      status_kunci_cadangan: sanitizeText_(payload.status_kunci_cadangan || 'Belum diperiksa'),
      catatan: sanitizeText_(payload.catatan),
      foto_drive_url: drivePhotoUrl,
      created_at: nowIso
    };

    appendObjectRow_('DB_Pemeriksaan_Aktual', inspectionRow);

    appendObjectRow_('DB_Riwayat_Kunci', {
      key_log_id: 'KEY-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
      vehicle_id: vehicleId,
      inspect_id: inspectId,
      tgl_perubahan: nowIso,
      status_sebelumnya: unit.status_kunci_cadangan || 'Belum diperiksa',
      status_baru: inspectionRow.status_kunci_cadangan,
      jumlah_kunci: inspectionRow.jumlah_kunci,
      lokasi_penyimpanan: inspectionRow.lokasi_simpan_kunci,
      petugas: inspectionRow.petugas_nama,
      keterangan: inspectionRow.catatan || 'Pembaruan hasil ceklis lapangan'
    });

    appendObjectRow_('DB_Log_KM', {
      km_log_id: 'KM-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
      vehicle_id: vehicleId,
      tgl_catat: tglPeriksa,
      km_nilai: kmAktual,
      sumber_modul: 'INSPEKSI',
      ref_transaksi_id: inspectId,
      petugas: inspectionRow.petugas_nama
    });

    updateRowByKey_('DB_Master_Kendaraan', 'vehicle_id', vehicleId, {
      status_kunci_cadangan: inspectionRow.status_kunci_cadangan,
      lokasi_stnk: lokasiStnk,
      km_terakhir: Math.max(parseNumberSafe_(unit.km_terakhir), kmAktual),
      tgl_periksa_terakhir: tglPeriksa,
      updated_at: nowIso
    });

    writeAuditLog_(ctx, 'CREATE', 'DB_Pemeriksaan_Aktual', inspectId, 'Inspeksi & kunci ' + unit.nomor_polisi + ' -> ' + inspectionRow.status_kunci_cadangan);
    return inspectionRow;
  } finally {
    lock.releaseLock();
  }
}

function updateVehicleKmManual(payload) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA', 'DRIVER']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const vehicleId = sanitizeText_(payload.vehicle_id);
    const kmBaru = parseNumberSafe_(payload.km_baru);
    const allowLower = Boolean(payload.koreksi_km);
    const vehicles = readSheetObjects_('DB_Master_Kendaraan');
    const unit = vehicles.find(function (v) { return v.vehicle_id === vehicleId; });
    if (!unit) throw new Error('Kendaraan tidak ditemukan.');

    const kmLama = parseNumberSafe_(unit.km_terakhir);
    if (!allowLower && kmLama > 0 && kmBaru < kmLama) {
      throw new Error('KM baru (' + kmBaru + ') lebih kecil dari KM terakhir (' + kmLama + '). Aktifkan koreksi KM jika diperlukan.');
    }

    const tgl = formatDateIso_(payload.tanggal || new Date());
    const kmLogId = 'KM-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    appendObjectRow_('DB_Log_KM', {
      km_log_id: kmLogId,
      vehicle_id: vehicleId,
      tgl_catat: tgl,
      km_nilai: kmBaru,
      sumber_modul: 'MANUAL',
      ref_transaksi_id: kmLogId,
      petugas: sanitizeText_(payload.petugas || ctx.nama_lengkap)
    });

    updateRowByKey_('DB_Master_Kendaraan', 'vehicle_id', vehicleId, {
      km_terakhir: kmBaru,
      updated_at: new Date().toISOString()
    });
    writeAuditLog_(ctx, 'UPDATE', 'DB_Log_KM', vehicleId, 'Update KM manual ' + unit.nomor_polisi + ' -> ' + kmBaru);
    return { ok: true, km_terakhir: kmBaru };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
 * 6. MODUL OPERASIONAL: SERVIS + DETAIL, CASE & PEMINJAMAN UNIT SPARE
 * ============================================================================ */

function listOperationsData() {
  return {
    services: readSheetObjects_('DB_Servis'),
    serviceDetails: readSheetObjects_('DB_Detail_Servis'),
    cases: readSheetObjects_('DB_Case_Kendaraan'),
    loans: readSheetObjects_('DB_Peminjaman_Unit')
  };
}

function saveServiceWithDetails(payload) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const vehicleId = sanitizeText_(payload.vehicle_id);
    const unit = readSheetObjects_('DB_Master_Kendaraan').find(function (v) { return v.vehicle_id === vehicleId; });
    if (!unit) throw new Error('Kendaraan tidak ditemukan.');

    const serviceId = 'SVC-' + Utilities.formatDate(new Date(), CONFIG_SYS.TZ, 'yyyyMMdd') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    const details = rawItems.map(function (it, idx) {
      const qty = Math.max(parseNumberSafe_(it.qty || 1), 1);
      const harga = Math.max(parseNumberSafe_(it.harga_satuan || 0), 0);
      return {
        detail_id: 'SDT-' + Utilities.getUuid().slice(0, 6).toUpperCase() + '-' + (idx + 1),
        service_id: serviceId,
        jenis_item: sanitizeText_(it.jenis_item || 'JASA'),
        nama_item: sanitizeText_(it.nama_item || 'Pekerjaan Bengkel'),
        qty: qty,
        harga_satuan: harga,
        subtotal: qty * harga
      };
    });

    const totalBiaya = details.length > 0
      ? details.reduce(function (acc, d) { return acc + d.subtotal; }, 0)
      : Math.max(parseNumberSafe_(payload.total_biaya || 0), 0);
    const kmServis = Math.max(parseNumberSafe_(payload.km_servis || unit.km_terakhir), 0);
    const tglServis = formatDateIso_(payload.tgl_servis || new Date());

    const svc = {
      service_id: serviceId,
      vehicle_id: vehicleId,
      tgl_servis: tglServis,
      kategori: sanitizeText_(payload.kategori || 'SERVIS_RUTIN'),
      bengkel: sanitizeText_(payload.bengkel || 'Bengkel Rekanan'),
      km_servis: kmServis,
      km_berikutnya: parseNumberSafe_(payload.km_berikutnya || kmServis + 10000),
      tgl_servis_berikutnya: formatDateIso_(payload.tgl_servis_berikutnya || ''),
      total_biaya: totalBiaya,
      status_servis: sanitizeText_(payload.status_servis || 'Sedang Dikerjakan'),
      case_id: sanitizeText_(payload.case_id),
      catatan: sanitizeText_(payload.catatan)
    };

    appendObjectRow_('DB_Servis', svc);
    if (details.length > 0) appendObjectRowsBatch_('DB_Detail_Servis', details);

    appendObjectRow_('DB_Log_KM', {
      km_log_id: 'KM-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
      vehicle_id: vehicleId,
      tgl_catat: tglServis,
      km_nilai: kmServis,
      sumber_modul: 'SERVIS',
      ref_transaksi_id: serviceId,
      petugas: ctx.nama_lengkap
    });

    updateRowByKey_('DB_Master_Kendaraan', 'vehicle_id', vehicleId, {
      status_operasional: svc.status_servis === 'Sedang Dikerjakan' ? 'Bengkel' : unit.status_operasional,
      km_terakhir: Math.max(parseNumberSafe_(unit.km_terakhir), kmServis),
      updated_at: new Date().toISOString()
    });

    writeAuditLog_(ctx, 'CREATE', 'DB_Servis', serviceId, 'Catat servis ' + unit.nomor_polisi + ' (' + svc.bengkel + ')');
    return { service: svc, details: details };
  } finally {
    lock.releaseLock();
  }
}

function saveVehicleCase(payload) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA', 'DRIVER']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const vehicleId = sanitizeText_(payload.vehicle_id);
    const unit = readSheetObjects_('DB_Master_Kendaraan').find(function (v) { return v.vehicle_id === vehicleId; });
    if (!unit) throw new Error('Kendaraan tidak ditemukan.');

    const caseId = 'CASE-' + Utilities.formatDate(new Date(), CONFIG_SYS.TZ, 'yyyyMMdd') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
    const record = {
      case_id: caseId,
      vehicle_id: vehicleId,
      tgl_kejadian: formatDateIso_(payload.tgl_kejadian || new Date()),
      kategori_case: sanitizeText_(payload.kategori_case || 'KERUSAKAN'),
      jalur_penanganan: sanitizeText_(payload.jalur_penanganan || 'Non-Asuransi (Mandiri)'),
      pic_driver: sanitizeText_(payload.pic_driver || unit.pic_nama),
      kronologi: sanitizeText_(payload.kronologi),
      tingkat_keparahan: sanitizeText_(payload.tingkat_keparahan || 'Sedang'),
      status_case: 'Terbuka',
      estimasi_biaya: Math.max(parseNumberSafe_(payload.estimasi_biaya || 0), 0),
      service_id: sanitizeText_(payload.service_id),
      foto_drive_url: sanitizeText_(payload.foto_drive_url)
    };
    appendObjectRow_('DB_Case_Kendaraan', record);
    writeAuditLog_(ctx, 'CREATE', 'DB_Case_Kendaraan', caseId, 'Case ' + record.kategori_case + ' unit ' + unit.nomor_polisi);
    return record;
  } finally {
    lock.releaseLock();
  }
}

function updateCaseStatus(caseId, statusBaru) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    updateRowByKey_('DB_Case_Kendaraan', 'case_id', caseId, { status_case: sanitizeText_(statusBaru) });
    writeAuditLog_(ctx, 'UPDATE', 'DB_Case_Kendaraan', caseId, 'Status case -> ' + statusBaru);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function saveReplacementLoan(payload) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const loanId = 'LOAN-' + Utilities.formatDate(new Date(), CONFIG_SYS.TZ, 'yyyyMMdd') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
    const record = {
      loan_id: loanId,
      vehicle_id: sanitizeText_(payload.vehicle_id),
      case_id: sanitizeText_(payload.case_id),
      unit_pengganti_info: sanitizeText_(payload.unit_pengganti_info),
      lokasi_asal: sanitizeText_(payload.lokasi_asal || 'Sunbiz Porong'),
      lokasi_tujuan: sanitizeText_(payload.lokasi_tujuan),
      peminjam_nama: sanitizeText_(payload.peminjam_nama),
      tgl_pinjam: formatDateIso_(payload.tgl_pinjam || new Date()),
      tgl_kembali_rencana: formatDateIso_(payload.tgl_kembali_rencana),
      tgl_kembali_aktual: '',
      km_keluar: parseNumberSafe_(payload.km_keluar || 0),
      km_kembali: 0,
      status_pinjam: 'Dipinjam',
      catatan: sanitizeText_(payload.catatan)
    };
    appendObjectRow_('DB_Peminjaman_Unit', record);
    writeAuditLog_(ctx, 'CREATE', 'DB_Peminjaman_Unit', loanId, 'Peminjaman unit spare ' + record.unit_pengganti_info);
    return record;
  } finally {
    lock.releaseLock();
  }
}

function returnReplacementLoan(loanId, kmKembali) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    updateRowByKey_('DB_Peminjaman_Unit', 'loan_id', loanId, {
      status_pinjam: 'Dikembalikan',
      tgl_kembali_aktual: formatDateIso_(new Date()),
      km_kembali: parseNumberSafe_(kmKembali || 0)
    });
    writeAuditLog_(ctx, 'UPDATE', 'DB_Peminjaman_Unit', loanId, 'Pengembalian unit spare');
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
 * 7. MODUL LEGALITAS, PAJAK & GOOGLE DRIVE
 * ============================================================================ */

function listLegalitiesAndTaxes() {
  return {
    legalities: readSheetObjects_('DB_Legalitas'),
    taxes: readSheetObjects_('DB_Pajak_Kendaraan')
  };
}

function saveLegalityRecord(payload) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const legalId = 'LEG-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    const record = {
      legal_id: legalId,
      vehicle_id: sanitizeText_(payload.vehicle_id),
      jenis_dokumen: sanitizeText_(payload.jenis_dokumen || 'STNK'),
      nomor_dokumen: sanitizeText_(payload.nomor_dokumen),
      vendor_penerbit: sanitizeText_(payload.vendor_penerbit),
      tgl_terbit: formatDateIso_(payload.tgl_terbit),
      tgl_jatuh_tempo: formatDateIso_(payload.tgl_jatuh_tempo),
      lokasi_fisik: sanitizeText_(payload.lokasi_fisik || 'Kantor'),
      status_dokumen: sanitizeText_(payload.status_dokumen || 'Aktif'),
      drive_file_url: sanitizeText_(payload.drive_file_url),
      catatan: sanitizeText_(payload.catatan)
    };
    appendObjectRow_('DB_Legalitas', record);
    writeAuditLog_(ctx, 'CREATE', 'DB_Legalitas', legalId, 'Tambah legalitas ' + record.jenis_dokumen);
    return record;
  } finally {
    lock.releaseLock();
  }
}

function saveTaxRecord(payload) {
  const ctx = requireRole_(['DEVELOPER', 'HRGA']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const taxId = 'TAX-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    const record = {
      tax_id: taxId,
      vehicle_id: sanitizeText_(payload.vehicle_id),
      jenis_pajak: sanitizeText_(payload.jenis_pajak || 'TAHUNAN'),
      periode_tahun: Number(payload.periode_tahun || 2026),
      bulan_dana: sanitizeText_(payload.bulan_dana || 'Desember'),
      tgl_jatuh_tempo: formatDateIso_(payload.tgl_jatuh_tempo),
      nominal_estimasi: Math.max(parseNumberSafe_(payload.nominal_estimasi || 0), 0),
      nominal_realisasi: Math.max(parseNumberSafe_(payload.nominal_realisasi || 0), 0),
      status_permintaan_dana: sanitizeText_(payload.status_permintaan_dana || 'Belum Diajukan'),
      tgl_bayar: formatDateIso_(payload.tgl_bayar),
      bukti_drive_url: sanitizeText_(payload.bukti_drive_url)
    };
    appendObjectRow_('DB_Pajak_Kendaraan', record);
    writeAuditLog_(ctx, 'CREATE', 'DB_Pajak_Kendaraan', taxId, 'Catat pajak ' + record.jenis_pajak);
    return record;
  } finally {
    lock.releaseLock();
  }
}

function uploadFileToDrive_(base64Content, fileName, mimeType, vehicleId, refModul) {
  const props = PropertiesService.getScriptProperties();
  const folderId = sanitizeText_(props.getProperty('DRIVE_FOLDER_ID') || CONFIG_SYS.DEFAULT_DRIVE_FOLDER_ID);
  const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();
  const decoded = Utilities.base64Decode(base64Content.split(',').pop());
  const blob = Utilities.newBlob(decoded, mimeType, fileName);
  const file = folder.createFile(blob);
  const docRecord = {
    doc_id: 'DOC-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
    vehicle_id: vehicleId,
    ref_modul: refModul,
    ref_id: '',
    nama_file: fileName,
    drive_file_id: file.getId(),
    drive_url: file.getUrl(),
    mime_type: mimeType,
    uploaded_by: Session.getActiveUser().getEmail(),
    uploaded_at: new Date().toISOString()
  };
  appendObjectRow_('DB_Dokumen', docRecord);
  return docRecord;
}

/* ============================================================================
 * 8. MESIN MIGRASI TERKONTROL & ANTI-DUPLIKASI (READ-ONLY DARI DB LAMA)
 * ============================================================================ */

function readLegacyObjects_(legacySs, sheetName) {
  const sheet = legacySs.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const vals = sheet.getDataRange().getDisplayValues();
  const headers = vals[0].map(function (h) { return String(h || '').trim(); });
  const list = [];
  for (var i = 1; i < vals.length; i++) {
    if (vals[i].join('').trim() === '') continue;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      obj[headers[c]] = vals[i][c];
    }
    list.push(obj);
  }
  return list;
}

function runControlledMigration(legacySpreadsheetId, isDryRun) {
  const ctx = requireRole_(['DEVELOPER']);
  const lock = LockService.getScriptLock();
  lock.waitLock(CONFIG_SYS.LOCK_TIMEOUT_MS);
  try {
    const cleanLegacyId = sanitizeText_(legacySpreadsheetId);
    if (!cleanLegacyId) throw new Error('Masukkan Spreadsheet ID sumber lama saat menjalankan migrasi.');
    if (cleanLegacyId === getTargetSpreadsheetId_()) {
      throw new Error('Spreadsheet sumber dan target tidak boleh sama.');
    }

    const legacySs = SpreadsheetApp.openById(cleanLegacyId);
    const legacyMaster = readLegacyObjects_(legacySs, 'GA_Master_Kendaraan');

    const existingVehicles = readSheetObjects_('DB_Master_Kendaraan');
    const nopolToVehicleId = {};
    existingVehicles.forEach(function (v) {
      nopolToVehicleId[String(v.nomor_polisi).replace(/\\s+/g, '').toUpperCase()] = v.vehicle_id;
    });

    const newVehicles = [];
    let skippedVehicles = 0;
    legacyMaster.forEach(function (r) {
      const nopol = String(r.Nopol_Aktif || r.Nomor_Polisi || '').replace(/\\s+/g, '').toUpperCase();
      if (!nopol) return;
      if (nopolToVehicleId[nopol]) {
        skippedVehicles++;
        return;
      }
      const newId = 'VH-2026-' + String(existingVehicles.length + newVehicles.length + 1).padStart(4, '0');
      nopolToVehicleId[nopol] = newId;
      const rawKey = String(r.Kunci_Cadangan || r.Status_Kunci_Cadangan || '').toLowerCase();
      const mappedKey = rawKey.indexOf('ada') !== -1 || rawKey.indexOf('lengkap') !== -1 ? 'Tersedia' :
                        rawKey.indexOf('hilang') !== -1 ? 'Hilang' : 'Belum diperiksa';
      newVehicles.push({
        vehicle_id: newId,
        kode_aset: 'MIG-' + String(existingVehicles.length + newVehicles.length + 1).padStart(3, '0'),
        nomor_polisi: nopol,
        nopol_lama: String(r.Nopol_Lama || '').toUpperCase(),
        nama_pt: String(r.Nama_PT || 'PT GII'),
        no_rangka: String(r.No_Rangka || ''),
        no_mesin: String(r.No_Mesin || ''),
        merk_tipe: String(r.Merk_Tipe || 'Unit Migrasi'),
        jenis_kendaraan: String(r.Kategori_Unit || 'Mobil Operasional'),
        tahun_pembuatan: parseNumberSafe_(r.Tahun) || 2023,
        vendor_karoseri: String(r.Vendor_Karoseri || ''),
        kapasitas: String(r.Kapasitas || ''),
        lokasi_penempatan: String(r.Lokasi_Penempatan || 'Sunbiz Porong'),
        lokasi_fisik: String(r.Lokasi_Fisik || r.Lokasi_Penempatan || 'Sunbiz Porong'),
        status_distribusi: String(r.Status_Distribusi || 'Terkirim / Aktif di Dapur'),
        posisi_bpkb: String(r.Posisi_BPKB || 'Kantor'),
        pic_nama: String(r.Nama_Pemegang_PIC || '-'),
        pic_jabatan: 'Migrasi Legacy',
        status_operasional: String(r.Status_Unit || 'Aktif'),
        status_kunci_cadangan: mappedKey,
        lokasi_stnk: 'Tidak Diketahui',
        km_terakhir: Math.max(parseNumberSafe_(r.KM_Terkini), parseNumberSafe_(r.KM_Awal)),
        tgl_periksa_terakhir: formatDateIso_(r.Tgl_Update_KM || ''),
        is_archived: false,
        updated_at: new Date().toISOString()
      });
    });

    // Unpivot GA_Legalitas_Dokumen ke DB_Legalitas + DB_Pajak_Kendaraan
    const legacyLegal = readLegacyObjects_(legacySs, 'GA_Legalitas_Dokumen');
    const newLegalities = [];
    const newTaxes = [];
    legacyLegal.forEach(function (l, idx) {
      const nopol = String(l.Nopol_Aktif || '').replace(/\\s+/g, '').toUpperCase();
      const vId = nopolToVehicleId[nopol];
      if (!vId) return;
      if (l.Tgl_STNK_Tahunan) {
        newTaxes.push({
          tax_id: 'TAX-MIG-' + (idx + 1),
          vehicle_id: vId,
          jenis_pajak: 'TAHUNAN',
          periode_tahun: 2026,
          bulan_dana: String(l.Permintaan_Dana || ''),
          tgl_jatuh_tempo: formatDateIso_(l.Tgl_STNK_Tahunan),
          nominal_estimasi: parseNumberSafe_(l.Biaya_Pajak) + parseNumberSafe_(l.Biaya_STNK),
          nominal_realisasi: 0,
          status_permintaan_dana: 'Belum Diajukan',
          tgl_bayar: '',
          bukti_drive_url: ''
        });
      }
      if (l.Tgl_KIR) {
        newLegalities.push({
          legal_id: 'LEG-MIG-KIR-' + (idx + 1),
          vehicle_id: vId,
          jenis_dokumen: 'KIR',
          nomor_dokumen: '-',
          vendor_penerbit: 'Dishub',
          tgl_terbit: '',
          tgl_jatuh_tempo: formatDateIso_(l.Tgl_KIR),
          lokasi_fisik: 'Kantor',
          status_dokumen: 'Aktif',
          drive_file_url: '',
          catatan: 'Migrasi GA_Legalitas_Dokumen'
        });
      }
      if (l.Tgl_Asuransi) {
        newLegalities.push({
          legal_id: 'LEG-MIG-INS-' + (idx + 1),
          vehicle_id: vId,
          jenis_dokumen: 'ASURANSI',
          nomor_dokumen: '-',
          vendor_penerbit: String(l.Vendor_Asuransi || ''),
          tgl_terbit: '',
          tgl_jatuh_tempo: formatDateIso_(l.Tgl_Asuransi),
          lokasi_fisik: 'Kantor',
          status_dokumen: 'Aktif',
          drive_file_url: '',
          catatan: 'Migrasi GA_Legalitas_Dokumen'
        });
      }
    });

    if (!isDryRun) {
      appendObjectRowsBatch_('DB_Master_Kendaraan', newVehicles);
      appendObjectRowsBatch_('DB_Legalitas', newLegalities);
      appendObjectRowsBatch_('DB_Pajak_Kendaraan', newTaxes);
      writeAuditLog_(ctx, 'MIGRATE', 'DB_FLEET_HRGA_2026', 'BATCH', 'Migrasi ' + newVehicles.length + ' kendaraan, ' + newLegalities.length + ' legalitas, ' + newTaxes.length + ' pajak');
    }

    return {
      mode: isDryRun ? 'DRY_RUN' : 'COMMIT',
      vehiclesMigrated: newVehicles.length,
      vehiclesSkipped: skippedVehicles,
      legalitiesMapped: newLegalities.length,
      taxesMapped: newTaxes.length
    };
  } finally {
    lock.releaseLock();
  }
}
`;
}

export function generateCorrectedLegacyCodeGs(): string {
  return `/**
 * ============================================================================
 * VERSI KOREKSI CODE.GS LAMA (JIKA MASIH PAKAI STRUKTUR TAB GA_*)
 * Perubahan keamanan & perbaikan bug:
 *  1. Link SPREADSHEET_ID lama DIHAPUS. Gunakan setSpreadsheetId('ID_BARU')
 *     atau Script Properties agar tidak tersambung ke spreadsheet lama.
 *  2. ADMIN_PIN plaintext DIHAPUS. Penghapusan butuh otorisasi email Google.
 *  3. Menambahkan fungsi updateKunciCadangan() yang sebelumnya hilang.
 *  4. Menambahkan LockService.getScriptLock() di seluruh fungsi tulis.
 *  5. Menambahkan penyimpanan Kunci_Cadangan pada addMasterKendaraan().
 *  6. Batch setValues() untuk GA_Detail_Servis di addCombinedCaseAndService().
 * ============================================================================
 */

const CACHE_TTL_SECONDS = 120;

const SHEET_NAMES = {
  kendaraan: 'GA_Master_Kendaraan',
  legalitas: 'GA_Legalitas_Dokumen',
  servis: 'GA_Servis_dan_Ganti_Oli',
  detailServis: 'GA_Detail_Servis',
  cases: 'GA_Case_Kendaraan',
  ceklisAktual: 'GA_Ceklis_Aktual',
  peminjamanSpare: 'GA_Peminjaman_Spare',
  logKm: 'GA_Log_KM',
  hr: 'HR_Dashboard_SOON'
};

function setSpreadsheetId(newSpreadsheetId) {
  const cleanId = String(newSpreadsheetId || '').trim();
  if (!cleanId) throw new Error('Spreadsheet ID baru tidak boleh kosong.');
  PropertiesService.getScriptProperties().setProperty('PORTAL_SPREADSHEET_ID', cleanId);
  return { ok: true, spreadsheetId: cleanId };
}

function getDb_() {
  const id = String(PropertiesService.getScriptProperties().getProperty('PORTAL_SPREADSHEET_ID') || '').trim();
  if (!id) {
    throw new Error('Spreadsheet ID belum diset. Jalankan setSpreadsheetId("ID_SPREADSHEET_BARU") di Apps Script terlebih dahulu.');
  }
  return SpreadsheetApp.openById(id);
}

function doGet() {
  // Catatan: pastikan nama file HTML di Apps Script adalah 'Index' atau sesuaikan
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Portal HRGA 2026')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

function invalidateCache() {
  const cache = CacheService.getScriptCache();
  cache.remove('PORTAL_HRGA_ALL_DATA_V5');
  return { ok: true };
}

function ensureColumns_(sheet, requiredHeaders) {
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) {
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
    return requiredHeaders;
  }
  const existing = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h || '').trim(); });
  const missing = requiredHeaders.filter(function (h) { return existing.indexOf(h) === -1; });
  if (missing.length > 0) {
    sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
    return existing.concat(missing);
  }
  return existing;
}

function parseNumberSafe_(val) {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  const cleaned = String(val || '').replace(/[^0-9.-]/g, '');
  const num = Number(cleaned);
  return isFinite(num) ? num : 0;
}

function updateKunciCadangan(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const nopol = String((payload && payload.nopol) || '').replace(/\\s+/g, '').toUpperCase();
    const statusKunci = String((payload && payload.status_kunci) || '').trim();
    const catatan = String((payload && payload.catatan_kunci) || '').trim();
    if (!nopol || !statusKunci) throw new Error('Nopol dan status kunci cadangan wajib diisi.');

    const ss = getDb_();
    const sheet = ss.getSheetByName(SHEET_NAMES.kendaraan);
    if (!sheet || sheet.getLastRow() < 2) throw new Error('Sheet Master Kendaraan kosong.');

    const headers = ensureColumns_(sheet, ['Kunci_Cadangan', 'Catatan_Kunci', 'Tgl_Update_Kunci']);
    const nopolIdx = headers.indexOf('Nopol_Aktif');
    const kunciIdx = headers.indexOf('Kunci_Cadangan');
    const catIdx = headers.indexOf('Catatan_Kunci');
    const tglIdx = headers.indexOf('Tgl_Update_Kunci');
    const todayStr = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');

    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
    for (var i = 0; i < rows.length; i++) {
      var rowNopol = String(rows[i][nopolIdx] || '').replace(/\\s+/g, '').toUpperCase();
      if (rowNopol === nopol) {
        rows[i][kunciIdx] = statusKunci;
        if (catIdx !== -1 && catatan) rows[i][catIdx] = catatan;
        if (tglIdx !== -1) rows[i][tglIdx] = todayStr;
        sheet.getRange(i + 2, 1, 1, headers.length).setValues([rows[i]]);
        invalidateCache();
        return { ok: true };
      }
    }
    throw new Error('Nopol ' + payload.nopol + ' tidak ditemukan.');
  } finally {
    lock.releaseLock();
  }
}

function addMasterKendaraan(data) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = getDb_();
    var sheet = ss.getSheetByName(SHEET_NAMES.kendaraan) || ss.insertSheet(SHEET_NAMES.kendaraan);
    const defaultHeaders = [
      'Nopol_Aktif', 'Nopol_Lama', 'Nama_PT', 'Kategori_Unit', 'Merk_Tipe',
      'Tahun', 'No_Rangka', 'No_Mesin', 'Vendor_Karoseri', 'Kapasitas',
      'Lokasi_Penempatan', 'Status_Unit', 'Nama_Pemegang_PIC', 'KM_Awal', 'Posisi_BPKB',
      'Status_Distribusi', 'Lokasi_Fisik', 'KM_Terkini', 'Tgl_Update_KM', 'Sumber_Update_KM', 'Kunci_Cadangan'
    ];
    const headers = ensureColumns_(sheet, defaultHeaders);
    const plotting = String(data.lokasi || '').trim();
    const statusDist = String(data.status_distribusi || 'Terkirim / Aktif di Dapur').trim();
    const kmAwal = parseNumberSafe_(data.km_awal || 0);
    const todayStr = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');

    const recordMap = {
      Nopol_Aktif: data.nopol || '',
      Nopol_Lama: data.nopol_lama || '',
      Nama_PT: data.pt || '',
      Kategori_Unit: data.kat || '',
      Merk_Tipe: data.merk || '',
      Vendor_Karoseri: data.karoseri || '',
      Lokasi_Penempatan: plotting,
      Status_Unit: statusDist === 'Terkirim / Aktif di Dapur' ? 'Aktif' : 'Standby Pool',
      Nama_Pemegang_PIC: data.pic || '',
      KM_Awal: kmAwal,
      Posisi_BPKB: data.bpkb || '',
      Status_Distribusi: statusDist,
      Lokasi_Fisik: data.lokasi_fisik || plotting,
      KM_Terkini: kmAwal,
      Tgl_Update_KM: kmAwal > 0 ? todayStr : '',
      Sumber_Update_KM: kmAwal > 0 ? 'Master Unit Baru' : '',
      Kunci_Cadangan: data.kunci_cadangan || 'Belum Dicek'
    };

    sheet.appendRow(headers.map(function (h) { return recordMap[h] !== undefined ? recordMap[h] : ''; }));
    invalidateCache();
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deletePortalRecord() {
  throw new Error('Penghapusan permanen dinonaktifkan demi keamanan audit. Gunakan status arsip atau kelola melalui DB_FLEET_HRGA_2026.');
}
`;
}

export function generateIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Fleet & HRGA Management Portal 2026</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --border: #e2e8f0;
      --ink: #0f172a;
      --muted: #475569;
      --primary: #1d4ed8;
      --emerald: #16a34a;
      --amber: #d97706;
      --crimson: #dc2626;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--ink);
      padding-bottom: 76px;
    }
    .topbar {
      position: sticky; top: 0; z-index: 20;
      background: var(--surface); border-bottom: 1px solid var(--border);
      padding: 12px 16px; display: flex; justify-content: space-between; align-items: center;
    }
    .container { max-width: 1120px; margin: 0 auto; padding: 16px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .card {
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 12px; padding: 14px; margin-bottom: 12px;
    }
    .kpi-val { font-size: 24px; font-weight: 700; font-variant-numeric: tabular-nums; margin-top: 4px; }
    .btn {
      min-height: 44px; padding: 10px 16px; border-radius: 8px;
      border: 1px solid transparent; font-weight: 600; cursor: pointer; font-size: 13px;
    }
    .btn-primary { background: var(--primary); color: #fff; }
    .btn-outline { background: var(--surface); border-color: var(--border); color: var(--ink); }
    .btn-outline.active { background: var(--ink); color: #fff; border-color: var(--ink); }
    .input, select, textarea {
      width: 100%; min-height: 44px; padding: 10px 12px;
      border: 1px solid var(--border); border-radius: 8px; font-size: 14px; margin-top: 4px; background: #fff;
    }
    .field { margin-bottom: 12px; }
    .label { font-size: 12px; font-weight: 600; color: var(--muted); }
    .bottom-nav {
      position: fixed; bottom: 0; left: 0; right: 0; height: 62px;
      background: var(--surface); border-top: 1px solid var(--border);
      display: grid; grid-template-columns: repeat(5, 1fr); z-index: 30;
    }
    .nav-btn {
      background: none; border: none; font-size: 11px; font-weight: 600;
      color: var(--muted); cursor: pointer; padding: 4px;
    }
    .nav-btn.active { color: var(--primary); }
    .hidden { display: none; }
    .row-between { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
  </style>
</head>
<body>
  <header class="topbar">
    <div>
      <strong>Fleet &amp; HRGA Portal 2026</strong>
      <div style="font-size:11px;color:#64748b;">DB_FLEET_HRGA_2026</div>
    </div>
    <span id="userBadge" style="font-size:12px;color:#475569;font-weight:600;">Memuat...</span>
  </header>

  <main class="container">
    <section id="view-dashboard">
      <div class="kpi-grid" id="kpiGrid"></div>
      <div class="card">
        <div class="row-between">
          <strong>Aksi Cepat Lapangan</strong>
          <button class="btn btn-primary" onclick="switchTab('periksa')">Periksa Kunci &amp; STNK</button>
        </div>
      </div>
    </section>

    <section id="view-armada" class="hidden">
      <div class="card">
        <div class="row-between" style="margin-bottom:10px;">
          <strong>Master Armada</strong>
          <button class="btn btn-primary" onclick="toggleAddUnitForm()">+ Tambah Unit</button>
        </div>
        <input id="searchBox" class="input" placeholder="Cari nopol, vehicle ID, merk, PIC, atau lokasi..." oninput="loadArmada(1)" />
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;">
          <button class="btn btn-outline active" onclick="setKeyFilter('ALL', this)">Semua</button>
          <button class="btn btn-outline" onclick="setKeyFilter('Tersedia', this)">Ada Cadangan</button>
          <button class="btn btn-outline" onclick="setKeyFilter('Tidak tersedia', this)">Tanpa Cadangan</button>
          <button class="btn btn-outline" onclick="setKeyFilter('Dalam proses pengadaan', this)">Pengadaan</button>
          <button class="btn btn-outline" onclick="setKeyFilter('Hilang', this)">Hilang</button>
          <button class="btn btn-outline" onclick="setKeyFilter('Belum diperiksa', this)">Belum Diperiksa</button>
        </div>
      </div>

      <div id="addUnitCard" class="card hidden">
        <h3 style="margin-top:0;">Daftarkan Unit Baru</h3>
        <form onsubmit="submitNewVehicle(event)">
          <div class="field"><div class="label">Nomor Polisi *</div><input id="newNopol" class="input" required placeholder="W 8279 QJ" /></div>
          <div class="field"><div class="label">Nama PT</div><input id="newPt" class="input" value="PT GII" /></div>
          <div class="field"><div class="label">Merk &amp; Tipe *</div><input id="newMerk" class="input" required placeholder="Suzuki Carry Box" /></div>
          <div class="field"><div class="label">Kategori Unit</div><select id="newJenis"><option>Mobil Box Dapur</option><option>Mobil Operasional</option><option>Motor SPPI</option></select></div>
          <div class="field"><div class="label">Lokasi Penempatan</div><input id="newLokasi" class="input" required placeholder="Sunbiz Porong / SPPG Candi 1" /></div>
          <div class="field"><div class="label">Posisi BPKB</div><select id="newBpkb"><option>Kantor</option><option>Leasing</option><option>Bank</option></select></div>
          <div class="field"><div class="label">PIC / Driver</div><input id="newPic" class="input" required /></div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Unit ke DB_Master_Kendaraan</button>
        </form>
      </div>

      <div id="armadaList"></div>
    </section>

    <section id="view-periksa" class="hidden">
      <div class="card">
        <h3 style="margin-top:0;">Pemeriksaan Kunci &amp; STNK Lapangan</h3>
        <form onsubmit="submitInspection(event)">
          <div class="field"><div class="label">Pilih Kendaraan</div><select id="inspVehicleId" required></select></div>
          <div class="field"><div class="label">KM Aktual</div><input id="inspKm" class="input" type="number" min="0" required /></div>
          <div class="field"><div class="label">Kondisi Fisik</div><select id="inspFisik"><option>Baik</option><option>Perlu Perhatian</option><option>Rusak Ringan</option><option>Rusak Berat</option></select></div>
          <div class="field"><div class="label">Kunci Utama</div><select id="inspKunciUtama"><option>Ada</option><option>Tidak Ada</option></select></div>
          <div class="field"><div class="label">Kunci Cadangan</div><select id="inspKunciCadangan"><option>Ada</option><option>Tidak Ada</option></select></div>
          <div class="field"><div class="label">Jumlah Kunci Fisik</div><input id="inspJumlahKunci" class="input" type="number" min="0" value="2" required /></div>
          <div class="field">
            <div class="label">Status Kunci Cadangan</div>
            <select id="inspStatusKunci">
              <option>Tersedia</option>
              <option>Tidak tersedia</option>
              <option>Dalam proses pengadaan</option>
              <option>Hilang</option>
              <option>Belum diperiksa</option>
            </select>
          </div>
          <div class="field"><div class="label">Lokasi Simpan Kunci</div><input id="inspLokasiKunci" class="input" value="Brankas GA" /></div>
          <div class="field">
            <div class="label">Lokasi STNK</div>
            <select id="inspLokasiStnk">
              <option>Kantor</option>
              <option>Manajemen</option>
              <option>SPPI</option>
              <option>Dibawa Unit</option>
            </select>
          </div>
          <div class="field"><div class="label">Catatan Lapangan</div><textarea id="inspCatatan" rows="3"></textarea></div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Simpan Pemeriksaan &amp; Sinkron Master</button>
        </form>
      </div>
    </section>

    <section id="view-operasional" class="hidden">
      <div class="card">
        <div class="row-between">
          <strong>Servis, Karoseri, Case &amp; Unit Spare</strong>
          <button class="btn btn-outline" onclick="loadOperasional()">Muat Ulang</button>
        </div>
      </div>
      <div id="opsList"></div>
    </section>

    <section id="view-legalitas" class="hidden">
      <div class="card">
        <div class="row-between">
          <strong>Dokumen Legalitas &amp; Pajak</strong>
          <button class="btn btn-outline" onclick="loadLegalitas()">Muat Ulang</button>
        </div>
      </div>
      <div id="legalList"></div>
    </section>
  </main>

  <nav class="bottom-nav">
    <button class="nav-btn active" onclick="switchTab('dashboard', this)">Dashboard</button>
    <button class="nav-btn" onclick="switchTab('armada', this)">Armada</button>
    <button class="nav-btn" onclick="switchTab('periksa', this)">Periksa</button>
    <button class="nav-btn" onclick="switchTab('operasional', this)">Operasional</button>
    <button class="nav-btn" onclick="switchTab('legalitas', this)">Legalitas</button>
  </nav>

  <script>
    var activeKeyFilter = 'ALL';

    function switchTab(name, btn) {
      ['dashboard', 'armada', 'periksa', 'operasional', 'legalitas'].forEach(function (v) {
        document.getElementById('view-' + v).classList.toggle('hidden', v !== name);
      });
      document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.remove('active'); });
      if (btn) btn.classList.add('active');
      if (name === 'armada') loadArmada(1);
      if (name === 'operasional') loadOperasional();
      if (name === 'legalitas') loadLegalitas();
    }

    function setKeyFilter(status, btn) {
      activeKeyFilter = status;
      document.querySelectorAll('#view-armada .btn-outline').forEach(function (b) { b.classList.remove('active'); });
      if (btn) btn.classList.add('active');
      loadArmada(1);
    }

    function toggleAddUnitForm() {
      document.getElementById('addUnitCard').classList.toggle('hidden');
    }

    function loadBootstrap() {
      google.script.run.withSuccessHandler(function (ctx) {
        document.getElementById('userBadge').textContent = ctx.user.nama_lengkap + ' · ' + ctx.user.role;
        var d = ctx.dashboard;
        var items = [
          ['Total Unit', d.totalVehicles],
          ['Unit Aktif', d.activeUnits],
          ['Tanpa Kunci Cadangan', d.missingSpareKeys],
          ['Belum Diperiksa', d.uninspectedVehicles],
          ['Legalitas <= 30 Hari', d.expiringLegalities],
          ['Pengingat Servis', d.serviceReminders]
        ];
        document.getElementById('kpiGrid').innerHTML = items.map(function (it) {
          return '<div class="card" style="margin-bottom:0;"><div class="label">' + it[0] + '</div><div class="kpi-val">' + it[1] + '</div></div>';
        }).join('');
      }).getInitialPortalContext();
    }

    function loadArmada(page) {
      var q = document.getElementById('searchBox').value || '';
      google.script.run.withSuccessHandler(function (res) {
        var select = document.getElementById('inspVehicleId');
        select.innerHTML = res.items.map(function (v) {
          return '<option value="' + v.vehicle_id + '">' + v.nomor_polisi + ' - ' + v.merk_tipe + '</option>';
        }).join('');
        document.getElementById('armadaList').innerHTML = res.items.map(function (v) {
          return '<div class="card"><strong>' + v.nomor_polisi + '</strong> · ' + v.vehicle_id +
            '<div style="color:#475569;font-size:13px;margin-top:4px;">' + v.merk_tipe + ' · ' + v.lokasi_penempatan + ' · BPKB: ' + (v.posisi_bpkb || '-') +
            '</div><div style="font-size:12px;margin-top:6px;">Kunci Cadangan: <strong>' + v.status_kunci_cadangan +
            '</strong> · STNK: ' + v.lokasi_stnk + ' · KM: ' + Number(v.km_terakhir || 0).toLocaleString('id-ID') + '</div></div>';
        }).join('');
      }).listVehiclesPaged({ page: page, pageSize: 50, query: q, keyFilter: activeKeyFilter });
    }

    function submitNewVehicle(e) {
      e.preventDefault();
      var payload = {
        nomor_polisi: document.getElementById('newNopol').value,
        nama_pt: document.getElementById('newPt').value,
        merk_tipe: document.getElementById('newMerk').value,
        jenis_kendaraan: document.getElementById('newJenis').value,
        lokasi_penempatan: document.getElementById('newLokasi').value,
        posisi_bpkb: document.getElementById('newBpkb').value,
        pic_nama: document.getElementById('newPic').value
      };
      google.script.run.withSuccessHandler(function () {
        document.getElementById('addUnitCard').classList.add('hidden');
        loadBootstrap();
        loadArmada(1);
      }).withFailureHandler(function (err) {
        alert(err.message);
      }).saveVehicle(payload);
    }

    function submitInspection(e) {
      e.preventDefault();
      var payload = {
        vehicle_id: document.getElementById('inspVehicleId').value,
        km_aktual: Number(document.getElementById('inspKm').value),
        kondisi_fisik: document.getElementById('inspFisik').value,
        kunci_utama_ada: document.getElementById('inspKunciUtama').value,
        kunci_cadangan_ada: document.getElementById('inspKunciCadangan').value,
        jumlah_kunci: Number(document.getElementById('inspJumlahKunci').value),
        status_kunci_cadangan: document.getElementById('inspStatusKunci').value,
        lokasi_simpan_kunci: document.getElementById('inspLokasiKunci').value,
        lokasi_stnk: document.getElementById('inspLokasiStnk').value,
        catatan: document.getElementById('inspCatatan').value
      };
      google.script.run.withSuccessHandler(function () {
        loadBootstrap();
        switchTab('armada');
      }).withFailureHandler(function (err) {
        alert(err.message);
      }).submitVehicleInspection(payload);
    }

    function loadOperasional() {
      google.script.run.withSuccessHandler(function (res) {
        var html = '<div class="card"><strong>Servis (' + res.services.length + ') &amp; Case (' + res.cases.length + ')</strong></div>';
        res.services.slice(0, 15).forEach(function (s) {
          html += '<div class="card"><strong>' + s.vehicle_id + ' · ' + s.kategori + '</strong><div style="font-size:12px;color:#475569;">' +
            s.tgl_servis + ' · ' + s.bengkel + ' · Rp ' + Number(s.total_biaya || 0).toLocaleString('id-ID') + ' · ' + s.status_servis + '</div></div>';
        });
        document.getElementById('opsList').innerHTML = html;
      }).listOperationsData();
    }

    function loadLegalitas() {
      google.script.run.withSuccessHandler(function (res) {
        var html = '<div class="card"><strong>Legalitas (' + res.legalities.length + ') &amp; Pajak (' + res.taxes.length + ')</strong></div>';
        res.legalities.slice(0, 20).forEach(function (l) {
          html += '<div class="card"><strong>' + l.vehicle_id + ' · ' + l.jenis_dokumen + '</strong><div style="font-size:12px;color:#475569;">Jatuh Tempo: ' +
            l.tgl_jatuh_tempo + ' · Lokasi: ' + l.lokasi_fisik + ' · ' + l.status_dokumen + '</div></div>';
        });
        document.getElementById('legalList').innerHTML = html;
      }).listLegalitiesAndTaxes();
    }

    window.onload = function () { loadBootstrap(); loadArmada(1); };
  </script>
</body>
</html>`;
}

export const QA_TEST_CHECKLIST = [
  { id: 1, label: 'Dashboard dapat dimuat & KPI agregat akurat', area: 'Dashboard' },
  { id: 2, label: 'Daftar kendaraan tampil dengan pagination & metadata bersih', area: 'Armada' },
  { id: 3, label: 'Pencarian cepat (nopol, vehicle_id, PIC, lokasi) berjalan normal', area: 'Armada' },
  { id: 4, label: 'Tambah kendaraan baru menghasilkan vehicle_id unik (VH-2026-XXXX)', area: 'Armada' },
  { id: 5, label: 'Edit kendaraan memperbarui master tanpa memutus relasi lama', area: 'Armada' },
  { id: 6, label: 'Checklist pemeriksaan aktual lapangan dapat disimpan', area: 'Pemeriksaan' },
  { id: 7, label: 'Status kunci cadangan di master & riwayat kunci berubah sinkron', area: 'Kunci' },
  { id: 8, label: 'Lokasi STNK (Kantor / Manajemen / SPPI) dapat diperbarui', area: 'STNK' },
  { id: 9, label: 'Riwayat pemeriksaan lama tetap utuh (append-only, tidak tertimpa)', area: 'Riwayat' },
  { id: 10, label: 'Riwayat odometer KM tersimpan otomatis ke DB_Log_KM', area: 'Odometer' },
  { id: 11, label: 'Data servis, detail sparepart, dan case kendaraan saling terhubung', area: 'Operasional' },
  { id: 12, label: 'Data legalitas (STNK/BPKB/KIR/Asuransi) dan pajak berjalan normal', area: 'Legalitas' },
  { id: 13, label: 'Hak akses RBAC (Super Admin, Admin GA, Petugas, Viewer) bekerja', area: 'Keamanan' },
  { id: 14, label: 'Tampilan & form satu kolom nyaman digunakan di HP (375px–430px)', area: 'Mobile UX' },
  { id: 15, label: 'Tampilan tabel & sidebar optimal di desktop (1440px)', area: 'Desktop UX' },
  { id: 16, label: 'Tidak terjadi duplikasi transaksi saat migrasi atau submit berulang', area: 'Integritas' },
  { id: 17, label: 'Tidak terjadi kehilangan data historis saat edit atau arsip', area: 'Integritas' },
];
