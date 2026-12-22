import type {
  ActualInspection,
  AuditLogRecord,
  DocumentArchiveRecord,
  GeneralCaseDiscussion,
  GeneralCaseRecord,
  KeyHistoryLog,
  KmLog,
  LegalityRecord,
  OperationalStatus,
  ReferenceItem,
  ReplacementLoanRecord,
  ServiceDetailItem,
  ServiceRecord,
  SystemConfigItem,
  UserRoleRecord,
  VehicleCaseRecord,
  VehicleMaster,
  VehicleTaxRecord,
} from '../types/fleet.ts';

export interface PortalDatabaseState {
  vehicles: VehicleMaster[];
  inspections: ActualInspection[];
  keyHistory: KeyHistoryLog[];
  kmLogs: KmLog[];
  legalities: LegalityRecord[];
  taxes: VehicleTaxRecord[];
  services: ServiceRecord[];
  serviceDetails: ServiceDetailItem[];
  cases: VehicleCaseRecord[];
  loans: ReplacementLoanRecord[];
  documents: DocumentArchiveRecord[];
  auditLogs: AuditLogRecord[];
  users: UserRoleRecord[];
  references: ReferenceItem[];
  configs: SystemConfigItem[];
  hrCases: GeneralCaseRecord[];
  hrCaseDiscussions: GeneralCaseDiscussion[];
}

export const OFFICIAL_PLACEMENT_LOCATIONS = [
  'Sunbiz Porong',
  'Sunbiz',
  'Ops Staff / Sunbiz',
  'Kantor Porong / Candi 2',
  'Kantor Porong (Ops Material)',
  'Kantor Porong (Cadangan)',
  'Dapur Candi 1',
  'Dapur Candi 2',
  'Dapur C3',
  'Dapur Sepande',
  'Dapur Kolursari 1',
  'Dapur Sukorejo',
  'Dapur Pekarungan',
  'Dapur Randusari',
  'Dapur Kejayan',
  'Dapur Gempeng',
  'Dapur Panggung Rejo',
  'Dapur Kelopo 10',
  'Dapur Plumbungan',
  'Dapur Bekasi',
  'Dapur Margorejo',
  'Dapur Kupang',
  'Dapur Tambakrejo / Kaliurang',
  'Dapur Tambakrejo / Sukorejo',
  'Bangil',
  'Pool / Karoseri',
  'Pool / Proses Karoseri',
  'SPPG Pekarungan',
  'SPPG Sepande',
  'SPPG Candi 1',
  'SPPG Candi 2',
  'SPPG Wunut',
  'SPPG Gempeng',
  'SPPG Kolursari 1',
  'SPPG Kolursari 2',
  'SPPG Kejayan',
  'SPPG Beji, Pagak',
  'SPPG Gununggangsir',
  'SPPG Sukorejo',
  'SPPG Randusari',
] as const;

type GaSeedTuple = [
  idUnit: string,
  nopolAktif: string,
  nopolLama: string,
  kategori: 'R4' | 'R2',
  merk: string,
  tipeBodi: string,
  tahun: number,
  warna: string,
  noRangka: string,
  noMesin: string,
  pemilikPt: string,
  pemegangAsset: string,
  noBpkb: string,
  posisiBpkb: string,
  lokasi: string,
  karoseriKet: string,
];

const GA_MASTER_2026_ROWS: GaSeedTuple[] = [
  ['GA-001', 'W 8044 QJ', 'N 9511 CL', 'R4', 'Daihatsu Gran Max', 'Box', 2021, 'Putih Silver', '', '', 'PT. Indo Purnama Investama / GII', 'Bpk. Deddy', 'W-07044347', 'Leasing', 'Dapur Candi 1', 'Bp. Ulum'],
  ['GA-002', 'W 8047 QJ', 'L 9879 CH', 'R4', 'Suzuki Carry (AEV415P)', 'Box', 2021, 'Putih', '', '', 'PT. Indo Purnama Investama / GII', 'Bpk. Deddy', 'W-07044350', 'Leasing', 'Dapur Bekasi', 'Bp. Ulum'],
  ['GA-003', 'W 8037 QJ', 'B 9139 JCB', 'R4', 'Suzuki Carry (AEV415P)', 'Box', 2022, 'Silky Silver / Abu-abu', '', '', 'PT. Indo Purnama Investama / GII', 'Bpk. Deddy', 'W-07044334', 'Leasing', 'Dapur Bekasi', 'Bp. Imron'],
  ['GA-004', 'W 8411 QJ', 'BK 8331 EL', 'R4', 'Daihatsu Gran Max', 'Box', 2018, 'Putih Silver', '', '', 'PT. Indo Purnama Investama', 'Bpk. Deddy', 'W-07370089', 'Graha', 'Kantor Porong / Candi 2', 'Bp. Imron'],
  ['GA-005', 'W 8114 QJ', '', 'R4', 'Daihatsu Gran Max', 'Box', 2018, 'Putih', '', '', 'PT. Gresik Industri Investama', '', '', '', 'Sunbiz', ''],
  ['GA-006', 'W 8040 QJ', 'B 9511 FAZ', 'R4', 'Suzuki Carry', 'Pickup', 2022, 'Abu-abu Metalik', '', '', 'PT. Gresik Industri Investama', '', 'W-07044342', 'Leasing', 'Kantor Porong (Ops Material)', 'Asuransi Ada'],
  ['GA-007', 'W 8045 QJ', 'B 9867 KAT', 'R4', 'Suzuki Carry', 'Pickup', 2020, 'Hitam', '', '', 'PT. Gresik Industri Investama', '', 'W-07044348', 'Leasing', 'Dapur Candi 2', 'Bp. Ulum'],
  ['GA-008', 'W 8060 QJ', 'B 9342 TCO', 'R4', 'Suzuki Carry', 'Box', 2020, 'Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07044460', 'Leasing', 'Dapur Bekasi', 'Jaya Mahe'],
  ['GA-009', 'W 8059 QJ', 'B 9967 KAU', 'R4', 'Suzuki Carry', 'Pickup', 2021, 'Abu-abu', '', '', 'PT. Gresik Industri Investama', '', 'W-07044459', 'Leasing', 'Kantor Porong (Cadangan)', 'Jaya Mahe'],
  ['GA-010', 'W 8046 QJ', 'B 9359 TCO', 'R4', 'Suzuki Carry (AEV415P)', 'Box', 2020, 'Hitam Silver / Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07044349', 'Leasing', 'Dapur Bekasi', 'Jaya Abadi'],
  ['GA-011', 'W 8062 QJ', 'B 9503 TAY', 'R4', 'Suzuki Carry', 'Pickup', 2021, 'Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07044462', 'Leasing', 'Dapur Candi 2', 'Bp. Ulum'],
  ['GA-012', 'W 8042 QJ', 'B 9434 BCX', 'R4', 'Daihatsu Gran Max / Suzuki', 'Delivery Van / Box', 2019, 'Putih / Hitam Silver', '', '', 'PT. Gresik Industri Investama', '', 'W-07044345', 'Leasing', 'Dapur Sepande', 'Jaya Abadi'],
  ['GA-013', 'W 8038 QJ', 'B 9739 PAK', 'R4', 'Suzuki Carry', 'Pickup', 2020, 'Abu-abu', '', '', 'PT. Gresik Industri Investama', '', 'W-07044335', 'Leasing', 'Dapur Kolursari 1', 'Bp. Ulum'],
  ['GA-014', 'W 8039 QJ', 'B 9996 WAI', 'R4', 'Suzuki Carry', 'Pickup', 2022, 'Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07044337', 'Leasing', 'Dapur C3', 'Bp. Ulum'],
  ['GA-015', 'W 8061 QJ', 'B 9367 BAW', 'R4', 'Suzuki Carry', 'Pickup', 2021, 'Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07044461', 'Leasing', 'Dapur Candi 1', 'Bp. Ulum'],
  ['GA-016', 'W 8041 QJ', 'B 9108 PCR', 'R4', 'Daihatsu Gran Max', 'Box', 2021, 'Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07044344', 'Leasing', 'Kantor Porong (Cadangan)', 'Jaya Abadi'],
  ['GA-017', 'W 8043 QJ', 'N 8052 CL', 'R4', 'Daihatsu Gran Max / Carry', 'Pickup', 2021, 'Hitam', '', '', 'PT. Gresik Industri Investama', '', 'W-07044346', 'Leasing', 'Dapur C3', 'Jaya Mahe'],
  ['GA-018', 'W 8048 QJ', 'B 9239 PCQ', 'R4', 'Daihatsu Gran Max', 'Box', 2020, 'Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07044351', 'Leasing', 'Dapur Kolursari 1', 'Jaya Abadi'],
  ['GA-019', 'W 1194 OG', 'L 1579 ABM', 'R4', 'Daihatsu Gran Max', 'Minibus', 2022, 'Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07241437', 'Leasing', 'Ops Staff / Sunbiz', 'Asuransi Ada'],
  ['GA-020', 'W 1195 OG', 'L 1208 ABJ', 'R4', 'Daihatsu Gran Max', 'Minibus', 2022, 'Putih', '', '', 'PT. Gresik Industri Investama', '', 'W-07241438', 'Leasing', 'Sunbiz', 'Asuransi Ada'],
  ['GA-021', 'N 8707 WY', 'B 9403 TCO', 'R4', 'Suzuki Carry (AEV415C)', 'Box', 2020, 'Putih', '', '', 'CV. Difah Anugrah Abadi', 'Bu Diah', 'W-07110997', 'Leasing', 'Dapur Tambakrejo / Kaliurang', 'Jaya Abadi'],
  ['GA-022', 'N 8713 WY', 'B 9363 TCO', 'R4', 'Suzuki Carry', 'Box', 2020, 'Putih', '', '', 'CV. Difah Anugrah Abadi', 'Bu Diah', 'W-07167490', 'Leasing', 'Dapur Tambakrejo / Sukorejo', 'Jaya Abadi'],
  ['GA-023', 'N 8706 WY', 'B 9370 TCO', 'R4', 'Suzuki Carry', 'Box', 2020, 'Putih', '', '', 'CV. Difah Anugrah Abadi', 'Bu Diah', 'W-07110998', 'Leasing', 'Dapur Tambakrejo / Kaliurang', 'Jaya Abadi'],
  ['GA-024', 'L 8206 VO', 'B 9044 SCI', 'R4', 'Daihatsu Gran Max', 'Box', 2020, 'Hitam', '', '', 'CV. Kartika Dwi Anugrah Abadi', 'P. Nanang', 'W-07200997', 'Leasing', 'Dapur Margorejo', 'Jaya Abadi'],
  ['GA-025', 'L 8207 VO', 'B 9344 TCO', 'R4', 'Suzuki Carry (AEV415C)', 'Box', 2020, 'Putih', '', '', 'CV. Kartika Dwi Anugrah Abadi', 'P. Nanang', 'W-07200998', 'Leasing', 'Dapur Kupang', 'Jaya Mahe'],
  ['GA-026', 'L 8208 VO', 'F 8551 HK', 'R4', 'Suzuki Carry', 'Pickup Box', 2020, 'Putih Silver', '', '', 'CV. Kartika Dwi Anugrah Abadi', 'P. Nanang', 'W-07200999', 'Leasing', 'Dapur Margorejo', 'Jaya Mahe'],
  ['GA-027', 'L 8205 VO', 'N 9704 WC', 'R4', 'Daihatsu Gran Max', 'Box', 2021, 'Hitam', '', '', 'CV. Kartika Dwi Anugrah Abadi', 'P. Nanang', 'W-07200996', 'Leasing', 'Dapur Kupang', 'Jaya Mahe'],
  ['GA-028', 'N 1228 TK', '', 'R4', 'Toyota Rush', 'SUV / Minibus', 2022, 'Putih', '', '', 'Shanty Lila', '', '', '', 'Bangil', ''],
  ['GA-029', 'W 8189 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276457', 'K15BT1748071', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Sepande', 'Karoseri P. Ulum (Selesai)'],
  ['GA-030', 'W 8191 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ277084', 'K15BT1748698', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Sukorejo', 'Karoseri P. Ulum (Selesai)'],
  ['GA-031', 'W 8192 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276356', 'K15BT1748063', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Pekarungan', 'Karoseri P. Ulum (Selesai)'],
  ['GA-032', 'W 8196 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276482', 'K15BT1748004', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Proses Karoseri', 'Karoseri P. Ulum (Proses)'],
  ['GA-033', 'W 8197 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276656', 'K15BT1748068', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Sukorejo', 'Karoseri P. Ulum (Selesai)'],
  ['GA-034', 'W 8198 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ277144', 'K15BT1748891', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Randusari', 'Karoseri P. Ulum (Selesai)'],
  ['GA-035', 'W 8199 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ277116', 'K15BT1748808', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Kejayan', 'Karoseri P. Ulum (Selesai)'],
  ['GA-036', 'W 8201 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276352', 'K15BT1747964', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Randusari', 'Karoseri P. Ulum (Selesai)'],
  ['GA-037', 'W 8202 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276504', 'K15BT1748052', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Pekarungan', 'Karoseri P. Ulum (Selesai)'],
  ['GA-038', 'W 8203 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276508', 'K15BT1748055', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Karoseri', 'Karoseri P. Ulum'],
  ['GA-039', 'W 8204 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276514', 'K15BT1747824', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Kejayan', 'Karoseri P. Ulum (Selesai)'],
  ['GA-040', 'W 8205 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276738', 'K15BT1748119', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Gempeng', 'Karoseri Jaya Mahe'],
  ['GA-041', 'W 8206 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276519', 'K15BT1748105', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Gempeng', 'Karoseri P. Ulum (Selesai)'],
  ['GA-042', 'W 8233 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276713', 'K15BT1748235', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Karoseri', 'Karoseri Jaya Mahe'],
  ['GA-043', 'W 8234 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ276342', 'K15BT1747764', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Panggung Rejo', 'Karoseri P. Ulum (Proses)'],
  ['GA-044', 'W 8235 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ277138', 'K15BT1748922', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Panggung Rejo', 'Karoseri P. Ulum (Proses)'],
  ['GA-045', 'W 8237 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ279042', 'K15BT1752446', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Karoseri', 'Karoseri P. Ulum'],
  ['GA-046', 'W 8238 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ279037', 'K15BT1752368', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Karoseri', 'Karoseri P. Ulum'],
  ['GA-047', 'W 8239 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Hitam', 'MHYHDC61TTJ276856', 'K15BT1748464', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Kelopo 10', 'Karoseri Jaya Mahe'],
  ['GA-048', 'W 8240 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Hitam', 'MHYHDC61TTJ276893', 'K15BT1748604', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Kelopo 10', 'Karoseri Jaya Mahe'],
  ['GA-049', 'W 8241 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ277108', 'K15BT1748834', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Proses Karoseri', 'Karoseri P. Ulum (Proses)'],
  ['GA-050', 'W 8242 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ277922', 'K15BT1750311', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Karoseri', 'Karoseri P. Ulum'],
  ['GA-051', 'W 8243 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Putih', 'MHYHDC61TTJ277637', 'K15BT1749752', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Karoseri', 'Karoseri P. Ulum'],
  ['GA-052', 'W 8276 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Hitam', 'MHYHDC61TTJ276828', 'K15BT1748594', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Dapur Plumbungan', 'Karoseri Jaya Mahe'],
  ['GA-053', 'W 8277 QE', '', 'R4', 'Suzuki New Carry', 'Pickup', 2026, 'Hitam', 'MHYHDC61TTJ276710', 'K15BT1748439', 'PT. Gresik Industri Investama', 'Leasing', 'Leasing', 'Leasing', 'Pool / Karoseri', 'Karoseri Jaya Mahe'],
  ['GA-054', 'N 5614 TCD', '', 'R2', 'Yamaha Mio', 'Motor', 2022, '', '', '', 'Operasional SPPI', 'Rosmiati (SPPI)', '', '', 'Dapur Sepande', ''],
  ['GA-055', 'N 5220 XN', '', 'R2', 'Yamaha Mio', 'Motor', 2022, '', '', '', 'Operasional SPPI', 'Fadil (SPPI)', '', '', 'Sunbiz Porong', ''],
];

function buildInitialVehicles(): VehicleMaster[] {
  return GA_MASTER_2026_ROWS.map((row) => {
    const [
      idUnit,
      nopolAktif,
      nopolLama,
      kategori,
      merk,
      tipeBodi,
      tahun,
      warna,
      noRangka,
      noMesin,
      pemilikPt,
      pemegangAsset,
      noBpkb,
      posisiBpkb,
      lokasi,
      karoseriKet,
    ] = row;

    const merkParts = [merk];
    if (tipeBodi && !merk.toLowerCase().includes(tipeBodi.toLowerCase())) {
      merkParts.push(tipeBodi);
    }
    const merkLabel = warna ? `${merkParts.join(' ')} (${warna})` : merkParts.join(' ');

    const jenisKendaraan =
      kategori === 'R2'
        ? 'Motor SPPI'
        : tipeBodi.toLowerCase().includes('box')
        ? 'Mobil Box Dapur'
        : tipeBodi.toLowerCase().includes('pickup')
        ? 'Pick Up'
        : 'Mobil Operasional';

    const locLower = lokasi.toLowerCase();
    const ketLower = karoseriKet.toLowerCase();
    const statusOperasional: OperationalStatus = locLower.includes('cadangan')
      ? 'Cadangan'
      : locLower.includes('pool') || locLower.includes('proses karoseri') || ketLower.includes('(proses)')
      ? 'Standby Pool'
      : 'Aktif';

    const statusDistribusi = locLower.includes('proses karoseri') || ketLower.includes('(proses)')
      ? 'Standby Pool / Proses Karoseri'
      : locLower.includes('pool')
      ? 'Standby Pool / Belum Terkirim'
      : locLower.includes('cadangan')
      ? 'Standby Pool / Cadangan'
      : 'Terkirim / Aktif di Dapur';

    const resolvedBpkbLoc =
      posisiBpkb || (pemegangAsset === 'Leasing' || noBpkb === 'Leasing' ? 'Leasing' : 'Kantor');
    const kapasitas = [kategori, tipeBodi, warna].filter(Boolean).join(' · ');
    const picJabatan = pemegangAsset.includes('SPPI')
      ? 'Petugas SPPI'
      : pemegangAsset === 'Leasing'
      ? 'Unit Leasing'
      : pemegangAsset
      ? 'Pemegang Asset'
      : '-';

    return {
      vehicle_id: idUnit,
      kode_aset: idUnit,
      nomor_polisi: nopolAktif,
      nopol_lama: nopolLama,
      nama_pt: pemilikPt,
      no_rangka: noRangka,
      no_mesin: noMesin,
      merk_tipe: merkLabel,
      jenis_kendaraan: jenisKendaraan,
      tahun_pembuatan: tahun,
      vendor_karoseri: karoseriKet || '-',
      kapasitas,
      lokasi_penempatan: lokasi || 'Sunbiz Porong',
      lokasi_fisik: lokasi || 'Sunbiz Porong',
      status_distribusi: statusDistribusi,
      posisi_bpkb: resolvedBpkbLoc,
      pic_nama: pemegangAsset || '-',
      pic_jabatan: picJabatan,
      status_operasional: statusOperasional,
      status_kunci_cadangan: 'Belum diperiksa',
      lokasi_stnk: 'Tidak Diketahui',
      km_terakhir: 0,
      tgl_periksa_terakhir: '',
      is_archived: false,
      updated_at: '2026-12-09T02:00:00Z',
    };
  });
}

function buildInitialLegalities(): LegalityRecord[] {
  const items: LegalityRecord[] = [];
  for (const row of GA_MASTER_2026_ROWS) {
    const [idUnit, nopolAktif, , , , , tahun, , , , pemilikPt, , noBpkb, posisiBpkb, , karoseriKet] = row;
    if (noBpkb && noBpkb.toLowerCase() !== 'leasing') {
      items.push({
        legal_id: `LEG-BPKB-${idUnit}`,
        vehicle_id: idUnit,
        jenis_dokumen: 'BPKB',
        nomor_dokumen: noBpkb,
        vendor_penerbit: posisiBpkb || 'Leasing / Finance',
        tgl_terbit: `${tahun}-01-01`,
        tgl_jatuh_tempo: `${tahun + 5}-01-01`,
        lokasi_fisik: posisiBpkb || 'Leasing',
        status_dokumen: 'Aktif',
        drive_file_url: '',
        catatan: `${pemilikPt} · Nopol ${nopolAktif}`,
      });
    }
    if (karoseriKet.toLowerCase().includes('asuransi ada')) {
      items.push({
        legal_id: `LEG-ASR-${idUnit}`,
        vehicle_id: idUnit,
        jenis_dokumen: 'ASURANSI',
        nomor_dokumen: `POL-${idUnit}`,
        vendor_penerbit: 'Asuransi Rekanan',
        tgl_terbit: '2026-01-01',
        tgl_jatuh_tempo: '2027-01-01',
        lokasi_fisik: 'Kantor',
        status_dokumen: 'Aktif',
        drive_file_url: '',
        catatan: `Tercatat Asuransi Ada pada master GA (${nopolAktif})`,
      });
    }
  }
  return items;
}

export function createInitialSeedDatabase(): PortalDatabaseState {
  return {
    vehicles: buildInitialVehicles(),
    inspections: [],
    keyHistory: [],
    kmLogs: [],
    legalities: buildInitialLegalities(),
    taxes: [],
    services: [],
    serviceDetails: [],
    cases: [],
    loans: [],
    documents: [],
    auditLogs: [
      {
        audit_id: 'AUD-2026-INIT',
        timestamp: '2026-12-09T02:00:00Z',
        user_email: 'idris.admkantor@gmail.com',
        user_role: 'DEVELOPER',
        aksi: 'MIGRATE',
        modul: 'DB_Master_Kendaraan',
        target_id: 'GA-001..GA-055',
        ringkasan_perubahan: 'Inisialisasi 55 unit master armada real GA 2026 (GA-001 s/d GA-055) beserta referensi BPKB & Asuransi.',
      },
    ],
    users: [
      {
        user_id: 'USR-001',
        username: 'developer',
        email: 'idris.admkantor@gmail.com',
        nama_lengkap: 'Developer System Fleet',
        role: 'DEVELOPER',
        unit_kerja: 'IT & System Admin',
        is_active: true,
        updated_at: '2026-11-01T08:00:00Z',
      },
      {
        user_id: 'USR-002',
        username: 'hrga',
        email: 'hrga@perusahaan.co.id',
        nama_lengkap: 'Tim HRGA Operational',
        role: 'HRGA',
        unit_kerja: 'HR & General Affairs',
        is_active: true,
        updated_at: '2026-11-01T08:00:00Z',
      },
      {
        user_id: 'USR-003',
        username: 'manajemen',
        email: 'manajemen@perusahaan.co.id',
        nama_lengkap: 'Manajemen & Direksi',
        role: 'MANAJEMEN',
        unit_kerja: 'Direksi & Manajemen',
        is_active: true,
        updated_at: '2026-11-01T08:00:00Z',
      },
      {
        user_id: 'USR-004',
        username: 'driver',
        email: 'driver@perusahaan.co.id',
        nama_lengkap: 'Driver Operasional',
        role: 'DRIVER',
        unit_kerja: 'Operasional Lapangan',
        is_active: true,
        updated_at: '2026-11-01T08:00:00Z',
      },
    ],
    references: [
      ...OFFICIAL_PLACEMENT_LOCATIONS.map((nilai, idx) => ({
        ref_id: `REF-${String(idx + 1).padStart(2, '0')}`,
        kategori: 'LOKASI_PENEMPATAN' as const,
        nilai,
        urutan: idx + 1,
        is_active: true,
      })),
      { ref_id: 'REF-41', kategori: 'JENIS_KENDARAAN', nilai: 'Mobil Box Dapur', urutan: 1, is_active: true },
      { ref_id: 'REF-42', kategori: 'JENIS_KENDARAAN', nilai: 'Mobil Operasional', urutan: 2, is_active: true },
      { ref_id: 'REF-43', kategori: 'JENIS_KENDARAAN', nilai: 'Motor SPPI', urutan: 3, is_active: true },
      { ref_id: 'REF-44', kategori: 'JENIS_KENDARAAN', nilai: 'Pick Up', urutan: 4, is_active: true },
      { ref_id: 'REF-45', kategori: 'JENIS_KENDARAAN', nilai: 'Utility 4x4', urutan: 5, is_active: true },
      { ref_id: 'REF-46', kategori: 'LOKASI_STNK', nilai: 'Kantor', urutan: 1, is_active: true },
      { ref_id: 'REF-47', kategori: 'LOKASI_STNK', nilai: 'Manajemen', urutan: 2, is_active: true },
      { ref_id: 'REF-48', kategori: 'LOKASI_STNK', nilai: 'SPPI', urutan: 3, is_active: true },
      { ref_id: 'REF-49', kategori: 'LOKASI_STNK', nilai: 'Dibawa Unit', urutan: 4, is_active: true },
    ],
    configs: [
      { config_key: 'LEGALITY_ALERT_DAYS', config_value: '30', deskripsi: 'Ambang batas hari peringatan legalitas & pajak mendekati jatuh tempo', updated_by: 'developer', updated_at: '2026-11-01T08:00:00Z' },
      { config_key: 'SERVICE_INTERVAL_KM', config_value: '10000', deskripsi: 'Interval standar pengingat servis berkala dalam kilometer', updated_by: 'developer', updated_at: '2026-11-01T08:00:00Z' },
      { config_key: 'DRIVE_ROOT_FOLDER', config_value: 'FLEET_HRGA_2026_DOKUMEN', deskripsi: 'Nama folder utama arsip foto inspeksi & legalitas di Google Drive', updated_by: 'developer', updated_at: '2026-11-01T08:00:00Z' },
      { config_key: 'HRGA_WHATSAPP_NUMBER', config_value: '', deskripsi: 'Nomor WhatsApp resmi HRGA format internasional tanpa + (contoh: 6281234567890) untuk notifikasi laporan Case/Laka Driver', updated_by: 'developer', updated_at: '2026-11-01T08:00:00Z' },
      { config_key: 'APP_BRAND_NAME', config_value: 'Fleet & HRGA 2026', deskripsi: 'Nama perusahaan atau judul portal pada halaman login dan header aplikasi', updated_by: 'developer', updated_at: '2026-11-01T08:00:00Z' },
      { config_key: 'APP_LOGO_DATA_URL', config_value: '', deskripsi: 'Logo perusahaan (PNG/JPG/WebP/SVG) untuk halaman login dan sidebar aplikasi', updated_by: 'developer', updated_at: '2026-11-01T08:00:00Z' },
    ],
    hrCases: [],
    hrCaseDiscussions: [],
  };
}
