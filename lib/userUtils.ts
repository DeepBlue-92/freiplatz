import { Role } from '../types.ts';
import type { User, Person, UserClub } from '../types.ts';

/**
 * Standardizes club IDs to canonical formats to prevent duplicates and mismatched lookups.
 * e.g., 'svneuhausen' -> 'sv-neuhausen', 'tc-sportsgeist' -> 'tcsportsgeist', 'djkfurth' -> 'djk-furth'
 */
export function getCanonicalClubId(id: any): string {
  if (!id) return '';
  const s = String(id).trim().toLowerCase().replace(/[\s\-_]/g, '');
  if (s.includes('neuhausen') || s === 'svn' || s.startsWith('svn')) return 'sv-neuhausen';
  if (s.includes('furth') || s.includes('djk') || s === 'djk' || s.startsWith('djk')) return 'djk-furth';
  if (s.includes('sportsgeist') || s.includes('tcs') || s === 'tcs' || s.startsWith('tcs')) return 'tcsportsgeist';
  return s;
}

export const TENANT_ACCESS_DENIED_MESSAGE =
  'Für diesen Verein existiert kein Mitglieds- oder Administratorkonto mit diesen Zugangsdaten.';

const SYSTEM_TENANT_KEYS = new Set(['super-admin', 'superadmin', 'system', 'api', 'null', 'undefined', '']);

const SHARED_HOST_SUFFIXES = [
  '.run.app',
  '.web.app',
  '.firebaseapp.com',
  '.netlify.app',
  '.vercel.app',
];

/**
 * Returns the locked club tenant ID when the current hostname belongs to a specific club
 * (e.g. `platz.sv-neuhausen.de` -> `'sv-neuhausen'`).
 * Returns `null` on localhost or shared preview/hosting domains where `?tenant=` switching is allowed.
 */
export function getTenantFromHostname(hostname?: string): string | null {
  const raw = (
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  )
    .toLowerCase()
    .trim();
  if (!raw || raw === 'localhost' || raw === '127.0.0.1' || raw === '::1') {
    return null;
  }
  if (SHARED_HOST_SUFFIXES.some((suffix) => raw.endsWith(suffix))) {
    return null;
  }
  if (raw.includes('neuhausen')) return 'sv-neuhausen';
  if (raw.includes('furth')) return 'djk-furth';
  if (raw.includes('sportsgeist')) return 'tc-sportsgeist';
  return null;
}

const RESERVED_APP_PATHS = new Set([
  'api',
  'admin',
  'superadmin',
  'super-admin',
  'reservation',
  'reports',
  'tournaments',
  'ranking',
  'help',
  'guests',
  'adminsettings',
  'undefined',
  'null',
  'public',
  'assets',
  'static',
  'vite',
  'system',
  'login',
  'auth',
  'register',
  'wochenplan',
  'belegungsplan',
  'settings',
  'profil',
  'profile',
  'championship',
  'turnier',
  'turniere',
  'liga',
  'league',
  'bento',
  'worklet',
  'arbeitseinsaetze',
  'setup',
]);

/**
 * Extracts a club tenant ID from the first URL path segment (e.g. `/djk-furth#login` -> `'djk-furth'`).
 * Returns `null` when the path is empty or matches a reserved app route.
 */
export function getTenantFromPathname(pathname?: string): string | null {
  const raw =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '');
  const segments = raw.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  let first = '';
  try {
    first = decodeURIComponent(segments[0]).toLowerCase().trim();
  } catch {
    first = segments[0].toLowerCase().trim();
  }
  if (!first || RESERVED_APP_PATHS.has(first)) return null;
  const clean = first.replace(/\s/g, '');
  return clean === 'tcsportsgeist' ? 'tc-sportsgeist' : clean;
}

export const DEFAULT_NETLIFY_BASE_URL = 'https://freiplatz.netlify.app';

/**
 * Validates and normalizes an http(s) base URL without trailing slash.
 * Returns null if the input is empty or uses a disallowed scheme.
 */
export function normalizeHostingBaseUrl(raw?: string | null): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

/**
 * Builds the expected live Netlify URL for a club tenant (without redirect).
 */
export function buildClubLiveUrl(
  vereinsId: string,
  baseUrl?: string | null
): { fullUrl: string; displayUrl: string } {
  const normalizedBase =
    normalizeHostingBaseUrl(baseUrl) || DEFAULT_NETLIFY_BASE_URL;
  const cleanTenant = encodeURIComponent(String(vereinsId || '').trim());
  const fullUrl = cleanTenant ? `${normalizedBase}/${cleanTenant}` : normalizedBase;
  const displayUrl = fullUrl.replace(/^https?:\/\//i, '');
  return { fullUrl, displayUrl };
}

/**
 * Checks whether a raw Firestore user document belongs to the given tenant
 * (as player, member, club admin, or super-admin).
 * Uses canonical club IDs so legacy slug variants match reliably.
 */
export function isUserAuthorizedForTenant(userData: any, targetVereinsId?: string): boolean {
  if (!userData || typeof userData !== 'object') return false;

  const roleLower = String(userData.role || '').trim().toLowerCase();
  const emailLower = String(userData.email || userData.authEmail || '').trim().toLowerCase();
  if (
    roleLower === 'super-admin' ||
    roleLower === 'superadmin' ||
    roleLower === 'super_admin' ||
    emailLower === 'superadmin@system.local'
  ) {
    return true;
  }

  const targetCanon = getCanonicalClubId(targetVereinsId);
  if (!targetCanon || SYSTEM_TENANT_KEYS.has(targetCanon)) {
    return false;
  }

  const matchesClub = (raw: any): boolean => {
    const rawId = typeof raw === 'string' ? raw : (raw?.vereinsId || raw?.id || '');
    const canon = getCanonicalClubId(rawId);
    return Boolean(canon) && !SYSTEM_TENANT_KEYS.has(canon) && canon === targetCanon;
  };

  // When an explicit `clubs` array exists on the user document, treat it as authoritative
  // so stale leftover `clubIds`, `adminClubIds`, `clubId`, or `vereinsId` entries from an
  // earlier club removal can never grant login access to a club the user no longer belongs to.
  if (Array.isArray(userData.clubs)) {
    return userData.clubs.some(matchesClub);
  }

  if (matchesClub(userData.tenantId) || matchesClub(userData.vereinsId) || matchesClub(userData.clubId)) {
    return true;
  }
  if (Array.isArray(userData.clubIds) && userData.clubIds.some(matchesClub)) {
    return true;
  }
  if (Array.isArray(userData.adminClubIds) && userData.adminClubIds.some(matchesClub)) {
    return true;
  }
  return false;
}

/**
 * Generates clean 2-3 letter initials for a club to use as a fallback badge.
 */
export function getClubInitials(name?: string): string {
  if (!name) return 'V';
  const clean = String(name).trim();
  const lower = clean.toLowerCase();
  if (lower.includes('neuhausen')) return 'SVN';
  if (lower.includes('furth')) return 'DJK';
  if (lower.includes('sportsgeist')) return 'TCS';

  const words = clean.split(/[\s\-_]+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return clean.slice(0, 3).toUpperCase();
}

/**
 * Verified base master data for known clubs to guarantee accurate names and badges
 * even with legacy or incomplete account references.
 */
export const KNOWN_CLUBS_STAMMDATEN: Record<string, { clubName: string; logoUrl: string; city?: string; street?: string; zip?: string }> = {
  'sv-neuhausen': {
    clubName: 'SV Neuhausen',
    logoUrl: '/images/wappen_svn_login.png',
    city: 'Neuhausen',
    street: 'Deggendorfer Str. 18',
    zip: '94560',
  },
  'djk-furth': {
    clubName: 'DJK Furth',
    logoUrl: '/images/wappen_djk_furth_login.png',
    city: 'Furth',
    street: 'Am Sportplatz 1',
    zip: '84095',
  },
  'tcsportsgeist': {
    clubName: 'TC Sportsgeist',
    logoUrl: '/images/wappen_tc_sportsgeist_login.png',
    city: 'Landshut',
    street: 'Tennisweg 4',
    zip: '84036',
  },
};

/**
 * Extracts and normalizes the list of clubs for a user or person.
 * Robust against legacy formats (single string `vereinsId`, `tenantId`, `clubId`, `clubIds`, `clubs`).
 */
export function getUserClubs(user: Partial<User | Person> | null | undefined, systemClubs?: any[]): UserClub[] {
  if (!user || typeof user !== 'object') return [];

  const clubMap = new Map<string, UserClub>();

  const getSystemClubMeta = (vId: string) => {
    if (!systemClubs || !Array.isArray(systemClubs)) return null;
    const norm = getCanonicalClubId(vId);
    return systemClubs.find((c) => {
      const cId = getCanonicalClubId(c.vereinsId || c.id || '');
      return cId === norm;
    }) || null;
  };

  const addClub = (
    rawId: any,
    rawName?: string,
    role?: Role,
    logoUrl?: string,
    facilityPhotoUrl?: string,
    street?: string,
    zip?: string,
    city?: string
  ) => {
    if (!rawId) return;
    const vId = typeof rawId === 'string' ? rawId.trim() : String(rawId.vereinsId || rawId.id || '').trim();
    if (!vId) return;
    const canonicalKey = getCanonicalClubId(vId);
    if (!canonicalKey || ['super-admin', 'system', 'api', 'null', 'undefined'].includes(canonicalKey)) return;

    if (!clubMap.has(canonicalKey)) {
      const sysMeta = getSystemClubMeta(canonicalKey);
      const knownMeta = KNOWN_CLUBS_STAMMDATEN[canonicalKey];

      // Dynamic name resolution: Prefer current system master data
      let cleanName: string | undefined = undefined;

      if (sysMeta && (sysMeta.clubName || sysMeta.vereinsName || sysMeta.name)) {
        cleanName = sysMeta.clubName || sysMeta.vereinsName || sysMeta.name;
      }

      if (!cleanName && knownMeta?.clubName) {
        cleanName = knownMeta.clubName;
      }

      // Check rawName or rawId if valid and not an internal ID or personal user name
      if (!cleanName) {
        const candidateName = rawName || (typeof rawId === 'object' ? (rawId.clubName || rawId.vereinsName || rawId.name) : undefined);
        if (candidateName && typeof candidateName === 'string') {
          const trimmed = candidateName.trim();
          const lower = trimmed.toLowerCase();
          const isInvalid = 
            ['api', 'system', 'super-admin', 'default', 'null', 'undefined', 'verein', 'tennis-club', 'tennis club', 'tennisclub'].includes(lower) ||
            lower === canonicalKey ||
            (user && (trimmed === user.name || trimmed === user.klarname || `${user.firstName || ''} ${user.lastName || ''}`.trim() === trimmed));
          if (!isInvalid) {
            cleanName = trimmed;
          }
        }
      }

      if (!cleanName) {
        if (canonicalKey.includes('neuhausen')) cleanName = 'SV Neuhausen';
        else if (canonicalKey.includes('furth')) cleanName = 'DJK Furth';
        else if (canonicalKey.includes('sportsgeist')) cleanName = 'TC Sportsgeist';
        else cleanName = vId;
      }

      // Prioritize login / loading screen logo as per specification
      const cleanLogo = 
        sysMeta?.customLogoUrl || 
        sysMeta?.logoUrl || 
        sysMeta?.customHeaderLogoUrl || 
        sysMeta?.headerLogoUrl ||
        logoUrl || 
        (typeof rawId === 'object' ? (rawId.customLogoUrl || rawId.logoUrl || rawId.customHeaderLogoUrl || rawId.headerLogoUrl) : undefined) ||
        knownMeta?.logoUrl;

      const cleanFacilityPhoto = facilityPhotoUrl || 
        (typeof rawId === 'object' ? rawId.facilityPhotoUrl : undefined) ||
        sysMeta?.facilityPhotoUrl;

      const isPrimaryClub = canonicalKey === getCanonicalClubId(user.vereinsId || (user as any).tenantId || (user as any).clubId || (user as any).vereinId);
      const resolvedRole = 
        role || 
        (typeof rawId === 'object' ? rawId.role : undefined) ||
        (isPrimaryClub ? user.role : undefined) ||
        Role.MITGLIED;

      const resolvedHeaderFont: "sans" | "serif" | "sporty" = 
        sysMeta?.headerFontFamily || 
        (typeof rawId === 'object' ? rawId.headerFontFamily : undefined) ||
        (canonicalKey.includes('neuhausen') ? 'sans' : 'serif');

      const resolvedVereinsId =
        sysMeta?.vereinsId ||
        sysMeta?.id ||
        (canonicalKey === 'tcsportsgeist' ? 'tc-sportsgeist' : vId || canonicalKey);

      clubMap.set(canonicalKey, {
        id: resolvedVereinsId,
        vereinsId: resolvedVereinsId,
        clubName: cleanName || canonicalKey,
        role: resolvedRole,
        logoUrl: cleanLogo,
        facilityPhotoUrl: cleanFacilityPhoto,
        headerFontFamily: resolvedHeaderFont,
        primaryColor: sysMeta?.primaryColor || (typeof rawId === 'object' ? rawId.primaryColor : undefined),
        street: street || (typeof rawId === 'object' ? rawId.street : undefined) || sysMeta?.street || knownMeta?.street,
        zip: zip || (typeof rawId === 'object' ? rawId.zip : undefined) || sysMeta?.zip || knownMeta?.zip,
        city: city || (typeof rawId === 'object' ? rawId.city : undefined) || sysMeta?.city || knownMeta?.city,
      });
    }
  };

  // 1. Array in user.clubs
  if (Array.isArray(user.clubs)) {
    user.clubs.forEach((item: any) => {
      if (typeof item === 'string') {
        addClub(item);
      } else if (item && typeof item === 'object') {
        addClub(
          item.vereinsId || item.id,
          item.clubName || item.vereinsName || item.name,
          item.role,
          item.logoUrl,
          item.facilityPhotoUrl,
          item.street,
          item.zip,
          item.city
        );
      }
    });
  }

  // 2. Array in user.clubIds
  if (Array.isArray((user as any).clubIds)) {
    (user as any).clubIds.forEach((item: any) => {
      addClub(item);
    });
  }

  // 3. Array in user.memberships
  if (Array.isArray((user as any).memberships)) {
    (user as any).memberships.forEach((item: any) => {
      if (typeof item === 'string') {
        addClub(item);
      } else if (item && typeof item === 'object') {
        addClub(
          item.vereinsId || item.clubId || item.id,
          item.clubName || item.vereinsName || item.name,
          item.role,
          item.logoUrl,
          item.facilityPhotoUrl,
          item.street,
          item.zip,
          item.city
        );
      }
    });
  }

  // 4. Singular fields: user.vereinsId, user.tenantId, user.clubId, user.vereinId
  const singularId = user.vereinsId || (user as any).tenantId || (user as any).clubId || (user as any).vereinId;
  if (singularId && typeof singularId === 'string') {
    addClub(singularId, undefined, user.role);
  }

  return Array.from(clubMap.values()).sort((a, b) => 
    a.clubName.localeCompare(b.clubName, 'de', { sensitivity: 'base' })
  );
}

/**
 * Checks if a user has Super Admin privileges.
 */
export function isSuperAdmin(user: Partial<User | Person> | null | undefined): boolean {
  if (!user) return false;
  const username = ((user as any).username || user.name || "").toLowerCase().trim();
  return (
    user.role === Role.SUPER_ADMIN ||
    (user.role as any) === 'super-admin' ||
    Boolean((user as any).isSuperAdmin) ||
    user.id === 'superadmin' ||
    user.id === 'super-admin' ||
    username === 'superadmin' ||
    username === 'super-admin' ||
    user.vereinsId === 'super-admin' ||
    (user as any).tenantId === 'system'
  );
}

/**
 * Context-aware check if a user is an Admin in the specified club context.
 * Super Admins are automatically admins across all clubs.
 */
export function isClubAdmin(
  user: Partial<User | Person> | null | undefined,
  currentClubId?: string | null,
  systemClubs?: any[]
): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  if (!currentClubId) {
    return user.role === Role.ADMIN || (user.role as any) === 'admin' || user.hauptAdmin === true;
  }

  const normTarget = getCanonicalClubId(currentClubId);
  const adminClubIds = (user as any).adminClubIds;
  if (
    Array.isArray(adminClubIds) &&
    adminClubIds.some((cid: any) => getCanonicalClubId(cid) === normTarget)
  ) {
    return true;
  }

  const clubs = getUserClubs(user, systemClubs);
  const matchedClub = clubs.find(c => getCanonicalClubId(c.vereinsId || (c as any).id) === normTarget);

  if (matchedClub && (matchedClub.role === Role.ADMIN || String(matchedClub.role || '').toLowerCase() === 'admin')) {
    return true;
  }

  // Fallback: check if user's singular vereinsId matches target and role is admin
  const singularId = user.vereinsId || (user as any).tenantId || (user as any).clubId || (user as any).vereinId;
  if (singularId && getCanonicalClubId(singularId) === normTarget) {
    return user.role === Role.ADMIN || String(user.role || '').toLowerCase() === 'admin' || user.hauptAdmin === true;
  }

  return false;
}

/**
 * Checks if a user is a member of a specific club.
 */
export function isUserMemberOfClub(user: Partial<User | Person> | null | undefined, vereinsId: string): boolean {
  if (!user || !vereinsId) return false;
  const normTarget = getCanonicalClubId(vereinsId) || String(vereinsId).toLowerCase().replace(/\s/g, '');
  const clubs = getUserClubs(user);
  return clubs.some(c => (getCanonicalClubId(c.vereinsId || (c as any).id) || String(c.vereinsId).toLowerCase().replace(/\s/g, '')) === normTarget);
}
