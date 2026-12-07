import type { SpareKeyStatus } from '../types/fleet';

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));
}

export function formatNumberId(val: number): string {
  return new Intl.NumberFormat('id-ID').format(Number(val || 0));
}

export function formatDateId(isoDate: string): string {
  if (!isoDate) return 'Belum diperiksa';
  return isoDate.slice(0, 10);
}

export function daysUntil(isoDate: string): number | null {
  if (!isoDate) return null;
  const target = new Date(isoDate);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function getSpareKeyTextClass(status: SpareKeyStatus): string {
  switch (status) {
    case 'Tersedia':
      return 'text-emerald-700';
    case 'Dalam proses pengadaan':
      return 'text-amber-700';
    case 'Tidak tersedia':
    case 'Hilang':
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}

export function isMissingSpareKey(status: SpareKeyStatus): boolean {
  return status === 'Tidak tersedia' || status === 'Hilang';
}
