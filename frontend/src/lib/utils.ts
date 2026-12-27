
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { getActiveCategoryOrNull } from "./active-module";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getApiBaseUrl(): string {
  // If running in browser
  if (typeof window !== 'undefined') {
    const isHttps = window.location.protocol === 'https:';
    const hostname = window.location.hostname || 'localhost';
    const isVercel = hostname.includes('vercel.app') || isHttps;

    // Purge legacy onrender / localtunnel / invalid localhost overrides if present in browser storage
    const savedApiHost = localStorage.getItem('erp_backend_api_url') || localStorage.getItem('erp_qr_server_host');
    if (
      savedApiHost &&
      (savedApiHost.includes('loca.lt') ||
       savedApiHost.includes('onrender.com') ||
       (isVercel && (savedApiHost.includes('localhost') || savedApiHost.startsWith('http://') || savedApiHost.includes('192.168.') || savedApiHost.includes('127.0.0.1'))))
    ) {
      localStorage.removeItem('erp_backend_api_url');
      localStorage.removeItem('erp_qr_server_host');
    }

    // If on Vercel, rfgenix.com, or any cloud deployment, always use the live VPS backend
    if (isVercel || hostname.includes('rfgenix.com')) {
      return 'https://api.rfgenix.com/api/v1';
    }

    // Check explicit localStorage override for local development
    const validSavedHost = localStorage.getItem('erp_backend_api_url');
    if (validSavedHost && validSavedHost.trim() !== '') {
      let cleaned = validSavedHost.trim();
      if (!cleaned.startsWith('http://') && !cleaned.startsWith('https://')) {
        cleaned = isHttps ? `https://${cleaned}` : `http://${cleaned}`;
      }
      return cleaned.endsWith('/api/v1') ? cleaned : `${cleaned}/api/v1`;
    }

    // Default LAN / Localhost resolution for local dev
    const protocol = window.location.protocol || 'http:';
    return `${protocol}//${hostname}:3001/api/v1`;
  }

  // Check env var first (works both SSR and CSR)
  const envUrl = process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL;
  if (envUrl && envUrl.trim() !== '' && !envUrl.includes('localhost')) {
    let cleaned = envUrl.trim();
    if (!cleaned.startsWith('http://') && !cleaned.startsWith('https://')) {
      cleaned = `https://${cleaned}`;
    }
    return cleaned.endsWith('/api/v1') ? cleaned : (cleaned.endsWith('/') ? `${cleaned}api/v1` : `${cleaned}/api/v1`);
  }

  return 'https://api.rfgenix.com/api/v1';
}

export async function fetchApi(urlOrPath: string, options: RequestInit = {}): Promise<Response> {
  const baseUrl = getApiBaseUrl();
  const fullUrl = urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')
    ? urlOrPath
    : `${baseUrl}${urlOrPath.startsWith('/') ? '' : '/'}${urlOrPath}`;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('bypass-tunnel-reminder', 'true');
  headers.set('Bypass-Tunnel-Reminder', 'true');
  if (typeof window !== 'undefined') {
    let token = localStorage.getItem('token');
    if (!token && typeof document !== 'undefined') {
      const match = document.cookie.match(/(?:^|;\s*)rf_session_token=([^;]+)/);
      if (match) token = decodeURIComponent(match[1]);
    }
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const activeCat = getActiveCategoryOrNull();
    if (activeCat && !headers.has('X-Active-Category')) {
      headers.set('X-Active-Category', activeCat);
    }
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let signal = options.signal;
  if (!signal && typeof AbortController !== 'undefined') {
    const controller = new AbortController();
    signal = controller.signal;
    timeoutId = setTimeout(() => controller.abort(), 30000);
  }

  try {
    return await fetch(fullUrl, { credentials: 'include', ...options, headers, signal });
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'bypass-tunnel-reminder': 'true',
    'Bypass-Tunnel-Reminder': 'true',
  };
  if (typeof window !== 'undefined') {
    let token = localStorage.getItem('token');
    if (!token && typeof document !== 'undefined') {
      const match = document.cookie.match(/(?:^|;\s*)rf_session_token=([^;]+)/);
      if (match) token = decodeURIComponent(match[1]);
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const activeCat = getActiveCategoryOrNull();
    if (activeCat) {
      headers['X-Active-Category'] = activeCat;
    }
  }
  return headers;
}

/**
 * Compresses an image file (e.g. from camera/phone or local file upload)
 * down to max dimensions and JPEG/PNG quality, preventing huge 10MB+ payload transfers
 * while preserving crystal-clear readability for technical documents and job cards.
 */
export function compressImageFile(file: File, maxDimension = 1600, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (e) => resolve((e.target?.result as string) || '');
      reader.onerror = reject;
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve((e.target?.result as string) || '');
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const mimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(mimeType, quality);
        resolve(dataUrl);
      };
      img.onerror = () => resolve((e.target?.result as string) || '');
      img.src = e.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

