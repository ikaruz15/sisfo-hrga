import { Layers, ShieldCheck, Users } from 'lucide-react';

export function HrgaView() {
  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-blue-700">
          <Users className="w-5 h-5" />
          <h2 className="font-display text-lg font-semibold text-slate-900">
            Fondasi Modul HRGA (Pengembangan Tahap Berikutnya)
          </h2>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
          Sesuai arsitektur <span className="font-mono text-xs">DB_FLEET_HRGA_2026</span> dan evaluasi sheet{' '}
          <span className="font-mono text-xs">HR_Dashboard_SOON</span>, modul HRGA disiapkan secara modular tanpa
          membuat data fiktif sebelum kebutuhan operasional HR ditetapkan.
        </p>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <span>Komponen Fondasi yang Sudah Terhubung</span>
          </div>
          <ul className="text-sm text-slate-600 space-y-2 list-disc list-inside">
            <li>Master pengguna dan peran kerja pada <span className="font-mono text-xs">DB_User_Role</span>.</li>
            <li>Relasi PIC dan jabatan penanggung jawab unit pada <span className="font-mono text-xs">DB_Master_Kendaraan</span>.</li>
            <li>Standarisasi lokasi cabang/unit kerja pada <span className="font-mono text-xs">DB_Referensi</span>.</li>
            <li>Jejak audit lintas modul melalui <span className="font-mono text-xs">DB_Audit_Log</span>.</li>
          </ul>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
            <Layers className="w-4 h-4 text-blue-700" />
            <span>Rencana Ekspansi HR Tahap 2</span>
          </div>
          <ul className="text-sm text-slate-600 space-y-2 list-disc list-inside">
            <li>Monitoring masa berlaku SIM driver dan sertifikasi operator lapangan.</li>
            <li>Inventaris aset non-kendaraan GA (perangkat kantor, kunci ruangan, ATK).</li>
            <li>Pengajuan lembur operasional driver &amp; rekap dinas luar kota.</li>
            <li>Approval berjenjang untuk permintaan dana operasional HRGA.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
