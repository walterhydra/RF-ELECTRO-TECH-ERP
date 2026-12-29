import { JobCategory } from './job-category';

export type ErpModuleMode = 'ALL' | 'S' | 'D' | 'M' | 'QA' | 'RM_STORE' | 'MAINTENANCE';

export const ACTIVE_MODULE_STORAGE_KEY = 'erp_active_module';
export const ACTIVE_MODULE_COOKIE_KEY = 'rf_active_module';
const JOB_CARDS_CACHE_KEY = 'rf_electro_job_cards_v3';

export function getJobCardsCacheKey(mode?: ErpModuleMode): string {
  const effective = mode || getActiveModule();
  return `${JOB_CARDS_CACHE_KEY}_${effective}`;
}

export function clearAllJobCardsCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(JOB_CARDS_CACHE_KEY);
    const modes: ErpModuleMode[] = ['ALL', 'S', 'D', 'M', 'QA', 'RM_STORE', 'MAINTENANCE'];
    for (const m of modes) {
      localStorage.removeItem(`${JOB_CARDS_CACHE_KEY}_${m}`);
    }
  } catch {
    // Ignore storage errors
  }
}

export interface ErpModuleMeta {
  code: ErpModuleMode;
  label: string;
  shortLabel: string;
  badgeClass: string;
  landingRoute: string;
}

export const ERP_MODULE_META: Record<ErpModuleMode, ErpModuleMeta> = {
  ALL: {
    code: 'ALL',
    label: 'Full ERP',
    shortLabel: 'ALL MODULES',
    badgeClass: 'bg-slate-700/60 text-slate-200 border-slate-600/80',
    landingRoute: '/dashboard',
  },
  S: {
    code: 'S',
    label: 'S-JOB (Single Side)',
    shortLabel: 'S-JOB MODE',
    badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    landingRoute: '/dashboard',
  },
  D: {
    code: 'D',
    label: 'D-JOB (Double Side)',
    shortLabel: 'D-JOB MODE',
    badgeClass: 'bg-blue-500/20 text-blue-200 border-blue-400/40',
    landingRoute: '/dashboard',
  },
  M: {
    code: 'M',
    label: 'M-JOB (Multilayer PCB)',
    shortLabel: 'M-JOB MODE',
    badgeClass: 'bg-purple-500/20 text-purple-200 border-purple-400/40',
    landingRoute: '/dashboard',
  },
  QA: {
    code: 'QA',
    label: 'QA (Quality Assurance)',
    shortLabel: 'QA MODE',
    badgeClass: 'bg-teal-500/20 text-teal-200 border-teal-400/40',
    landingRoute: '/rejections',
  },
  RM_STORE: {
    code: 'RM_STORE',
    label: 'RM Store (Raw Material)',
    shortLabel: 'RM STORE',
    badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
    landingRoute: '/rm-store',
  },
  MAINTENANCE: {
    code: 'MAINTENANCE',
    label: 'Maintenance Module',
    shortLabel: 'MAINTENANCE',
    badgeClass: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40',
    landingRoute: '/dashboard',
  },
};

export function normalizeErpModule(val?: string | null): ErpModuleMode | null {
  if (!val) return null;
  const upper = String(val).trim().toUpperCase();
  if (upper === 'ALL') return 'ALL';
  if (upper === 'S' || upper === 'S-JOB' || upper === 'S_JOB') return 'S';
  if (upper === 'D' || upper === 'D-JOB' || upper === 'D_JOB') return 'D';
  if (upper === 'M' || upper === 'M-JOB' || upper === 'M_JOB') return 'M';
  if (upper === 'QA') return 'QA';
  if (upper === 'RM_STORE' || upper === 'RM-STORE') return 'RM_STORE';
  if (upper === 'MAINTENANCE') return 'MAINTENANCE';
  return null;
}

export function getActiveModule(): ErpModuleMode {
  if (typeof window === 'undefined') return 'ALL';
  try {
    const raw = localStorage.getItem(ACTIVE_MODULE_STORAGE_KEY);
    const fromStorage = normalizeErpModule(raw);
    if (fromStorage) return fromStorage;
    if (typeof document !== 'undefined') {
      const match = document.cookie.match(
        new RegExp(`(?:^|;\\s*)${ACTIVE_MODULE_COOKIE_KEY}=([^;]+)`),
      );
      if (match) {
        const fromCookie = normalizeErpModule(decodeURIComponent(match[1]));
        if (fromCookie) {
          localStorage.setItem(ACTIVE_MODULE_STORAGE_KEY, fromCookie);
          return fromCookie;
        }
      }
    }
    return 'ALL';
  } catch {
    return 'ALL';
  }
}

export function setActiveModule(mode: ErpModuleMode): void {
  if (typeof window === 'undefined') return;
  try {
    const previous = getActiveModule();
    localStorage.setItem(ACTIVE_MODULE_STORAGE_KEY, mode);
    if (typeof document !== 'undefined') {
      document.cookie = `${ACTIVE_MODULE_COOKIE_KEY}=${encodeURIComponent(mode)}; path=/; max-age=7776000; SameSite=Lax`;
    }
    if (previous !== mode) {
      clearAllJobCardsCaches();
    }
    window.dispatchEvent(new CustomEvent('erp-module-changed', { detail: mode }));
  } catch {
    // Ignore storage errors
  }
}

export function clearActiveModule(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(ACTIVE_MODULE_STORAGE_KEY);
    clearAllJobCardsCaches();
    if (typeof document !== 'undefined') {
      document.cookie = `${ACTIVE_MODULE_COOKIE_KEY}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; SameSite=Lax`;
    }
    window.dispatchEvent(new CustomEvent('erp-module-changed', { detail: 'ALL' }));
  } catch {
    // Ignore storage errors
  }
}

export function getActiveCategoryOrNull(mode?: ErpModuleMode): JobCategory | null {
  const effective = mode ?? getActiveModule();
  if (effective === 'S' || effective === 'D' || effective === 'M') return effective;
  return null;
}

export function getModuleLandingRoute(mode: ErpModuleMode, isMobile = false): string {
  if (mode === 'QA') return '/rejections';
  if (mode === 'RM_STORE') return '/rm-store';
  if (mode === 'S' || mode === 'D' || mode === 'M') {
    return isMobile ? '/job-cards' : '/dashboard';
  }
  return isMobile ? '/job-cards' : '/dashboard';
}
