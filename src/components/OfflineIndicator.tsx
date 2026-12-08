import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-50 bg-amber-950 text-amber-50 border border-amber-700 px-3.5 py-2.5 rounded-xl shadow-lg flex items-center gap-2.5 text-xs font-medium"
    >
      <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
      <span>
        Koneksi internet terputus. Perubahan data memerlukan koneksi aktif agar tersinkron ke server.
      </span>
    </div>
  );
}
