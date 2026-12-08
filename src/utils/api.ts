function normalizeBaseUrl(raw?: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  return cleaned.replace(/\/+$/, '');
}

/**
 * Dynamic API Base URL:
 * - Kosong ('') secara default -> memakai path relatif `/api/...` pada domain yang sama
 *   (cocok untuk deployment full-stack 1 server seperti Google Cloud Run / Render / Docker).
 * - Diisi via `VITE_API_BASE_URL` saat build -> hanya jika Frontend static (Cloudflare Pages / Firebase Hosting)
 *   dipisah dari Backend API.
 */
export const API_BASE_URL = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}
