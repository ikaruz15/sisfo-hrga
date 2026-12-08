import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'banner';
  brandName?: string;
}

export function PWAInstallButton({ variant = 'compact', brandName = 'Fleet & HRGA 2026' }: PWAInstallButtonProps) {
  const { canInstall, hasNativePrompt, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showInstructions, setShowInstructions] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (hasNativePrompt) {
      await promptInstall();
      return;
    }
    setShowInstructions(true);
  };

  if (!canInstall && variant === 'compact') {
    return null;
  }

  return (
    <>
      {variant === 'banner' ? (
        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                Pasang di Layar Utama HP (PWA)
              </div>
              <div className="text-[11px] text-slate-500">
                Buka {brandName} langsung dari ikon HP tanpa ketik ulang link.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClick()}
            className="min-h-[38px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{canInstall ? 'Pasang Aplikasi' : 'Cara Pasang'}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          title={`Pasang ${brandName} ke Layar Utama HP / Desktop`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden sm:inline">Pasang App</span>
          <span className="sm:hidden">Install</span>
        </button>
      )}

      {showInstructions && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    Tambahkan ke Layar Utama HP
                  </h3>
                  <p className="text-xs text-slate-500">{brandName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Tutup panduan pasang aplikasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3.5 list-decimal list-inside">
                <li>Buka portal ini menggunakan browser <strong>Safari</strong> di iPhone/iPad.</li>
                <li className="leading-relaxed">
                  Ketuk ikon <strong className="inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 inline" /> Bagikan (Share)</strong> di bagian bawah/atas layar.
                </li>
                <li>Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama</strong> (<em>Add to Home Screen</em>).</li>
                <li>Ketuk <strong>Tambah</strong>. Ikon {brandName} siap dibuka seperti aplikasi native.</li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3.5 list-decimal list-inside">
                <li>Buka portal ini di <strong>Google Chrome</strong> atau <strong>Microsoft Edge</strong>.</li>
                <li>Ketuk menu titik tiga (⋮) di pojok kanan atas browser.</li>
                <li>Pilih <strong>Tambahkan ke Layar Utama</strong> / <strong>Install App</strong>.</li>
                <li>Konfirmasi pemasangan agar ikon {brandName} muncul di layar utama HP atau desktop.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowInstructions(false)}
              className="w-full min-h-[40px] bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
}
