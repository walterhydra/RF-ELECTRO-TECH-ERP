// Maps every ERP Staff, Stage Operator, and Customer Portal login credential
// to a unique, self-hosted, crisp 256x256 lossless PNG avatar.

export const DEFAULT_USER_AVATAR = '/Assets/avatars/stage01-shearing.png';

export const USER_AVATAR_BY_EMAIL: Record<string, string> = {
  // Main Admin & Management (6)
  'admin@rfelectro.com': '/Assets/admin-avatar.png',
  'planner@rfelectro.com': '/Assets/avatars/planner.png',
  'production@rfelectro.com': '/Assets/avatars/production.png',
  'qc@rfelectro.com': '/Assets/avatars/qc.png',
  'quality@rfelectro.com': '/Assets/avatars/quality.png',
  'dispatch@rfelectro.com': '/Assets/avatars/dispatch.png',

  // Standard 20 Stage Operators (20)
  'stage01.shearing@rfelectro.com': '/Assets/avatars/stage01-shearing.png',
  'stage02.drilling@rfelectro.com': '/Assets/avatars/stage02-drilling.png',
  'stage03.drlqc@rfelectro.com': '/Assets/avatars/stage03-drlqc.png',
  'stage04.dml@rfelectro.com': '/Assets/avatars/stage04-dml.png',
  'stage05.pit@rfelectro.com': '/Assets/avatars/stage05-pit.png',
  'stage06.pitqc@rfelectro.com': '/Assets/avatars/stage06-pitqc.png',
  'stage07.plating@rfelectro.com': '/Assets/avatars/stage07-plating.png',
  'stage08.etching@rfelectro.com': '/Assets/avatars/stage08-etching.png',
  'stage09.aoi@rfelectro.com': '/Assets/avatars/stage09-aoi.png',
  'stage10.pism@rfelectro.com': '/Assets/avatars/stage10-pism.png',
  'stage11.pismqc@rfelectro.com': '/Assets/avatars/stage11-pismqc.png',
  'stage12.legend@rfelectro.com': '/Assets/avatars/stage12-legend.png',
  'stage13.hasl@rfelectro.com': '/Assets/avatars/stage13-hasl.png',
  'stage14.haslqc@rfelectro.com': '/Assets/avatars/stage14-haslqc.png',
  'stage15.routing@rfelectro.com': '/Assets/avatars/stage15-routing.png',
  'stage16.vg@rfelectro.com': '/Assets/avatars/stage16-vg.png',
  'stage17.bbt@rfelectro.com': '/Assets/avatars/stage17-bbt.png',
  'stage18.fqc@rfelectro.com': '/Assets/avatars/stage18-fqc.png',
  'stage19.pdi@rfelectro.com': '/Assets/avatars/stage19-pdi.png',
  'stage20.packing@rfelectro.com': '/Assets/avatars/stage20-packing.png',

  // Legacy / Duplicate Stage Accounts (5) — unique avatars for drilling/pit; duplicate stage12-14 share their stage portrait until quota resets
  'drilling@rfelectro.com': '/Assets/avatars/legacy-drilling.png',
  'pit@rfelectro.com': '/Assets/avatars/legacy-pit.png',
  'stage12.hasl@rfelectro.com': '/Assets/avatars/stage13-hasl.png',
  'stage13.haslqc@rfelectro.com': '/Assets/avatars/stage14-haslqc.png',
  'stage14.legend@rfelectro.com': '/Assets/avatars/stage12-legend.png',

  // Customer Portal (1)
  'buyer@acme-electronics.com': '/Assets/avatars/portal-buyer.png',

  // RM Store & Purchase IDs (4) — unique custom avatars
  'security@rfelectro.com': '/Assets/avatars/security.png',
  'store@rfelectro.com': '/Assets/avatars/store-keeper.png',
  'iqc@rfelectro.com': '/Assets/avatars/iqc.png',
  'purchase@rfelectro.com': '/Assets/avatars/purchase.png',
};

const ROLE_FALLBACK_AVATARS: Record<string, string> = {
  SUPER_ADMIN: '/Assets/admin-avatar.png',
  'SUPER ADMIN': '/Assets/admin-avatar.png',
  PRODUCTION_PLANNER: '/Assets/avatars/planner.png',
  'PRODUCTION PLANNER': '/Assets/avatars/planner.png',
  'PRODUCTION MANAGER': '/Assets/avatars/production.png',
  QC_OFFICER: '/Assets/avatars/qc.png',
  'QUALITY ASSURANCE OFFICER': '/Assets/avatars/qc.png',
  'QUALITY INSPECTOR': '/Assets/avatars/quality.png',
  STORE_DISPATCH: '/Assets/avatars/dispatch.png',
  'DISPATCH MANAGER': '/Assets/avatars/dispatch.png',
  SECURITY_GUARD: '/Assets/avatars/security.png',
  'SECURITY GUARD': '/Assets/avatars/security.png',
  STORE_KEEPER: '/Assets/avatars/store-keeper.png',
  'STORE KEEPER': '/Assets/avatars/store-keeper.png',
  IQC_INSPECTOR: '/Assets/avatars/iqc.png',
  'IQC INSPECTOR': '/Assets/avatars/iqc.png',
  PURCHASE_OFFICER: '/Assets/avatars/purchase.png',
  'PURCHASE OFFICER': '/Assets/avatars/purchase.png',
  CUSTOMER_PORTAL_USER: '/Assets/avatars/portal-buyer.png',
};

const STAGE_POOL = [
  '/Assets/avatars/stage01-shearing.png',
  '/Assets/avatars/stage02-drilling.png',
  '/Assets/avatars/stage03-drlqc.png',
  '/Assets/avatars/stage04-dml.png',
  '/Assets/avatars/stage05-pit.png',
  '/Assets/avatars/stage06-pitqc.png',
  '/Assets/avatars/stage07-plating.png',
  '/Assets/avatars/stage08-etching.png',
  '/Assets/avatars/stage09-aoi.png',
  '/Assets/avatars/stage10-pism.png',
  '/Assets/avatars/stage11-pismqc.png',
  '/Assets/avatars/stage12-legend.png',
  '/Assets/avatars/stage13-hasl.png',
  '/Assets/avatars/stage14-haslqc.png',
  '/Assets/avatars/stage15-routing.png',
  '/Assets/avatars/stage16-vg.png',
  '/Assets/avatars/stage17-bbt.png',
  '/Assets/avatars/stage18-fqc.png',
  '/Assets/avatars/stage19-pdi.png',
  '/Assets/avatars/stage20-packing.png',
];

function hashKey(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getUserAvatar(email?: string | null, role?: string | null): string {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (normalizedEmail && USER_AVATAR_BY_EMAIL[normalizedEmail]) {
    return USER_AVATAR_BY_EMAIL[normalizedEmail];
  }
  const normalizedRole = String(role || '').trim().toUpperCase();
  if (normalizedRole && ROLE_FALLBACK_AVATARS[normalizedRole]) {
    return ROLE_FALLBACK_AVATARS[normalizedRole];
  }
  if (normalizedEmail) {
    return STAGE_POOL[hashKey(normalizedEmail) % STAGE_POOL.length];
  }
  return DEFAULT_USER_AVATAR;
}
