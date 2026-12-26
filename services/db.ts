import { collection, doc, query, where, onSnapshot, getDoc, getDocFromCache, getDocs, setDoc, updateDoc, deleteDoc, runTransaction, deleteField, writeBatch, increment } from 'firebase/firestore';
import { db, auth, testConnection, handleFirestoreError, OperationType, waitForAuth, ensureServerAuthenticated } from '../lib/firebase';
import { Booking, Tournament, RankingState, User, Role, RegularLock, RangeLock, ArbeitsEinsatz, PlannedWorkShift, Gender, Person, Mitgliedschaft, Verein, UserClub, ClubFeeSettings, ClubOnboardingSettings } from '../types';
import { UserNotificationSettings } from '../types/notifications';
import { getUserClubs, isUserMemberOfClub, getCanonicalClubId, isUserAuthorizedForTenant } from '../lib/userUtils';
import { hashPasswordApi } from './authClient';
import {
  normalizeLoginUsername,
  reserveUsernameAtomically,
  releaseUsernameReservation,
  isLegacyUserDocId,
} from './usernameRegistry';

export { getUserClubs, isUserMemberOfClub };

export function getNormalizedVereinsId(vereinsId?: string): string {
  const norm = (vereinsId || 'sv-neuhausen').toLowerCase().trim().replace(/\s/g, '');
  const INVALID_IDS = [
    '', 'api', 'admin', 'superadmin', 'reservation', 'reports', 'tournaments',
    'ranking', 'help', 'guests', 'adminsettings', 'undefined', 'null',
    'public', 'assets', 'static', 'vite', 'system', 'super-admin'
  ];
  if (!norm || INVALID_IDS.includes(norm)) {
    return 'sv-neuhausen';
  }
  return norm;
}

export function deepCleanUndefined(obj: any): any {
  if (obj === undefined) {
    return null;
  }
  if (obj === null) {
    return null;
  }
  if (Array.isArray(obj)) {
    return obj.map(item => deepCleanUndefined(item));
  }
  if (typeof obj === 'object') {
    if (obj instanceof Date) {
      return obj;
    }
    const cleanObj: any = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        cleanObj[key] = deepCleanUndefined(value);
      }
    }
    return cleanObj;
  }
  return obj;
}

export async function performClubMigration(oldId: string, newId: string) {
  console.log(`Starting migration from ${oldId} to ${newId}...`);
  try {
    const oldClubRef = doc(db, 'vereine', oldId);
    const oldClubSnap = await getDoc(oldClubRef);
    if (oldClubSnap.exists()) {
      const clubData = oldClubSnap.data();
      await setDoc(doc(db, 'vereine', newId), {
        ...clubData,
        vereinsId: newId,
        clubName: clubData.clubName || clubData.vereinsName || newId
      }, { merge: true });
    }

    // Migrate flat users associated with the old tenant
    try {
      const usersQ = query(collection(db, 'users'), where('tenantId', '==', oldId));
      const usersSnap = await getDocs(usersQ);
      for (const d of usersSnap.docs) {
        const userData = d.data();
        await setDoc(doc(db, 'users', d.id), {
          ...userData,
          tenantId: newId,
          vereinsId: newId
        }, { merge: true });
      }
    } catch (e) {
      console.error(`Error migrating users of club ${oldId} to ${newId}:`, e);
    }

    const subcollections = ['mitglieder', 'bookings', 'tournaments', 'backups', 'state', 'arbeitseinsaetze'];
    for (const sub of subcollections) {
      const oldColRef = collection(db, 'vereine', oldId, sub);
      const docsSnap = await getDocs(oldColRef);
      for (const d of docsSnap.docs) {
        const docData = d.data();
        let newDocData = { ...docData };
        if (sub === 'mitglieder') {
          newDocData.vereinsId = newId;
        }
        await setDoc(doc(db, 'vereine', newId, sub, d.id), newDocData, { merge: true });
      }
    }
    
    await deleteDoc(oldClubRef);
    for (const sub of subcollections) {
      const oldColRef = collection(db, 'vereine', oldId, sub);
      const docsSnap = await getDocs(oldColRef);
      for (const d of docsSnap.docs) {
        await deleteDoc(doc(db, 'vereine', oldId, sub, d.id));
      }
    }
    console.log(`Successfully completed migration from ${oldId} to ${newId}.`);
  } catch (err) {
    console.error(`Error during club migration from ${oldId} to ${newId}:`, err);
  }
}

export interface DynamicLeague {
  id: string;
  name: string;
  active: boolean;
  isActive?: boolean;
  status?: string;
  description?: string;
  displayOrder?: number;
  allowedGenders?: ("m" | "w" | "u")[];
  minAge?: number | null;
  maxAge?: number | null;
}

export const DEFAULT_DYNAMIC_LEAGUES: DynamicLeague[] = [
  { id: "herren_einzel", name: "Herren Einzel", active: true, isActive: true, status: "active", description: "Hobbyliga Herren", allowedGenders: ["m"], minAge: 18, displayOrder: 1 },
  { id: "damen_einzel", name: "Damen Einzel", active: true, isActive: true, status: "active", description: "Hobbyliga Damen", allowedGenders: ["w"], minAge: 18, displayOrder: 2 },
  { id: "open_mixed", name: "Offen", active: true, isActive: true, status: "active", description: "Hobbyliga Offen", displayOrder: 3 },
];

export interface TenantLanguageTranslations {
  courts?: Record<string, string>;
  equipment?: Record<string, string>;
  lockReasons?: Record<string, string>;
  categories?: Record<string, string>;
  leagues?: Record<string, string>;
  welcomeMessage?: string;
  news?: string;
}

export interface ClubSettings {
  clubName: string;
  street?: string;
  zip?: string;
  city?: string;
  facilityPhotoUrl?: string;
  customFacilityPhotoUrl?: string;
  collectEmail?: boolean;
  collectPhone?: boolean;
  collectGender?: boolean;
  collectBirthdate?: boolean;
  feedAnonEnabled?: boolean;
  feedRealEnabled?: boolean;
  logoUrl: string;
  headerLogoUrl?: string;
  faviconUrl: string;
  bannerUrl: string;
  useDefaultBanner?: boolean;
  loginBannerUrl?: string;
  useDefaultLoginBanner?: boolean;
  customLogoUrl?: string;
  customHeaderLogoUrl?: string;
  customFaviconUrl?: string;
  customBannerUrl?: string;
  bannerPosition?: string;
  bannerType?: "image" | "color" | "gradient";
  bannerColor?: string;
  bannerGradientStart?: string;
  bannerGradientEnd?: string;
  primaryColor: string;
  headerFontFamily?: 'sans' | 'serif' | 'sporty';
  accentColor?: string;
  accentColor2?: string;
  accentColor3?: string;
  websiteUrl?: string;
  hideWebsiteLink?: boolean;
  welcomeMessage?: string;
  courts: string[];
  equipmentList?: string[];
  news: string;
  impressum?: string;
  helpText?: string;
  modules: {
    events: boolean;
    ranking: boolean;
    guests?: boolean;
    spielpartner?: boolean;
    arbeitseinsaetze?: boolean;
    league?: boolean;
    championship?: boolean;
    landing_page?: boolean;
  };
  navigationOrder?: string[];
  unauthenticatedViewMode?: 'login' | 'anonymous_reservation';
  rankingViewMode?: "pyramid" | "list";
  widgetSettings?: {
    defaultView?: "day" | "three_days" | "week";
    allowViewSwitch?: boolean;
    showHeader?: boolean;
    courtDisplay?: "all" | "single";
    widgetWidth?: "narrow" | "medium" | "wide";
    widgetHeight?: "low" | "medium" | "high";
    iconShape?: "box" | "round" | "bubble";
    customColor?: string;
  };
  leagueSettings?: {
    enabled: boolean;
    minMatchDurationMinutes: number;
    initialRankingPoints: number;
    participationPoints: number;
    maxBonusPoints: number;
    logisticSteepnessK: number;
    decayPointsPerWeek: number;
    leagues?: DynamicLeague[];
  };
  show_planned_shifts?: boolean;
  arbeitseinsaetzeSettings?: {
    sollStunden: number;
    categories: string[];
    visibility?: "full" | "active_only" | "hidden";
    interval?: "0.25" | "0.5" | "1.0";
    maxDaysBack?: number;
    commentsRequired?: boolean;
    show_planned_shifts?: boolean;
  };
  reservationRules: {
    maxAdvanceDays: number;
    maxActiveBookings: number;
    allowGuest: boolean;
    availableBallMachines?: number;
    guestFeePerHour?: number;
    guestBillingMode?: 'per_player' | 'per_court';
    maxBookingsPerDay?: number; // Added per-day booking limit
    maxBookingsPerWeek?: number; // Added per-week booking limit
    bypassRestrictionsForLeagueGames?: boolean; // Ligaspielbuchungen von Limits ausnehmen
    cancellationDeadlineMinutes?: number;
    maxDurationMinutesSingle?: number;
    maxDurationMinutesDouble?: number;
    maxAdvanceWeeks?: number;
    allowPastBookings?: boolean;
    requireCoplayer?: boolean;
    allowParticipantsToEdit?: boolean;
    openingHours?: Record<string, { start: string; end: string; closed: boolean }>;
  };
  publicCalendar?: {
    enabled: boolean;
    showNames: boolean;
    token?: string;
  };
  arbeitseinsatz_rules?: {
    id: string;
    gueltig_ab_jahr: number;
    soll_stunden: number;
    stundenlohn_ersatz: number;
  }[];
  gastspiel_rules?: {
    id: string;
    gueltig_ab_jahr: number;
    gebuehr_pro_stunde: number;
    berechnungsmodus: "PLATZBASIS" | "SPIELERBASIS";
  }[];
  feeSettings?: ClubFeeSettings;
  recurringLocks?: RegularLock[];
  rangeLocks?: RangeLock[];
  club_onboarding_settings?: ClubOnboardingSettings;
  i18n?: {
    defaultLanguage: "de" | "en";
    supportedLanguages: ("de" | "en")[];
    translations?: Record<string, TenantLanguageTranslations>;
  };
  customAiInstructions?: string;
  is_global_email_paused?: boolean;
  systemwide_active_events?: Record<string, boolean>;
  geloescht?: boolean;
  deletedAt?: string;
  lastEditedBy?: string;
  actionPerformedBy?: string;
  impersonatedBy?: string;
}

export const DEFAULT_ONBOARDING_SETTINGS: ClubOnboardingSettings = {
  enable_onboarding: false,
  auto_enable_for_new_users: true,
  welcome_title: "Willkommen in unserem Tennis-Club!",
  welcome_description: "Wir freuen uns, dich auf unserer modernen Plattform zu begrüßen. Bitte nimm dir kurz Zeit, deine Stammdaten zu überprüfen und bei Bedarf zu aktualisieren.",
  show_animation: true,
  field_name: "EDITABLE",
  field_birthdate: "READ_ONLY",
  field_gender: "READ_ONLY",
  field_demographics: "READ_ONLY",
  field_avatar: "EDITABLE",
  field_password: "EDITABLE",
};

export const DEFAULT_SETTINGS: ClubSettings = {
  clubName: "Tennis-Club",
  street: "Sportweg 4",
  zip: "84030",
  city: "Ergolding",
  facilityPhotoUrl: "",
  customFacilityPhotoUrl: "",
  collectEmail: true,
  collectPhone: true,
  collectGender: true,
  collectBirthdate: true,
  feedAnonEnabled: false,
  feedRealEnabled: false,
  logoUrl: "data:image/webp;base64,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",
  headerLogoUrl: "data:image/webp;base64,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",
  faviconUrl: "data:image/webp;base64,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",
  bannerUrl: "data:image/webp;base64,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",
  useDefaultBanner: true,
  bannerType: "image",
  bannerColor: "#1b4332",
  bannerGradientStart: "#1b4332",
  bannerGradientEnd: "#2d6a4f",
  loginBannerUrl: "https://images.unsplash.com/photo-1554068865-24cecd4e34b8?q=80&w=2070&auto=format&fit=crop",
  useDefaultLoginBanner: true,
  bannerPosition: "50% 50%",
  primaryColor: "#1b4332",
  headerFontFamily: "sans",
  accentColor: "#c04d2b",
  accentColor2: "#0f172a",
  accentColor3: "#ccff00",
  websiteUrl: "https://www.tennis-club.local",
  hideWebsiteLink: false,
  welcomeMessage: "Herzlich willkommen im modernisierten Reservierungssystem! Organisiere deine Matches jetzt noch einfacher und behalte alle Events und Ranglisten stets im Blick.",
  courts: ["Platz 1", "Platz 2"],
  equipmentList: [],
  news: "",
  impressum: `Angaben gemäß § 5 TMG
Tennis-Club e.V.
Musterstraße 1, 12345 Musterstadt

Vertreten durch
Vorstand

Kontakt
E-Mail: info@tennis-club.local`,
  helpText: `### Platzreservierung
Wähle zwischen der schnellen Tagesansicht (ideal für mobil) oder der kompletten Wochenansicht. Klicke einfach auf ein freies Feld, um eine Buchung zu starten. Du kannst bis zu 4 Spieler eintragen und verfügbare Vereinsausrüstung direkt mitreservieren.

### Events & Turniere
Unter 'Events' findest du alle anstehenden Termine des Vereins. Mit nur einem Klick kannst du dich direkt an- oder abmelden.

### Interaktive Rangliste
Die Rangliste wird als Pyramide dargestellt. Du kannst Spieler fordern, die über dir stehen. Gewinnt der Herausforderer, übernimmt er den Platz des Geforderten und alle anderen Spieler rücken einen Platz nach unten.

### Vereinsmeisterschaft
Hier siehst du den aktuellen Stand der Vereinsmeisterschaft im Herren Einzel. Andere Turnierformate werden hier aktuell nicht abgebildet. Von der Gruppenphase bis zum Finale sind alle Ergebnisse live einsehbar. Das System berechnet automatisch die Tabellenstände.

### Mobil optimiert
Die gesamte Anwendung wurde für Smartphones optimiert. Du kannst deinen Platz also bequem direkt vom Court aus buchen. Nutze am besten die "Tag"-Ansicht im Dashboard für die beste Übersicht auf kleinen Bildschirmen.

- Keine App-Installation nötig
- Echtzeitsynchronisierung`,
  modules: {
    landing_page: true,
    events: true,
    ranking: true,
    guests: true,
    spielpartner: true,
    arbeitseinsaetze: false,
    league: false,
    championship: false,
  },
  navigationOrder: [
    "landing_page",
    "reservation",
    "spielpartner",
    "tournaments",
    "ranking",
    "championship",
    "league",
    "guests",
    "arbeitseinsaetze",
  ],
  unauthenticatedViewMode: 'login',
  rankingViewMode: "pyramid",
  widgetSettings: {
    defaultView: "day",
    allowViewSwitch: true,
    showHeader: false,
    courtDisplay: "all",
    widgetWidth: "wide",
    widgetHeight: "medium",
    iconShape: "round",
    customColor: "",
  },
  leagueSettings: {
    enabled: false,
    minMatchDurationMinutes: 120,
    initialRankingPoints: 100,
    participationPoints: 5,
    maxBonusPoints: 45,
    logisticSteepnessK: 0.05,
    decayPointsPerWeek: 5,
    leagues: DEFAULT_DYNAMIC_LEAGUES,
  },
  arbeitseinsaetzeSettings: {
    sollStunden: 10,
    categories: ["Platzpflege", "Reinigung", "Instandhaltung", "Veranstaltungsdienst", "Sonstiges"],
    commentsRequired: false
  },
  reservationRules: {
    maxAdvanceDays: 14,
    maxActiveBookings: 3,
    allowGuest: true,
    availableBallMachines: 1,
    guestFeePerHour: 2.5,
    guestBillingMode: 'per_player',
    maxBookingsPerDay: 2, // Default booking limit per day
    maxBookingsPerWeek: 0, // Default weekly booking limit (0 = no limit)
    bypassRestrictionsForLeagueGames: false,
    cancellationDeadlineMinutes: 30,
    maxDurationMinutesSingle: 90,
    maxDurationMinutesDouble: 120,
    maxAdvanceWeeks: 2,
    allowPastBookings: false,
    requireCoplayer: false,
    allowParticipantsToEdit: false,
    openingHours: {
      "1": { start: "08:00", end: "21:00", closed: false },
      "2": { start: "08:00", end: "21:00", closed: false },
      "3": { start: "08:00", end: "21:00", closed: false },
      "4": { start: "08:00", end: "21:00", closed: false },
      "5": { start: "08:00", end: "21:00", closed: false },
      "6": { start: "08:00", end: "21:00", closed: false },
      "0": { start: "08:00", end: "21:00", closed: false }
    }
  },
  publicCalendar: {
    enabled: false,
    showNames: false
  },
  feeSettings: {
    fee_calculation_mode: 'SIMPLE',
    simple_config: {
      rate_type: 'PER_GUEST_HOUR',
      amount_cents: 250,
    },
    advanced_config: {
      rules: [],
      default_rule: {
        type: 'PER_GUEST_HOUR',
        amount_cents: 250,
      },
    },
  },
  recurringLocks: [],
  rangeLocks: [],
  club_onboarding_settings: DEFAULT_ONBOARDING_SETTINGS,
  i18n: {
    defaultLanguage: "de",
    supportedLanguages: ["de", "en"],
    translations: {},
  }
};

// --- Hooks and Listeners ---

// --- Multi-Tenant Listeners ---

export function listenToBookings(vereinsId: string, callback: (bookings: Booking[]) => void) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/bookings`;

  // Sliding time window: Load all future bookings plus recent bookings from the last 30 days
  // Format of booking.date is 'YYYY-MM-DD'
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const minDateStr = thirtyDaysAgo.toISOString().split('T')[0];

  const q = query(
    collection(db, 'vereine', normalizedId, 'bookings'),
    where('date', '>=', minDateStr)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const data = snapshot.docs.map(d => d.data() as Booking);
      callback(data);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path, false);
    }
  );
}

export function listenToPublicBookings(vereinsId: string, type: "anonymisiert" | "klarnamen", callback: (bookings: Booking[]) => void) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const docName = type === "klarnamen" ? "public_bookings_clear" : "public_bookings";
  const path = `vereine/${normalizedId}/state/${docName}`;
  return onSnapshot(
    doc(db, 'vereine', normalizedId, 'state', docName),
    (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data().bookings || [];
        callback(data as Booking[]);
      } else {
        callback([]);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path, false);
    }
  );
}

export function listenToTournaments(vereinsId: string, callback: (t: Tournament[]) => void) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/tournaments`;
  return onSnapshot(
    collection(db, 'vereine', normalizedId, 'tournaments'),
    (snapshot) => {
      const data = snapshot.docs.map(d => d.data() as Tournament);
      
      const now = new Date();
      const purgedData = data.filter(t => {
        if (t.deletedAt) {
          const deletedTime = new Date(t.deletedAt);
          const daysDiff = (now.getTime() - deletedTime.getTime()) / (1000 * 3600 * 24);
          if (daysDiff > 30) {
            deleteTournament(normalizedId, t.id).catch(console.error);
            return false;
          }
        }
        return true;
      });

      callback(purgedData);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path, false);
    }
  );
}

export async function getVereinsIdByPublicToken(token: string): Promise<string | null> {
  try {
    const trimmedToken = token.trim();
    if (!trimmedToken) return null;

    // 1. Query by publicCalendar.token
    const q = query(collection(db, 'vereine'), where('publicCalendar.token', '==', trimmedToken));
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      return snapshot.docs[0].id;
    }

    // 2. Fallback check: direct document ID lookup (e.g. sv-neuhausen)
    const normalizedId = getNormalizedVereinsId(trimmedToken);
    const clubRef = doc(db, 'vereine', normalizedId);
    const clubSnap = await getDoc(clubRef);
    if (clubSnap.exists()) {
      return clubSnap.id;
    }

    return null;
  } catch (error) {
    console.error("Error fetching vereinsId by token:", error);
    return null;
  }
}

export function parseClubSettingsData(normalizedId: string, data?: any): ClubSettings {
  const isNeuhausen = normalizedId.includes("neuhausen");
  const isFurth = normalizedId.includes("furth");
  const isSportsgeist = normalizedId.includes("sportsgeist");

  if (data) {
    const defaultClubLoginLogo = isNeuhausen
      ? "/images/wappen_svn_login.png"
      : isFurth
      ? "/images/wappen_djk_furth_login.png"
      : isSportsgeist
      ? "/images/wappen_tc_sportsgeist_login.png"
      : DEFAULT_SETTINGS.logoUrl;

    const resolvedLogo = data.customLogoUrl || data.logoUrl || defaultClubLoginLogo;
    const resolvedHeaderLogo = data.customHeaderLogoUrl || data.headerLogoUrl || resolvedLogo || (isNeuhausen ? DEFAULT_SETTINGS.headerLogoUrl : "");
    const resolvedClubName = data.clubName || data.vereinsName || (isNeuhausen ? "SV Neuhausen" : isFurth ? "DJK Furth" : isSportsgeist ? "TC Sportsgeist" : DEFAULT_SETTINGS.clubName);

    const defaultBannerImg = isNeuhausen ? DEFAULT_SETTINGS.bannerUrl : "";
    const defaultLoginBannerImg = isNeuhausen ? (DEFAULT_SETTINGS.loginBannerUrl || DEFAULT_SETTINGS.bannerUrl) : "";

    const useDefaultBanner = data.useDefaultBanner !== undefined
      ? Boolean(data.useDefaultBanner)
      : isNeuhausen
      ? Boolean(!data.bannerUrl || data.bannerUrl === DEFAULT_SETTINGS.bannerUrl)
      : Boolean(!data.customBannerUrl && !data.bannerUrl);

    const useDefaultLoginBanner = data.useDefaultLoginBanner !== undefined
      ? Boolean(data.useDefaultLoginBanner)
      : isNeuhausen
      ? Boolean(
          !data.loginBannerUrl ||
          data.loginBannerUrl === defaultLoginBannerImg ||
          data.loginBannerUrl === DEFAULT_SETTINGS.bannerUrl
        )
      : Boolean(!data.customLoginBannerUrl && !data.loginBannerUrl);

    const defaultBannerType = data.bannerType || (isNeuhausen ? "image" : "gradient");
    const defaultBannerColor = data.bannerColor || data.primaryColor || (isFurth ? "#003366" : isSportsgeist ? "#1e3a8a" : "#1b4332");
    const defaultBannerGradStart = data.bannerGradientStart || data.primaryColor || defaultBannerColor;
    const defaultBannerGradEnd = data.bannerGradientEnd || data.accentColor || (isFurth ? "#1e40af" : isSportsgeist ? "#3b82f6" : "#2d6a4f");

    const resolvedBanner = useDefaultBanner
      ? defaultBannerImg
      : (data.customBannerUrl || data.bannerUrl || defaultBannerImg);

    const resolvedLoginBanner = useDefaultLoginBanner
      ? defaultLoginBannerImg
      : (data.customLoginBannerUrl || data.loginBannerUrl || defaultLoginBannerImg);

    const resolvedLeague = data.modules?.league !== undefined
      ? data.modules.league === true
      : (data.enableLeague !== undefined
      ? data.enableLeague === true
      : (data.modules?.liga !== undefined
      ? data.modules.liga === true
      : DEFAULT_SETTINGS.modules.league === true));

    return {
      ...DEFAULT_SETTINGS,
      ...data,
      logoUrl: resolvedLogo,
      headerLogoUrl: resolvedHeaderLogo,
      clubName: resolvedClubName,
      headerFontFamily: data.headerFontFamily || (isNeuhausen ? "sans" : "serif"),
      bannerType: defaultBannerType,
      bannerColor: defaultBannerColor,
      bannerGradientStart: defaultBannerGradStart,
      bannerGradientEnd: defaultBannerGradEnd,
      useDefaultBanner,
      useDefaultLoginBanner,
      bannerUrl: resolvedBanner,
      loginBannerUrl: resolvedLoginBanner,
      customBannerUrl: data.customBannerUrl || (data.bannerUrl && data.bannerUrl !== defaultBannerImg ? data.bannerUrl : "") || "",
      customLoginBannerUrl: data.customLoginBannerUrl || (data.loginBannerUrl && data.loginBannerUrl !== defaultLoginBannerImg ? data.loginBannerUrl : "") || "",
      enableLeague: resolvedLeague,
      modules: {
        ...DEFAULT_SETTINGS.modules,
        ...(data.modules || {}),
        league: resolvedLeague,
      },
      reservationRules: {
        ...DEFAULT_SETTINGS.reservationRules,
        ...(data.reservationRules || {})
      },
      club_onboarding_settings: {
        ...DEFAULT_ONBOARDING_SETTINGS,
        ...(data.club_onboarding_settings || {}),
        field_birthdate: data.club_onboarding_settings?.field_birthdate || data.club_onboarding_settings?.field_demographics || DEFAULT_ONBOARDING_SETTINGS.field_birthdate,
        field_gender: data.club_onboarding_settings?.field_gender || data.club_onboarding_settings?.field_demographics || DEFAULT_ONBOARDING_SETTINGS.field_gender
      },
      recurringLocks: data.recurringLocks || [],
      rangeLocks: data.rangeLocks || [],
      navigationOrder: (() => {
        const raw = Array.isArray(data.navigationOrder) && data.navigationOrder.length > 0
          ? data.navigationOrder
          : (DEFAULT_SETTINGS.navigationOrder || []);
        const res = [...raw];
        for (const dId of (DEFAULT_SETTINGS.navigationOrder || [])) {
          if (!res.includes(dId)) {
            res.push(dId);
          }
        }
        return res;
      })(),
    };
  }

  const resolvedClubName = normalizedId === 'djk-furth' ? 'DJK Furth' : (isNeuhausen ? 'SV Neuhausen' : isSportsgeist ? 'TC Sportsgeist' : 'Tennis Club');
  const defaultClubLoginLogo = isNeuhausen
    ? "/images/wappen_svn_login.png"
    : isFurth
    ? "/images/wappen_djk_furth_login.png"
    : isSportsgeist
    ? "/images/wappen_tc_sportsgeist_login.png"
    : DEFAULT_SETTINGS.logoUrl;

  const defaultBannerType = isNeuhausen ? "image" : "gradient";
  const defaultBannerColor = isFurth ? "#003366" : isSportsgeist ? "#1e3a8a" : "#1b4332";
  const defaultBannerGradEnd = isFurth ? "#1e40af" : isSportsgeist ? "#3b82f6" : "#2d6a4f";

  return {
    ...DEFAULT_SETTINGS,
    clubName: resolvedClubName,
    vereinsName: resolvedClubName,
    vereinsId: normalizedId,
    logoUrl: defaultClubLoginLogo,
    headerLogoUrl: isNeuhausen ? DEFAULT_SETTINGS.headerLogoUrl : defaultClubLoginLogo,
    headerFontFamily: isNeuhausen ? "sans" : "serif",
    bannerType: defaultBannerType,
    bannerColor: defaultBannerColor,
    bannerGradientStart: defaultBannerColor,
    bannerGradientEnd: defaultBannerGradEnd,
    bannerUrl: isNeuhausen ? DEFAULT_SETTINGS.bannerUrl : "",
    loginBannerUrl: isNeuhausen ? DEFAULT_SETTINGS.loginBannerUrl : "",
    useDefaultBanner: isNeuhausen,
    useDefaultLoginBanner: isNeuhausen,
    courts: ["Platz 1", "Platz 2"],
    aktiv: true,
    websiteUrl: isNeuhausen ? "https://www.svneuhausen1947.de/tennis" : "",
    hideWebsiteLink: !isNeuhausen,
    welcomeMessage: `Herzlich willkommen im modernisierten Reservierungssystem des ${resolvedClubName}! Organisiere deine Matches jetzt noch einfacher und behalte alle Events und Ranglisten stets im Blick.`,
    impressum: isNeuhausen ? DEFAULT_SETTINGS.impressum : `Angaben gemäß § 5 TMG\n${resolvedClubName}\n\nKontakt\nE-Mail: info@system.local`
  } as any;
}

export async function fetchClubSettings(vereinsId: string): Promise<ClubSettings> {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  try {
    const docSnap = await getDoc(doc(db, 'vereine', normalizedId));
    if (docSnap.exists()) {
      return parseClubSettingsData(normalizedId, docSnap.data());
    }
  } catch (err) {
    console.warn("fetchClubSettings warning:", err);
  }
  return parseClubSettingsData(normalizedId);
}

export function listenToSettings(vereinsId: string, callback: (s: ClubSettings) => void) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}`;
  return onSnapshot(
    doc(db, 'vereine', normalizedId),
    (docSnap) => {
      callback(parseClubSettingsData(normalizedId, docSnap.exists() ? docSnap.data() : undefined));
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path, false);
      callback(parseClubSettingsData(normalizedId));
    }
  );
}

export function listenToRankings(vereinsId: string, callback: (r: RankingState) => void) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/state/rankings`;
  return onSnapshot(
    doc(db, 'vereine', normalizedId, 'state', 'rankings'),
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (!data.categories) {
          const migratedCategories = [];
          if (data.herren) migratedCategories.push({ id: 'herren', ...data.herren });
          if (data.damen) migratedCategories.push({ id: 'damen', ...data.damen });
          if (data.jugend) migratedCategories.push({ id: 'jugend', ...data.jugend });
          
          callback({ categories: migratedCategories });
        } else {
          callback(data as RankingState);
        }
      } else {
        callback({
          categories: [
            { id: 'herren', name: 'Herren', entries: [] },
            { id: 'damen', name: 'Damen', entries: [] },
            { id: 'jugend', name: 'Jugend', entries: [] }
          ]
        } as RankingState);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path, false);
      callback({
        categories: [
          { id: 'herren', name: 'Herren', entries: [] },
          { id: 'damen', name: 'Damen', entries: [] },
          { id: 'jugend', name: 'Jugend', entries: [] }
        ]
      } as RankingState);
    }
  );
}

export function listenToUsers(vereinsId: string, callback: (u: Record<string, User>) => void) {
  if (!vereinsId || !String(vereinsId).trim()) {
    callback({});
    return () => {};
  }
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const canonicalId = getCanonicalClubId(normalizedId);
  const path = 'users';

  const tenantDocs = new Map<string, any>();
  const clubDocs = new Map<string, any>();
  const canonicalClubDocs = new Map<string, any>();

  const computeDocPriority = (dId: string, docData: any): number => {
    let score = 0;
    if (auth.currentUser?.uid && dId === auth.currentUser.uid) score += 100;
    if (!(docData.onboarding_pending ?? docData.onboardingPending ?? docData.onboardingRequired)) score += 20;
    if (docData.avatarUrl) score += 10;
    if (docData.avatarIcon && docData.avatarIcon !== 'initials') score += 5;
    if (docData.avatarColor) score += 2;
    return score;
  };

  const emitMerged = () => {
    const mergedDocs = new Map<string, any>();
    tenantDocs.forEach((docData, id) => mergedDocs.set(id, docData));
    clubDocs.forEach((docData, id) => mergedDocs.set(id, docData));
    canonicalClubDocs.forEach((docData, id) => mergedDocs.set(id, docData));

    const data: Record<string, User> = {};
    const docMeta: Record<string, { score: number; updatedAt: string; isAuthUid: boolean }> = {};

    mergedDocs.forEach((docData, dId) => {
      if (!isUserAuthorizedForTenant(docData, normalizedId)) return;

      const username = docData.username || docData.name;
      if (!username) return;
      const key = username.toLowerCase().replace(/\s/g, '');
      const updatedAt = typeof docData.updatedAt === 'string' ? docData.updatedAt : '';
      const isAuthUid = !!(auth.currentUser?.uid && dId === auth.currentUser.uid);
      const score = computeDocPriority(dId, docData);

      if (data[key]) {
        const existingMeta = docMeta[key];
        if (existingMeta.isAuthUid && !isAuthUid) {
          return;
        }
        if (!(isAuthUid && !existingMeta.isAuthUid)) {
          const isFresherTimestamp = updatedAt && (!existingMeta.updatedAt || updatedAt > existingMeta.updatedAt);
          const isSameOrNoTimestamp = !updatedAt && !existingMeta.updatedAt;
          if (!isFresherTimestamp && (existingMeta.updatedAt > updatedAt || (isSameOrNoTimestamp && existingMeta.score >= score) || (updatedAt === existingMeta.updatedAt && existingMeta.score >= score))) {
            return;
          }
        }
      }

      const userClubs = getUserClubs(docData);
      const matchingClub = userClubs.find((c) => getCanonicalClubId(c.vereinsId || c.id) === canonicalId);
      const rawRole = (matchingClub?.role || docData.role || '').toString().toLowerCase();
      let resolvedRole: Role = Role.MITGLIED;
      if (rawRole === 'admin' || rawRole === Role.ADMIN) {
        resolvedRole = Role.ADMIN;
      } else if (
        (rawRole === 'super-admin' || rawRole === Role.SUPER_ADMIN || rawRole === 'superadmin') &&
        (normalizedId === 'super-admin' || normalizedId === 'system' || dId === 'superadmin' || key === 'superadmin')
      ) {
        resolvedRole = Role.SUPER_ADMIN;
      } else {
        resolvedRole = Role.MITGLIED;
      }

      docMeta[key] = { score, updatedAt, isAuthUid };
      data[key] = {
        id: dId,
        name: username,
        role: resolvedRole,
        vereinsId: docData.tenantId || docData.vereinsId || normalizedId,
        clubs: userClubs.length > 0 ? userClubs : [{ vereinsId: normalizedId, clubName: normalizedId, role: resolvedRole }],
        password: '',
        hasPassword: !!(docData.passwordHash || docData.password || docData.passwort),
        klarname: `${docData.firstName || ''} ${docData.lastName || ''}`.trim() || docData.klarname || username,
        firstName: docData.firstName || '',
        lastName: docData.lastName || '',
        email: docData.email || '',
        phone: docData.phone || docData.telefon || '',
        gender: (docData.gender || docData.geschlecht || 'm') as Gender,
        showContactInfo: docData.showContactInfo !== undefined ? !!docData.showContactInfo : (docData.kontaktfreigabe !== undefined ? !!docData.kontaktfreigabe : true),
        isSuspended: !!docData.isSuspended,
        hauptAdmin: !!docData.hauptAdmin,
        createdAt: docData.createdAt || new Date().toISOString(),
        showAiAssistant: docData.showAiAssistant !== false,
        onboarding_pending: !!(docData.onboarding_pending ?? docData.onboardingPending ?? docData.onboardingRequired),
        onboardingPending: !!(docData.onboarding_pending ?? docData.onboardingPending ?? docData.onboardingRequired),
        birthDate: docData.birthDate || null,
        avatarUrl: docData.avatarUrl || null,
        avatarIcon: docData.avatarIcon || null,
        avatarColor: docData.avatarColor || null,
        is_placeholder_email: docData.is_placeholder_email !== undefined 
          ? !!docData.is_placeholder_email 
          : (!!docData.email && docData.email.startsWith('no-email.') && docData.email.endsWith('@internal.app'))
      };
    });
    callback(data);
  };

  const unsubs: Array<() => void> = [];

  const qTenant = query(collection(db, 'users'), where('tenantId', '==', normalizedId));
  unsubs.push(
    onSnapshot(qTenant, (snapshot) => {
      tenantDocs.clear();
      snapshot.docs.forEach((d) => tenantDocs.set(d.id, d.data()));
      emitMerged();
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, path, false);
      tenantDocs.clear();
      emitMerged();
    })
  );

  const qClubs = query(collection(db, 'users'), where('clubIds', 'array-contains', normalizedId));
  unsubs.push(
    onSnapshot(qClubs, (snapshot) => {
      clubDocs.clear();
      snapshot.docs.forEach((d) => clubDocs.set(d.id, d.data()));
      emitMerged();
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, path, false);
      clubDocs.clear();
      emitMerged();
    })
  );

  if (canonicalId && canonicalId !== normalizedId) {
    const qCanonicalClubs = query(collection(db, 'users'), where('clubIds', 'array-contains', canonicalId));
    unsubs.push(
      onSnapshot(qCanonicalClubs, (snapshot) => {
        canonicalClubDocs.clear();
        snapshot.docs.forEach((d) => canonicalClubDocs.set(d.id, d.data()));
        emitMerged();
      }, (err) => {
        handleFirestoreError(err, OperationType.LIST, path, false);
        canonicalClubDocs.clear();
        emitMerged();
      })
    );
  }

  return () => {
    unsubs.forEach((fn) => fn());
  };
}

// --- Multi-Tenant Writers ---

export async function saveBooking(vereinsId: string, booking: Booking) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const finalId = `slot_${booking.date}_${booking.time.replace(':', '-')}_${booking.court.replace(/\s+/g, '_')}`;
  const docRef = doc(db, 'vereine', normalizedId, 'bookings', finalId);
  const cleanBooking = deepCleanUndefined(booking);

  try {
    await runTransaction(db, async (transaction) => {
      const docSnap = await transaction.get(docRef);
      if (docSnap.exists()) {
        const existingData = docSnap.data() as Booking;

        // Spezialbehandlung für Platz-Sperren:
        if (booking.isLocked) {
          // Falls der Zeitslot regulär von einem Mitglied gebucht ist, bleibt die Buchung des Mitglieds erhalten (nicht überschreiben & kein Fehler)
          if (!existingData.isLocked) {
            console.info(`[saveBooking] Zeitslot am ${booking.date} um ${booking.time} Uhr auf ${booking.court} ist bereits regulär gebucht. Sperre überspringt diesen Slot.`);
            return;
          }
          // Falls der Zeitslot bereits eine Sperre ist, darf der Admin diese Sperre aktualisieren/überschreiben
          transaction.set(docRef, { ...cleanBooking, id: finalId });
          return;
        }

        const isSameId = booking.id === finalId || booking.id === existingData.id;
        const isEditingThisBooking =
          booking.editingBookingId === existingData.id ||
          booking.editingBookingId === finalId;
        const isSameGroup =
          !!booking.group_token &&
          !!existingData.group_token &&
          booking.group_token === existingData.group_token;
        const isOwner =
          (!!booking.bookedBy && !!existingData.bookedBy && booking.bookedBy === existingData.bookedBy) ||
          (!!booking.userId && !!existingData.userId && booking.userId === existingData.userId) ||
          (!!booking.userId && !!existingData.bookedBy && booking.userId === existingData.bookedBy) ||
          (!!booking.bookedBy && !!existingData.userId && booking.bookedBy === existingData.userId) ||
          (!!booking.createdBy && !!existingData.createdBy && booking.createdBy === existingData.createdBy);
        const isPrivileged =
          booking.actionPerformedBy === 'superadmin' ||
          !!booking.impersonatedBy;

        const isAllowedUpdate = isSameId || isEditingThisBooking || isSameGroup || isOwner || isPrivileged;

        if (!isAllowedUpdate) {
          throw new Error(`Besetzt: Der Zeitslot am ${booking.date} um ${booking.time} Uhr auf ${booking.court} ist bereits von einem anderen Mitglied gebucht oder gesperrt.`);
        }
      }
      transaction.set(docRef, { ...cleanBooking, id: finalId });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `vereine/${normalizedId}/bookings/${finalId}`);
  }
}

export async function saveBookingsAtomic(
  vereinsId: string,
  bookingsToSave: Booking[],
  idsToDelete?: string[]
): Promise<void> {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const uniqueById = new Map<string, { finalId: string; booking: Booking; cleanBooking: any }>();

  for (const booking of bookingsToSave || []) {
    const finalId = `slot_${booking.date}_${booking.time.replace(':', '-')}_${booking.court.replace(/\s+/g, '_')}`;
    uniqueById.set(finalId, {
      finalId,
      booking,
      cleanBooking: deepCleanUndefined(booking),
    });
  }

  const targetItems = Array.from(uniqueById.values()).map((item) => ({
    ...item,
    docRef: doc(db, 'vereine', normalizedId, 'bookings', item.finalId),
  }));

  const idsToDeleteSet = new Set((idsToDelete || []).filter(Boolean));
  if (targetItems.length === 0 && idsToDeleteSet.size === 0) return;

  try {
    await runTransaction(db, async (transaction) => {
      // Firestore requirement: execute all transaction.get calls before any writes
      const snaps = await Promise.all(
        targetItems.map((item) => transaction.get(item.docRef))
      );

      const slotsToWrite: Array<{ finalId: string; docRef: any; cleanBooking: any }> = [];
      const writtenIds = new Set<string>();

      for (let i = 0; i < targetItems.length; i++) {
        const item = targetItems[i];
        const docSnap = snaps[i];

        if (docSnap.exists()) {
          const existingData = docSnap.data() as Booking;

          if (item.booking.isLocked) {
            if (!existingData.isLocked) {
              console.info(
                `[saveBookingsAtomic] Zeitslot am ${item.booking.date} um ${item.booking.time} Uhr auf ${item.booking.court} ist bereits regulär gebucht. Sperre überspringt diesen Slot.`
              );
              continue;
            }
            slotsToWrite.push({
              finalId: item.finalId,
              docRef: item.docRef,
              cleanBooking: item.cleanBooking,
            });
            writtenIds.add(item.finalId);
            continue;
          }

          const isSameId = item.booking.id === item.finalId || item.booking.id === existingData.id;
          const isEditingThisBooking =
            item.booking.editingBookingId === existingData.id ||
            item.booking.editingBookingId === item.finalId;
          const isSameGroup =
            !!item.booking.group_token &&
            !!existingData.group_token &&
            item.booking.group_token === existingData.group_token;
          const isOwner =
            (!!item.booking.bookedBy && !!existingData.bookedBy && item.booking.bookedBy === existingData.bookedBy) ||
            (!!item.booking.userId && !!existingData.userId && item.booking.userId === existingData.userId) ||
            (!!item.booking.userId && !!existingData.bookedBy && item.booking.userId === existingData.bookedBy) ||
            (!!item.booking.bookedBy && !!existingData.userId && item.booking.bookedBy === existingData.userId) ||
            (!!item.booking.createdBy && !!existingData.createdBy && item.booking.createdBy === existingData.createdBy);
          const isPrivileged =
            item.booking.actionPerformedBy === 'superadmin' ||
            !!item.booking.impersonatedBy;
          const isExplicitlyReplacing = idsToDeleteSet.has(item.finalId);

          const isAllowedUpdate =
            isSameId || isEditingThisBooking || isSameGroup || isOwner || isPrivileged || isExplicitlyReplacing;

          if (!isAllowedUpdate) {
            throw new Error(
              `Besetzt: Der Zeitslot am ${item.booking.date} um ${item.booking.time} Uhr auf ${item.booking.court} ist bereits von einem anderen Mitglied gebucht oder gesperrt.`
            );
          }
        }

        slotsToWrite.push({
          finalId: item.finalId,
          docRef: item.docRef,
          cleanBooking: item.cleanBooking,
        });
        writtenIds.add(item.finalId);
      }

      for (const slot of slotsToWrite) {
        transaction.set(slot.docRef, { ...slot.cleanBooking, id: slot.finalId });
      }

      for (const delId of idsToDeleteSet) {
        if (!writtenIds.has(delId)) {
          transaction.delete(doc(db, 'vereine', normalizedId, 'bookings', delId));
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `vereine/${normalizedId}/bookings/batch`);
  }
}

export async function deleteBooking(vereinsId: string, bookingId: string) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/bookings/${bookingId}`;
  try {
    await deleteDoc(doc(db, 'vereine', normalizedId, 'bookings', bookingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteBookingsBatch(vereinsId: string, bookingIds: string[]) {
  if (!bookingIds || bookingIds.length === 0) return;
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const uniqueIds = Array.from(new Set(bookingIds)).filter(Boolean);

  const BATCH_SIZE = 400;
  for (let i = 0; i < uniqueIds.length; i += BATCH_SIZE) {
    const chunk = uniqueIds.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);
    for (const bId of chunk) {
      batch.delete(doc(db, 'vereine', normalizedId, 'bookings', bId));
    }
    await batch.commit();
  }
}

export async function saveLockRangeBatch(
  vereinsId: string,
  bookingsToSave: Booking[],
  idsToDelete?: string[]
): Promise<string[]> {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const uniqueById = new Map<string, Booking>();
  for (const booking of bookingsToSave || []) {
    const finalId = `slot_${booking.date}_${booking.time.replace(':', '-')}_${booking.court.replace(/\s+/g, '_')}`;
    uniqueById.set(finalId, booking);
  }
  const dedupedBookings = Array.from(uniqueById.entries());
  const uniqueDeleteIds = Array.from(new Set((idsToDelete || []).filter(Boolean)));

  if (dedupedBookings.length === 0 && uniqueDeleteIds.length === 0) {
    return [];
  }

  // Check existing docs in parallel to safely preserve regular member bookings
  const checks = await Promise.all(
    dedupedBookings.map(async ([finalId, booking]) => {
      const docRef = doc(db, 'vereine', normalizedId, 'bookings', finalId);
      try {
        const snap = await getDoc(docRef);
        return { booking, finalId, docRef, exists: snap.exists(), data: snap.exists() ? (snap.data() as Booking) : null };
      } catch (e) {
        return { booking, finalId, docRef, exists: false, data: null };
      }
    })
  );

  const skippedIds: string[] = [];
  const writtenIds = new Set<string>();
  const ops: Array<{ type: 'set' | 'delete'; docRef: any; data?: any }> = [];

  for (const item of checks) {
    if (item.exists && item.data && !item.data.isLocked) {
      console.info(`[saveLockRangeBatch] Zeitslot am ${item.booking.date} um ${item.booking.time} Uhr auf ${item.booking.court} ist bereits regulär gebucht. Überspringe Slot.`);
      skippedIds.push(item.finalId);
      continue;
    }
    const cleanBooking = deepCleanUndefined({ ...item.booking, id: item.finalId });
    ops.push({ type: 'set', docRef: item.docRef, data: cleanBooking });
    writtenIds.add(item.finalId);
  }

  for (const delId of uniqueDeleteIds) {
    if (!writtenIds.has(delId)) {
      ops.push({ type: 'delete', docRef: doc(db, 'vereine', normalizedId, 'bookings', delId) });
    }
  }

  const BATCH_SIZE = 400;
  for (let i = 0; i < ops.length; i += BATCH_SIZE) {
    const chunk = ops.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'set') {
        batch.set(op.docRef, op.data);
      } else {
        batch.delete(op.docRef);
      }
    }
    await batch.commit();
  }

  return skippedIds;
}

export async function updateBookingPaidStatus(
  vereinsId: string,
  bookingId: string,
  isPaid: boolean,
  paidDate?: string | null
) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/bookings/${bookingId}`;
  try {
    const docRef = doc(db, 'vereine', normalizedId, 'bookings', bookingId);
    const updateData: any = { isPaid };
    if (isPaid) {
      updateData.paidDate =
        paidDate !== undefined
          ? paidDate
          : new Date().toISOString().split('T')[0];
    } else {
      updateData.paidDate = null;
    }
    await updateDoc(docRef, updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateBookingPaidDate(
  vereinsId: string,
  bookingId: string,
  paidDate: string | null
) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/bookings/${bookingId}`;
  try {
    const docRef = doc(db, 'vereine', normalizedId, 'bookings', bookingId);
    await updateDoc(docRef, { paidDate: paidDate || null });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePublicBookings(
  vereinsId: string,
  anonymizedList: any[],
  silentPermissionError: boolean = false
) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/state/public_bookings`;
  try {
    await setDoc(doc(db, 'vereine', normalizedId, 'state', 'public_bookings'), { bookings: anonymizedList });
  } catch (error: any) {
    const code = String(error?.code || '');
    const msg = String(error?.message || '');
    if (silentPermissionError && (code === 'permission-denied' || msg.includes('Missing or insufficient permissions'))) {
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveClearBookings(
  vereinsId: string,
  clearList: any[],
  silentPermissionError: boolean = false
) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/state/public_bookings_clear`;
  try {
    await setDoc(doc(db, 'vereine', normalizedId, 'state', 'public_bookings_clear'), { bookings: clearList });
  } catch (error: any) {
    const code = String(error?.code || '');
    const msg = String(error?.message || '');
    if (silentPermissionError && (code === 'permission-denied' || msg.includes('Missing or insufficient permissions'))) {
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function prepareTournamentSave(data: any): any {
  const result: any = {
    id: String(data.id || ''),
    title: String(data.title || '').trim(),
    participants: Array.isArray(data.participants) ? data.participants : [],
    auditLog: Array.isArray(data.auditLog) ? data.auditLog : [],
    hideExpired: typeof data.hideExpired === 'boolean' ? data.hideExpired : false,
    allowComment: typeof data.allowComment === 'boolean' ? data.allowComment : false,
    isRegistrationBlocked: typeof data.isRegistrationBlocked === 'boolean' ? data.isRegistrationBlocked : false,
  };
  if (data.date && typeof data.date === 'string' && data.date.trim()) {
    result.date = data.date.trim();
  }
  if (data.startTime && typeof data.startTime === 'string' && data.startTime.trim()) {
    result.startTime = data.startTime.trim();
  }
  if (data.endTime && typeof data.endTime === 'string' && data.endTime.trim()) {
    result.endTime = data.endTime.trim();
  }
  if (data.description && typeof data.description === 'string' && data.description.trim()) {
    result.description = data.description.trim();
  }
  if (data.registrationStart && typeof data.registrationStart === 'string' && data.registrationStart.trim()) {
    result.registrationStart = data.registrationStart.trim();
  }
  if (data.registrationEnd && typeof data.registrationEnd === 'string' && data.registrationEnd.trim()) {
    result.registrationEnd = data.registrationEnd.trim();
  }
  if (data.deregistrationStart && typeof data.deregistrationStart === 'string' && data.deregistrationStart.trim()) {
    result.deregistrationStart = data.deregistrationStart.trim();
  }
  if (data.deregistrationEnd && typeof data.deregistrationEnd === 'string' && data.deregistrationEnd.trim()) {
    result.deregistrationEnd = data.deregistrationEnd.trim();
  }
  if (typeof data.maxParticipants === 'number' && Number.isInteger(data.maxParticipants) && data.maxParticipants > 0) {
    result.maxParticipants = data.maxParticipants;
  }
  if (data.registrationComments && typeof data.registrationComments === 'object' && !Array.isArray(data.registrationComments)) {
    result.registrationComments = data.registrationComments;
  }
  if (data.deletedAt && typeof data.deletedAt === 'string' && data.deletedAt.trim()) {
    result.deletedAt = data.deletedAt.trim();
  }
  if (typeof data.isPoll === 'boolean') {
    result.isPoll = data.isPoll;
  }
  if (data.pollStatus && typeof data.pollStatus === 'string') {
    result.pollStatus = data.pollStatus;
  }
  if (typeof data.allowMaybe === 'boolean') {
    result.allowMaybe = data.allowMaybe;
  }
  if (Array.isArray(data.proposedDates)) {
    result.proposedDates = data.proposedDates;
  }
  if (data.pollVotes && typeof data.pollVotes === 'object' && !Array.isArray(data.pollVotes)) {
    result.pollVotes = data.pollVotes;
  }
  if (data.finalizedDateId && typeof data.finalizedDateId === 'string' && data.finalizedDateId.trim()) {
    result.finalizedDateId = data.finalizedDateId.trim();
  }
  return result;
}

export function prepareTournamentUpdate(updates: any): any {
  const result: any = {};
  for (const [k, v] of Object.entries(updates)) {
    if (k === 'title') {
      if (typeof v === 'string' && v.trim()) {
        result.title = v.trim();
      }
    } else if (k === 'hideExpired' || k === 'allowComment' || k === 'isRegistrationBlocked' || k === 'isPoll' || k === 'allowMaybe') {
      result[k] = Boolean(v);
    } else if (k === 'maxParticipants') {
      const num = typeof v === 'string' ? parseInt(v, 10) : Number(v);
      result.maxParticipants = (Number.isInteger(num) && num > 0) ? num : deleteField();
    } else if (['date', 'startTime', 'endTime', 'description', 'registrationStart', 'registrationEnd', 'deregistrationStart', 'deregistrationEnd'].includes(k)) {
      if (typeof v === 'string' && v.trim()) {
        result[k] = v.trim();
      } else {
        result[k] = deleteField();
      }
    } else if (k === 'deletedAt') {
      result.deletedAt = (typeof v === 'string' && v.trim()) ? v.trim() : deleteField();
    } else if (k === 'participants') {
      result.participants = Array.isArray(v) ? v : [];
    } else if (k === 'auditLog') {
      result.auditLog = Array.isArray(v) ? v : [];
    } else if (k === 'registrationComments') {
      result.registrationComments = (v && typeof v === 'object' && !Array.isArray(v)) ? v : deleteField();
    } else if (k === 'pollStatus') {
      result.pollStatus = (typeof v === 'string' && v.trim()) ? v.trim() : deleteField();
    } else if (k === 'proposedDates') {
      result.proposedDates = Array.isArray(v) ? v : deleteField();
    } else if (k === 'pollVotes') {
      result.pollVotes = (v && typeof v === 'object' && !Array.isArray(v)) ? v : deleteField();
    } else if (k === 'finalizedDateId') {
      result.finalizedDateId = (typeof v === 'string' && v.trim()) ? v.trim() : deleteField();
    } else if (v !== undefined) {
      result[k] = v === null ? deleteField() : v;
    }
  }
  return result;
}

export async function saveTournament(vereinsId: string, tournament: Tournament) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const cleaned = prepareTournamentSave(tournament);
  const path = `vereine/${normalizedId}/tournaments/${cleaned.id}`;
  try {
    await setDoc(doc(db, 'vereine', normalizedId, 'tournaments', cleaned.id), cleaned);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateTournament(vereinsId: string, tournamentId: string, updates: Partial<Tournament>) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const cleaned = prepareTournamentUpdate(updates);
  const path = `vereine/${normalizedId}/tournaments/${tournamentId}`;
  try {
    await updateDoc(doc(db, 'vereine', normalizedId, 'tournaments', tournamentId), cleaned);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteTournament(vereinsId: string, id: string) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/tournaments/${id}`;
  try {
    await deleteDoc(doc(db, 'vereine', normalizedId, 'tournaments', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSettings(vereinsId: string, settings: ClubSettings) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const cleanSettings = deepCleanUndefined(settings);
  const path = `vereine/${normalizedId}`;
  const leagueVal = cleanSettings.modules?.league === true;
  try {
    await setDoc(doc(db, 'vereine', normalizedId), {
      ...cleanSettings,
      vereinsId: normalizedId,
      vereinsName: cleanSettings.clubName || normalizedId,
      enableLeague: leagueVal,
      modules: {
        ...(cleanSettings.modules || {}),
        league: leagueVal,
      },
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveRankings(vereinsId: string, rankings: RankingState) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/state/rankings`;
  try {
    await setDoc(doc(db, 'vereine', normalizedId, 'state', 'rankings'), rankings);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function isUsernameTakenGlobally(username: string, excludeUserId?: string): Promise<boolean> {
  const normalizedUsername = normalizeLoginUsername(username);
  if (!normalizedUsername) return false;

  // 1. Check global /usernames reservation index
  try {
    const regSnap = await getDoc(doc(db, 'usernames', normalizedUsername));
    if (regSnap.exists()) {
      const regUserId = String(regSnap.data()?.userId || '');
      if (regUserId && (!excludeUserId || regUserId !== excludeUserId)) {
        return true;
      }
    }
  } catch (err) {
    console.warn('[isUsernameTakenGlobally] Registry check fallback:', err);
  }

  // 2. Always cross-check raw /users docs (catches unindexed legacy docs)
  const [snapUsername, snapName] = await Promise.all([
    getDocs(query(collection(db, 'users'), where('username', '==', normalizedUsername))),
    getDocs(query(collection(db, 'users'), where('name', '==', normalizedUsername))),
  ]);
  const allDocs = new Map<string, any>();
  snapUsername.docs.forEach(d => allDocs.set(d.id, d.data()));
  snapName.docs.forEach(d => allDocs.set(d.id, d.data()));
  if (allDocs.size === 0) return false;
  if (!excludeUserId) return true;
  return Array.from(allDocs.keys()).some(id => id !== excludeUserId);
}

export async function saveUser(vereinsId: string, user: User) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const normalizedUsername = normalizeLoginUsername(user.name);
  if (!normalizedUsername) {
    throw new Error('Ein gültiger Benutzername ist erforderlich.');
  }

  let docId = '';
  let existingData: any = {};
  let previousUsername = '';

  if (user.id) {
    const userDocRef = doc(db, 'users', user.id);
    let directDoc: any = null;
    try {
      directDoc = await getDocFromCache(userDocRef);
    } catch {
      directDoc = null;
    }
    if (!directDoc || !directDoc.exists()) {
      directDoc = await getDoc(userDocRef);
    }
    if (directDoc && directDoc.exists()) {
      docId = user.id;
      existingData = directDoc.data();
      previousUsername = normalizeLoginUsername(existingData.username || existingData.name || '');
    }
  }

  if (!docId) {
    // New user creation: check global uniqueness across ALL clubs and raw docs
    const takenGlobally = await isUsernameTakenGlobally(normalizedUsername);
    if (takenGlobally) {
      throw new Error(
        `Der Benutzername "${user.name}" existiert bereits (ggf. als Alt-Eintrag oder in einem anderen Verein). Bitte prüfe den Konflikt im Dubletten-Scanner oder übernimm das bestehende Konto.`
      );
    }
    docId = `${normalizedUsername}_${normalizedId}`;
  } else {
    // Editing existing user by ID: enforce global uniqueness when renaming
    const isChangingUsername = !!previousUsername && previousUsername !== normalizedUsername;
    if (isChangingUsername) {
      const takenGlobally = await isUsernameTakenGlobally(normalizedUsername, docId);
      if (takenGlobally) {
        throw new Error(`Der Benutzername "${user.name}" ist bereits an ein anderes Konto vergeben.`);
      }
    }
  }

  let backendRole = 'mitglied';
  if (user.role === Role.SUPER_ADMIN || (user.role as any) === 'super-admin' || (user.role as any) === 'SUPER_ADMIN') {
    backendRole = 'super-admin';
  } else if (user.role === Role.ADMIN || (user.role as any) === 'admin') {
    backendRole = 'admin';
  } else {
    backendRole = 'mitglied';
  }

  let resolvedPasswordHash: string | undefined =
    typeof user.passwordHash === 'string' && user.passwordHash.startsWith('scrypt$')
      ? user.passwordHash
      : undefined;

  if (!resolvedPasswordHash && typeof window !== 'undefined' && typeof user.password === 'string' && user.password.trim().length >= 4) {
    resolvedPasswordHash = await hashPasswordApi(user.password.trim());
  }

  if (!resolvedPasswordHash && typeof existingData.passwordHash === 'string' && existingData.passwordHash.startsWith('scrypt$')) {
    resolvedPasswordHash = existingData.passwordHash;
  }

  const existingRoleStr = String(existingData.role || '').toLowerCase();
  const isSelfNonAdminUpdate =
    Object.keys(existingData).length > 0 &&
    !!auth.currentUser?.uid &&
    docId === auth.currentUser.uid &&
    existingRoleStr !== 'admin' &&
    existingRoleStr !== 'super-admin' &&
    existingRoleStr !== 'superadmin' &&
    !existingData.hauptAdmin;

  const finalDoc: any = {
    id: user.id || existingData.id || docId,
    username: normalizedUsername,
    name: normalizedUsername,
    ...(isSelfNonAdminUpdate
      ? {}
      : {
          role: backendRole,
          tenantId: existingData.tenantId || normalizedId,
          vereinsId: existingData.vereinsId || normalizedId,
        }),
    ...(resolvedPasswordHash ? { passwordHash: resolvedPasswordHash } : {}),
    createdAt: user.createdAt || existingData.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  if (user.firstName !== undefined) {
    finalDoc.firstName = user.firstName;
  } else if (!existingData.firstName) {
    finalDoc.firstName = user.name || normalizedUsername;
  }
  if (user.lastName !== undefined) finalDoc.lastName = user.lastName;
  if (user.klarname !== undefined) {
    finalDoc.klarname = user.klarname;
  } else if (!existingData.klarname) {
    finalDoc.klarname = user.name || normalizedUsername;
  }

  const isLegacyPlaceholderEmail = (val: unknown): boolean =>
    typeof val === 'string' && val.startsWith('no-email.') && val.endsWith('@internal.app');

  if (user.email !== undefined) {
    const trimmedEmail = String(user.email || '').trim();
    if (!trimmedEmail || isLegacyPlaceholderEmail(trimmedEmail)) {
      finalDoc.email = '';
      finalDoc.is_placeholder_email = false;
    } else {
      finalDoc.email = trimmedEmail;
      finalDoc.is_placeholder_email = false;
    }
  } else if (existingData.email && !isLegacyPlaceholderEmail(existingData.email)) {
    finalDoc.email = existingData.email;
    finalDoc.is_placeholder_email = false;
  } else {
    finalDoc.email = '';
    finalDoc.is_placeholder_email = false;
  }

  if (user.phone !== undefined) finalDoc.phone = user.phone;
  if (user.gender !== undefined) finalDoc.gender = user.gender;
  if (user.birthDate !== undefined) finalDoc.birthDate = user.birthDate;
  if (user.showContactInfo !== undefined) finalDoc.showContactInfo = !!user.showContactInfo;
  if (!isSelfNonAdminUpdate) {
    if (user.isSuspended !== undefined) finalDoc.isSuspended = !!user.isSuspended;
    if (user.hauptAdmin !== undefined) finalDoc.hauptAdmin = !!user.hauptAdmin;
  }
  if (user.showAiAssistant !== undefined) {
    finalDoc.showAiAssistant = !!user.showAiAssistant;
  } else if (existingData.showAiAssistant !== undefined) {
    finalDoc.showAiAssistant = !!existingData.showAiAssistant;
  } else {
    finalDoc.showAiAssistant = true;
  }
  const isPending = user.onboarding_pending !== undefined
    ? !!user.onboarding_pending
    : (user.onboardingPending !== undefined
        ? !!user.onboardingPending
        : !!(existingData.onboarding_pending ?? existingData.onboardingPending));
  finalDoc.onboarding_pending = isPending;
  finalDoc.onboardingPending = isPending;
  if (user.avatarUrl !== undefined) {
    finalDoc.avatarUrl = user.avatarUrl || null;
  } else if (existingData.avatarUrl !== undefined) {
    finalDoc.avatarUrl = existingData.avatarUrl;
  }
  if (user.avatarIcon !== undefined) {
    finalDoc.avatarIcon = user.avatarIcon || null;
  } else if (existingData.avatarIcon !== undefined) {
    finalDoc.avatarIcon = existingData.avatarIcon;
  }
  if (user.avatarColor !== undefined) {
    finalDoc.avatarColor = user.avatarColor || null;
  } else if (existingData.avatarColor !== undefined) {
    finalDoc.avatarColor = existingData.avatarColor;
  }

  if (!isSelfNonAdminUpdate) {
    // Preserve & safely merge multi-club memberships
    const userClubs = getUserClubs(user);
    const existingClubs = existingData.clubs || [];
    const mergedClubsMap = new Map<string, any>();

    // Add existing clubs from database
    existingClubs.forEach((c: any) => {
      const cid = String(c.vereinsId || c.id || c).toLowerCase().replace(/\s/g, '');
      mergedClubsMap.set(cid, typeof c === 'object' ? c : { vereinsId: cid, clubName: cid, role: 'mitglied' });
    });

    // Set or update the membership role for the current club
    mergedClubsMap.set(normalizedId, {
      vereinsId: normalizedId,
      clubName: normalizedId,
      role: backendRole as Role
    });

    // Add any explicitly supplied user clubs
    if (userClubs && userClubs.length > 0) {
      userClubs.forEach(c => {
        const cid = String(c.vereinsId || c.id).toLowerCase().replace(/\s/g, '');
        mergedClubsMap.set(cid, c);
      });
    }

    finalDoc.clubs = Array.from(mergedClubsMap.values());
    finalDoc.clubIds = Array.from(mergedClubsMap.keys());

    const adminClubs = Array.from(mergedClubsMap.values())
      .filter((c: any) => c.role === 'admin' || c.role === Role.ADMIN)
      .map((c: any) => String(c.vereinsId || c.id).toLowerCase().replace(/\s/g, ''));
    if (backendRole === 'admin' && !adminClubs.includes(normalizedId)) {
      adminClubs.push(normalizedId);
    }
    const activeClubKeys = new Set(Array.from(mergedClubsMap.keys()).map((k) => getCanonicalClubId(k) || k));
    const preservedAdminClubs = (Array.isArray(existingData.adminClubIds) ? existingData.adminClubIds : []).filter(
      (cid: any) => {
        const canon = getCanonicalClubId(cid) || String(cid || '').toLowerCase().replace(/\s/g, '');
        return Boolean(canon) && activeClubKeys.has(canon);
      }
    );
    finalDoc.adminClubIds = Array.from(new Set([...adminClubs, ...preservedAdminClubs])).filter(Boolean);
  }

  const sanitizeForFirestore = (obj: any): any => {
    if (obj === undefined) return null;
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) {
      return obj.map(sanitizeForFirestore);
    }
    const cleanObj: any = {};
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        if (obj[key] !== undefined) {
          cleanObj[key] = sanitizeForFirestore(obj[key]);
        } else {
          cleanObj[key] = null;
        }
      }
    }
    return cleanObj;
  };

  const safeDoc = sanitizeForFirestore(finalDoc);
  safeDoc.password = deleteField();
  safeDoc.passwort = deleteField();
  if (existingData.passwordHash === null && !resolvedPasswordHash) {
    safeDoc.passwordHash = deleteField();
  }

  await setDoc(doc(db, 'users', docId), safeDoc, { merge: true });

  // Reserve/update global username index (non-blocking if regular user updates unrelated profile fields)
  try {
    const reservationTenant = safeDoc.tenantId || existingData.tenantId || normalizedId;
    const isChangingUsername = !!previousUsername && previousUsername !== normalizedUsername;
    if (!isSelfNonAdminUpdate || isChangingUsername || !previousUsername) {
      await reserveUsernameAtomically(
        normalizedUsername,
        docId,
        reservationTenant,
        isLegacyUserDocId(docId) ? 'legacy' : 'active'
      );
      if (isChangingUsername && previousUsername) {
        await releaseUsernameReservation(previousUsername, docId).catch(() => {});
      }
    }
  } catch (regErr) {
    console.warn('Global username reservation warning:', regErr);
  }
}

export async function updateUserAiAssistant(userId: string, showAiAssistant: boolean): Promise<void> {
  if (!userId) return;
  try {
    const userRef = doc(db, 'users', userId);
    await updateDoc(userRef, { showAiAssistant: !!showAiAssistant });
  } catch (err) {
    // If updateDoc fails (e.g. document does not exist yet under this exact id), attempt merge setDoc
    try {
      const userRef = doc(db, 'users', userId);
      await setDoc(userRef, { showAiAssistant: !!showAiAssistant }, { merge: true });
    } catch (fallbackErr) {
      console.error('Failed to update showAiAssistant in Firestore:', fallbackErr);
      throw fallbackErr;
    }
  }
}

export async function updateUserAceWelcomeSeen(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const userRef = doc(db, 'users', userId);
    await updateDoc(userRef, { has_seen_ace_welcome: true });
  } catch (err) {
    try {
      const userRef = doc(db, 'users', userId);
      await setDoc(userRef, { has_seen_ace_welcome: true }, { merge: true });
    } catch (fallbackErr) {
      console.warn('Failed to update has_seen_ace_welcome in Firestore:', fallbackErr);
    }
  }
}

/**
 * Atomically increments booking partner frequencies for the booker in users/{bookerId}.
 * Uses partnerStats.{currentYear}.{partnerId} with Firestore increment(1).
 */
export async function recordBookingPartnerStats(
  bookerId: string,
  partnerUserIds: string[],
  yearOverride?: string
): Promise<void> {
  if (!bookerId || !partnerUserIds || partnerUserIds.length === 0) return;
  const currentYear = yearOverride || new Date().getFullYear().toString();
  const updates: Record<string, any> = {};

  for (const partnerId of partnerUserIds) {
    if (partnerId && partnerId !== bookerId) {
      updates[`partnerStats.${currentYear}.${partnerId}`] = increment(1);
    }
  }

  if (Object.keys(updates).length === 0) return;

  try {
    const userRef = doc(db, 'users', bookerId);
    await updateDoc(userRef, updates);
  } catch (err) {
    try {
      const userRef = doc(db, 'users', bookerId);
      await setDoc(userRef, updates, { merge: true });
    } catch (fallbackErr) {
      console.warn('[partnerStats] Failed to record partner stats in Firestore:', fallbackErr);
    }
  }
}

export async function batchResetMemberOnboarding(vereinsId: string): Promise<number> {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const [tenantSnap, vereinsSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), where('tenantId', '==', normalizedId))),
    getDocs(query(collection(db, 'users'), where('vereinsId', '==', normalizedId))),
  ]);
  const docMap = new Map<string, any>();
  tenantSnap.docs.forEach((d) => docMap.set(d.id, d));
  vereinsSnap.docs.forEach((d) => docMap.set(d.id, d));

  const promises = Array.from(docMap.values()).map((docSnap) => {
    const data = docSnap.data();
    return setDoc(
      doc(db, 'users', docSnap.id),
      {
        id: data.id || docSnap.id,
        username: data.username || data.name || docSnap.id,
        name: data.name || data.username || docSnap.id,
        tenantId: data.tenantId || data.vereinsId || normalizedId,
        vereinsId: data.vereinsId || data.tenantId || normalizedId,
        role: data.role || 'mitglied',
        onboarding_pending: true,
        onboardingPending: true,
      },
      { merge: true }
    );
  });
  await Promise.all(promises);
  return docMap.size;
}

export async function batchCompleteMemberOnboarding(vereinsId: string): Promise<number> {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const [tenantSnap, vereinsSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), where('tenantId', '==', normalizedId))),
    getDocs(query(collection(db, 'users'), where('vereinsId', '==', normalizedId))),
  ]);
  const docMap = new Map<string, any>();
  tenantSnap.docs.forEach((d) => docMap.set(d.id, d));
  vereinsSnap.docs.forEach((d) => docMap.set(d.id, d));

  const promises = Array.from(docMap.values()).map((docSnap) => {
    const data = docSnap.data();
    return setDoc(
      doc(db, 'users', docSnap.id),
      {
        id: data.id || docSnap.id,
        username: data.username || data.name || docSnap.id,
        name: data.name || data.username || docSnap.id,
        tenantId: data.tenantId || data.vereinsId || normalizedId,
        vereinsId: data.vereinsId || data.tenantId || normalizedId,
        role: data.role || 'mitglied',
        onboarding_pending: false,
        onboardingPending: false,
      },
      { merge: true }
    );
  });
  await Promise.all(promises);
  return docMap.size;
}

export async function updateMembersOnboardingStatus(
  vereinsId: string,
  usersToUpdate: User[],
  pending: boolean
): Promise<number> {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  let updatedCount = 0;

  for (const user of usersToUpdate) {
    try {
      if (user.id) {
        await setDoc(
          doc(db, 'users', user.id),
          {
            onboarding_pending: pending,
            onboardingPending: pending,
          },
          { merge: true }
        );
        updatedCount++;
      } else {
        await saveUser(normalizedId, {
          ...user,
          onboarding_pending: pending,
          onboardingPending: pending,
        });
        updatedCount++;
      }
    } catch (err) {
      console.warn(`Direct update failed for user ${user.id || user.name}, falling back to saveUser:`, err);
      try {
        await saveUser(normalizedId, {
          ...user,
          onboarding_pending: pending,
          onboardingPending: pending,
        });
        updatedCount++;
      } catch (fallbackErr) {
        console.error(`Failed to update onboarding for user ${user.id || user.name}:`, fallbackErr);
      }
    }
  }

  return updatedCount;
}

// Module-level in-memory cache for club default notification settings
const inMemoryClubDefaults: Record<string, UserNotificationSettings> = {};

/**
 * Bulk updates notification settings for a list of user IDs in Firestore.
 */
export async function bulkUpdateUserNotificationSettings(
  vereinsId: string,
  userIds: string[],
  eventKey: NotificationEventKey,
  enabled: boolean
): Promise<{ success: boolean; updatedCount: number }> {
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return { success: true, updatedCount: 0 };
  }

  if (typeof window === 'undefined') {
    await ensureServerAuthenticated().catch(() => {});
  }

  const normalizedId = getNormalizedVereinsId(vereinsId);
  const CHUNK_SIZE = 450;
  let totalUpdated = 0;

  for (let i = 0; i < userIds.length; i += CHUNK_SIZE) {
    const chunk = userIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const rawId of chunk) {
      const cleanId = String(rawId).trim();
      if (!cleanId) continue;

      const userRef = doc(db, 'users', cleanId);
      batch.set(
        userRef,
        {
          id: cleanId,
          notification_settings: {
            [eventKey]: enabled,
          },
          notificationSettings: {
            [eventKey]: enabled,
          },
        },
        { merge: true }
      );
      totalUpdated++;
    }

    try {
      await batch.commit();
    } catch (batchErr) {
      console.warn(`Firestore batch commit failed for chunk, falling back to individual updates:`, batchErr);
      for (const rawId of chunk) {
        try {
          const userRef = doc(db, 'users', String(rawId).trim());
          await setDoc(
            userRef,
            {
              id: String(rawId).trim(),
              notification_settings: { [eventKey]: enabled },
              notificationSettings: { [eventKey]: enabled },
            },
            { merge: true }
          );
        } catch (singleErr) {
          console.error(`Single update failed for user ${rawId}:`, singleErr);
        }
      }
    }
  }

  return { success: true, updatedCount: totalUpdated };
}

export async function bulkUpdateUserNotificationSettingsMap(
  vereinsId: string,
  entries: Array<{ id: string; settings: UserNotificationSettings }>
): Promise<{ success: boolean; updatedCount: number }> {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { success: true, updatedCount: 0 };
  }

  if (typeof window === 'undefined') {
    await ensureServerAuthenticated().catch(() => {});
  }

  const CHUNK_SIZE = 450;
  let totalUpdated = 0;

  for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
    const chunk = entries.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const item of chunk) {
      const cleanId = String(item.id || '').trim();
      if (!cleanId) continue;

      const userRef = doc(db, 'users', cleanId);
      const safeSettings = { ...item.settings };
      batch.set(
        userRef,
        {
          id: cleanId,
          notification_settings: safeSettings,
          notificationSettings: safeSettings,
          notificationPreferences: safeSettings,
        },
        { merge: true }
      );
      totalUpdated++;
    }

    try {
      await batch.commit();
    } catch (batchErr) {
      console.warn(`Firestore batch commit failed for chunk, falling back to individual updates:`, batchErr);
      for (const item of chunk) {
        try {
          const cleanId = String(item.id || '').trim();
          if (!cleanId) continue;
          const userRef = doc(db, 'users', cleanId);
          const safeSettings = { ...item.settings };
          await setDoc(
            userRef,
            {
              id: cleanId,
              notification_settings: safeSettings,
              notificationSettings: safeSettings,
              notificationPreferences: safeSettings,
            },
            { merge: true }
          );
        } catch (singleErr) {
          console.error(`Single update failed for user ${item.id}:`, singleErr);
        }
      }
    }
  }

  return { success: true, updatedCount: totalUpdated };
}

/**
 * Updates club-level default notification settings for newly registered users.
 */
export async function updateClubDefaultNotificationSettings(
  vereinsId: string,
  defaultSettings: UserNotificationSettings
): Promise<void> {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  inMemoryClubDefaults[normalizedId] = { ...defaultSettings };

  if (typeof window === 'undefined') {
    await ensureServerAuthenticated().catch(() => {});
  }

  try {
    const vereinRef = doc(db, 'vereine', normalizedId);
    await setDoc(
      vereinRef,
      {
        id: normalizedId,
        default_notification_settings: defaultSettings,
        defaultNotificationSettings: defaultSettings,
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('updateClubDefaultNotificationSettings Firestore write warning (cached in-memory):', err);
  }
}

/**
 * Loads club-level default notification settings.
 */
export async function getClubDefaultNotificationSettings(
  vereinsId: string
): Promise<UserNotificationSettings | null> {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  try {
    const vereinSnap = await getDoc(doc(db, 'vereine', normalizedId));
    if (vereinSnap.exists()) {
      const data = vereinSnap.data();
      const loaded = data?.default_notification_settings || data?.defaultNotificationSettings || null;
      if (loaded) {
        inMemoryClubDefaults[normalizedId] = loaded;
        return loaded;
      }
    }
  } catch (err) {
    console.warn('Failed to load club default notification settings from Firestore, checking cache:', err);
  }
  return inMemoryClubDefaults[normalizedId] || null;
}

async function getDbApiHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Ignore
  }
  return headers;
}

export async function deleteUserDoc(vereinsId: string, usernameOrId: string, userId?: string) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const normalizedUsername = (usernameOrId || '').toLowerCase().replace(/\s/g, '');

  // 1. Try backend server endpoint first (privileged, authoritative, handles multi-club detach cleanly)
  try {
    const headers = await getDbApiHeaders();
    const res = await fetch("/api/admin/delete-user", {
      method: "POST",
      headers,
      body: JSON.stringify({
        vereinsId: normalizedId,
        username: normalizedUsername,
        userId: userId || undefined,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.success) {
        return;
      }
      if (data.error) {
        throw new Error(data.error);
      }
    } else {
      const errData = await res.json().catch(() => ({}));
      if (errData.error) {
        throw new Error(errData.error);
      }
    }
  } catch (backendErr: any) {
    if (backendErr.message && !backendErr.message.includes("fetch") && !backendErr.message.includes("network") && !backendErr.message.includes("Failed to fetch")) {
      throw backendErr;
    }
    console.warn("Backend user deletion endpoint unavailable, falling back to direct Firestore:", backendErr);
  }

  // 2. Direct Firestore Fallback:
  const currentFbUser = auth.currentUser;
  if (!currentFbUser) {
    throw new Error("Nicht angemeldet.");
  }

  const performerDoc = await getDoc(doc(db, 'users', currentFbUser.uid));
  if (!performerDoc.exists()) {
    throw new Error("Aktion verweigert: Dein eigenes Benutzerprofil existiert nicht.");
  }
  const performer = performerDoc.data() as any;

  // Resolve target doc
  let userDoc: any = null;
  if (userId) {
    const directDoc = await getDoc(doc(db, 'users', userId));
    if (directDoc.exists()) {
      userDoc = directDoc;
    }
  }

  if (!userDoc) {
    const q = query(
      collection(db, 'users'), 
      where('username', '==', normalizedUsername)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      // Find the document belonging to this club
      userDoc = snap.docs.find(d => {
        const data = d.data();
        return data.tenantId === normalizedId ||
          (data.clubIds && data.clubIds.includes(normalizedId)) ||
          (data.clubs && data.clubs.some((c: any) => (c.vereinsId || c.id) === normalizedId));
      }) || snap.docs[0];
    } else {
      const directDoc = await getDoc(doc(db, 'users', usernameOrId));
      if (directDoc.exists()) {
        userDoc = directDoc;
      } else {
        throw new Error(`Benutzer ${usernameOrId} wurde nicht gefunden.`);
      }
    }
  }

  const targetUser = userDoc.data() as any;
  const targetId = userDoc.id;

  const isPerformerSuperAdmin = performer.role === 'super-admin' || performer.role === 'superadmin';
  const isPerformerClubAdmin = performer.role === 'admin' || performer.hauptAdmin === true ||
    (performer.adminClubIds && performer.adminClubIds.includes(normalizedId));

  if (isPerformerSuperAdmin) {
    if (targetId === currentFbUser.uid) {
      throw new Error("Selbstlöschung ist nicht erlaubt!");
    }
  } else if (isPerformerClubAdmin) {
    const isMemberOfThisClub = targetUser.tenantId === normalizedId || 
      (targetUser.clubIds && targetUser.clubIds.includes(normalizedId)) ||
      (targetUser.clubs && targetUser.clubs.some((c: any) => (c.vereinsId || c.id) === normalizedId));
      
    if (!isMemberOfThisClub && targetUser.tenantId !== performer.tenantId) {
      throw new Error("Aktion verweigert: Du darfst nur Benutzer deines eigenen Vereins löschen/entfernen.");
    }
    if (targetId === currentFbUser.uid || targetUser.username === performer.username) {
      throw new Error("Ein Administrator darf sich niemals selbst löschen!");
    }
  } else {
    throw new Error("Aktion verweigert: Mitglieder besitzen keinerlei Löschrechte.");
  }

  // Clean up canonical membership documents in vereine/{clubId}/mitglieder
  const targetCanon = getCanonicalClubId(normalizedId) || normalizedId;
  const matchesRemovedClub = (raw: any) => {
    const rawId = typeof raw === 'string' ? raw : (raw?.vereinsId || raw?.id || '');
    const canon = getCanonicalClubId(rawId) || String(rawId).toLowerCase().replace(/\s/g, '');
    return Boolean(canon) && canon === targetCanon;
  };
  for (const cId of Array.from(new Set([normalizedId, targetCanon].filter(Boolean)))) {
    try {
      const mRef = collection(db, 'vereine', cId, 'mitglieder');
      const [s1, s2, direct] = await Promise.all([
        getDocs(query(mRef, where('personId', '==', targetId))).catch(() => null),
        getDocs(query(mRef, where('id', '==', targetId))).catch(() => null),
        getDoc(doc(db, 'vereine', cId, 'mitglieder', targetId)).catch(() => null),
      ]);
      const memIds = new Set<string>();
      s1?.forEach((d) => memIds.add(d.id));
      s2?.forEach((d) => memIds.add(d.id));
      if (direct && direct.exists()) memIds.add(direct.id);
      await Promise.all(
        Array.from(memIds).map((mId) => deleteDoc(doc(db, 'vereine', cId, 'mitglieder', mId)).catch(() => {}))
      );
    } catch {
      // ignore cleanup error
    }
  }

  // Multi-Club check: If user belongs to other clubs, detach cleanly from ALL club fields
  const remainingClubs = (Array.isArray(targetUser.clubs) ? targetUser.clubs : []).filter(
    (c: any) => !matchesRemovedClub(c)
  );

  if (remainingClubs.length > 0) {
    const remainingIds = Array.from(
      new Set(
        remainingClubs
          .map((c: any) => String(c?.vereinsId || c?.id || c).toLowerCase().replace(/\s/g, ''))
          .filter(Boolean)
      )
    );
    const remainingAdminIds = Array.isArray(targetUser.adminClubIds)
      ? targetUser.adminClubIds.filter((c: any) => !matchesRemovedClub(c))
      : [];
    const newPrimaryTenant =
      !targetUser.tenantId || matchesRemovedClub(targetUser.tenantId)
        ? remainingIds[0]
        : targetUser.tenantId;
    const newPrimaryVereinsId =
      !targetUser.vereinsId || matchesRemovedClub(targetUser.vereinsId)
        ? newPrimaryTenant
        : targetUser.vereinsId;
    await setDoc(
      doc(db, 'users', targetId),
      {
        clubs: remainingClubs,
        clubIds: remainingIds,
        adminClubIds: remainingAdminIds,
        tenantId: newPrimaryTenant,
        vereinsId: newPrimaryVereinsId,
        clubId: targetUser.clubId && matchesRemovedClub(targetUser.clubId) ? newPrimaryTenant : (targetUser.clubId || null),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } else {
    await deleteDoc(doc(db, 'users', targetId));
  }
}

// --- Global System Updates / Changelog APIs ---

export interface SystemUpdates {
  text: string;
  lastUpdated?: string;
  updatedBy?: string;
}

export function listenToSystemUpdates(callback: (updates: SystemUpdates | null) => void) {
  const path = 'system/updates';
  return onSnapshot(
    doc(db, 'system', 'updates'),
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        callback({
          text: data.text || "",
          lastUpdated: data.lastUpdated,
          updatedBy: data.updatedBy
        });
      } else {
        callback({ text: "" });
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path, false);
    }
  );
}

export async function saveSystemUpdates(text: string, updatedBy: string) {
  const dataToSave: any = {
    text,
    lastUpdated: new Date().toISOString(),
    updatedBy
  };
  await setDoc(doc(db, 'system', 'updates'), dataToSave, { merge: true });
}

// --- Global System Settings (Chatbot & SuperAdmin Flags) ---

export interface GlobalSystemSettings {
  chatbotEnabled?: boolean;
  emailServiceEnabled?: boolean;
  netlifyBaseUrl?: string;
  leagueTitle?: string;
  leagueSubtitle?: string;
  leagueBannerUrl?: string;
  leagueBannerPosition?: string;
  lastUpdated?: string;
  updatedBy?: string;
}

export function listenToGlobalSystemSettings(callback: (settings: GlobalSystemSettings) => void): () => void {
  const path = 'system/settings';
  return onSnapshot(
    doc(db, 'system', 'settings'),
    (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        const settings: GlobalSystemSettings = {
          chatbotEnabled: data.chatbotEnabled !== false,
          emailServiceEnabled: data.emailServiceEnabled !== false,
          netlifyBaseUrl: typeof data.netlifyBaseUrl === 'string' && data.netlifyBaseUrl.trim() ? data.netlifyBaseUrl.trim() : 'https://freiplatz.netlify.app',
          leagueTitle: data.leagueTitle || 'Hobbyliga',
          leagueSubtitle: data.leagueSubtitle || '',
          leagueBannerUrl: data.leagueBannerUrl || '',
          leagueBannerPosition: data.leagueBannerPosition || 'center 25%',
          lastUpdated: data.lastUpdated,
          updatedBy: data.updatedBy,
        };
        try {
          localStorage.setItem('system_chatbot_enabled', String(settings.chatbotEnabled));
          localStorage.setItem('system_email_service_enabled', String(settings.emailServiceEnabled));
          localStorage.setItem('system_netlify_base_url', settings.netlifyBaseUrl || 'https://freiplatz.netlify.app');
        } catch {}
        callback(settings);
      } else {
        try {
          const cached = localStorage.getItem('system_chatbot_enabled');
          const cachedEmail = localStorage.getItem('system_email_service_enabled');
          const cachedBaseUrl = localStorage.getItem('system_netlify_base_url');
          if (cached !== null || cachedEmail !== null || cachedBaseUrl !== null) {
            callback({
              chatbotEnabled: cached !== null ? cached !== 'false' : true,
              emailServiceEnabled: cachedEmail !== null ? cachedEmail !== 'false' : true,
              netlifyBaseUrl: cachedBaseUrl || 'https://freiplatz.netlify.app',
              leagueTitle: 'Hobbyliga',
            });
            return;
          }
        } catch {}
        callback({ chatbotEnabled: true, emailServiceEnabled: true, netlifyBaseUrl: 'https://freiplatz.netlify.app', leagueTitle: 'Hobbyliga' });
      }
    },
    (error) => {
      console.warn('Could not listen to system/settings:', error);
      try {
        const cached = localStorage.getItem('system_chatbot_enabled');
        const cachedEmail = localStorage.getItem('system_email_service_enabled');
        const cachedBaseUrl = localStorage.getItem('system_netlify_base_url');
        if (cached !== null || cachedEmail !== null || cachedBaseUrl !== null) {
          callback({
            chatbotEnabled: cached !== null ? cached !== 'false' : true,
            emailServiceEnabled: cachedEmail !== null ? cachedEmail !== 'false' : true,
            netlifyBaseUrl: cachedBaseUrl || 'https://freiplatz.netlify.app',
          });
          return;
        }
      } catch {}
      callback({ chatbotEnabled: true, emailServiceEnabled: true, netlifyBaseUrl: 'https://freiplatz.netlify.app' });
    }
  );
}

export async function saveGlobalSystemSettings(settings: Partial<GlobalSystemSettings>, updatedBy?: string): Promise<void> {
  const dataToSave: Record<string, any> = {
    lastUpdated: new Date().toISOString(),
  };
  Object.entries(settings).forEach(([key, value]) => {
    if (value !== undefined) {
      dataToSave[key] = value;
    }
  });
  if (updatedBy) {
    dataToSave.updatedBy = updatedBy;
  }
  await setDoc(doc(db, 'system', 'settings'), dataToSave, { merge: true });
  if (settings.chatbotEnabled !== undefined) {
    try {
      localStorage.setItem('system_chatbot_enabled', String(settings.chatbotEnabled));
    } catch {}
  }
  if (settings.emailServiceEnabled !== undefined) {
    try {
      localStorage.setItem('system_email_service_enabled', String(settings.emailServiceEnabled));
    } catch {}
  }
  if (settings.netlifyBaseUrl !== undefined) {
    try {
      localStorage.setItem('system_netlify_base_url', settings.netlifyBaseUrl || 'https://freiplatz.netlify.app');
    } catch {}
  }
}

// --- Global Super-Admin Database APIs ---

export function listenToClubs(callback: (clubs: any[]) => void) {
  const path = 'vereine';
  let unsub: (() => void) | undefined;
  let cancelled = false;

  waitForAuth.then(() => {
    if (cancelled || !auth.currentUser) return;
    unsub = onSnapshot(
      collection(db, 'vereine'),
      (snapshot) => {
        const list: any[] = [];
        snapshot.docs.forEach(d => {
          const id = d.id;
          const data = d.data();
          if (id.includes(' ')) {
            const newId = id.toLowerCase().replace(/\s/g, '');
            performClubMigration(id, newId);
          } else {
            const isLeague = data.modules?.league !== undefined
              ? data.modules.league === true
              : (data.enableLeague !== undefined
              ? data.enableLeague === true
              : (data.modules?.liga === true));

            list.push({
              vereinsId: id,
              ...data,
              clubName: data.clubName || data.vereinsName || id,
              aktiv: data.aktiv !== false,
              enableLeague: isLeague,
              modules: {
                ...(data.modules || {}),
                league: isLeague,
              }
            });
          }
        });
        callback(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path, false);
      }
    );
  });

  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}

export async function saveClub(clubDoc: { vereinsId: string, vereinsName: string, aktiv: boolean, plaetze?: number, hilfetextMarkdown?: string, enableLeague?: boolean }) {
  const normalizedId = clubDoc.vereinsId.toLowerCase().replace(/\s/g, '');
  const docRef = doc(db, 'vereine', normalizedId);
  const docSnap = await getDoc(docRef);
  
  if (docSnap.exists()) {
    const existingData = docSnap.data();
    const tenantSalt = existingData.tenantSalt || Math.random().toString(36).substring(2, 7);
    const updatedModules = { ...existingData.modules };
    const leagueVal = clubDoc.enableLeague !== undefined
      ? Boolean(clubDoc.enableLeague)
      : (existingData.enableLeague ?? updatedModules.league ?? false);
    updatedModules.league = leagueVal;

    // Wenn der Verein existiert, überschreiben wir die Plätze NICHT, 
    // um die Einstellungen des Admins im Tenant nicht zu zerstören.
    await setDoc(docRef, {
      vereinsId: normalizedId,
      vereinsName: clubDoc.vereinsName,
      aktiv: clubDoc.aktiv,
      clubName: clubDoc.vereinsName,
      tenantSalt,
      geloescht: false,
      deletedAt: null,
      enableLeague: leagueVal,
      ...(clubDoc.hilfetextMarkdown !== undefined ? { hilfetextMarkdown: clubDoc.hilfetextMarkdown } : {}),
      modules: updatedModules
    }, { merge: true });
  } else {
    // Bei neuem Verein werden die Plätze initial auf 2 gesetzt (oder je nach Parameter)
    const tenantSalt = Math.random().toString(36).substring(2, 7);
    const leagueVal = clubDoc.enableLeague !== undefined ? Boolean(clubDoc.enableLeague) : false;
    await setDoc(docRef, {
      ...clubDoc,
      vereinsId: normalizedId,
      clubName: clubDoc.vereinsName,
      tenantSalt,
      geloescht: false,
      deletedAt: null,
      enableLeague: leagueVal,
      courts: Array.from({ length: clubDoc.plaetze || 2 }, (_, i) => `Platz ${i + 1}`),
      modules: {
        events: true,
        ranking: true,
        guests: true,
        arbeitseinsaetze: false,
        league: leagueVal
      }
    }, { merge: true });
  }
}

export async function deleteClub(vereinsId: string) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  
  // We no longer clean up users, bookings, or other historical data
  // to ensure player history and rankings remain intact.
  
  await deleteDoc(doc(db, 'vereine', normalizedId));
}

export async function softDeleteClub(vereinsId: string) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  await updateDoc(doc(db, 'vereine', normalizedId), {
    geloescht: true,
    deletedAt: new Date().toISOString()
  });
}

export async function restoreClub(vereinsId: string) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  await updateDoc(doc(db, 'vereine', normalizedId), {
    geloescht: false,
    deletedAt: null
  });
}

export async function toggleClubActive(vereinsId: string, aktiv: boolean) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  await updateDoc(doc(db, 'vereine', normalizedId), { aktiv });
}

// --- Backup & Rollback core functions (GLOBAL SYSTEM BACKUPS) ---

export function getWeekNumber(d: Date) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return { year: date.getUTCFullYear(), week: weekNo };
}

export function getLastCompletedSunday(currentDate: Date): Date {
  const d = new Date(currentDate.getTime());
  const dayOfWeek = d.getDay(); // 0 (Sunday) to 6 (Saturday)
  // If today is Sunday (0), the last fully completed Sunday was 7 days ago.
  // Otherwise, subtract the current day of the week to get the last Sunday (yesterday or earlier).
  const daysToSubtract = dayOfWeek === 0 ? 7 : dayOfWeek;
  const lastSunday = new Date(d.getTime() - daysToSubtract * 24 * 60 * 60 * 1000);
  lastSunday.setHours(23, 59, 59, 999);
  return lastSunday;
}

export interface GlobalSystemBackup {
  id: string;
  timestamp: string;
  creator: "system" | "super-admin" | "rollback-auto" | "league-reset";
  name: string;
  clubs: any[];
  users: any[];
  memberships: any[];
  leagueMatches: any[];
  leagueProfiles: any[];
  leagueSearches?: any[];
  leagueConfigVersions?: any[];
  systemUpdates?: any;
  stats: {
    clubsCount: number;
    usersCount: number;
    membershipsCount: number;
    bookingsCount: number;
    tournamentsCount: number;
    matchesCount: number;
  };
}

export async function createGlobalBackup(
  creator: "system" | "super-admin" | "rollback-auto" | "league-reset",
  customId?: string,
  customName?: string
): Promise<GlobalSystemBackup> {
  const timestamp = new Date().toISOString();

  // 1. Fetch all clubs and their nested subcollections
  const clubsSnap = await getDocs(collection(db, 'vereine'));
  const clubsData: any[] = [];
  let totalBookings = 0;
  let totalTournaments = 0;

  for (const clubDoc of clubsSnap.docs) {
    const clubId = clubDoc.id;
    const clubData = clubDoc.data();

    // bookings
    const bookingsSnap = await getDocs(collection(db, 'vereine', clubId, 'bookings'));
    const bookings = bookingsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    totalBookings += bookings.length;

    // tournaments
    const tournamentsSnap = await getDocs(collection(db, 'vereine', clubId, 'tournaments'));
    const tournaments = tournamentsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
    totalTournaments += tournaments.length;

    // arbeitseinsaetze
    const arbSnap = await getDocs(collection(db, 'vereine', clubId, 'arbeitseinsaetze'));
    const arbeitseinsaetze = arbSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    // plannedWorkShifts
    const shiftsSnap = await getDocs(collection(db, 'vereine', clubId, 'plannedWorkShifts'));
    const plannedWorkShifts = shiftsSnap.docs.map(d => ({ id: d.id, ...d.data() }));

    // state
    const stateSnap = await getDocs(collection(db, 'vereine', clubId, 'state'));
    const states = stateSnap.docs.map(d => ({ id: d.id, data: d.data() }));

    clubsData.push({
      id: clubId,
      data: clubData,
      bookings,
      tournaments,
      arbeitseinsaetze,
      plannedWorkShifts,
      states,
    });
  }

  // 2. Fetch all users from global flat collection
  const usersSnap = await getDocs(collection(db, 'users'));
  const users = usersSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  // 3. Fetch all memberships
  const membershipsSnap = await getDocs(collection(db, 'memberships'));
  const memberships = membershipsSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  // 4. Fetch all league matches
  const matchesSnap = await getDocs(collection(db, 'league_matches'));
  const leagueMatches = matchesSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  // 5. Fetch all league profiles
  const profilesSnap = await getDocs(collection(db, 'league_profiles'));
  const leagueProfiles = profilesSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  // 6. Fetch league searches
  const searchesSnap = await getDocs(collection(db, 'league_searches'));
  const leagueSearches = searchesSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  // 7. Fetch league config versions
  const configVersionsSnap = await getDocs(collection(db, 'league_config_versions'));
  const leagueConfigVersions = configVersionsSnap.docs.map(d => ({ id: d.id, ...d.data() }));

  // 8. Fetch system updates
  let systemUpdates: any = null;
  try {
    const sysUpdatesDoc = await getDoc(doc(db, 'system', 'updates'));
    if (sysUpdatesDoc.exists()) {
      systemUpdates = sysUpdatesDoc.data();
    }
  } catch (e) {
    console.warn("Could not read system/updates during backup:", e);
  }

  let id = customId;
  let backupName = customName || "";

  if (!backupName) {
    if (!id) {
      if (creator === "system") {
        const lastSunday = getLastCompletedSunday(new Date());
        const weekNum = getWeekNumber(lastSunday);
        id = `weekly_${weekNum.year}_W${weekNum.week}`;
        const sundayStr = lastSunday.toLocaleDateString("de-DE", { day: '2-digit', month: '2-digit', year: 'numeric' });
        backupName = `Wöchentliches Systembackup (KW ${weekNum.week} - Stand Sonntag, ${sundayStr})`;
      } else if (creator === "rollback-auto") {
        id = `rollback_auto_${Date.now()}`;
        backupName = `Automatisches Backup vor Rollback (${new Date(timestamp).toLocaleString("de-DE", { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })})`;
      } else if (creator === "league-reset") {
        id = `league_reset_auto_${Date.now()}`;
        backupName = `Sicherheitssnapshot vor Testdaten-Reset (${new Date(timestamp).toLocaleString("de-DE", { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })})`;
      } else {
        id = `manual_${Date.now()}`;
        backupName = `Manuelles Systembackup (${new Date(timestamp).toLocaleString("de-DE", { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })})`;
      }
    } else if (creator === "system") {
      const lastSunday = getLastCompletedSunday(new Date());
      const weekNum = getWeekNumber(lastSunday);
      const sundayStr = lastSunday.toLocaleDateString("de-DE", { day: '2-digit', month: '2-digit', year: 'numeric' });
      backupName = `Wöchentliches Systembackup (KW ${weekNum.week} - Stand Sonntag, ${sundayStr})`;
    } else if (creator === "rollback-auto") {
      backupName = `Automatisches Backup vor Rollback (${new Date(timestamp).toLocaleString("de-DE", { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })})`;
    } else if (creator === "league-reset") {
      backupName = `Sicherheitssnapshot vor Testdaten-Reset (${new Date(timestamp).toLocaleString("de-DE", { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })})`;
    } else {
      backupName = `Manuelles Systembackup (${new Date(timestamp).toLocaleString("de-DE", { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })})`;
    }
  }

  const finalId = id || `manual_${Date.now()}`;

  const backupData: GlobalSystemBackup = {
    id: finalId,
    timestamp,
    creator,
    name: backupName,
    clubs: clubsData,
    users,
    memberships,
    leagueMatches,
    leagueProfiles,
    leagueSearches,
    leagueConfigVersions,
    systemUpdates,
    stats: {
      clubsCount: clubsData.length,
      usersCount: users.length,
      membershipsCount: memberships.length,
      bookingsCount: totalBookings,
      tournamentsCount: totalTournaments,
      matchesCount: leagueMatches.length,
    }
  };

  const cleanedBackupData = deepCleanUndefined(backupData);
  await setDoc(doc(db, 'system_backups', finalId), cleanedBackupData);
  return backupData;
}

export async function restoreGlobalBackup(backupId: string) {
  let backupDoc = await getDoc(doc(db, 'system_backups', backupId));
  if (!backupDoc.exists()) {
    // Fallback to check root 'backups' collection if migrated
    backupDoc = await getDoc(doc(db, 'backups', backupId));
  }
  if (!backupDoc.exists()) {
    throw new Error("Das ausgewählte Systembackup existiert nicht mehr.");
  }

  const backup = backupDoc.data() as GlobalSystemBackup;

  // 1. Restore all clubs and their subcollections
  const currentClubsSnap = await getDocs(collection(db, 'vereine'));
  const backupClubIds = new Set((backup.clubs || []).map(c => c.id || c.vereinsId));

  // Clean subcollections of current clubs & remove deleted clubs
  for (const currentClubDoc of currentClubsSnap.docs) {
    const clubId = currentClubDoc.id;
    const subcollections = ['bookings', 'tournaments', 'arbeitseinsaetze', 'plannedWorkShifts', 'state', 'mitglieder'];
    for (const sub of subcollections) {
      try {
        const subSnap = await getDocs(collection(db, 'vereine', clubId, sub));
        for (const docItem of subSnap.docs) {
          await deleteDoc(doc(db, 'vereine', clubId, sub, docItem.id));
        }
      } catch (e) {}
    }

    if (!backupClubIds.has(clubId)) {
      try {
        await deleteDoc(doc(db, 'vereine', clubId));
      } catch (e) {}
    }
  }

  // Restore clubs from snapshot
  for (const club of (backup.clubs || [])) {
    const clubId = club.id || club.vereinsId;
    if (club.data) {
      await setDoc(doc(db, 'vereine', clubId), deepCleanUndefined(club.data));
    }

    if (club.bookings && Array.isArray(club.bookings)) {
      for (const b of club.bookings) {
        const bId = b.id || `slot_${b.date}_${(b.time || '').replace(':', '-')}_${(b.court || '').replace(/\s+/g, '_')}`;
        await setDoc(doc(db, 'vereine', clubId, 'bookings', bId), deepCleanUndefined(b));
      }
    }

    if (club.tournaments && Array.isArray(club.tournaments)) {
      for (const t of club.tournaments) {
        if (t.id) {
          await setDoc(doc(db, 'vereine', clubId, 'tournaments', t.id), deepCleanUndefined(t));
        }
      }
    }

    if (club.arbeitseinsaetze && Array.isArray(club.arbeitseinsaetze)) {
      for (const a of club.arbeitseinsaetze) {
        if (a.id) {
          await setDoc(doc(db, 'vereine', clubId, 'arbeitseinsaetze', a.id), deepCleanUndefined(a));
        }
      }
    }

    if (club.plannedWorkShifts && Array.isArray(club.plannedWorkShifts)) {
      for (const p of club.plannedWorkShifts) {
        if (p.id) {
          await setDoc(doc(db, 'vereine', clubId, 'plannedWorkShifts', p.id), deepCleanUndefined(p));
        }
      }
    }

    if (club.states && Array.isArray(club.states)) {
      for (const s of club.states) {
        if (s.id && s.data) {
          await setDoc(doc(db, 'vereine', clubId, 'state', s.id), deepCleanUndefined(s.data));
        }
      }
    }
  }

  // 2. Clean & restore Users
  const currentUsersSnap = await getDocs(collection(db, 'users'));
  for (const uDoc of currentUsersSnap.docs) {
    await deleteDoc(doc(db, 'users', uDoc.id));
  }
  for (const u of (backup.users || [])) {
    const docId = u.id || u.username;
    if (docId) {
      await setDoc(doc(db, 'users', docId), deepCleanUndefined(u));
    }
  }

  // 3. Clean & restore Memberships
  const currentMembershipsSnap = await getDocs(collection(db, 'memberships'));
  for (const mDoc of currentMembershipsSnap.docs) {
    await deleteDoc(doc(db, 'memberships', mDoc.id));
  }
  for (const m of (backup.memberships || [])) {
    if (m.id) {
      await setDoc(doc(db, 'memberships', m.id), deepCleanUndefined(m));
    }
  }

  // 4. Clean & restore League Matches
  const currentMatchesSnap = await getDocs(collection(db, 'league_matches'));
  for (const matchDoc of currentMatchesSnap.docs) {
    await deleteDoc(doc(db, 'league_matches', matchDoc.id));
  }
  for (const match of (backup.leagueMatches || [])) {
    if (match.id) {
      await setDoc(doc(db, 'league_matches', match.id), deepCleanUndefined(match));
    }
  }

  // 5. Clean & restore League Profiles
  const currentProfilesSnap = await getDocs(collection(db, 'league_profiles'));
  for (const profDoc of currentProfilesSnap.docs) {
    await deleteDoc(doc(db, 'league_profiles', profDoc.id));
  }
  for (const prof of (backup.leagueProfiles || [])) {
    if (prof.id) {
      await setDoc(doc(db, 'league_profiles', prof.id), deepCleanUndefined(prof));
    }
  }

  // 6. Clean & restore League Searches
  if (backup.leagueSearches && Array.isArray(backup.leagueSearches)) {
    const currentSearchesSnap = await getDocs(collection(db, 'league_searches'));
    for (const sDoc of currentSearchesSnap.docs) {
      await deleteDoc(doc(db, 'league_searches', sDoc.id));
    }
    for (const s of backup.leagueSearches) {
      if (s.id) {
        await setDoc(doc(db, 'league_searches', s.id), deepCleanUndefined(s));
      }
    }
  }

  // 7. Clean & restore League Config Versions
  if (backup.leagueConfigVersions && Array.isArray(backup.leagueConfigVersions)) {
    const currentConfigSnap = await getDocs(collection(db, 'league_config_versions'));
    for (const cDoc of currentConfigSnap.docs) {
      await deleteDoc(doc(db, 'league_config_versions', cDoc.id));
    }
    for (const cfg of backup.leagueConfigVersions) {
      if (cfg.id) {
        await setDoc(doc(db, 'league_config_versions', cfg.id), deepCleanUndefined(cfg));
      }
    }
  }

  // 8. Restore System Updates
  if (backup.systemUpdates) {
    await setDoc(doc(db, 'system', 'updates'), deepCleanUndefined(backup.systemUpdates));
  }
}

export async function cleanupOldGlobalBackups() {
  const backupsSnap = await getDocs(collection(db, 'system_backups'));
  const now = Date.now();
  const fourWeeksInMs = 4 * 7 * 24 * 60 * 60 * 1000;

  for (const d of backupsSnap.docs) {
    const backup = d.data();
    if (backup.creator === "system") {
      const age = now - new Date(backup.timestamp).getTime();
      if (age > fourWeeksInMs) {
        await deleteDoc(doc(db, 'system_backups', d.id));
      }
    }
  }
}

export function listenToGlobalBackups(callback: (backups: GlobalSystemBackup[]) => void) {
  const path = 'system_backups';
  return onSnapshot(
    collection(db, 'system_backups'),
    (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as GlobalSystemBackup));
      data.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      callback(data);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path, false);
    }
  );
}

export async function checkAndPerformGlobalWeeklyBackup() {
  try {
    const lastSunday = getLastCompletedSunday(new Date());
    const weekNum = getWeekNumber(lastSunday);
    const weekId = `weekly_${weekNum.year}_W${weekNum.week}`;
    const cacheKey = `backup_checked_${weekId}`;

    // Skip if already successfully checked or created in this browser session/week
    const lastChecked = localStorage.getItem(cacheKey);
    if (lastChecked) {
      const hoursSinceCheck = (Date.now() - parseInt(lastChecked, 10)) / (1000 * 60 * 60);
      if (hoursSinceCheck < 24) {
        return;
      }
    }

    const backupDoc = await getDoc(doc(db, 'system_backups', weekId));
    if (!backupDoc.exists()) {
      console.log(`[Autobackup] Creating global weekly backup ${weekId}...`);
      await createGlobalBackup("system", weekId);
      await cleanupOldGlobalBackups();
    }
    localStorage.setItem(cacheKey, Date.now().toString());
  } catch (err) {
    console.warn("[Autobackup] Weekly backup check skipped or deferred:", err);
  }
}

// Backwards-compatible aliases
export async function createBackup(
  _vereinsId: string,
  creator: "system" | "super-admin" | "rollback-auto",
  customId?: string,
  customName?: string
) {
  return createGlobalBackup(creator, customId, customName);
}

export async function restoreBackup(_vereinsId: string, backupId: string) {
  return restoreGlobalBackup(backupId);
}

export function listenToBackups(_vereinsId: string, callback: (backups: any[]) => void) {
  return listenToGlobalBackups(callback);
}

export async function checkAndPerformWeeklyBackup(_vereinsId: string) {
  return checkAndPerformGlobalWeeklyBackup();
}

export async function cleanupOldBackups(_vereinsId: string) {
  return cleanupOldGlobalBackups();
}

export function listenToArbeitseinsaetze(vereinsId: string, callback: (entries: ArbeitsEinsatz[]) => void) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/arbeitseinsaetze`;
  
  let unsub: (() => void) | undefined;
  let cancelled = false;

  waitForAuth.then(() => {
    if (cancelled || !auth.currentUser) return;
    unsub = onSnapshot(
      collection(db, 'vereine', normalizedId, 'arbeitseinsaetze'),
      (snapshot) => {
        const data = snapshot.docs.map(d => d.data() as ArbeitsEinsatz);
        callback(data);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path, false);
      }
    );
  });

  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}

export async function saveArbeitseinsatz(vereinsId: string, entry: ArbeitsEinsatz) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/arbeitseinsaetze/${entry.id}`;
  const cleanEntry = deepCleanUndefined(entry);

  if (typeof window !== "undefined") {
    try {
      const headers = await getDbApiHeaders();
      const res = await fetch("/api/arbeitseinsaetze/save", {
        method: "POST",
        headers,
        body: JSON.stringify({ vereinsId: normalizedId, entry: cleanEntry })
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.success) return;
      }
    } catch (apiErr) {
      console.warn("Backend save API request notice, falling back to direct Firestore:", apiErr);
    }
  }

  try {
    await setDoc(doc(db, 'vereine', normalizedId, 'arbeitseinsaetze', entry.id), cleanEntry, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateArbeitseinsatzParticipation(
  vereinsId: string,
  entryId: string,
  coWorkers: string[],
  auditLog: any[]
) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/arbeitseinsaetze/${entryId}`;
  const cleanCoWorkers = deepCleanUndefined(coWorkers) || [];
  const cleanAuditLog = deepCleanUndefined(auditLog) || [];

  if (typeof window !== "undefined") {
    try {
      const headers = await getDbApiHeaders();
      const res = await fetch("/api/arbeitseinsaetze/participation", {
        method: "POST",
        headers,
        body: JSON.stringify({
          vereinsId: normalizedId,
          entryId,
          coWorkers: cleanCoWorkers,
          auditLog: cleanAuditLog
        })
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.success) return;
      }
    } catch (apiErr) {
      console.warn("Backend participation API notice, falling back to direct Firestore:", apiErr);
    }
  }

  try {
    await updateDoc(doc(db, 'vereine', normalizedId, 'arbeitseinsaetze', entryId), {
      coWorkers: cleanCoWorkers,
      auditLog: cleanAuditLog
    });
  } catch (error) {
    try {
      await setDoc(doc(db, 'vereine', normalizedId, 'arbeitseinsaetze', entryId), {
        coWorkers: cleanCoWorkers,
        auditLog: cleanAuditLog
      }, { merge: true });
    } catch (fallbackErr) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export async function deleteArbeitseinsatz(vereinsId: string, entryId: string) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/arbeitseinsaetze/${entryId}`;

  if (typeof window !== "undefined") {
    try {
      const headers = await getDbApiHeaders();
      const res = await fetch("/api/arbeitseinsaetze/delete", {
        method: "POST",
        headers,
        body: JSON.stringify({ vereinsId: normalizedId, entryId })
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.success) return;
      }
    } catch (apiErr) {
      console.warn("Backend delete API notice, falling back to direct Firestore:", apiErr);
    }
  }

  try {
    await deleteDoc(doc(db, 'vereine', normalizedId, 'arbeitseinsaetze', entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function listenToPlannedWorkShifts(vereinsId: string, callback: (shifts: PlannedWorkShift[]) => void) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/plannedWorkShifts`;

  let unsub: (() => void) | undefined;
  let cancelled = false;

  waitForAuth.then(() => {
    if (cancelled || !auth.currentUser) return;
    unsub = onSnapshot(
      collection(db, 'vereine', normalizedId, 'plannedWorkShifts'),
      (snapshot) => {
        const data = snapshot.docs.map(d => d.data() as PlannedWorkShift);
        callback(data);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path, false);
      }
    );
  });

  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}

export async function savePlannedWorkShift(vereinsId: string, shift: PlannedWorkShift) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/plannedWorkShifts/${shift.id}`;
  const now = new Date().toISOString();
  const cleanShift = deepCleanUndefined({
    ...shift,
    updated_at: now,
    created_at: shift.created_at || now,
  });
  try {
    await setDoc(doc(db, 'vereine', normalizedId, 'plannedWorkShifts', shift.id), cleanShift, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePlannedWorkShift(vereinsId: string, shiftId: string) {
  const normalizedId = getNormalizedVereinsId(vereinsId);
  const path = `vereine/${normalizedId}/plannedWorkShifts/${shiftId}`;
  try {
    await deleteDoc(doc(db, 'vereine', normalizedId, 'plannedWorkShifts', shiftId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function signUpForPlannedWorkShift(vereinsId: string, shift: PlannedWorkShift, userId: string) {
  if (shift.assigned_user_ids.includes(userId)) return;

  const updatedIds = [...shift.assigned_user_ids, userId];
  await savePlannedWorkShift(vereinsId, {
    ...shift,
    assigned_user_ids: updatedIds,
  });
}

export async function signOutFromPlannedWorkShift(vereinsId: string, shift: PlannedWorkShift, userId: string) {
  if (!shift.assigned_user_ids.includes(userId)) return;

  const updatedIds = shift.assigned_user_ids.filter(id => id !== userId);
  await savePlannedWorkShift(vereinsId, {
    ...shift,
    assigned_user_ids: updatedIds,
  });
}

// --- Membership (Mitgliedschaft) DB Handlers ---

export function listenToMemberships(vereinId: string, callback: (ms: Mitgliedschaft[]) => void) {
  const normalizedId = getNormalizedVereinsId(vereinId);
  const path = `vereine/${normalizedId}/mitglieder`;
  const q = collection(db, 'vereine', normalizedId, 'mitglieder');
  return onSnapshot(q, (snapshot) => {
    const list: Mitgliedschaft[] = snapshot.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        personId: data.personId || d.id,
        vereinId: data.vereinId || normalizedId,
        role: data.role || Role.MITGLIED,
        active: data.active !== false,
        createdAt: data.createdAt || new Date().toISOString()
      };
    });
    callback(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, path, false);
  });
}

export async function saveMembership(vereinId: string, membership: Mitgliedschaft) {
  const normalizedId = getNormalizedVereinsId(vereinId);
  const docId = membership.id || `${membership.personId}_${normalizedId}`;
  const path = `vereine/${normalizedId}/mitglieder/${docId}`;
  try {
    await setDoc(doc(db, 'vereine', normalizedId, 'mitglieder', docId), {
      ...membership,
      id: docId,
      vereinId: normalizedId,
      active: membership.active !== false
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMembership(vereinId: string, membershipId: string) {
  const normalizedId = getNormalizedVereinsId(vereinId);
  const path = `vereine/${normalizedId}/mitglieder/${membershipId}`;
  try {
    await deleteDoc(doc(db, 'vereine', normalizedId, 'mitglieder', membershipId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}





