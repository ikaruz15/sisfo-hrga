import readXlsxFile from 'read-excel-file/browser';
import type { OperationalStatus, SpareKeyStatus, StnkLocation, VehicleMaster } from '../types/fleet';

export interface ParsedVehicleImportRow {
  rowNumber: number;
  vehicle_id: string;
  kode_aset: string;
  nomor_polisi: string;
  nopol_lama: string;
  nama_pt: string;
  no_rangka: string;
  no_mesin: string;
  merk_tipe: string;
  jenis_kendaraan: string;
  tahun_pembuatan: number;
  vendor_karoseri: string;
  kapasitas: string;
  lokasi_penempatan: string;
  lokasi_fisik: string;
  status_distribusi: string;
  posisi_bpkb: string;
  pic_nama: string;
  pic_jabatan: string;
  status_operasional: OperationalStatus;
  status_kunci_cadangan?: SpareKeyStatus;
  lokasi_stnk?: StnkLocation;
  km_terakhir?: number;
  no_bpkb?: string;
}

export interface ParsedVehicleImportResult {
  rows: ParsedVehicleImportRow[];
  skippedRows: { rowNumber: number; reason: string }[];
  detectedColumns: string[];
  sourceFormat: 'CSV' | 'TSV' | 'XLSX' | 'JSON' | 'PASTE';
}

function cleanCell(v: unknown): string {
  return String(v ?? '')
    .replace(/[<>]/g, '')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const VALID_OP_STATUSES: OperationalStatus[] = [
  'Aktif',
  'Standby Pool',
  'Bengkel',
  'Bermasalah',
  'Cadangan',
  'Nonaktif',
];

const VALID_KEY_STATUSES: SpareKeyStatus[] = [
  'Tersedia',
  'Tidak tersedia',
  'Dalam proses pengadaan',
  'Hilang',
  'Belum diperiksa',
];

const VALID_STNK_LOCS: StnkLocation[] = ['Kantor', 'Manajemen', 'SPPI', 'Dibawa Unit', 'Tidak Diketahui'];

function detectDelimiter(text: string): ',' | ';' | '\t' {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  if (tabCount >= semiCount && tabCount >= commaCount && tabCount > 0) return '\t';
  if (semiCount > commaCount && semiCount > 0) return ';';
  return ',';
}

export function parseDelimitedText(text: string, forcedDelimiter?: ',' | ';' | '\t'): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const delimiter = forcedDelimiter || detectDelimiter(cleaned);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function pickField(record: Record<string, string>, aliases: string[]): string {
  for (const alias of aliases) {
    const val = record[alias];
    if (val !== undefined && val !== '') return val;
  }
  return '';
}

function inferJenisKendaraan(kategori: string, tipeBodi: string, merk: string, explicitJenis: string): string {
  if (explicitJenis) return explicitJenis;
  const kat = kategori.toUpperCase();
  const bodi = tipeBodi.toLowerCase();
  const m = merk.toLowerCase();
  if (kat === 'R2' || bodi.includes('motor') || m.includes('mio') || m.includes('vario') || m.includes('beat')) {
    return 'Motor SPPI';
  }
  if (bodi.includes('pickup box')) return 'Mobil Box Dapur';
  if (bodi.includes('box') || bodi.includes('delivery van')) return 'Mobil Box Dapur';
  if (bodi.includes('pickup') || bodi.includes('pick up')) return 'Pick Up';
  return 'Mobil Operasional';
}

function inferOperationalStatus(lokasi: string, karoseri: string, explicitStatus: string): OperationalStatus {
  const matched = VALID_OP_STATUSES.find((s) => s.toLowerCase() === explicitStatus.toLowerCase());
  if (matched) return matched;
  const loc = lokasi.toLowerCase();
  const kar = karoseri.toLowerCase();
  if (loc.includes('cadangan')) return 'Cadangan';
  if (loc.includes('pool') || loc.includes('proses karoseri') || kar.includes('(proses)')) return 'Standby Pool';
  if (loc.includes('bengkel')) return 'Bengkel';
  return 'Aktif';
}

function inferDistributionStatus(lokasi: string, karoseri: string, explicitDist: string): string {
  if (explicitDist) return explicitDist;
  const loc = lokasi.toLowerCase();
  const kar = karoseri.toLowerCase();
  if (loc.includes('proses karoseri') || kar.includes('(proses)')) return 'Standby Pool / Proses Karoseri';
  if (loc.includes('pool')) return 'Standby Pool / Belum Terkirim';
  if (loc.includes('cadangan')) return 'Standby Pool / Cadangan';
  if (!loc) return 'Standby Pool / Belum Terkirim';
  return 'Terkirim / Aktif di Dapur';
}

function mapObjectRecordToImportRow(
  rawObj: Record<string, string>,
  rowNumber: number
): { row?: ParsedVehicleImportRow; skipReason?: string } {
  const nopol = cleanCell(
    pickField(rawObj, ['nopol_aktif', 'nomor_polisi', 'nopol', 'plat_nomor', 'no_polisi', 'plat'])
  ).toUpperCase();
  const rawMerk = cleanCell(
    pickField(rawObj, ['jenis_merk_kendaraan', 'merk_tipe', 'merk_kendaraan', 'merk', 'kendaraan', 'unit'])
  );

  if (!nopol && !rawMerk) {
    return { skipReason: 'Baris kosong (tidak memiliki Nomor Polisi maupun Merk Kendaraan)' };
  }
  if (!nopol) {
    return { skipReason: `Nomor polisi kosong pada baris ${rowNumber}` };
  }

  const idUnit = cleanCell(pickField(rawObj, ['id_unit', 'vehicle_id', 'kode_aset', 'id']));
  const nopolLama = cleanCell(pickField(rawObj, ['nopol_lama', 'nomor_polisi_lama'])).toUpperCase();
  const kategori = cleanCell(pickField(rawObj, ['kategori', 'kat', 'jenis_roda']));
  const tipeBodi = cleanCell(pickField(rawObj, ['tipe_bodi', 'bodi', 'body', 'tipe']));
  const warna = cleanCell(pickField(rawObj, ['warna', 'color']));
  const explicitJenis = cleanCell(pickField(rawObj, ['jenis_kendaraan', 'kategori_unit']));
  const tahunRaw = Number(cleanCell(pickField(rawObj, ['tahun', 'tahun_pembuatan', 'thn'])));
  const tahun = Number.isFinite(tahunRaw) && tahunRaw >= 1980 && tahunRaw <= 2035 ? tahunRaw : 2024;
  const noRangka = cleanCell(pickField(rawObj, ['no_rangka', 'nomor_rangka', 'vin']));
  const noMesin = cleanCell(pickField(rawObj, ['no_mesin', 'nomor_mesin']));
  const namaPt = cleanCell(pickField(rawObj, ['pemilik_pt', 'nama_pt', 'pemilik', 'pt', 'entitas']));
  const picNama = cleanCell(pickField(rawObj, ['pemegang_asset', 'pic_nama', 'pic', 'pemegang_aset', 'driver']));
  const noBpkb = cleanCell(pickField(rawObj, ['no_bpkb', 'nomor_bpkb']));
  const rawPosisiBpkb = cleanCell(pickField(rawObj, ['posisi_bpkb', 'bpkb_posisi']));
  const posisiBpkb =
    rawPosisiBpkb || (picNama.toLowerCase() === 'leasing' || noBpkb.toLowerCase() === 'leasing' ? 'Leasing' : 'Kantor');
  const lokasi = cleanCell(
    pickField(rawObj, [
      'lokasi_dapur_terkini',
      'lokasi_penempatan',
      'lokasi_dapur',
      'dapur',
      'lokasi',
      'penempatan',
      'cabang',
    ])
  );
  const karoseri = cleanCell(
    pickField(rawObj, ['karoseri_ket', 'vendor_karoseri', 'karoseri', 'keterangan', 'ket'])
  );
  const explicitStatusOp = cleanCell(pickField(rawObj, ['status_operasional', 'status_unit', 'status']));
  const explicitDist = cleanCell(pickField(rawObj, ['status_distribusi']));
  const explicitKapasitas = cleanCell(pickField(rawObj, ['kapasitas']));
  const explicitKeyStatus = cleanCell(pickField(rawObj, ['status_kunci_cadangan', 'kunci_cadangan']));
  const explicitStnkLoc = cleanCell(pickField(rawObj, ['lokasi_stnk', 'stnk']));
  const explicitKm = Number(cleanCell(pickField(rawObj, ['km_terakhir', 'km', 'odometer'])).replace(/[^\d]/g, ''));

  let merkTipe = rawMerk || 'Unit Operasional';
  if (tipeBodi && !merkTipe.toLowerCase().includes(tipeBodi.toLowerCase())) {
    merkTipe = `${merkTipe} ${tipeBodi}`;
  }
  if (warna && !merkTipe.toLowerCase().includes(warna.toLowerCase())) {
    merkTipe = `${merkTipe} (${warna})`;
  }

  const kapasitasParts = [kategori, tipeBodi, warna].filter(Boolean);
  const kapasitas = explicitKapasitas || kapasitasParts.join(' · ');

  const safeId = idUnit ? idUnit.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) : '';
  const picJabatan = picNama.toLowerCase().includes('sppi')
    ? 'Petugas SPPI'
    : picNama.toLowerCase() === 'leasing'
    ? 'Unit Leasing'
    : picNama
    ? 'Pemegang Asset'
    : '-';

  const matchedKeyStatus = VALID_KEY_STATUSES.find(
    (s) => s.toLowerCase() === explicitKeyStatus.toLowerCase()
  );
  const matchedStnkLoc = VALID_STNK_LOCS.find(
    (s) => s.toLowerCase() === explicitStnkLoc.toLowerCase()
  );

  return {
    row: {
      rowNumber,
      vehicle_id: safeId,
      kode_aset: safeId,
      nomor_polisi: nopol,
      nopol_lama: nopolLama,
      nama_pt: namaPt || (picNama.toLowerCase().includes('sppi') ? 'Operasional SPPI' : 'PT. Gresik Industri Investama'),
      no_rangka: noRangka,
      no_mesin: noMesin,
      merk_tipe: merkTipe.slice(0, 160),
      jenis_kendaraan: inferJenisKendaraan(kategori, tipeBodi, merkTipe, explicitJenis),
      tahun_pembuatan: tahun,
      vendor_karoseri: karoseri || '-',
      kapasitas: kapasitas.slice(0, 80),
      lokasi_penempatan: lokasi || 'Sunbiz Porong',
      lokasi_fisik: lokasi || 'Sunbiz Porong',
      status_distribusi: inferDistributionStatus(lokasi, karoseri, explicitDist),
      posisi_bpkb: posisiBpkb,
      pic_nama: picNama || '-',
      pic_jabatan: picJabatan,
      status_operasional: inferOperationalStatus(lokasi, karoseri, explicitStatusOp),
      ...(matchedKeyStatus ? { status_kunci_cadangan: matchedKeyStatus } : {}),
      ...(matchedStnkLoc ? { lokasi_stnk: matchedStnkLoc } : {}),
      ...(Number.isFinite(explicitKm) && explicitKm > 0 ? { km_terakhir: explicitKm } : {}),
      ...(noBpkb ? { no_bpkb: noBpkb } : {}),
    },
  };
}

function parseRowsMatrix(
  matrix: string[][],
  sourceFormat: ParsedVehicleImportResult['sourceFormat']
): ParsedVehicleImportResult {
  if (matrix.length < 2) {
    return { rows: [], skippedRows: [], detectedColumns: matrix[0] || [], sourceFormat };
  }

  const headerRowIndex = matrix.findIndex((r) =>
    r.some((cell) => {
      const n = normalizeHeader(cell);
      return n.includes('nopol') || n.includes('nomor_polisi') || n.includes('id_unit') || n.includes('vehicle_id');
    })
  );
  const hdrIdx = headerRowIndex >= 0 ? headerRowIndex : 0;
  const rawHeaders = matrix[hdrIdx].map((h) => cleanCell(h));
  const normHeaders = rawHeaders.map((h) => normalizeHeader(h));

  const rows: ParsedVehicleImportRow[] = [];
  const skippedRows: { rowNumber: number; reason: string }[] = [];

  for (let r = hdrIdx + 1; r < matrix.length; r++) {
    const cells = matrix[r];
    if (!cells || cells.every((c) => !cleanCell(c))) continue;
    const obj: Record<string, string> = {};
    normHeaders.forEach((h, idx) => {
      if (h) obj[h] = cleanCell(cells[idx]);
    });
    const mapped = mapObjectRecordToImportRow(obj, r + 1);
    if (mapped.row) {
      rows.push(mapped.row);
    } else if (mapped.skipReason) {
      skippedRows.push({ rowNumber: r + 1, reason: mapped.skipReason });
    }
  }

  return {
    rows,
    skippedRows,
    detectedColumns: rawHeaders.filter(Boolean),
    sourceFormat,
  };
}

export async function parseVehicleImportFile(file: File): Promise<ParsedVehicleImportResult> {
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.xlsx')) {
    const sheets = await readXlsxFile(file);
    const chosenSheet =
      sheets.find((s) => /master|kendaraan|armada|ga/i.test(s.sheet)) ||
      sheets.find((s) => s.data.length > 1) ||
      sheets[0];

    if (!chosenSheet) {
      throw new Error('File Excel tidak memiliki lembar kerja (sheet) yang dapat dibaca.');
    }

    const matrix = chosenSheet.data.map((row) => row.map((cell) => cleanCell(cell)));
    return parseRowsMatrix(matrix, 'XLSX');
  }

  const text = await file.text();

  if (lowerName.endsWith('.json') || text.trim().startsWith('[') || text.trim().startsWith('{')) {
    const parsed = JSON.parse(text);
    const arr: any[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.vehicles)
      ? parsed.vehicles
      : [];
    if (arr.length === 0) {
      throw new Error('File JSON tidak berisi array data kendaraan.');
    }
    const rows: ParsedVehicleImportRow[] = [];
    const skippedRows: { rowNumber: number; reason: string }[] = [];
    const colSet = new Set<string>();
    arr.forEach((item, idx) => {
      const normalizedObj: Record<string, string> = {};
      if (item && typeof item === 'object') {
        for (const [k, v] of Object.entries(item)) {
          colSet.add(k);
          normalizedObj[normalizeHeader(k)] = cleanCell(v);
        }
      }
      const mapped = mapObjectRecordToImportRow(normalizedObj, idx + 1);
      if (mapped.row) rows.push(mapped.row);
      else if (mapped.skipReason) skippedRows.push({ rowNumber: idx + 1, reason: mapped.skipReason });
    });
    return {
      rows,
      skippedRows,
      detectedColumns: Array.from(colSet),
      sourceFormat: 'JSON',
    };
  }

  const delimiter = lowerName.endsWith('.tsv') ? '\t' : undefined;
  const matrix = parseDelimitedText(text, delimiter);
  return parseRowsMatrix(matrix, lowerName.endsWith('.tsv') ? 'TSV' : 'CSV');
}

export function parseVehicleImportPastedText(text: string): ParsedVehicleImportResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { rows: [], skippedRows: [], detectedColumns: [], sourceFormat: 'PASTE' };
  }
  const matrix = parseDelimitedText(trimmed);
  return parseRowsMatrix(matrix, 'PASTE');
}

export function buildVehicleCsvTemplate(): string {
  const headers = [
    'ID Unit',
    'Nopol Aktif',
    'Nopol Lama',
    'Kategori',
    'Jenis / Merk Kendaraan',
    'Tipe Bodi',
    'Tahun',
    'Warna',
    'No. Rangka',
    'No. Mesin',
    'Pemilik / PT',
    'Pemegang Asset',
    'No. BPKB',
    'Posisi BPKB',
    'Lokasi / Dapur Terkini',
    'Karoseri / Ket.',
  ];
  const sample = [
    'GA-056',
    'W 8999 QE',
    '',
    'R4',
    'Suzuki New Carry',
    'Pickup',
    '2026',
    'Putih',
    'MHYHDC61TTJ279999',
    'K15BT1759999',
    'PT. Gresik Industri Investama',
    'Leasing',
    'Leasing',
    'Leasing',
    'Dapur Sepande',
    'Karoseri P. Ulum (Selesai)',
  ];
  return `${headers.join(',')}\r\n${sample.join(',')}\r\n`;
}

export function toVehicleMasterSeed(row: ParsedVehicleImportRow): VehicleMaster {
  return {
    vehicle_id: row.vehicle_id || `VH-2026-${String(row.rowNumber).padStart(4, '0')}`,
    kode_aset: row.kode_aset || row.vehicle_id || `AST-GA-${String(row.rowNumber).padStart(3, '0')}`,
    nomor_polisi: row.nomor_polisi,
    nopol_lama: row.nopol_lama,
    nama_pt: row.nama_pt,
    no_rangka: row.no_rangka,
    no_mesin: row.no_mesin,
    merk_tipe: row.merk_tipe,
    jenis_kendaraan: row.jenis_kendaraan,
    tahun_pembuatan: row.tahun_pembuatan,
    vendor_karoseri: row.vendor_karoseri,
    kapasitas: row.kapasitas,
    lokasi_penempatan: row.lokasi_penempatan,
    lokasi_fisik: row.lokasi_fisik,
    status_distribusi: row.status_distribusi,
    posisi_bpkb: row.posisi_bpkb,
    pic_nama: row.pic_nama,
    pic_jabatan: row.pic_jabatan,
    status_operasional: row.status_operasional,
    status_kunci_cadangan: row.status_kunci_cadangan || 'Belum diperiksa',
    lokasi_stnk: row.lokasi_stnk || 'Tidak Diketahui',
    km_terakhir: row.km_terakhir ?? 0,
    tgl_periksa_terakhir: '',
    is_archived: false,
    updated_at: '2026-12-09T02:00:00Z',
  };
}
