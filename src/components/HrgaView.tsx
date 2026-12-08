import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  MessageSquarePlus,
  Plus,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  GeneralCaseDiscussion,
  GeneralCaseDomain,
  GeneralCasePriority,
  GeneralCaseRecord,
  GeneralCaseStatus,
  UserRole,
} from '../types/fleet';

interface HrgaViewProps {
  cases: GeneralCaseRecord[];
  discussions: GeneralCaseDiscussion[];
  activeRole: UserRole;
  currentUserName: string;
  onCreateCase: (payload: {
    judul_case: string;
    bidang: GeneralCaseDomain;
    tgl_lapor: string;
    pic_pelapor: string;
    pihak_terkait: string;
    prioritas: GeneralCasePriority;
    status_case: GeneralCaseStatus;
    progres_terkini: string;
    target_selesai?: string;
    deskripsi: string;
  }) => Promise<GeneralCaseRecord | null>;
  onUpdateCase: (id: string, payload: Partial<GeneralCaseRecord>) => Promise<void>;
  onAddDiscussion: (
    caseId: string,
    payload: {
      tgl_diskusi: string;
      didiskusikan_dengan: string;
      hasil_diskusi: string;
      tindak_lanjut: string;
      status_case?: GeneralCaseStatus;
      progres_terkini?: string;
    }
  ) => Promise<boolean>;
}

const DOMAIN_OPTIONS: GeneralCaseDomain[] = [
  'HRD & Kepegawaian',
  'GA & Fasilitas',
  'Operasional & Dapur',
  'Armada & Distribusi',
  'Finance & Legal',
  'IT & Sistem',
  'Lainnya / Umum',
];

const PRIORITY_OPTIONS: GeneralCasePriority[] = ['Rendah', 'Sedang', 'Tinggi', 'Mendesak'];

const STATUS_OPTIONS: GeneralCaseStatus[] = [
  'Baru Dicatat',
  'Sedang Diproses',
  'Menunggu Arahan Atasan',
  'Tindak Lanjut',
  'Selesai',
  'Ditutup',
];

const SUGGESTED_LEADER_NAMES = [
  'Bu Shanty',
  'Direksi / Pimpinan',
  'Manajer Operasional',
  'HRD Pusat',
  'Finance / Legal',
];

function getStatusTextClass(status: GeneralCaseStatus): string {
  switch (status) {
    case 'Selesai':
    case 'Ditutup':
      return 'text-emerald-700';
    case 'Menunggu Arahan Atasan':
      return 'text-amber-700';
    case 'Tindak Lanjut':
    case 'Sedang Diproses':
      return 'text-blue-700';
    default:
      return 'text-slate-700';
  }
}

function getPriorityTextClass(priority: GeneralCasePriority): string {
  switch (priority) {
    case 'Mendesak':
      return 'text-red-700 font-semibold';
    case 'Tinggi':
      return 'text-amber-700 font-semibold';
    case 'Sedang':
      return 'text-slate-700 font-medium';
    default:
      return 'text-slate-500';
  }
}

export function HrgaView({
  cases,
  discussions,
  activeRole,
  currentUserName,
  onCreateCase,
  onUpdateCase,
  onAddDiscussion,
}: HrgaViewProps) {
  const canEdit = activeRole === 'DEVELOPER' || activeRole === 'HRGA';
  const todayStr = new Date().toISOString().slice(0, 10);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AKTIF' | 'ARAHAN' | 'SELESAI'>('ALL');
  const [domainFilter, setDomainFilter] = useState<GeneralCaseDomain | 'ALL'>('ALL');
  const [selectedCaseId, setSelectedCaseId] = useState<string>(() => cases[0]?.hr_case_id || '');
  const [showCreateForm, setShowCreateForm] = useState(false);

  // Create case form state
  const [newTitle, setNewTitle] = useState('');
  const [newDomain, setNewDomain] = useState<GeneralCaseDomain>('HRD & Kepegawaian');
  const [newDate, setNewDate] = useState(todayStr);
  const [newPriority, setNewPriority] = useState<GeneralCasePriority>('Sedang');
  const [newStatus, setNewStatus] = useState<GeneralCaseStatus>('Baru Dicatat');
  const [newPic, setNewPic] = useState(currentUserName);
  const [newRelated, setNewRelated] = useState('');
  const [newTargetDate, setNewTargetDate] = useState('');
  const [newProgress, setNewProgress] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);

  // Selected case status & progress editor state
  const [editStatus, setEditStatus] = useState<GeneralCaseStatus>('Baru Dicatat');
  const [editPriority, setEditPriority] = useState<GeneralCasePriority>('Sedang');
  const [editProgress, setEditProgress] = useState('');
  const [savingCaseUpdate, setSavingCaseUpdate] = useState(false);

  // Add discussion form state
  const [discDate, setDiscDate] = useState(todayStr);
  const [discWith, setDiscWith] = useState('Bu Shanty');
  const [discResult, setDiscResult] = useState('');
  const [discFollowUp, setDiscFollowUp] = useState('');
  const [discNextStatus, setDiscNextStatus] = useState<GeneralCaseStatus | ''>('');
  const [discNextProgress, setDiscNextProgress] = useState('');
  const [savingDisc, setSavingDisc] = useState(false);

  const discussionsByCase = useMemo(() => {
    const map = new Map<string, GeneralCaseDiscussion[]>();
    for (const d of discussions) {
      const list = map.get(d.hr_case_id) || [];
      list.push(d);
      map.set(d.hr_case_id, list);
    }
    for (const [k, list] of map.entries()) {
      list.sort((a, b) =>
        String(b.tgl_diskusi || b.created_at).localeCompare(String(a.tgl_diskusi || a.created_at))
      );
      map.set(k, list);
    }
    return map;
  }, [discussions]);

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      if (domainFilter !== 'ALL' && c.bidang !== domainFilter) return false;
      const isClosed = c.status_case === 'Selesai' || c.status_case === 'Ditutup';
      if (statusFilter === 'AKTIF' && isClosed) return false;
      if (statusFilter === 'ARAHAN' && c.status_case !== 'Menunggu Arahan Atasan') return false;
      if (statusFilter === 'SELESAI' && !isClosed) return false;

      if (!q) return true;
      const caseDiscs = discussionsByCase.get(c.hr_case_id) || [];
      const discText = caseDiscs
        .map((d) => `${d.didiskusikan_dengan} ${d.hasil_diskusi} ${d.tindak_lanjut}`)
        .join(' ')
        .toLowerCase();
      return (
        c.hr_case_id.toLowerCase().includes(q) ||
        c.judul_case.toLowerCase().includes(q) ||
        c.bidang.toLowerCase().includes(q) ||
        c.pic_pelapor.toLowerCase().includes(q) ||
        c.pihak_terkait.toLowerCase().includes(q) ||
        c.progres_terkini.toLowerCase().includes(q) ||
        c.deskripsi.toLowerCase().includes(q) ||
        discText.includes(q)
      );
    });
  }, [cases, discussionsByCase, domainFilter, searchQuery, statusFilter]);

  useEffect(() => {
    if (filteredCases.length === 0) {
      if (selectedCaseId) setSelectedCaseId('');
      return;
    }
    if (!filteredCases.some((c) => c.hr_case_id === selectedCaseId)) {
      setSelectedCaseId(filteredCases[0].hr_case_id);
    }
  }, [filteredCases, selectedCaseId]);

  const selectedCase = useMemo(
    () => cases.find((c) => c.hr_case_id === selectedCaseId) || null,
    [cases, selectedCaseId]
  );

  const selectedDiscussions = useMemo(
    () => (selectedCase ? discussionsByCase.get(selectedCase.hr_case_id) || [] : []),
    [discussionsByCase, selectedCase]
  );

  useEffect(() => {
    if (!selectedCase) return;
    setEditStatus(selectedCase.status_case);
    setEditPriority(selectedCase.prioritas);
    setEditProgress(selectedCase.progres_terkini || '');
    setDiscNextStatus('');
    setDiscNextProgress('');
  }, [selectedCase]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let waitingLeaderCount = 0;
    let closedCount = 0;
    for (const c of cases) {
      if (c.status_case === 'Selesai' || c.status_case === 'Ditutup') {
        closedCount++;
      } else {
        activeCount++;
        if (c.status_case === 'Menunggu Arahan Atasan') waitingLeaderCount++;
      }
    }
    return {
      total: cases.length,
      active: activeCount,
      waitingLeader: waitingLeaderCount,
      closed: closedCount,
      totalDiscussions: discussions.length,
    };
  }, [cases, discussions]);

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newTitle.trim()) return;
    setCreating(true);
    try {
      const created = await onCreateCase({
        judul_case: newTitle.trim(),
        bidang: newDomain,
        tgl_lapor: newDate || todayStr,
        pic_pelapor: newPic.trim() || currentUserName,
        pihak_terkait: newRelated.trim(),
        prioritas: newPriority,
        status_case: newStatus,
        progres_terkini: newProgress.trim() || 'Baru dicatat, menunggu peninjauan awal',
        target_selesai: newTargetDate || undefined,
        deskripsi: newDesc.trim(),
      });
      if (created) {
        setSelectedCaseId(created.hr_case_id);
        setShowCreateForm(false);
        setNewTitle('');
        setNewRelated('');
        setNewTargetDate('');
        setNewProgress('');
        setNewDesc('');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleSaveCaseProgress = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !selectedCase) return;
    setSavingCaseUpdate(true);
    try {
      await onUpdateCase(selectedCase.hr_case_id, {
        status_case: editStatus,
        prioritas: editPriority,
        progres_terkini: editProgress.trim(),
      });
    } finally {
      setSavingCaseUpdate(false);
    }
  };

  const handleAddDiscussionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !selectedCase || !discWith.trim() || !discResult.trim()) return;
    setSavingDisc(true);
    try {
      const ok = await onAddDiscussion(selectedCase.hr_case_id, {
        tgl_diskusi: discDate || todayStr,
        didiskusikan_dengan: discWith.trim(),
        hasil_diskusi: discResult.trim(),
        tindak_lanjut: discFollowUp.trim(),
        status_case: discNextStatus || undefined,
        progres_terkini: discNextProgress.trim() || undefined,
      });
      if (ok) {
        setDiscResult('');
        setDiscFollowUp('');
        setDiscNextStatus('');
        setDiscNextProgress('');
      }
    } finally {
      setSavingDisc(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold text-slate-900">
            Catatan Case Umum &amp; Riwayat Diskusi Pimpinan
          </h2>
          <p className="text-sm text-slate-600">
            Catat seluruh permasalahan lintas divisi (HRD, GA, Dapur, Armada, Finance/Legal, IT), pantau sampai mana progresnya, dan arsipkan hasil diskusi dengan Bu Shanty maupun atasan lainnya.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="min-h-[42px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-2 shrink-0"
          >
            {showCreateForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showCreateForm ? 'Tutup Form' : 'Catat Case Baru'}</span>
          </button>
        )}
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Total Case Tercatat</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{stats.total}</div>
          <div className="text-xs text-slate-500">Lintas seluruh bidang kerja</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Aktif / Belum Selesai</div>
          <div className="text-2xl font-bold text-blue-700 tabular-nums">{stats.active}</div>
          <div className="text-xs text-amber-700 tabular-nums">
            {stats.waitingLeader} menunggu arahan atasan
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Catatan Diskusi Atasan</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{stats.totalDiscussions}</div>
          <div className="text-xs text-slate-500">Hasil diskusi &amp; tindak lanjut</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs font-medium text-slate-500">Selesai / Ditutup</div>
          <div className="text-2xl font-bold text-emerald-700 tabular-nums">{stats.closed}</div>
          <div className="text-xs text-slate-500">Tersimpan di riwayat permanen</div>
        </div>
      </div>

      {/* Create New Case Panel */}
      {showCreateForm && canEdit && (
        <form
          onSubmit={handleCreateSubmit}
          className="bg-white border border-blue-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900">
                Catat Case / Permasalahan Baru
              </h3>
              <p className="text-xs text-slate-500">
                Berlaku umum untuk case HRD, operasional dapur, legal/finance, fasilitas kantor, maupun masalah lainnya.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="block space-y-1 md:col-span-2">
              <span className="text-xs font-medium text-slate-700">Judul / Pokok Permasalahan Case *</span>
              <input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Contoh: Keterlambatan pengajuan kontrak driver baru / Audit kebersihan Dapur SPPG"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Bidang / Kategori *</span>
              <select
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value as GeneralCaseDomain)}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                {DOMAIN_OPTIONS.map((dom) => (
                  <option key={dom} value={dom}>
                    {dom}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Tanggal Lapor</span>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Prioritas</span>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as GeneralCasePriority)}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Status Awal</span>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as GeneralCaseStatus)}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Target Selesai (Opsional)</span>
              <input
                type="date"
                value={newTargetDate}
                onChange={(e) => setNewTargetDate(e.target.value)}
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">PIC / Pelapor</span>
              <input
                value={newPic}
                onChange={(e) => setNewPic(e.target.value)}
                placeholder="Nama pencatat / PIC"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Pihak / Lokasi / Dapur Terkait</span>
              <input
                value={newRelated}
                onChange={(e) => setNewRelated(e.target.value)}
                placeholder="Contoh: SPPG Pekarungan, Tim Distribusi, Vendor Bengkel"
                className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">
              Posisi Progres Saat Ini (Sampai mana case ini?)
            </span>
            <input
              value={newProgress}
              onChange={(e) => setNewProgress(e.target.value)}
              placeholder="Contoh: Sudah kumpulkan kronologi, akan dilaporkan ke Bu Shanty besok pagi"
              className="w-full min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Detail / Kronologi Permasalahan</span>
            <textarea
              rows={3}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Tuliskan detail kejadian, latar belakang, atau poin penting yang perlu ditindaklanjuti..."
              className="w-full p-3 text-sm border border-slate-200 rounded-lg"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="min-h-[40px] px-4 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={creating}
              className="min-h-[40px] px-5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              {creating ? 'Menyimpan...' : 'Simpan Case Umum'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul case, progres terkini, nama atasan (mis. Bu Shanty), atau isi diskusi..."
              className="w-full min-h-[42px] pl-9 pr-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
          <select
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value as GeneralCaseDomain | 'ALL')}
            className="min-h-[42px] px-3 text-sm border border-slate-200 rounded-lg bg-white md:w-56"
          >
            <option value="ALL">Semua Bidang / Divisi</option>
            {DOMAIN_OPTIONS.map((dom) => (
              <option key={dom} value={dom}>
                {dom}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'ALL' as const, label: 'Semua Case' },
            { id: 'AKTIF' as const, label: 'Belum Selesai' },
            { id: 'ARAHAN' as const, label: 'Menunggu Arahan Atasan' },
            { id: 'SELESAI' as const, label: 'Selesai / Tutup' },
          ].map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`min-h-[34px] px-3 text-xs font-medium rounded-lg border transition-colors ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Master-Detail Workspace */}
      {cases.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="space-y-1">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Belum Ada Catatan Case Umum
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Mulai catat case lintas divisi dan dokumentasikan setiap diskusi beserta tanggal dan hasilnya bersama Bu Shanty atau atasan lain.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="min-h-[40px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Catat Case Pertama</span>
            </button>
          )}
        </div>
      ) : filteredCases.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <div className="text-sm font-semibold text-slate-900">
            Tidak ada case yang cocok dengan filter pencarian
          </div>
          <p className="text-xs text-slate-500">
            Coba bersihkan kata kunci pencarian atau pilih filter "Semua Case".
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Case List */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Daftar Case ({filteredCases.length})
              </span>
              <span className="text-[11px] text-slate-500">Pilih untuk lihat riwayat diskusi</span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[720px] overflow-y-auto">
              {filteredCases.map((item) => {
                const isSelected = item.hr_case_id === selectedCase?.hr_case_id;
                const discs = discussionsByCase.get(item.hr_case_id) || [];
                const latestDisc = discs[0];
                return (
                  <button
                    key={item.hr_case_id}
                    type="button"
                    onClick={() => setSelectedCaseId(item.hr_case_id)}
                    className={`w-full text-left p-4 transition-colors space-y-2 ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-700 tabular-nums">
                        {item.hr_case_id}
                      </span>
                      <span className="text-slate-500 tabular-nums">{item.tgl_lapor}</span>
                    </div>

                    <div className="text-sm font-semibold text-slate-900 leading-snug">
                      {item.judul_case}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                      <span>{item.bidang}</span>
                      <span>·</span>
                      <span className={getPriorityTextClass(item.prioritas)}>
                        Prioritas {item.prioritas}
                      </span>
                      <span>·</span>
                      <span className={`font-semibold ${getStatusTextClass(item.status_case)}`}>
                        {item.status_case}
                      </span>
                    </div>

                    <div className="text-xs text-slate-700 line-clamp-2">
                      <span className="font-medium text-slate-500">Sampai mana: </span>
                      {item.progres_terkini || '-'}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                      <span className="tabular-nums">
                        {discs.length} catatan diskusi
                      </span>
                      {latestDisc && (
                        <span className="truncate max-w-[200px]">
                          Terakhir: {latestDisc.didiskusikan_dengan} ({latestDisc.tgl_diskusi})
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Selected Case Detail + Progress + Discussion History */}
          {selectedCase && (
            <div className="lg:col-span-7 space-y-5">
              {/* Case Header & Chronology */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-800 tabular-nums">
                        {selectedCase.hr_case_id}
                      </span>
                      <span>·</span>
                      <span>{selectedCase.bidang}</span>
                      <span>·</span>
                      <span className="tabular-nums">Dilaporkan {selectedCase.tgl_lapor}</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-slate-900">
                      {selectedCase.judul_case}
                    </h3>
                  </div>
                  <div className="text-right space-y-0.5">
                    <div className={`text-sm font-bold ${getStatusTextClass(selectedCase.status_case)}`}>
                      {selectedCase.status_case}
                    </div>
                    <div className={`text-xs ${getPriorityTextClass(selectedCase.prioritas)}`}>
                      Prioritas {selectedCase.prioritas}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">PIC / Pelapor</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{selectedCase.pic_pelapor || '-'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Pihak / Lokasi Terkait</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{selectedCase.pihak_terkait || '-'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Target Selesai</div>
                    <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {selectedCase.target_selesai || 'Belum ditetapkan'}
                    </div>
                  </div>
                </div>

                {selectedCase.deskripsi && (
                  <div className="pt-2 border-t border-slate-100 space-y-1">
                    <div className="text-xs font-medium text-slate-500">Detail / Kronologi Case</div>
                    <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
                      {selectedCase.deskripsi}
                    </p>
                  </div>
                )}

                {/* Update Current Position ("Sampai mana case ini") */}
                <form onSubmit={handleSaveCaseProgress} className="pt-3 border-t border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Posisi &amp; Progres Case Saat Ini
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      Diperbarui {selectedCase.updated_at.slice(0, 10)}
                    </span>
                  </div>

                  {canEdit ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="block space-y-1">
                          <span className="text-xs text-slate-600">Status Case</span>
                          <select
                            value={editStatus}
                            onChange={(e) => setEditStatus(e.target.value as GeneralCaseStatus)}
                            className="w-full min-h-[40px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                          >
                            {STATUS_OPTIONS.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="text-xs text-slate-600">Prioritas</span>
                          <select
                            value={editPriority}
                            onChange={(e) => setEditPriority(e.target.value as GeneralCasePriority)}
                            className="w-full min-h-[40px] px-3 text-sm border border-slate-200 rounded-lg bg-white"
                          >
                            {PRIORITY_OPTIONS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="block space-y-1">
                        <span className="text-xs text-slate-600">
                          Sampai Mana Case Ini Berjalan?
                        </span>
                        <input
                          value={editProgress}
                          onChange={(e) => setEditProgress(e.target.value)}
                          placeholder="Contoh: Menunggu tanda tangan persetujuan Bu Shanty setelah diskusi 07 Des"
                          className="w-full min-h-[40px] px-3 text-sm border border-slate-200 rounded-lg"
                        />
                      </label>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={savingCaseUpdate}
                          className="min-h-[38px] px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{savingCaseUpdate ? 'Menyimpan...' : 'Perbarui Status & Progres'}</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
                      {selectedCase.progres_terkini || 'Belum ada catatan progres terbaru.'}
                    </div>
                  )}
                </form>
              </section>

              {/* Record Discussion with Bu Shanty / Leaders */}
              {canEdit && (
                <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <MessageSquarePlus className="w-4 h-4 text-blue-700" />
                    <h4 className="font-display text-sm font-bold text-slate-900">
                      Catat Hasil Diskusi dengan Atasan / Pimpinan
                    </h4>
                  </div>

                  <form onSubmit={handleAddDiscussionSubmit} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-700">Didiskusikan Dengan *</span>
                        <input
                          required
                          value={discWith}
                          onChange={(e) => setDiscWith(e.target.value)}
                          placeholder="Contoh: Bu Shanty / Atasan lain"
                          className="w-full min-h-[40px] px-3 text-sm border border-slate-200 rounded-lg"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-700">Tanggal Diskusi *</span>
                        <input
                          required
                          type="date"
                          value={discDate}
                          onChange={(e) => setDiscDate(e.target.value)}
                          className="w-full min-h-[40px] px-3 text-sm border border-slate-200 rounded-lg tabular-nums"
                        />
                      </label>
                    </div>

                    {/* Quick leader name selector */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-slate-500 mr-1">Pilih cepat atasan:</span>
                      {SUGGESTED_LEADER_NAMES.map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => setDiscWith(name)}
                          className={`px-2.5 py-1 rounded border transition-colors ${
                            discWith === name
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {name}
                        </button>
                      ))}
                    </div>

                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">
                        Hasil Diskusi / Keputusan / Arahan *
                      </span>
                      <textarea
                        required
                        rows={3}
                        value={discResult}
                        onChange={(e) => setDiscResult(e.target.value)}
                        placeholder="Tuliskan poin keputusan atau hasil diskusi atas case ini..."
                        className="w-full p-3 text-sm border border-slate-200 rounded-lg"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-slate-700">
                        Rencana Tindak Lanjut (Opsional)
                      </span>
                      <input
                        value={discFollowUp}
                        onChange={(e) => setDiscFollowUp(e.target.value)}
                        placeholder="Contoh: Kirim surat peringatan / follow-up vendor paling lambat Jumat"
                        className="w-full min-h-[40px] px-3 text-sm border border-slate-200 rounded-lg"
                      />
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <label className="block space-y-1">
                        <span className="text-xs text-slate-600">Sekalian Ubah Status Case (Opsional)</span>
                        <select
                          value={discNextStatus}
                          onChange={(e) => setDiscNextStatus(e.target.value as GeneralCaseStatus | '')}
                          className="w-full min-h-[38px] px-3 text-xs border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="">-- Biarkan status saat ini ({selectedCase.status_case}) --</option>
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              Ubah ke: {st}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-slate-600">Perbarui Progres Terkini (Opsional)</span>
                        <input
                          value={discNextProgress}
                          onChange={(e) => setDiscNextProgress(e.target.value)}
                          placeholder="Kosongkan jika posisi progres tidak berubah"
                          className="w-full min-h-[38px] px-3 text-xs border border-slate-200 rounded-lg"
                        />
                      </label>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingDisc}
                        className="min-h-[40px] px-4 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                      >
                        {savingDisc ? 'Menyimpan...' : 'Simpan Catatan Diskusi'}
                      </button>
                    </div>
                  </form>
                </section>
              )}

              {/* Chronological Discussion History */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-slate-700" />
                    <h4 className="font-display text-sm font-bold text-slate-900">
                      Riwayat Diskusi &amp; Keputusan ({selectedDiscussions.length})
                    </h4>
                  </div>
                  <span className="text-[11px] text-slate-500">Terurut dari tanggal terbaru</span>
                </div>

                {selectedDiscussions.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500">
                    Belum ada catatan diskusi untuk case ini. Tambahkan hasil diskusi dengan Bu Shanty atau atasan lain melalui formulir di atas.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {selectedDiscussions.map((disc) => (
                      <article key={disc.disc_id} className="py-4 first:pt-1 last:pb-1 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <span>Diskusi dengan: {disc.didiskusikan_dengan}</span>
                            {disc.status_saat_itu && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="text-blue-700 font-medium">{disc.status_saat_itu}</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-500 tabular-nums">
                            <Calendar className="w-3.5 h-3.5" />
                            <span>{disc.tgl_diskusi}</span>
                          </div>
                        </div>

                        <p className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                          {disc.hasil_diskusi}
                        </p>

                        {disc.tindak_lanjut && (
                          <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                            <span className="font-semibold text-slate-900">Tindak Lanjut: </span>
                            {disc.tindak_lanjut}
                          </div>
                        )}

                        <div className="text-[11px] text-slate-400">
                          Dicatat oleh {disc.dicatat_oleh || '-'}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
