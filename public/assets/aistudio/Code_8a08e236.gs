const SPREADSHEET_ID = '1zTIdUURI5WGtAOdZdfuRCmdoCP9H8ITQMOgyesUUxiY';
const ADMIN_PIN = '1234';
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

function doGet(e) {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Portal HRGA')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
}

function getDb_() {
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

function invalidateCache() {
  const cache = CacheService.getScriptCache();
  cache.remove('PORTAL_HRGA_ALL_DATA_V5');
  cache.remove('PORTAL_HRGA_ALL_DATA_V4');
  cache.remove('PORTAL_HRGA_ALL_DATA_V3');
  return { ok: true, message: 'Cache berhasil dibersihkan.' };
}

function cekSumberSpreadsheet() {
  const ss = getDb_();
  const info = {
    name: ss.getName(),
    id: ss.getId(),
    url: ss.getUrl(),
    sheets: ss.getSheets().map(s => ({ name: s.getName(), rows: s.getLastRow() }))
  };
  Logger.log(JSON.stringify(info, null, 2));
  return info;
}

function ensureColumns_(sheet, requiredHeaders) {
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) {
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
    return requiredHeaders;
  }
  const existing = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(h => String(h || '').trim());
  const missing = requiredHeaders.filter(h => !existing.includes(h));
  if (missing.length > 0) {
    sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
    return existing.concat(missing);
  }
  return existing;
}

function readSheetRows_(ss, sheetName) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];

  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(h => String(h || '').trim());
  const values = sheet.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
  const list = [];

  for (let r = 0; r < values.length; r++) {
    const row = values[r];
    if (!row.some(cell => String(cell || '').trim() !== '')) continue;
    const obj = { _rowIndex: r + 2 };
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c] || ('Kolom_' + (c + 1));
      obj[key] = row[c];
    }
    list.push(obj);
  }
  return list;
}

function parseNumberSafe_(val) {
  if (typeof val === 'number') return isFinite(val) ? val : 0;
  const cleaned = String(val || '').replace(/[^0-9.-]/g, '');
  const num = Number(cleaned);
  return isFinite(num) ? num : 0;
}

function parseDateSafe_(val) {
  if (!val) return null;
  const str = String(val).trim();
  if (!str) return null;
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

function enrichLegalitasAlerts_(rows) {
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 1000 * 60 * 60 * 24;

  return rows.map(r => {
    const checks = [
      { dokumen: 'STNK Tahunan', tgl: r.Tgl_STNK_Tahunan || r['STNK Tahunan'] || '' },
      { dokumen: 'NOPOL 5 Tahunan', tgl: r.Tgl_Nopol_5_Tahunan || r['NOPOL 5 Tahunan'] || '' },
      { dokumen: 'KIR', tgl: r.Tgl_KIR || r['KIR'] || '' },
      { dokumen: 'Asuransi', tgl: r.Tgl_Asuransi || r['Asuransi'] || '' }
    ];

    const alerts = [];
    let nearest = null;

    checks.forEach(ch => {
      const dt = parseDateSafe_(ch.tgl);
      if (!dt) return;
      const targetMidnight = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
      const diffDays = Math.round((targetMidnight - todayMidnight) / dayMs);

      let status = 'AMAN';
      if (diffDays < 0) {
        status = 'LEWAT JATUH TEMPO';
      } else if (diffDays <= 15) {
        status = 'JATUH TEMPO';
      } else if (diffDays <= 50) {
        status = 'PENGAJUAN PEMBAYARAN';
      }

      if (status !== 'AMAN') {
        alerts.push({
          dokumen: ch.dokumen,
          jatuhTempo: ch.tgl,
          sisaHari: diffDays,
          status: status
        });
      }

      if (!nearest || diffDays < nearest.sisaHari) {
        nearest = {
          dokumen: ch.dokumen,
          jatuhTempo: ch.tgl,
          sisaHari: diffDays,
          status: status
        };
      }
    });

    return Object.assign({}, r, {
      Alerts_List: alerts,
      Dokumen_Terdekat: nearest ? nearest.dokumen : '-',
      Tempo_Terdekat: nearest ? nearest.jatuhTempo : '-',
      Sisa_Hari: nearest ? nearest.sisaHari : '-',
      Status_Tempo: nearest ? nearest.status : 'AMAN'
    });
  });
}

function syncVehicleKmAcrossSheets_(ss, nopolRaw, kmBaruRaw, tanggalUpdate, sumberUpdate, petugas, catatan, allowLower) {
  const nopolClean = String(nopolRaw || '').replace(/\s+/g, '').toUpperCase();
  const kmNum = parseNumberSafe_(kmBaruRaw);
  if (!nopolClean || kmNum <= 0) {
    return { synced: false, reason: 'Nopol kosong atau KM <= 0' };
  }

  const todayStr = tanggalUpdate || Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  let kmSebelumnya = 0;
  let masterUpdated = false;

  // 1. Update GA_Master_Kendaraan (KM_Terkini & Tgl_Update_KM)
  const kSheet = ss.getSheetByName(SHEET_NAMES.kendaraan);
  if (kSheet && kSheet.getLastRow() >= 2) {
    const kHeaders = ensureColumns_(kSheet, ['KM_Awal', 'KM_Terkini', 'Tgl_Update_KM', 'Sumber_Update_KM']);
    const nopolIdx = kHeaders.indexOf('Nopol_Aktif');
    const kmAwalIdx = kHeaders.indexOf('KM_Awal');
    const kmTerkiniIdx = kHeaders.indexOf('KM_Terkini');
    const tglIdx = kHeaders.indexOf('Tgl_Update_KM');
    const sumberIdx = kHeaders.indexOf('Sumber_Update_KM');

    if (nopolIdx !== -1) {
      const kData = kSheet.getRange(2, 1, kSheet.getLastRow() - 1, kHeaders.length).getValues();
      for (let i = 0; i < kData.length; i++) {
        const rowNopol = String(kData[i][nopolIdx] || '').replace(/\s+/g, '').toUpperCase();
        if (rowNopol === nopolClean) {
          const curTerkini = kmTerkiniIdx !== -1 ? parseNumberSafe_(kData[i][kmTerkiniIdx]) : 0;
          const curAwal = kmAwalIdx !== -1 ? parseNumberSafe_(kData[i][kmAwalIdx]) : 0;
          kmSebelumnya = Math.max(curTerkini, curAwal);

          if (!allowLower && kmSebelumnya > 0 && kmNum < kmSebelumnya) {
            throw new Error(
              'KM baru (' + kmNum.toLocaleString('id-ID') + ') lebih kecil dari KM terakhir di sistem (' +
              kmSebelumnya.toLocaleString('id-ID') + '). Centang "Koreksi KM" jika memang salah input sebelumnya.'
            );
          }

          const rNum = i + 2;
          if (kmTerkiniIdx !== -1) kSheet.getRange(rNum, kmTerkiniIdx + 1).setValue(kmNum);
          if (tglIdx !== -1) kSheet.getRange(rNum, tglIdx + 1).setValue(todayStr);
          if (sumberIdx !== -1) kSheet.getRange(rNum, sumberIdx + 1).setValue(sumberUpdate || 'Portal HRGA');
          masterUpdated = true;
          break;
        }
      }
    }
  }

  // 2. Sinkronisasi jadwal servis aktif terakhir di GA_Servis_dan_Ganti_Oli
  let servisUpdated = false;
  const sSheet = ss.getSheetByName(SHEET_NAMES.servis);
  if (sSheet && sSheet.getLastRow() >= 2) {
    const sLastCol = sSheet.getLastColumn();
    const sHeaders = sSheet.getRange(1, 1, 1, sLastCol).getDisplayValues()[0].map(h => String(h || '').trim());
    const sNopolIdx = sHeaders.indexOf('Nopol_Aktif');
    const sKmIdx = sHeaders.indexOf('KM_Saat_Ini');
    const sTargetKmIdx = sHeaders.indexOf('Target_KM_Berikutnya');
    const sStatusIdx = sHeaders.indexOf('Status_Jadwal');

    if (sNopolIdx !== -1 && sKmIdx !== -1) {
      const sData = sSheet.getRange(2, 1, sSheet.getLastRow() - 1, sLastCol).getValues();
      for (let i = sData.length - 1; i >= 0; i--) {
        const rowNopol = String(sData[i][sNopolIdx] || '').replace(/\s+/g, '').toUpperCase();
        if (rowNopol === nopolClean) {
          const rNum = i + 2;
          const prevServisKm = parseNumberSafe_(sData[i][sKmIdx]);
          if (allowLower || kmNum >= prevServisKm) {
            sSheet.getRange(rNum, sKmIdx + 1).setValue(kmNum);
            if (sTargetKmIdx !== -1 && sStatusIdx !== -1) {
              const targetKm = parseNumberSafe_(sData[i][sTargetKmIdx]);
              if (targetKm > 0) {
                const sisaKm = targetKm - kmNum;
                let newStatus = 'AMAN';
                if (sisaKm <= 0) newStatus = 'WAKTUNYA GANTI OLI';
                else if (sisaKm <= 500) newStatus = 'SEGERA GANTI OLI';
                sSheet.getRange(rNum, sStatusIdx + 1).setValue(newStatus);
              }
            }
            servisUpdated = true;
          }
          break;
        }
      }
    }
  }

  // 3. Catat riwayat update KM di GA_Log_KM
  let logSheet = ss.getSheetByName(SHEET_NAMES.logKm);
  if (!logSheet) {
    logSheet = ss.insertSheet(SHEET_NAMES.logKm);
  }
  const logHeaders = ensureColumns_(logSheet, [
    'ID_Log_KM', 'Tanggal_Update', 'Nopol_Aktif', 'KM_Sebelumnya', 'KM_Baru', 'Selisih_KM', 'Sumber_Menu', 'Petugas', 'Catatan'
  ]);
  const logId = 'KM-' + Date.now().toString().slice(-6);
  const logRecord = {
    ID_Log_KM: logId,
    Tanggal_Update: todayStr,
    Nopol_Aktif: String(nopolRaw || '').trim(),
    KM_Sebelumnya: kmSebelumnya,
    KM_Baru: kmNum,
    Selisih_KM: kmSebelumnya > 0 ? (kmNum - kmSebelumnya) : 0,
    Sumber_Menu: sumberUpdate || 'Menu Update KM',
    Petugas: petugas || '-',
    Catatan: catatan || ''
  };
  logSheet.appendRow(logHeaders.map(h => logRecord[h] !== undefined ? logRecord[h] : ''));

  return {
    synced: true,
    masterUpdated: masterUpdated,
    servisUpdated: servisUpdated,
    kmSebelumnya: kmSebelumnya,
    kmBaru: kmNum
  };
}

function updateVehicleOdometer(payload) {
  const nopol = String((payload && payload.nopol) || '').trim();
  const kmBaru = parseNumberSafe_(payload && payload.km_baru);
  const tgl = String((payload && payload.tanggal) || '').trim();
  const petugas = String((payload && payload.petugas) || '').trim();
  const catatan = String((payload && payload.catatan) || '').trim();
  const allowLower = Boolean(payload && payload.koreksi_km);

  if (!nopol) throw new Error('Nopol kendaraan wajib diisi.');
  if (kmBaru <= 0) throw new Error('Angka KM baru harus lebih besar dari 0.');

  const ss = getDb_();
  const res = syncVehicleKmAcrossSheets_(
    ss,
    nopol,
    kmBaru,
    tgl,
    'Menu Update KM',
    petugas,
    catatan,
    allowLower
  );
  invalidateCache();
  return Object.assign({ ok: true }, res);
}

function getAllData(forceRefresh) {
  const cache = CacheService.getScriptCache();
  const cacheKey = 'PORTAL_HRGA_ALL_DATA_V5';

  if (!forceRefresh) {
    const cached = cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (e) {}
    }
  }

  const ss = getDb_();
  const kendaraan = readSheetRows_(ss, SHEET_NAMES.kendaraan);
  const legalitasRaw = readSheetRows_(ss, SHEET_NAMES.legalitas);
  const legalitas = enrichLegalitasAlerts_(legalitasRaw);
  const servis = readSheetRows_(ss, SHEET_NAMES.servis);
  const detailServis = readSheetRows_(ss, SHEET_NAMES.detailServis);
  const cases = readSheetRows_(ss, SHEET_NAMES.cases);
  const ceklisAktual = readSheetRows_(ss, SHEET_NAMES.ceklisAktual);
  const peminjamanSpare = readSheetRows_(ss, SHEET_NAMES.peminjamanSpare);
  const logKm = readSheetRows_(ss, SHEET_NAMES.logKm);
  const hr = readSheetRows_(ss, SHEET_NAMES.hr);

  const payload = {
    kendaraan: kendaraan,
    legalitas: legalitas,
    servis: servis,
    detailServis: detailServis,
    cases: cases,
    ceklisAktual: ceklisAktual,
    peminjamanSpare: peminjamanSpare,
    logKm: logKm,
    hr: hr
  };

  try {
    cache.put(cacheKey, JSON.stringify(payload), CACHE_TTL_SECONDS);
  } catch (e) {}

  return payload;
}

function addMasterKendaraan(data) {
  const ss = getDb_();
  let sheet = ss.getSheetByName(SHEET_NAMES.kendaraan);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAMES.kendaraan);
  }

  const defaultHeaders = [
    'Nopol_Aktif', 'Nopol_Lama', 'Nama_PT', 'Kategori_Unit', 'Merk_Tipe',
    'Tahun', 'No_Rangka', 'No_Mesin', 'Vendor_Karoseri', 'Kapasitas',
    'Lokasi_Penempatan', 'Status_Unit', 'Nama_Pemegang_PIC', 'KM_Awal', 'Posisi_BPKB',
    'Status_Distribusi', 'Lokasi_Fisik', 'KM_Terkini', 'Tgl_Update_KM', 'Sumber_Update_KM'
  ];
  const headers = ensureColumns_(sheet, defaultHeaders);

  const plotting = String(data.lokasi || '').trim();
  const statusDist = String(data.status_distribusi || 'Terkirim / Aktif di Dapur').trim();
  let lokasiFisik = String(data.lokasi_fisik || '').trim();
  if (!lokasiFisik) {
    lokasiFisik = statusDist === 'Terkirim / Aktif di Dapur' ? plotting : 'Sunbiz Porong';
  }
  const kmAwal = parseNumberSafe_(data.km_awal || 0);
  const todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');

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
    Lokasi_Fisik: lokasiFisik,
    KM_Terkini: kmAwal,
    Tgl_Update_KM: kmAwal > 0 ? todayStr : '',
    Sumber_Update_KM: kmAwal > 0 ? 'Master Unit Baru' : ''
  };

  const rowValues = headers.map(h => (recordMap[h] !== undefined ? recordMap[h] : ''));
  sheet.appendRow(rowValues);
  invalidateCache();
  return { ok: true };
}

function updateUnitDistribusi(payload) {
  const nopol = String((payload && payload.nopol) || '').replace(/\s+/g, '').toUpperCase();
  const statusDist = String((payload && payload.status_distribusi) || '').trim();
  const plotting = String((payload && payload.lokasi_penempatan) || '').trim();
  const lokasiFisik = String((payload && payload.lokasi_fisik) || '').trim();
  const pic = String((payload && payload.pic) || '').trim();

  if (!nopol) throw new Error('Nopol tidak valid.');

  const ss = getDb_();
  const sheet = ss.getSheetByName(SHEET_NAMES.kendaraan);
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Sheet GA_Master_Kendaraan kosong.');

  const headers = ensureColumns_(sheet, ['Status_Distribusi', 'Lokasi_Fisik']);
  const nopolIdx = headers.indexOf('Nopol_Aktif');
  const locIdx = headers.indexOf('Lokasi_Penempatan');
  const picIdx = headers.indexOf('Nama_Pemegang_PIC');
  const statusUnitIdx = headers.indexOf('Status_Unit');
  const distIdx = headers.indexOf('Status_Distribusi');
  const fisikIdx = headers.indexOf('Lokasi_Fisik');

  if (nopolIdx === -1) throw new Error('Kolom Nopol_Aktif tidak ditemukan.');

  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  for (let i = 0; i < data.length; i++) {
    const rowNopol = String(data[i][nopolIdx] || '').replace(/\s+/g, '').toUpperCase();
    if (rowNopol === nopol) {
      const rNum = i + 2;
      if (locIdx !== -1 && plotting) sheet.getRange(rNum, locIdx + 1).setValue(plotting);
      if (distIdx !== -1 && statusDist) sheet.getRange(rNum, distIdx + 1).setValue(statusDist);
      if (fisikIdx !== -1 && lokasiFisik) sheet.getRange(rNum, fisikIdx + 1).setValue(lokasiFisik);
      if (picIdx !== -1 && pic) sheet.getRange(rNum, picIdx + 1).setValue(pic);
      if (statusUnitIdx !== -1 && statusDist) {
        sheet.getRange(rNum, statusUnitIdx + 1).setValue(
          statusDist === 'Terkirim / Aktif di Dapur' ? 'Aktif' : 'Standby Pool'
        );
      }
      invalidateCache();
      return { ok: true };
    }
  }
  throw new Error('Nopol ' + payload.nopol + ' tidak ditemukan di Master Kendaraan.');
}

function addData(sheetName, rowArray) {
  const ss = getDb_();
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }
  sheet.appendRow(rowArray);

  // Auto-sync KM jika input berasal dari Ceklis Aktual atau Peminjaman Spare
  if (sheetName === SHEET_NAMES.ceklisAktual && Array.isArray(rowArray)) {
    const tglCek = rowArray[1] || '';
    const nopol = rowArray[2] || '';
    const kmAktual = parseNumberSafe_(rowArray[8]);
    const petugas = rowArray[9] || '';
    const catatan = rowArray[11] || '';
    if (nopol && kmAktual > 0) {
      syncVehicleKmAcrossSheets_(ss, nopol, kmAktual, tglCek, 'Ceklis Aktual', petugas, catatan, true);
    }
  } else if (sheetName === SHEET_NAMES.peminjamanSpare && Array.isArray(rowArray)) {
    const tglMulai = rowArray[1] || '';
    const nopolSpare = rowArray[3] || '';
    const pic = rowArray[7] || '';
    const kmKeluar = parseNumberSafe_(rowArray[8]);
    const ket = rowArray[11] || '';
    if (nopolSpare && kmKeluar > 0) {
      syncVehicleKmAcrossSheets_(ss, nopolSpare, kmKeluar, tglMulai, 'Peminjaman Spare (Keluar)', pic, ket, true);
    }
  }

  invalidateCache();
  return { ok: true };
}

function addCombinedCaseAndService(payload) {
  const ss = getDb_();
  const caseRow = payload && payload.caseRow ? payload.caseRow : null;
  const servisRow = payload && payload.servisRow ? payload.servisRow : null;
  const detailRows = payload && Array.isArray(payload.detailRows) ? payload.detailRows : [];

  if (caseRow) {
    let cSheet = ss.getSheetByName(SHEET_NAMES.cases);
    if (!cSheet) cSheet = ss.insertSheet(SHEET_NAMES.cases);
    if (cSheet.getLastRow() === 0) {
      cSheet.appendRow([
        'ID_Case', 'Tanggal_Kejadian', 'Nopol_Aktif', 'PIC_Driver', 'Jenis_Case',
        'Jalur_Penanganan', 'Kronologi', 'Bengkel_Tujuan', 'Estimasi_Biaya', 'Status_Case'
      ]);
    }
    const lastCol = Math.max(cSheet.getLastColumn(), 10);
    const headers = cSheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
    const out = headers.map(h => {
      const key = String(h || '').trim();
      return caseRow[key] !== undefined ? caseRow[key] : '';
    });
    cSheet.appendRow(out);
  }

  if (servisRow) {
    let sSheet = ss.getSheetByName(SHEET_NAMES.servis);
    if (!sSheet) sSheet = ss.insertSheet(SHEET_NAMES.servis);
    sSheet.appendRow(servisRow);

    const tglServis = servisRow[1] || '';
    const nopolServis = servisRow[2] || '';
    const kategoriServis = servisRow[3] || 'Servis';
    const kmServis = parseNumberSafe_(servisRow[4]);
    const bengkel = servisRow[8] || '';
    if (nopolServis && kmServis > 0) {
      syncVehicleKmAcrossSheets_(ss, nopolServis, kmServis, tglServis, 'Servis (' + kategoriServis + ')', bengkel, '', true);
    }
  }

  if (detailRows.length > 0) {
    let dSheet = ss.getSheetByName(SHEET_NAMES.detailServis);
    if (!dSheet) dSheet = ss.insertSheet(SHEET_NAMES.detailServis);
    detailRows.forEach(dr => dSheet.appendRow(dr));
  }

  invalidateCache();
  return { ok: true };
}

function updateCaseStatus(idCase, newStatus) {
  const ss = getDb_();
  const sheet = ss.getSheetByName(SHEET_NAMES.cases);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false };

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(h => String(h || '').trim());
  const idIdx = headers.indexOf('ID_Case');
  const statusIdx = headers.indexOf('Status_Case');
  if (idIdx === -1 || statusIdx === -1) return { ok: false };

  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][idIdx]).trim() === String(idCase).trim()) {
      sheet.getRange(i + 2, statusIdx + 1).setValue(newStatus);
      invalidateCache();
      return { ok: true };
    }
  }
  return { ok: false };
}

function updatePeminjamanStatus(idPinjam, newStatus, tglKembali, kmKembali) {
  const ss = getDb_();
  const sheet = ss.getSheetByName(SHEET_NAMES.peminjamanSpare);
  if (!sheet || sheet.getLastRow() < 2) return { ok: false };

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(h => String(h || '').trim());
  const idIdx = headers.indexOf('ID_Pinjam');
  const nopolIdx = headers.indexOf('Nopol_Spare');
  const picIdx = headers.indexOf('PIC_Peminjam');
  const statusIdx = headers.indexOf('Status_Pinjam');
  const tglKembaliIdx = headers.indexOf('Tanggal_Kembali');
  const kmKembaliIdx = headers.indexOf('KM_Kembali');

  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][idIdx]).trim() === String(idPinjam).trim()) {
      if (statusIdx !== -1) sheet.getRange(i + 2, statusIdx + 1).setValue(newStatus);
      if (tglKembaliIdx !== -1 && tglKembali) sheet.getRange(i + 2, tglKembaliIdx + 1).setValue(tglKembali);
      if (kmKembaliIdx !== -1 && kmKembali !== '') sheet.getRange(i + 2, kmKembaliIdx + 1).setValue(kmKembali);

      const kmNum = parseNumberSafe_(kmKembali);
      const nopolSpare = nopolIdx !== -1 ? data[i][nopolIdx] : '';
      const pic = picIdx !== -1 ? data[i][picIdx] : '';
      if (nopolSpare && kmNum > 0) {
        syncVehicleKmAcrossSheets_(ss, nopolSpare, kmNum, tglKembali, 'Peminjaman Spare (Kembali)', pic, '', true);
      }

      invalidateCache();
      return { ok: true };
    }
  }
  return { ok: false };
}

function deletePortalRecord(payload) {
  const pin = String((payload && payload.pin) || '').trim();
  if (pin !== ADMIN_PIN) {
    throw new Error('PIN Admin salah.');
  }

  const recordType = String((payload && payload.recordType) || '').toUpperCase();
  const match = (payload && payload.match) || {};
  const detailMatch = (payload && payload.detailMatch) || {};

  const ss = getDb_();
  const targetSheetName = recordType === 'CASE' ? SHEET_NAMES.cases : SHEET_NAMES.servis;
  const sheet = ss.getSheetByName(targetSheetName);

  if (!sheet || sheet.getLastRow() < 2) {
    throw new Error('Data pada sheet ' + targetSheetName + ' tidak ditemukan.');
  }

  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(h => String(h || '').trim());
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getDisplayValues();

  const keys = Object.keys(match).filter(k => String(match[k] || '').trim() !== '');
  if (keys.length === 0) {
    throw new Error('Kriteria pencocokan data kosong.');
  }

  const normKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let deletedAny = false;

  for (let r = rows.length - 1; r >= 0; r--) {
    const rowVals = rows[r];
    const matched = keys.every(k => {
      const targetNorm = normKey(k);
      const colIdx = headers.findIndex(h =>
        normKey(h) === targetNorm ||
        (targetNorm === 'nopol' && normKey(h) === 'nopolaktif') ||
        (targetNorm === 'tanggal' && (normKey(h) === 'tanggalservis' || normKey(h) === 'tanggalkejadian'))
      );
      if (colIdx === -1) return false;
      const cellStr = String(rowVals[colIdx] || '').trim();
      const matchStr = String(match[k] || '').trim();
      if (targetNorm.includes('nopol')) {
        return cellStr.replace(/\s+/g, '').toUpperCase() === matchStr.replace(/\s+/g, '').toUpperCase();
      }
      return cellStr === matchStr;
    });

    if (matched) {
      sheet.deleteRow(r + 2);
      deletedAny = true;
    }
  }

  if (!deletedAny) {
    throw new Error('Baris data tidak ditemukan di spreadsheet.');
  }

  const targetIdServis = String(detailMatch.ID_Servis || match.ID_Servis || '').trim();
  if (recordType !== 'CASE' && targetIdServis) {
    const dSheet = ss.getSheetByName(SHEET_NAMES.detailServis);
    if (dSheet && dSheet.getLastRow() >= 2) {
      const dLastCol = dSheet.getLastColumn();
      const dHeaders = dSheet.getRange(1, 1, 1, dLastCol).getDisplayValues()[0].map(h => String(h || '').trim());
      const dIdIdx = dHeaders.indexOf('ID_Servis');
      if (dIdIdx !== -1) {
        const dRows = dSheet.getRange(2, 1, dSheet.getLastRow() - 1, dLastCol).getDisplayValues();
        for (let dr = dRows.length - 1; dr >= 0; dr--) {
          if (String(dRows[dr][dIdIdx] || '').trim() === targetIdServis) {
            dSheet.deleteRow(dr + 2);
          }
        }
      }
    }
  }

  const freshData = getAllData(true);
  return { ok: true, data: freshData };
}