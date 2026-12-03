import React, { useState, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { motion, AnimatePresence } from "motion/react";
import {
  Calendar,
  PartyPopper,
  Medal,
  Trophy,
  Shield,
  Ticket,
  Briefcase,
  BarChart3,
  Settings,
  ChevronDown,
  Scale,
  ExternalLink,
  MoreHorizontal,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  UserCog,
  Home,
  LogIn,
  Users,
  Download,
  Lock,
} from "lucide-react";
import { MobileBackButton } from "./components/MobileBackButton";
import Layout, { GermanFlag, UKFlag } from "./components/Layout";
import Dashboard from "./components/Dashboard";
import { LandingPage } from "./components/LandingPage";
import { EmbeddedCourtWidget } from "./components/EmbeddedCourtWidget";
import AdminReports from "./components/AdminReports";
import AdminNews from "./components/AdminNews";
import AdminSettings from "./components/AdminSettings";
import AdminGuests from "./components/AdminGuests";
import Tournaments from "./components/Tournaments";
import RankingView from "./components/Ranking";
import Impressum from "./components/Impressum";
import Arbeitseinsaetze from "./components/Arbeitseinsaetze";
import ProfileModal from "./components/ProfileModal";
import TennisAssistantWidget from "./components/TennisAssistantWidget";
import MemberOnboardingModal from "./components/MemberOnboardingModal";
import ClubSplashScreen from "./components/ClubSplashScreen";
import SuperAdminDashboard from "./components/SuperAdminDashboard";
import { SetupWizard } from "./components/SetupWizard";
import { useSystemConfig } from "./contexts/SystemConfigContext";
import { UserAvatar } from "./components/UserAvatar";
import ErrorBoundary from "./components/ErrorBoundary";
import TokenPasswordSetupModal from "./components/TokenPasswordSetupModal";
import { PwaInstallBanner, triggerPwaInstall, useShouldHidePwaInstall, isEmbeddedIframe, getDirectInstallUrl } from "./components/PwaInstallBanner";
import { LeagueDashboard } from "./components/LeagueDashboard";
import { SpielpartnerView } from "./components/SpielpartnerView";
import { ChampionshipHub } from "./features/championship/ChampionshipHub";
import { RichTextRenderer } from "./components/RichText";
import { User, Booking, Role, Tournament, RankingState, UserClub, LandingPageConfig, DynamicLeague } from "./types";
import { getLandingPageConfig, listenToLandingPageConfig, DEFAULT_LANDING_PAGE } from "./services/landingPageService";
import { listenToDynamicLeagues } from "./services/league";
import { getUserClubs, isClubAdmin, isSuperAdmin, getCanonicalClubId } from "./lib/userUtils";
import { calculateBookingFee, buildBookingFeeContext } from "./utils/guestFeeCalculator";
import { TIME_SLOTS } from "./constants";
import { getTenantTranslation } from "./services/tenantTranslations";
import { loginWithUsername, logout, auth, db, fetchUserProfileByUid } from "./lib/firebase";
import { collection, query, where, getDocs, doc, deleteDoc } from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import {
  listenToBookings,
  listenToPublicBookings,
  listenToTournaments,
  listenToSettings,
  fetchClubSettings,
  listenToRankings,
  listenToUsers,
  listenToSystemUpdates,
  listenToClubs,
  listenToGlobalSystemSettings,
  GlobalSystemSettings,
  ClubSettings,
  DEFAULT_SETTINGS,
  saveBooking,
  saveBookingsAtomic,
  deleteBooking,
  deleteBookingsBatch,
  saveLockRangeBatch,
  saveTournament,
  updateTournament,
  deleteTournament,
  saveSettings,
  saveRankings,
  saveUser,
  deleteUserDoc,
  savePublicBookings,
  saveClearBookings,
  recordBookingPartnerStats,
} from "./services/db";
import { getVereinsIdByPublicToken } from "./services/db";
import {
  checkPlayerCollisionAsync,
  checkPlayerCollisionSync,
  getCachedCrossClubAppointments,
  invalidateCollisionCache,
} from "./services/collisionService";
import { notifyBookingModifiedApi } from "./services/notificationClient";
import { extractPartnerUserIds } from "./utils/partnerRecommender";
import { resolveViewFromSlug, getLocalizedSlugForView } from "./utils/routeHelper";
import { syncPublicWeekDocuments } from "./services/publicWeekSync";
import { resolveClubName } from "./services/clubHelper";

const generateTestData = (): Booking[] => {
  return []; // We don't generate test data for Firebase automatically to avoid spamming
};

const App: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { isInitialized, isLoading: isSystemConfigLoading, refreshSystemConfig } = useSystemConfig();
  const shouldHidePwaInstall = useShouldHidePwaInstall();

  // Route & setup handling:
  const isSetupRoute = useMemo(() => {
    if (typeof window === "undefined") return false;
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return path.includes("/setup") || hash.includes("setup");
  }, []);

  // When system is already initialized and user visits /setup or #setup, redirect away
  useEffect(() => {
    if (!isSystemConfigLoading && isInitialized && isSetupRoute) {
      if (window.location.hash.toLowerCase().includes("setup")) {
        window.location.hash = "#/";
      } else if (window.location.pathname.toLowerCase().includes("/setup")) {
        window.history.replaceState(null, "", "/");
      }
    }
  }, [isSystemConfigLoading, isInitialized, isSetupRoute]);

  const publicWochenplanToken = useMemo(() => {
    const path = window.location.pathname.toLowerCase();
    if (path.includes("/public/calendar/")) {
      const remainder = path.split("/public/calendar/")[1] || "";
      const cleaned = remainder.replace(/^woche\//, "").split("/")[0].trim();
      return cleaned || null;
    }
    return null;
  }, []);
  
  const isPublicWochenplanRoute = !!publicWochenplanToken;

  const [publicTokenVereinsId, setPublicTokenVereinsId] = useState<string | null>(null);
  const [publicTokenError, setPublicTokenError] = useState<string | null>(null);

  useEffect(() => {
    if (publicWochenplanToken) {
      getVereinsIdByPublicToken(publicWochenplanToken)
        .then(id => {
          if (id) {
            setPublicTokenVereinsId(id);
          } else {
            setPublicTokenError("Der eingegebene Token ist ungültig oder der Verein wurde nicht gefunden.");
            setIsLoading(false);
          }
        })
        .catch(err => {
          console.error("Error loading public token:", err);
          setPublicTokenError("Fehler beim Laden des öffentlichen Kalenders. Bitte versuchen Sie es später noch einmal.");
          setIsLoading(false);
        });
    } else {
      setPublicTokenError(null);
    }
  }, [publicWochenplanToken]);

  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem("v2_current_user");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [isAuthReady, setIsAuthReady] = useState(false);
  const [bookingSyncError, setBookingSyncError] = useState<string | null>(null);

  useEffect(() => {
    const onSyncErr = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (detail) setBookingSyncError(detail);
    };
    window.addEventListener("booking-sync-error", onSyncErr);
    return () => window.removeEventListener("booking-sync-error", onSyncErr);
  }, []);

  useEffect(() => {
    if (!bookingSyncError) return;
    const timer = setTimeout(() => setBookingSyncError(null), 6000);
    return () => clearTimeout(timer);
  }, [bookingSyncError]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem("v2_current_user", JSON.stringify(currentUser));
    } else {
      localStorage.removeItem("v2_current_user");
    }
  }, [currentUser]);

  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("tenant") ? params.get("tenant")!.toLowerCase().replace(/\s/g, "") : null;
  });

  const [superAdminContext, setSuperAdminContext] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem("v2_superadmin_context");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (superAdminContext) {
      localStorage.setItem("v2_superadmin_context", JSON.stringify(superAdminContext));
    } else {
      localStorage.removeItem("v2_superadmin_context");
    }
  }, [superAdminContext]);

  const [proxyUser, setProxyUser] = useState<User | null>(() => {
    try {
      const saved = localStorage.getItem("v2_proxy_user");
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (proxyUser) {
      localStorage.setItem("v2_proxy_user", JSON.stringify(proxyUser));
    } else {
      localStorage.removeItem("v2_proxy_user");
    }
  }, [proxyUser]);

  const currentVereinsId = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const tenantParam = selectedTenantId || params.get("tenant");

    // If a regular user is logged in (not in SuperAdmin proxy session), ensure tenant matches user's clubs
    if (currentUser && currentUser.vereinsId && currentUser.vereinsId !== "super-admin" && !superAdminContext) {
      const toCanon = (v: any) => getCanonicalClubId(v) || String(v || "").toLowerCase().replace(/\s/g, "");
      const userClubIds = (currentUser.clubs || []).map((c: any) => toCanon(c.vereinsId || c.id));
      if (currentUser.vereinsId) {
        userClubIds.push(toCanon(currentUser.vereinsId));
      }
      if (tenantParam) {
        const cleanParam = tenantParam.toLowerCase().replace(/\s/g, "");
        const canonParam = toCanon(cleanParam);
        if (userClubIds.includes(canonParam)) {
          return cleanParam === "tcsportsgeist" ? "tc-sportsgeist" : cleanParam;
        }
      }
      const homeNorm = currentUser.vereinsId.toLowerCase().replace(/\s/g, "");
      return homeNorm === "tcsportsgeist" ? "tc-sportsgeist" : homeNorm;
    }

    if (tenantParam) {
      const cleanParam = tenantParam.toLowerCase().replace(/\s/g, "");
      return cleanParam === "tcsportsgeist" ? "tc-sportsgeist" : cleanParam;
    }

    if (publicWochenplanToken && publicTokenVereinsId) {
      return publicTokenVereinsId;
    }
    if (isPublicWochenplanRoute && !publicTokenVereinsId) {
      return ""; // Wait for token resolution
    }

    if (
      currentUser &&
      currentUser.vereinsId &&
      currentUser.vereinsId !== "super-admin"
    ) {
      const homeNorm = currentUser.vereinsId.toLowerCase().replace(/\s/g, "");
      return homeNorm === "tcsportsgeist" ? "tc-sportsgeist" : homeNorm;
    }
    const segments = window.location.pathname.split("/").filter(Boolean);
    const rawPath = segments[0] || "";
    const path = decodeURIComponent(rawPath).toLowerCase().trim();
    if (
      path &&
      ![
        "api",
        "admin",
        "superadmin",
        "reservation",
        "reports",
        "tournaments",
        "ranking",
        "help",
        "guests",
        "adminsettings",
        "undefined",
        "null",
        "public",
        "assets",
        "static",
        "vite",
        "system",
        "super-admin",
      ].includes(path)
    ) {
      return path.replace(/\s/g, "");
    }
    const hostname = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
    if (hostname.includes("neuhausen")) {
      return "sv-neuhausen";
    }
    if (hostname.includes("furth")) {
      return "djk-furth";
    }
    if (hostname.includes("sportsgeist")) {
      return "tc-sportsgeist";
    }
    return "sv-neuhausen";
  }, [currentUser, superAdminContext, publicWochenplanToken, publicTokenVereinsId, selectedTenantId]);

  useEffect(() => {
    let isMounted = true;
    const safetyTimer = setTimeout(() => {
      if (isMounted) setIsAuthReady(true);
    }, 2000);

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!isMounted) return;
      if (!fbUser) {
        setCurrentUser(null);
        localStorage.removeItem("v2_current_user");
        setIsAuthReady(true);
      } else {
        try {
          const profile = await fetchUserProfileByUid(fbUser.uid, currentVereinsId);
          if (isMounted) {
            if (profile) {
              setCurrentUser(profile);
              localStorage.setItem("v2_current_user", JSON.stringify(profile));
              const rawHash = window.location.hash.replace(/^#\/?/, "").toLowerCase();
              if (!rawHash) {
                setView((prev) => (prev === "landing_page" ? "reservation" : prev));
              }
            } else {
              setCurrentUser(null);
              localStorage.removeItem("v2_current_user");
            }
            setIsAuthReady(true);
          }
        } catch (e) {
          console.warn("Auth profile sync error:", e);
          if (isMounted) setIsAuthReady(true);
        }
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(safetyTimer);
      unsub();
    };
  }, [currentVereinsId]);

  const [users, setUsers] = useState<Record<string, User>>({});
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [settings, setSettings] = useState<ClubSettings>(() => {
    try {
      const getInitVereinsId = (): string => {
        const params = new URLSearchParams(window.location.search);
        const tenantParam = params.get("tenant");
        if (tenantParam) return tenantParam.toLowerCase().replace(/\s/g, "");

        const segments = window.location.pathname.split("/").filter(Boolean);
        const rawPath = segments[0] || "";
        const path = decodeURIComponent(rawPath).toLowerCase().trim();
        if (
          path &&
          ![
            "api",
            "admin",
            "superadmin",
            "reservation",
            "reports",
            "tournaments",
            "ranking",
            "help",
            "guests",
            "adminsettings",
            "undefined",
            "null",
            "public",
            "assets",
            "static",
            "vite",
            "system",
            "super-admin",
          ].includes(path)
        ) {
          return path.replace(/\s/g, "");
        }

        const savedUserStr = localStorage.getItem("v2_current_user");
        if (savedUserStr) {
          const u = JSON.parse(savedUserStr);
          if (u?.vereinsId && u.vereinsId !== "super-admin" && u.vereinsId !== "system") {
            return u.vereinsId.toLowerCase().replace(/\s/g, "");
          }
        }
        return "sv-neuhausen";
      };

      const targetId = getInitVereinsId();
      const isNeuhausen = targetId.includes("neuhausen");

      // 1. Explicit switching target
      const switchingTargetStr = localStorage.getItem("v2_switching_target_club");
      if (switchingTargetStr) {
        const parsedTarget = JSON.parse(switchingTargetStr);
        if (parsedTarget?.vereinsId === targetId) {
          const clubCachedStr = localStorage.getItem(`v2_cached_settings_${targetId}`);
          const base = clubCachedStr ? JSON.parse(clubCachedStr) : DEFAULT_SETTINGS;
          return {
            ...base,
            ...parsedTarget,
            logoUrl: parsedTarget.logoUrl ?? (isNeuhausen ? DEFAULT_SETTINGS.logoUrl : ""),
            headerLogoUrl: parsedTarget.logoUrl ?? (isNeuhausen ? DEFAULT_SETTINGS.headerLogoUrl : ""),
            clubName: parsedTarget.clubName || base.clubName,
            primaryColor: parsedTarget.primaryColor || base.primaryColor,
          };
        }
      }

      // 2. Scoped cached settings for this exact tenant
      const clubCachedStr = localStorage.getItem(`v2_cached_settings_${targetId}`);
      if (clubCachedStr) {
        const parsed = JSON.parse(clubCachedStr);
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          logoUrl: parsed.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.logoUrl : ""),
          headerLogoUrl: parsed.headerLogoUrl || parsed.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.headerLogoUrl : ""),
        };
      }

      // 3. Scoped badge cache
      const cachedBadgeStr = localStorage.getItem(`v2_club_badge_${targetId}`);
      if (cachedBadgeStr) {
        const badgeObj = JSON.parse(cachedBadgeStr);
        return {
          ...DEFAULT_SETTINGS,
          vereinsId: targetId,
          clubName: badgeObj.clubName || (isNeuhausen ? "SV Neuhausen" : targetId),
          logoUrl: badgeObj.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.logoUrl : ""),
          headerLogoUrl: badgeObj.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.headerLogoUrl : ""),
          primaryColor: badgeObj.primaryColor || "#1b4332",
          headerFontFamily: badgeObj.headerFontFamily || (isNeuhausen ? "sans" : "serif"),
          bannerType: isNeuhausen ? "image" : "gradient",
          bannerUrl: isNeuhausen ? DEFAULT_SETTINGS.bannerUrl : "",
          useDefaultBanner: isNeuhausen,
        };
      }

      // 4. Clubs cache
      const clubsCacheStr = localStorage.getItem("v2_clubs_cache");
      if (clubsCacheStr) {
        const clubsList = JSON.parse(clubsCacheStr);
        const matchedClub = clubsList.find((c: any) => (c.vereinsId || c.id || "").toLowerCase().replace(/\s/g, "") === targetId);
        if (matchedClub) {
          const matchedLogo = matchedClub.customHeaderLogoUrl || matchedClub.headerLogoUrl || matchedClub.customLogoUrl || matchedClub.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.logoUrl : "");
          const matchedName = matchedClub.clubName || matchedClub.vereinsName || matchedClub.name || (isNeuhausen ? "SV Neuhausen" : targetId);
          return {
            ...DEFAULT_SETTINGS,
            vereinsId: targetId,
            clubName: matchedName,
            logoUrl: matchedLogo,
            headerLogoUrl: matchedLogo,
            primaryColor: matchedClub.primaryColor || "#1b4332",
            headerFontFamily: matchedClub.headerFontFamily || (isNeuhausen ? "sans" : "serif"),
            bannerType: matchedClub.bannerType || (isNeuhausen ? "image" : "gradient"),
            bannerUrl: matchedClub.bannerUrl || (isNeuhausen ? DEFAULT_SETTINGS.bannerUrl : ""),
            useDefaultBanner: matchedClub.useDefaultBanner !== undefined ? matchedClub.useDefaultBanner : isNeuhausen,
          };
        }
      }

      // 5. General cached settings if matching
      const saved = localStorage.getItem("v2_cached_settings");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.vereinsId === targetId || (!parsed?.vereinsId && isNeuhausen)) {
          return {
            ...DEFAULT_SETTINGS,
            ...parsed,
            logoUrl: parsed.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.logoUrl : ""),
            headerLogoUrl: parsed.headerLogoUrl || parsed.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.headerLogoUrl : ""),
          };
        }
      }

      return {
        ...DEFAULT_SETTINGS,
        vereinsId: targetId,
        clubName: isNeuhausen ? "SV Neuhausen" : targetId,
        logoUrl: isNeuhausen ? DEFAULT_SETTINGS.logoUrl : "",
        headerLogoUrl: isNeuhausen ? DEFAULT_SETTINGS.headerLogoUrl : "",
        headerFontFamily: isNeuhausen ? "sans" : "serif",
        bannerType: isNeuhausen ? "image" : "gradient",
        bannerUrl: isNeuhausen ? DEFAULT_SETTINGS.bannerUrl : "",
        useDefaultBanner: isNeuhausen,
      };
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [rankings, setRankings] = useState<RankingState | null>(null);

  const clubDefaultLanguage: "de" | "en" =
    (settings?.i18n?.defaultLanguage as "de" | "en") || "de";

  const allowedClubLanguages = useMemo<("de" | "en")[]>(() => {
    const raw = (settings?.i18n?.supportedLanguages || [clubDefaultLanguage]) as ("de" | "en")[];
    const deduped = Array.from(
      new Set(raw.filter((l): l is "de" | "en" => l === "de" || l === "en")),
    );
    return deduped.length > 0 ? deduped : [clubDefaultLanguage];
  }, [settings?.i18n?.supportedLanguages, clubDefaultLanguage]);

  const hasMultipleLanguages = allowedClubLanguages.length > 1;

  useEffect(() => {
    const isSuperAdminDashboardOnly = Boolean(
      currentUser && (currentUser.role === Role.SUPER_ADMIN || isSuperAdmin(currentUser)),
    );
    if (isSuperAdminDashboardOnly) return;

    const supported = allowedClubLanguages;
    const clubDefault = clubDefaultLanguage;
    
    // Priority order:
    // 1. Logged-in user preference
    // 2. Previously stored manual visitor preference
    // 3. Automatic browser language detection
    // 4. Club default language
    const storedGuestLang = localStorage.getItem("app_language") as "de" | "en" | null;
    
    let browserLang: "de" | "en" | null = null;
    if (typeof navigator !== "undefined" && navigator.language) {
      const navLang = navigator.language.toLowerCase();
      if (navLang.startsWith("en") && supported.includes("en")) browserLang = "en";
      else if (navLang.startsWith("de") && supported.includes("de")) browserLang = "de";
    }

    let targetLang = (currentUser?.language as "de" | "en") || storedGuestLang || browserLang || clubDefault;
    if (!supported.includes(targetLang)) {
      targetLang = supported.includes(clubDefault) ? clubDefault : supported[0];
    }
    if (i18n.language !== targetLang) {
      i18n.changeLanguage(targetLang);
      localStorage.setItem("app_language", targetLang);
    }
  }, [currentUser, allowedClubLanguages, clubDefaultLanguage, i18n]);

  const handleLanguageChange = (newLang: "de" | "en") => {
    const isSuperAdminDashboardOnly = Boolean(
      currentUser && (currentUser.role === Role.SUPER_ADMIN || isSuperAdmin(currentUser)),
    );
    if (!isSuperAdminDashboardOnly && !allowedClubLanguages.includes(newLang)) {
      return;
    }
    i18n.changeLanguage(newLang);
    localStorage.setItem("app_language", newLang);
    if (currentUser) {
      const updated = { ...currentUser, language: newLang };
      setCurrentUser(updated);
      saveUser(currentVereinsId, updated).catch(console.warn);
    }
    // Update URL hash to match the newly selected language
    if (view && !window.location.hash.includes("events/")) {
      const newSlug = getLocalizedSlugForView(view, newLang);
      window.location.hash = newSlug;
    }
  };

  const getInitialView = () => {
    let hash = window.location.hash.toLowerCase().replace("#", "") as any;
    if (!hash) {
      const params = new URLSearchParams(window.location.search);
      hash = params.get("view")?.toLowerCase() || "";
    }
    if (hash.startsWith("/events/") || hash.startsWith("events/") || hash.includes("events/")) {
      return "tournaments";
    }
    const cleanHash = hash.replace(/^\//, "");
    const resolvedFromSlug = resolveViewFromSlug(cleanHash);
    if (resolvedFromSlug) {
      return resolvedFromSlug as any;
    }

    // Direct slot deep link from widget/external link: Always go straight to reservation view!
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("court") || (params.get("time") && params.get("date"))) {
        return "reservation";
      }
    } catch {}

    // Zero-Flicker: If user is already logged in and no specific view was requested,
    // directly display the reservation view (day view on mobile, week view on desktop)
    try {
      const savedUserStr = localStorage.getItem("v2_current_user");
      if (savedUserStr) {
        const savedUser = JSON.parse(savedUserStr);
        if (savedUser && (savedUser.id || savedUser.name || savedUser.uid)) {
          return "reservation";
        }
      }
    } catch {}

    // If club visibility is configured to show anonymous reservation for non-logged-in visitors
    if (settings?.unauthenticatedViewMode === "anonymous_reservation") {
      return "reservation";
    }

    // If no explicit hash or not logged in, check landing page status
    try {
      const params = new URLSearchParams(window.location.search);
      const tenantParam = params.get("tenant");
      const targetId = tenantParam ? tenantParam.toLowerCase().replace(/\s/g, "") : "sv-neuhausen";
      const cachedLandingStr = sessionStorage.getItem(`v2_landing_page_${targetId}`);
      if (cachedLandingStr) {
        const parsed = JSON.parse(cachedLandingStr);
        if (parsed?.is_enabled === false) {
          return "reservation";
        }
      }
    } catch {}
    return "landing_page";
  };

  const [highlightEventId, setHighlightEventId] = useState<string | null>(() => {
    const hash = window.location.hash;
    const match = hash.match(/#\/events\/([^?&]+)/) || hash.match(/events\/([^?&]+)/);
    return match ? match[1] : null;
  });
  const [redirectTo, setRedirectTo] = useState<string | null>(null);

  const isEmbeddedMode = useMemo(() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    const hash = window.location.hash.toLowerCase();
    return (
      params.get("embed") === "courts" ||
      params.get("embed") === "true" ||
      params.get("widget") === "courts" ||
      hash.includes("embed=courts")
    );
  }, []);

  const [view, setView] = useState<
    | "landing_page"
    | "reservation"
    | "reports"
    | "tournaments"
    | "ranking"
    | "impressum"
    | "adminSettings"
    | "guests"
    | "league"
    | "championship"
    | "arbeitseinsaetze"
  >(getInitialView);
  const [landingPageConfig, setLandingPageConfig] = useState<LandingPageConfig>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const tenantParam = params.get("tenant");
      const targetId = tenantParam ? tenantParam.toLowerCase().replace(/\s/g, "") : "sv-neuhausen";
      const cached = sessionStorage.getItem(`v2_landing_page_${targetId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.items)) return parsed as LandingPageConfig;
      }
    } catch {}
    return DEFAULT_LANDING_PAGE;
  });
  const [isStartPageLoginModalOpen, setIsStartPageLoginModalOpen] = useState(false);
  const [pendingAuthAction, setPendingAuthAction] = useState<
    { type: "view"; view: typeof view } | { type: "profile" } | null
  >(null);
  const [adminInitialTab, setAdminInitialTab] = useState<string>("allgemein");
  const [mobileViewType, setMobileViewType] = useState<"day" | "week">("day");
  const [desktopViewType, setDesktopViewType] = useState<"day" | "week">("week");
  const [mobileSelectedDate, setMobileSelectedDate] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const dateParam = params.get("date");
      if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
        return dateParam;
      }
    }
    const today = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  });

  const getTodayStr = () => {
    const today = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    return `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  };

  const isMobileBackDisabled = (() => {
    const d = new Date(mobileSelectedDate);
    const step = mobileViewType === "day" ? 1 : 7;
    d.setDate(d.getDate() - step);
    const pad = (n: number) => n.toString().padStart(2, "0");
    const targetDateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    const minDate = new Date();
    minDate.setDate(minDate.getDate() - 28);
    const minDateStr = `${minDate.getFullYear()}-${pad(minDate.getMonth() + 1)}-${pad(minDate.getDate())}`;

    return targetDateStr < minDateStr;
  })();

  const handleNavigateMobileDate = (amount: number) => {
    if (amount < 0 && isMobileBackDisabled) return;
    const d = new Date(mobileSelectedDate);
    const step = mobileViewType === "day" ? 1 : 7;
    d.setDate(d.getDate() + amount * step);
    const pad = (n: number) => n.toString().padStart(2, "0");
    setMobileSelectedDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  };

  const getWeekDates = (dateStr: string) => {
    const dates: string[] = [];
    const curr = new Date(dateStr);
    const day = curr.getDay();
    const diff = curr.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(curr.setDate(diff));
    const pad = (n: number) => n.toString().padStart(2, "0");
    for (let i = 0; i < 7; i++) {
      const next = new Date(monday);
      next.setDate(monday.getDate() + i);
      dates.push(`${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`);
    }
    return dates;
  };

  const [showMobileCalendar, setShowMobileCalendar] = useState(false);
  const [tempSelectedDate, setTempSelectedDate] =
    useState<string>(mobileSelectedDate);
  const [calendarMonth, setCalendarMonth] = useState<Date>(new Date());
  const [calendarSwipeDirection, setCalendarSwipeDirection] = useState<1 | -1>(1);
  const calTouchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const handleCalendarNavigateMonth = (direction: 1 | -1) => {
    setCalendarSwipeDirection(direction);
    const m = new Date(calendarMonth);
    m.setMonth(m.getMonth() + direction);
    setCalendarMonth(m);
  };

  const handleCalendarTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    calTouchStartRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
  };

  const handleCalendarTouchEnd = (e: React.TouchEvent) => {
    if (!calTouchStartRef.current) return;
    const touch = e.changedTouches[0];
    const diffX = touch.clientX - calTouchStartRef.current.x;
    const diffY = touch.clientY - calTouchStartRef.current.y;
    const elapsed = Date.now() - calTouchStartRef.current.time;
    calTouchStartRef.current = null;

    if (elapsed > 1000) return;

    const threshold = 38;
    if (Math.abs(diffX) > threshold && Math.abs(diffX) > Math.abs(diffY) * 1.2) {
      if (diffX > 0) {
        // Swiped right -> Vorheriger Monat
        handleCalendarNavigateMonth(-1);
      } else {
        // Swiped left -> Nächster Monat
        handleCalendarNavigateMonth(1);
      }
    }
  };
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [adminSettingsDirty, setAdminSettingsDirty] = useState(false);
  const [pendingView, setPendingView] = useState<
    | "reservation"
    | "reports"
    | "tournaments"
    | "ranking"
    | "impressum"
    | "adminSettings"
    | "guests"
    | null
  >(null);
  const [triggerAdminSave, setTriggerAdminSave] = useState(0);
  const [isWelcomeExpanded, setIsWelcomeExpanded] = useState(false);

  const isPublicGuestView = (targetView: typeof view) => {
    if (targetView === "reservation" || targetView === "impressum") return true;
    if (targetView === "landing_page" && settings?.unauthenticatedViewMode !== "anonymous_reservation") {
      return true;
    }
    return false;
  };

  const handleSetView = (newView: typeof view) => {
    // For unauthenticated visitors, accessing restricted tabs prompts for login
    if (!currentUser && !isPublicGuestView(newView)) {
      setPendingAuthAction({ type: "view", view: newView });
      const currentLang = (i18n.language as "de" | "en") || "de";
      const slug = getLocalizedSlugForView(newView, currentLang);
      if (slug) window.location.hash = slug;
      setIsStartPageLoginModalOpen(true);
      return;
    }

    if (
      view === "adminSettings" &&
      adminSettingsDirty &&
      newView !== "adminSettings"
    ) {
      setPendingView(newView);
    } else {
      setView(newView);
    }
  };

  const handleOpenProfile = () => {
    if (!currentUser) {
      setPendingAuthAction({ type: "profile" });
      setIsStartPageLoginModalOpen(true);
      return;
    }
    setShowProfile(true);
  };

  const handleMoreTileClick = (targetView: typeof view) => {
    if (!currentUser && !isPublicGuestView(targetView)) {
      setPendingAuthAction({ type: "view", view: targetView });
      const currentLang = (i18n.language as "de" | "en") || "de";
      const slug = getLocalizedSlugForView(targetView, currentLang);
      if (slug) window.location.hash = slug;
      setIsStartPageLoginModalOpen(true);
      return;
    }
    handleSetView(targetView);
    setIsMoreMenuOpen(false);
  };

  useEffect(() => {
    let isMounted = true;
    const unsub = listenToLandingPageConfig(currentVereinsId, (cfg) => {
      if (!isMounted) return;
      setLandingPageConfig(cfg);
      const hash = window.location.hash.replace(/^#\/?/, "").toLowerCase();
      const isStartActive = (settings.modules?.landing_page !== false) && (cfg.is_enabled !== false);
      const isExplicitStartHash = hash === "startseite" || hash === "landing" || hash === "home";
      const hasSavedUser = !!(currentUser || localStorage.getItem("v2_current_user"));

      if (settings?.unauthenticatedViewMode === "anonymous_reservation" && !hasSavedUser && !isExplicitStartHash) {
        if (view === "landing_page") {
          setView("reservation");
        }
      } else if (isStartActive && (isExplicitStartHash || (!hash && !hasSavedUser))) {
        setView("landing_page");
      } else if (!isStartActive && view === "landing_page") {
        setView("reservation");
      }
    });

    return () => {
      isMounted = false;
      unsub();
    };
  }, [currentVereinsId, settings.modules?.landing_page, settings?.unauthenticatedViewMode, currentUser]);
  const [isAdminDropdownOpen, setIsAdminDropdownOpen] = useState(false);
  const [isMehrDropdownOpen, setIsMehrDropdownOpen] = useState(false);
  const mehrDropdownTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleMehrMouseEnter = () => {
    if (mehrDropdownTimeoutRef.current) {
      clearTimeout(mehrDropdownTimeoutRef.current);
      mehrDropdownTimeoutRef.current = null;
    }
    setIsMehrDropdownOpen(true);
  };

  const handleMehrMouseLeave = () => {
    if (mehrDropdownTimeoutRef.current) {
      clearTimeout(mehrDropdownTimeoutRef.current);
    }
    mehrDropdownTimeoutRef.current = setTimeout(() => {
      setIsMehrDropdownOpen(false);
    }, 200);
  };

  const closeMehrDropdown = () => {
    if (mehrDropdownTimeoutRef.current) {
      clearTimeout(mehrDropdownTimeoutRef.current);
      mehrDropdownTimeoutRef.current = null;
    }
    setIsMehrDropdownOpen(false);
  };

  useEffect(() => {
    return () => {
      if (mehrDropdownTimeoutRef.current) {
        clearTimeout(mehrDropdownTimeoutRef.current);
      }
    };
  }, []);
  const [showProfile, setShowProfile] = useState(false);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [triggerAceWelcome, setTriggerAceWelcome] = useState(false);

  // Global System Settings (Chatbot & SuperAdmin Flags)
  const [globalSystemSettings, setGlobalSystemSettings] = useState<GlobalSystemSettings>(() => {
    try {
      const cached = localStorage.getItem("system_chatbot_enabled");
      return { chatbotEnabled: cached !== "false" };
    } catch {
      return { chatbotEnabled: true };
    }
  });

  useEffect(() => {
    const unsub = listenToGlobalSystemSettings((settings) => {
      setGlobalSystemSettings(settings);
    });
    return () => unsub();
  }, []);

  // Close onboarding modal if user logs out
  useEffect(() => {
    if (!currentUser) {
      setShowOnboardingModal(false);
    }
  }, [currentUser?.id]);

  // Keep currentUser onboarding status synchronized with Firestore users listener
  useEffect(() => {
    if (!currentUser || !users) return;
    const userKey = (currentUser.id || currentUser.name || "").toLowerCase().replace(/\s/g, "");
    const nameKey = (currentUser.name || "").toLowerCase().replace(/\s/g, "");
    const dbUser = users[userKey] || (currentUser.id ? users[currentUser.id] : undefined) || (nameKey ? users[nameKey] : undefined);
    if (dbUser) {
      const dbPending = !!(dbUser.onboarding_pending ?? (dbUser as any).onboardingPending);
      const currPending = !!(currentUser.onboarding_pending ?? (currentUser as any).onboardingPending);
      const hasChanges =
        (dbUser.avatarUrl !== undefined && dbUser.avatarUrl !== currentUser.avatarUrl) ||
        (dbUser.avatarIcon !== undefined && dbUser.avatarIcon !== currentUser.avatarIcon) ||
        (dbUser.avatarColor !== undefined && dbUser.avatarColor !== currentUser.avatarColor) ||
        (dbPending !== currPending);
      if (hasChanges) {
        setCurrentUser((prev) => (prev ? {
          ...prev,
          ...(dbUser.avatarUrl !== undefined ? { avatarUrl: dbUser.avatarUrl } : {}),
          ...(dbUser.avatarIcon !== undefined ? { avatarIcon: dbUser.avatarIcon } : {}),
          ...(dbUser.avatarColor !== undefined ? { avatarColor: dbUser.avatarColor } : {}),
          onboarding_pending: dbPending,
          onboardingPending: dbPending,
        } : null));
      }
    }
  }, [users, currentUser?.id, currentUser?.name, currentUser?.onboarding_pending, (currentUser as any)?.onboardingPending]);

  // Automatically show onboarding modal if user has onboarding pending (e.g. on login, page refresh or auth restore)
  useEffect(() => {
    if (!currentUser || proxyUser) {
      setShowOnboardingModal(false);
      return;
    }

    const isSuper = isSuperAdmin(currentUser) || currentUser.role === Role.SUPER_ADMIN || (currentUser as any).role === "super-admin" || currentUser.vereinsId === "super-admin";
    if (isSuper) {
      setShowOnboardingModal(false);
      return;
    }

    const isPending = !!(currentUser.onboarding_pending ?? (currentUser as any).onboardingPending);
    if (!isPending) {
      setShowOnboardingModal(false);
      return;
    }

    const userKey = currentUser.id || currentUser.name;
    const dismissed = sessionStorage.getItem(`onboarding_dismissed_${userKey}`);
    if (!dismissed) {
      setShowOnboardingModal(true);
    }
  }, [currentUser?.id, currentUser?.name, currentUser?.onboarding_pending, (currentUser as any)?.onboardingPending, proxyUser]);

  const [initialBookingSlot, setInitialBookingSlot] = useState<{ date: string; time: string; court: string } | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const court = params.get("court");
      const time = params.get("time");
      const date = params.get("date");
      if (court && time && date) {
        return { court, time, date };
      }
    } catch {}
    return null;
  });

  // Clean slot deep link parameters from URL after capturing them
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.has("court") || params.has("time") || params.has("date")) {
          params.delete("court");
          params.delete("time");
          params.delete("date");
          const newSearch = params.toString() ? `?${params.toString()}` : "";
          window.history.replaceState({}, "", `${window.location.pathname}${newSearch}${window.location.hash}`);
        }
      } catch {}
    }
  }, []);

  const [allClubs, setAllClubs] = useState<any[]>([]);
  const [userClubs, setUserClubs] = useState<UserClub[]>([]);
  const [isMobileClubDropdownOpen, setIsMobileClubDropdownOpen] = useState(false);

  useEffect(() => {
    if (!isMoreMenuOpen) {
      setIsMobileClubDropdownOpen(false);
    }
  }, [isMoreMenuOpen]);

  // 1. Subscribe to active system clubs
  useEffect(() => {
    const unsub = listenToClubs((clubsList) => {
      const activeClubs = (clubsList || []).filter(
        (c) =>
          c.aktiv !== false &&
          c.geloescht !== true &&
          c.deleted !== true &&
          !c.deletedAt &&
          c.vereinsId !== "super-admin" &&
          c.vereinsId !== "system"
      );
      setAllClubs(activeClubs);
      try {
        localStorage.setItem("v2_clubs_cache", JSON.stringify(activeClubs));
          activeClubs.forEach((c) => {
          if (c.vereinsId) {
            const isNeuhausen = String(c.vereinsId).toLowerCase().includes("neuhausen");
            const logo = c.customHeaderLogoUrl || c.headerLogoUrl || c.customLogoUrl || c.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.logoUrl : "");
            const name = c.clubName || c.vereinsName || c.name || c.vereinsId;
            const headerFont = c.headerFontFamily || (isNeuhausen ? "sans" : "serif");
            localStorage.setItem(`v2_club_badge_${c.vereinsId}`, JSON.stringify({
              vereinsId: c.vereinsId,
              clubName: name,
              logoUrl: logo,
              primaryColor: c.primaryColor || "#1b4332",
              headerFontFamily: headerFont,
            }));
          }
        });

        // Dynamic fallback: If no explicit tenant in URL and current club does not exist, use first active club
        if (activeClubs.length > 0) {
          const urlParams = new URLSearchParams(window.location.search);
          const explicitTenant = urlParams.get("tenant");
          const firstSegment = window.location.pathname.split("/").filter(Boolean)[0]?.toLowerCase();
          const isSystemRoute = [
            "login", "auth", "register", "wochenplan", "belegungsplan",
            "superadmin", "super-admin", "admin", "settings", "profil",
            "profile", "championship", "turnier", "turniere", "ranking",
            "liga", "league", "bento", "worklet", "arbeitseinsaetze",
            "help", "guests", "adminsettings", "undefined", "null",
            "public", "assets", "static", "vite", "system",
          ].includes(firstSegment);

          if (!explicitTenant && (!firstSegment || isSystemRoute)) {
            const currentId = (settings?.vereinsId || "").toLowerCase().replace(/\s/g, "");
            const exists = activeClubs.some(
              (c) => (c.vereinsId || c.id || "").toLowerCase().replace(/\s/g, "") === currentId
            );
            if (!exists && activeClubs[0]?.vereinsId) {
              handleSwitchClub(activeClubs[0].vereinsId, false);
            }
          }
        }
      } catch (e) {
        console.warn(e);
      }
    });
    return () => {
      if (unsub) unsub();
    };
  }, [settings?.vereinsId]);

  // 2. Resolve user clubs when active user or system clubs change
  useEffect(() => {
    const activeUser = proxyUser || currentUser;
    if (!activeUser) {
      setUserClubs([]);
      return;
    }

    let isMounted = true;
    async function resolveClubs() {
      const clubMap = new Map<string, UserClub>();

      const resolveCleanName = (vId: string, matched: any, rawItem?: any): string => {
        const isUserDoc = rawItem && typeof rawItem === "object" && ('email' in rawItem || 'personId' in rawItem || 'username' in rawItem || 'firstName' in rawItem || ('role' in rawItem && !('clubName' in rawItem) && !('vereinsName' in rawItem)));
        
        const candidates = [
          matched?.name,
          matched?.shortName,
          matched?.abbreviation,
          matched?.clubName,
          matched?.vereinsName,
          typeof rawItem === "object" ? rawItem?.clubName : null,
          typeof rawItem === "object" ? rawItem?.vereinsName : null,
          (typeof rawItem === "object" && !isUserDoc) ? rawItem?.name : null,
          (typeof rawItem === "object" && !isUserDoc) ? rawItem?.shortName : null,
          (typeof rawItem === "object" && !isUserDoc) ? rawItem?.abbreviation : null,
        ];

        if (vId === currentVereinsId && settings?.clubName) {
          candidates.unshift(settings.clubName);
        }

        for (const cand of candidates) {
          if (typeof cand === "string" && cand.trim()) {
            const trimmed = cand.trim();
            if (!["api", "default", "system", "super-admin"].includes(trimmed.toLowerCase())) {
              return trimmed;
            }
          }
        }

        if (settings?.clubName && typeof settings.clubName === "string") {
          const trimmed = settings.clubName.trim();
          if (!["api", "default", "system", "super-admin"].includes(trimmed.toLowerCase())) {
            return trimmed;
          }
        }

        if (vId && typeof vId === "string" && !["api", "default", "system", "super-admin"].includes(vId.toLowerCase())) {
          return vId;
        }

        return "Verein";
      };

      const toCanon = (val: any) => getCanonicalClubId(val) || String(val || "").trim().toLowerCase().replace(/\s/g, "");
      const findClubMatch = (val: any) => {
        const target = toCanon(val);
        return allClubs.find((ac) => toCanon(ac.vereinsId || ac.id) === target);
      };

      const addClubToMap = (vId: string, matched: any, rawItem?: any, overrideRole?: Role) => {
        if (!vId) return;
        const rawNorm = String(vId).trim().toLowerCase().replace(/\s/g, "");
        const normKey = toCanon(vId);
        if (!normKey || rawNorm === "super-admin" || rawNorm === "system") return;

        if (!clubMap.has(normKey)) {
          const isHomeClub = normKey === toCanon(activeUser.vereinsId);
          const isNeuhausen = normKey.includes("neuhausen");
          const resolvedRole = overrideRole || 
            (typeof rawItem === "object" ? rawItem?.role : undefined) || 
            (isHomeClub ? activeUser.role : Role.MITGLIED) || 
            Role.MITGLIED;

          const resolvedHeaderFont: "sans" | "serif" | "sporty" =
            matched?.headerFontFamily ||
            rawItem?.headerFontFamily ||
            (isNeuhausen ? "sans" : "serif");

          const resolvedPrimaryColor =
            matched?.primaryColor || rawItem?.primaryColor || (isNeuhausen ? "#1b4332" : undefined);

          const resolvedId = matched?.vereinsId || matched?.id || (normKey === "tcsportsgeist" ? "tc-sportsgeist" : vId);

          clubMap.set(normKey, {
            id: resolvedId,
            vereinsId: resolvedId,
            clubName: resolveCleanName(resolvedId, matched, rawItem),
            headerFontFamily: resolvedHeaderFont,
            primaryColor: resolvedPrimaryColor,
            role: resolvedRole,
            is_tenant: !!matched,
            type: matched ? 'club' : 'unknown'
          });
        }
      };

      // A. Active user's current club
      if (activeUser.vereinsId && activeUser.vereinsId !== "super-admin" && activeUser.vereinsId !== "system") {
        const currentMatch = findClubMatch(activeUser.vereinsId);
        addClubToMap(activeUser.vereinsId, currentMatch, undefined, activeUser.role);
      }

      // B. Explicit user.clubs property
      if (Array.isArray(activeUser.clubs)) {
        activeUser.clubs.forEach((c: any) => {
          const vId = typeof c === "string" ? c : (c?.id || c?.vereinsId);
          if (vId) {
            const matched = findClubMatch(vId);
            addClubToMap(vId, matched, c);
          }
        });
      }

      // B2. Explicit user.clubIds property (array of strings or objects)
      if (Array.isArray((activeUser as any).clubIds)) {
        (activeUser as any).clubIds.forEach((vId: any) => {
          const rawId = typeof vId === "string" ? vId : (vId?.id || vId?.vereinsId);
          if (rawId) {
            const matched = findClubMatch(rawId);
            addClubToMap(rawId, matched, typeof vId === "object" ? vId : undefined);
          }
        });
      }

      // C. Search Firestore 'users' and 'memberships' collections across all tenants
      try {
        const searchTasks = [];
        const normUsername = activeUser.name ? activeUser.name.toLowerCase().replace(/\s/g, "") : "";
        if (normUsername && normUsername !== "superadmin") {
          searchTasks.push(getDocs(query(collection(db, "users"), where("username", "==", normUsername))));
        }
        const cleanEmail = activeUser.email && !activeUser.is_placeholder_email && !activeUser.email.startsWith("no-email.") ? activeUser.email.trim() : "";
        if (cleanEmail) {
          searchTasks.push(getDocs(query(collection(db, "users"), where("email", "==", cleanEmail))));
          searchTasks.push(getDocs(query(collection(db, "memberships"), where("email", "==", cleanEmail))));
        }
        const pId = (activeUser as any).personId || activeUser.id;
        if (pId && !pId.includes("_")) {
          searchTasks.push(getDocs(query(collection(db, "users"), where("personId", "==", pId))));
          searchTasks.push(getDocs(query(collection(db, "memberships"), where("personId", "==", pId))));
          searchTasks.push(getDocs(query(collection(db, "memberships"), where("userId", "==", pId))));
        }

        if (searchTasks.length > 0) {
          const querySnaps = await Promise.all(searchTasks);
          querySnaps.forEach((snap) => {
            snap.docs.forEach((docSnap) => {
              const d = docSnap.data();
              const tenantId = d.tenantId || d.vereinsId || d.vereinId || d.clubId;
              if (tenantId) {
                const matched = findClubMatch(tenantId);
                addClubToMap(tenantId, matched, d, d.role === "admin" ? Role.ADMIN : Role.MITGLIED);
              }
            });
          });
        }
      } catch (e) {
        console.warn("Error resolving multi-club user accounts:", e);
      }

      if (!isMounted) return;
      const resolvedList = Array.from(clubMap.values());
      setUserClubs(resolvedList);
    }

    resolveClubs();
    return () => {
      isMounted = false;
    };
  }, [currentUser?.id, currentUser?.name, currentUser?.email, currentUser?.vereinsId, (currentUser as any)?.clubIds, proxyUser?.id, proxyUser?.name, proxyUser?.email, proxyUser?.vereinsId, (proxyUser as any)?.clubIds, allClubs]);

  const uniqueUserClubsRaw = useMemo(() => {
    const activeUser = proxyUser || currentUser;
    if (!activeUser) return [];

    const toCanon = (v: any) => getCanonicalClubId(v) || String(v || "").trim().toLowerCase().replace(/\s/g, "");
    const baseList = getUserClubs(activeUser, allClubs);

    // Merge any dynamically resolved clubs from Firestore queries without creating canonical duplicates
    if (userClubs && userClubs.length > 0) {
      userClubs.forEach((c) => {
        const cId = c.vereinsId || c.id;
        if (cId) {
          const normKey = toCanon(cId);
          if (!baseList.some((existing) => toCanon(existing.vereinsId || existing.id) === normKey)) {
            baseList.push(c);
          }
        }
      });
    }

    return baseList.sort((a: any, b: any) => {
      const nameA = String(a.clubName || a.name || a.id || "").toLowerCase();
      const nameB = String(b.clubName || b.name || b.id || "").toLowerCase();
      return nameA.localeCompare(nameB, 'de', { sensitivity: 'base' });
    });
  }, [userClubs, currentUser, proxyUser, allClubs]);

  const uniqueUserClubs = useMemo(() => {
    const isDirectSuperAdmin = !proxyUser && !superAdminContext && isSuperAdmin(currentUser);
    const isSuperAdminAufschalten = !proxyUser && Boolean(superAdminContext) && (
      isSuperAdmin(currentUser) || String(currentUser?.id || "").startsWith("temp-admin-")
    );

    // 1. Superadmin (direct OR via "Aufschalten", and NOT simulating a member via proxyUser):
    // Always has access to switch between ALL active created clubs.
    if (isDirectSuperAdmin || isSuperAdminAufschalten) {
      if (allClubs && allClubs.length > 0) {
        const seen = new Set<string>();
        const mapped: UserClub[] = [];
        allClubs.forEach((c) => {
          if (c.geloescht === true || c.deleted === true || Boolean(c.deletedAt) || c.aktiv === false) return;
          const vId = c.vereinsId || c.id;
          if (!vId) return;
          const rawLower = String(vId).trim().toLowerCase();
          if (rawLower === "super-admin" || rawLower === "system") return;
          const canon = getCanonicalClubId(vId) || rawLower.replace(/\s/g, "");
          if (seen.has(canon)) return;
          seen.add(canon);

          const cName = c.clubName || c.vereinsName || c.name || vId;
          const logo = c.customHeaderLogoUrl || c.headerLogoUrl || c.customLogoUrl || c.logoUrl;
          const isNeuhausen = canon.includes("neuhausen");
          mapped.push({
            id: String(vId),
            vereinsId: String(vId),
            clubName: String(cName),
            logoUrl: logo,
            headerFontFamily: c.headerFontFamily || (isNeuhausen ? "sans" : "serif"),
            primaryColor: c.primaryColor,
            role: isDirectSuperAdmin ? Role.SUPER_ADMIN : Role.ADMIN,
            type: 'club',
            is_tenant: true,
          });
        });
        return mapped.sort((a, b) => a.clubName.localeCompare(b.clubName, 'de', { sensitivity: 'base' }));
      }
      return uniqueUserClubsRaw;
    }

    // 2. Normal user OR simulated user (via yellow club-proxy `proxyUser` OR red "Login as User"):
    // Strictly show ONLY the clubs that the simulated user actually belongs to.
    return uniqueUserClubsRaw;
  }, [uniqueUserClubsRaw, currentUser, proxyUser, superAdminContext, allClubs]);

  const [dynamicLeagues, setDynamicLeagues] = useState<DynamicLeague[]>([]);
  useEffect(() => {
    const unsub = listenToDynamicLeagues((list) => {
      setDynamicLeagues(list);
    });
    return () => unsub();
  }, []);

  const matchedClubFromList = allClubs.find(
    (c) =>
      (getCanonicalClubId(c.vereinsId || c.id) || (c.vereinsId || c.id || "").toLowerCase().replace(/\s/g, "")) ===
      (getCanonicalClubId(currentVereinsId) || currentVereinsId.toLowerCase().replace(/\s/g, "")),
  );

  const isClubLeagueActive =
    (matchedClubFromList !== undefined
      ? (matchedClubFromList.enableLeague !== false && matchedClubFromList.modules?.league !== false)
      : true) &&
    settings.modules?.league === true &&
    (settings as any).enableLeague !== false;

  const hasActiveDynamicLeagues =
    dynamicLeagues.length === 0 ||
    dynamicLeagues.some(
      (l) =>
        l.active !== false &&
        l.isActive !== false &&
        l.status !== "inactive" &&
        l.status !== "archived",
    );

  const isLeagueEnabled = isClubLeagueActive && hasActiveDynamicLeagues;

  const [loginForm, setLoginForm] = useState(() => {
    const segments = window.location.pathname.split("/").filter(Boolean);
    const firstSegment = segments[0]?.toLowerCase() || "";
    const isSystemRoute = [
      "api",
      "admin",
      "superadmin",
      "reservation",
      "reports",
      "tournaments",
      "ranking",
      "help",
      "guests",
      "adminsettings",
      "undefined",
      "null",
      "public",
      "assets",
      "static",
      "vite",
      "system",
      "super-admin",
    ].includes(firstSegment);
    const urlParams = new URLSearchParams(window.location.search);
    const tenantParam = urlParams.get("tenant");
    const resolvedVereinsId =
      firstSegment && !isSystemRoute
        ? firstSegment
        : tenantParam || "sv-neuhausen";
    return { username: "", password: "", vereinsId: resolvedVereinsId };
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSwitchingClub, setIsSwitchingClub] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSettingsLoaded, setIsSettingsLoaded] = useState(false);

  // Token-based initial account activation / password reset modal
  const [tokenAuthModal, setTokenAuthModal] = useState<{
    token: string;
    userId: string;
    type: "activation" | "reset";
  } | null>(null);

  useEffect(() => {
    const checkTokenAuthInUrl = () => {
      const hash = window.location.hash || "";
      const isActivate = hash.includes("activate");
      const isReset = hash.includes("reset-password") || hash.includes("password-reset");

      if (isActivate || isReset) {
        let paramsString = "";
        if (hash.includes("?")) {
          paramsString = hash.substring(hash.indexOf("?") + 1);
        } else if (window.location.search) {
          paramsString = window.location.search.substring(1);
        }

        const params = new URLSearchParams(paramsString);
        const token = params.get("token");
        const userId = params.get("userId") || params.get("user") || params.get("uid");

        if (token && userId) {
          setTokenAuthModal({
            token,
            userId,
            type: isReset ? "reset" : "activation",
          });
        }
      }
    };

    checkTokenAuthInUrl();
    window.addEventListener("hashchange", checkTokenAuthInUrl);
    return () => window.removeEventListener("hashchange", checkTokenAuthInUrl);
  }, []);

  const isTenantRoute = useMemo(() => {
    const segments = window.location.pathname.split("/").filter(Boolean);
    const rawPath = segments[0] || "";
    const path = decodeURIComponent(rawPath).toLowerCase().trim();
    const params = new URLSearchParams(window.location.search);
    const tenantParam = params.get("tenant");

    const isSystemPath = [
      "api",
      "admin",
      "superadmin",
      "reservation",
      "reports",
      "tournaments",
      "ranking",
      "help",
      "guests",
      "adminsettings",
      "undefined",
      "null",
      "public",
      "assets",
      "static",
      "vite",
      "system",
      "super-admin",
      "",
    ].includes(path);

    return Boolean(tenantParam) || (Boolean(path) && !isSystemPath);
  }, []);

  const isSuperadminRoute = useMemo(() => {
    const segments = window.location.pathname.split("/").filter(Boolean);
    const firstRoute = segments[0]?.toLowerCase();
    return firstRoute === "superadmin" || firstRoute === "admin" || (currentUser?.role === Role.SUPER_ADMIN && !isTenantRoute);
  }, [currentUser?.role, isTenantRoute]);

  const effectiveCurrentUser = useMemo(() => {
    return currentUser;
  }, [currentUser]);

  useEffect(() => {
    const checkLoginIntent = () => {
      if (currentUser) {
        setIsStartPageLoginModalOpen(false);
        return;
      }
      const hash = window.location.hash.toLowerCase().replace(/^#\/?/, "");
      const params = new URLSearchParams(window.location.search);
      if (
        hash === "login" ||
        hash.startsWith("login") ||
        params.get("login") === "true" ||
        params.get("login") === "1" ||
        params.get("view") === "login"
      ) {
        setIsStartPageLoginModalOpen(true);
      }
    };
    checkLoginIntent();
    window.addEventListener("hashchange", checkLoginIntent);
    return () => window.removeEventListener("hashchange", checkLoginIntent);
  }, [currentUser]);

  const anonymizedBookings = useMemo(() => {
    // Non-authenticated visitors strictly receive anonymized bookings (Option A)
    if (!currentUser) {
      return bookings.map((b) => ({
        ...b,
        title: b.isLocked ? (b.reason || "Gesperrt") : "Belegt",
        players: Array.isArray(b.players) ? b.players.map(() => "Belegt") : ["Belegt"],
        comment: "",
        reason: b.isLocked ? (b.reason || "Gesperrt") : "Belegt",
        type: b.isLocked ? "locked" : "booking",
      }));
    }

    if (!isPublicWochenplanRoute) return bookings;
    if (settings?.publicCalendar?.showNames) return bookings;
    
    return bookings.map(b => ({
      ...b,
      title: b.isLocked ? (b.reason || "Gesperrt") : "Belegt",
      players: Array.isArray(b.players) ? b.players.map(() => "Belegt") : ["Belegt"],
      comment: "",
      reason: b.isLocked ? (b.reason || "Gesperrt") : "Belegt",
      type: b.isLocked ? "locked" : "booking"
    }));
  }, [bookings, isPublicWochenplanRoute, settings?.publicCalendar?.showNames, currentUser]);

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();

    const firstDayOfMonth = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    let startDayOfWeek = firstDayOfMonth.getDay() - 1;
    if (startDayOfWeek === -1) startDayOfWeek = 6;

    const days = [];

    const prevMonthDays = new Date(year, month, 0).getDate();
    for (let i = startDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthDays - i);
      const pad = (n: number) => n.toString().padStart(2, "0");
      const dateString = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      days.push({
        day: d.getDate(),
        dateString,
        isCurrentMonth: false,
      });
    }

    for (let i = 1; i <= daysInMonth; i++) {
      const d = new Date(year, month, i);
      const pad = (n: number) => n.toString().padStart(2, "0");
      const dateString = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      days.push({
        day: i,
        dateString,
        isCurrentMonth: true,
      });
    }

    const remainingDays = 42 - days.length;
    for (let i = 1; i <= remainingDays; i++) {
      const d = new Date(year, month + 1, i);
      const pad = (n: number) => n.toString().padStart(2, "0");
      const dateString = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      days.push({
        day: i,
        dateString,
        isCurrentMonth: false,
      });
    }

    return days;
  }, [calendarMonth]);

  const miniCalClubsList = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    const toCanon = (v: any) => getCanonicalClubId(v) || String(v || "").toLowerCase().replace(/\s/g, "");
    if (allClubs && allClubs.length > 0) {
      allClubs.forEach((c) => {
        const cId = c.vereinsId || c.id;
        if (cId && !["super-admin", "system"].includes(String(cId).toLowerCase())) {
          map.set(toCanon(cId), {
            id: String(cId),
            name: c.clubName || c.vereinsName || c.name || String(cId),
          });
        }
      });
    }
    if (uniqueUserClubsRaw && uniqueUserClubsRaw.length > 0) {
      uniqueUserClubsRaw.forEach((c) => {
        const cId = c.vereinsId || c.id;
        if (cId && !["super-admin", "system"].includes(String(cId).toLowerCase())) {
          const key = toCanon(cId);
          if (!map.has(key)) {
            map.set(key, {
              id: String(cId),
              name: c.clubName || c.vereinsName || c.name || String(cId),
            });
          }
        }
      });
    }
    if (currentVereinsId) {
      const key = toCanon(currentVereinsId);
      if (!map.has(key)) {
        map.set(key, {
          id: currentVereinsId,
          name: settings?.clubName || currentVereinsId,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, "de", { sensitivity: "base" }));
  }, [allClubs, uniqueUserClubsRaw, currentVereinsId, settings?.clubName]);

  const isAdmin = useMemo(() => {
    const activeUser = proxyUser || currentUser;
    if (!activeUser) return false;
    if (isSuperAdmin(activeUser)) return true;
    return isClubAdmin(activeUser, currentVereinsId, allClubs);
  }, [currentUser, proxyUser, currentVereinsId, allClubs]);

  // Initial Fallback
  useEffect(() => {
    if (!isPublicWochenplanRoute) {
      const params = new URLSearchParams(window.location.search);
      if (!params.has("tenant") && currentVereinsId) {
        params.set("tenant", currentVereinsId);
        window.history.replaceState({}, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
      }
    }
  }, [currentVereinsId, isPublicWochenplanRoute]);

  // Deep linking and Auth Guard Redirects
  useEffect(() => {
    const handleDeepLinking = () => {
      if (!isAuthReady) return;
      const hash = window.location.hash;
      const cleanHash = hash.replace("#", "").replace(/^\//, "");

      if (!currentUser) {
        // Redirection for guests
        if (cleanHash.startsWith("events/")) {
          window.location.hash = `/login?redirectTo=${encodeURIComponent("/" + cleanHash)}`;
        } else if (hash.includes("redirectTo=")) {
          const match = hash.match(/redirectTo=([^&]+)/);
          if (match) {
            setRedirectTo(decodeURIComponent(match[1]));
          }
        } else {
          const resolved = resolveViewFromSlug(cleanHash);
          if (resolved && !isPublicGuestView(resolved as typeof view)) {
            setPendingAuthAction({ type: "view", view: resolved as typeof view });
            setView(
              settings?.unauthenticatedViewMode === "anonymous_reservation" ||
                settings.modules?.landing_page === false ||
                landingPageConfig?.is_enabled === false
                ? "reservation"
                : "landing_page"
            );
            setIsStartPageLoginModalOpen(true);
          }
        }
      } else {
        // Logged-in routing
        if (cleanHash.startsWith("events/")) {
          const match = cleanHash.match(/^events\/([^?&]+)/);
          if (match) {
            setHighlightEventId(match[1]);
          }
          setView((prev) => prev !== "tournaments" ? "tournaments" : prev);
        } else {
          const resolved = resolveViewFromSlug(cleanHash);
          if (resolved) {
            setView((prev) => (prev !== resolved ? (resolved as any) : prev));
          }
        }
      }
    };

    handleDeepLinking();
    window.addEventListener("hashchange", handleDeepLinking);
    return () => window.removeEventListener("hashchange", handleDeepLinking);
  }, [currentUser, isAuthReady]);

  // Synchronise view changes with URL hash
  useEffect(() => {
    if (view) {
      if (view === "tournaments" && highlightEventId) {
        const expectedHash = `/events/${highlightEventId}`;
        const cleanHash = window.location.hash.replace("#", "");
        if (cleanHash !== expectedHash) {
          window.location.hash = expectedHash;
        }
      } else {
        const currentHash = window.location.hash.toLowerCase().replace("#", "").replace(/^\//, "");
        if (view === "league" && (currentHash.includes("hobbyliga") || currentHash.includes("punkte-system") || currentHash.includes("rules"))) {
          return;
        }
        const currentLang = (i18n.language as "de" | "en") || "de";
        const expectedSlug = getLocalizedSlugForView(view, currentLang);

        if (currentHash !== expectedSlug && !currentHash.startsWith("events/")) {
          // If view is reservation and hash is empty, keep URL clean without appending hash
          if (view === "reservation" && (currentHash === "" || currentHash === "#")) {
            return;
          }
          window.location.hash = expectedSlug;
        }
      }
    }
  }, [view, highlightEventId, i18n.language]);

  // Clear event highlight when leaving tournaments view
  useEffect(() => {
    if (view !== "tournaments") {
      setHighlightEventId(null);
    }
  }, [view]);

  // Fallback for guests module permission
  useEffect(() => {
    if (view === "guests") {
      if (!currentUser || (!isAdmin && settings.modules?.guests === false)) {
        setView("reservation");
      }
    }
  }, [view, currentUser, isAdmin, settings.modules]);

  useEffect(() => {
    if (
      currentUser &&
      currentUser.vereinsId &&
      currentUser.vereinsId !== "super-admin" &&
      currentUser.vereinsId !== "system" &&
      currentUser.role !== Role.SUPER_ADMIN &&
      (currentUser as any).role !== "super-admin" &&
      !superAdminContext
    ) {
      const path = window.location.pathname
        .replace(/^\/+/g, "")
        .replace(/\/+$/g, "")
        .trim()
        .toLowerCase();
      const isSystemRoute = [
        "api",
        "admin",
        "superadmin",
        "reservation",
        "reports",
        "tournaments",
        "ranking",
        "help",
        "guests",
        "adminsettings",
        "undefined",
        "null",
        "public",
        "assets",
        "static",
        "vite",
        "system",
        "super-admin",
        "",
      ].includes(path);

      // Check if user belongs to this path's club (multi-club membership)
      const userClubList = Array.isArray(userClubs) && userClubs.length > 0 ? userClubs : (currentUser.clubs || []);
      const isMemberOfPathClub = Array.isArray(userClubList) && userClubList.some((c: any) => {
        const v = typeof c === "string" ? c : (c.id || c.vereinsId);
        return v && String(v).toLowerCase().replace(/\s/g, "") === path;
      });

      if (
        path &&
        !isSystemRoute &&
        path !== currentUser.vereinsId.toLowerCase().trim() &&
        !isMemberOfPathClub
      ) {
        console.warn(
          `Tenant mismatch: Logged in as ${currentUser.vereinsId}, but URL is /${path}. Forcing logout.`,
        );
        logout()
          .then(() => {
            setProxyUser(null);
            setSuperAdminContext(null);
            setCurrentUser(null);
          })
          .catch((err) => {
            console.error(err);
            setCurrentUser(null);
          });
      }
    }
  }, [currentUser, superAdminContext, userClubs]);

  useEffect(() => {
    let unsubs: Array<() => void> = [];
    let isMounted = true;

    // Safety timeout: If Firebase takes too long to respond (e.g. offline or connectivity issue in sandbox),
    // stop showing the loader and render with default settings. It will update as soon as the connection resolves.
    const safetyTimeout = setTimeout(() => {
      if (isMounted) {
        setIsLoading(false);
        setIsSwitchingClub(false);
      }
    }, 3500);

    if (currentVereinsId) {
      if (isPublicWochenplanRoute && isSettingsLoaded && settings) {
        const type = settings.publicCalendar?.showNames ? "klarnamen" : "anonymisiert";
        unsubs.push(listenToPublicBookings(currentVereinsId, type, setBookings));
      } else if (currentUser && isAuthReady && auth.currentUser) {
        unsubs.push(listenToBookings(currentVereinsId, setBookings));
        unsubs.push(listenToTournaments(currentVereinsId, setTournaments));
        unsubs.push(listenToRankings(currentVereinsId, (r) => setRankings(r)));
        unsubs.push(listenToUsers(currentVereinsId, setUsers));
      } else if (isEmbeddedMode || (!currentUser && settings?.unauthenticatedViewMode === "anonymous_reservation")) {
        unsubs.push(listenToBookings(currentVereinsId, setBookings));
        unsubs.push(listenToRankings(currentVereinsId, (r) => setRankings(r)));
      } else if (!currentUser && landingPageConfig?.is_enabled) {
        unsubs.push(listenToRankings(currentVereinsId, (r) => setRankings(r)));
      }

      unsubs.push(
        listenToSettings(currentVereinsId, (s) => {
          if (!isMounted) return;
          clearTimeout(safetyTimeout);
          setSettings(s);
          try {
            localStorage.setItem(`v2_cached_settings_${currentVereinsId}`, JSON.stringify(s));
            localStorage.setItem("v2_cached_settings", JSON.stringify(s));
            localStorage.removeItem("v2_switching_target_club");
          } catch (e) {
            console.error(e);
          }
          setIsSettingsLoaded(true);
          setIsLoading(false);
          setIsSwitchingClub(false);

          if (!currentUser && s?.unauthenticatedViewMode === "anonymous_reservation") {
            const hash = window.location.hash.replace(/^#\/?/, "").toLowerCase();
            const isExplicitStartHash = hash === "startseite" || hash === "landing" || hash === "home";
            if (!hash || (!isExplicitStartHash && view === "landing_page")) {
              setView("reservation");
            }
          }

          // Update favicon and title dynamically
          const isSuperAdminDashboardActive =
            effectiveCurrentUser &&
            (effectiveCurrentUser.role === Role.SUPER_ADMIN || isSuperAdmin(effectiveCurrentUser)) &&
            !superAdminContext;

          let link = document.querySelector(
            "link[rel~='icon']",
          ) as HTMLLinkElement;
          if (!link) {
            link = document.createElement("link");
            link.rel = "icon";
            document.head.appendChild(link);
          }

          if (isSuperAdminDashboardActive) {
            link.href = "/superadmin-favicon.svg";
            document.title = "Freiplatz - Admin Dashboard";
          } else {
            const href = s.customFaviconUrl || s.faviconUrl || "/favicon.svg";
            link.href = href;
            document.title = s.clubName
              ? s.clubName + " Tennis"
              : "Platzreservierung";
          }
        }),
      );
    }

    return () => {
      isMounted = false;
      clearTimeout(safetyTimeout);
      unsubs.forEach((u) => u());
    };
  }, [currentUser, currentVereinsId, isPublicWochenplanRoute, isEmbeddedMode, isAuthReady, isSettingsLoaded, settings?.publicCalendar?.showNames, settings?.unauthenticatedViewMode, landingPageConfig?.is_enabled]);

  // Synchronize favicon and title when switching between SuperAdmin dashboard and proxy mode / normal view
  useEffect(() => {
    const isSuperAdminDashboardActive =
      effectiveCurrentUser &&
      (effectiveCurrentUser.role === Role.SUPER_ADMIN || isSuperAdmin(effectiveCurrentUser)) &&
      !superAdminContext;

    let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }

    if (isSuperAdminDashboardActive) {
      link.href = "/superadmin-favicon.svg";
      document.title = "Freiplatz - Admin Dashboard";
    } else if (settings) {
      link.href = settings.customFaviconUrl || settings.faviconUrl || "/favicon.svg";
      document.title = settings.clubName
        ? settings.clubName + " Tennis"
        : "Platzreservierung";
    }
  }, [effectiveCurrentUser, superAdminContext, view]);

  // Keep the public anonymized and clear-name feeds synchronized in the background whenever bookings change
  useEffect(() => {
    if (currentUser && isAuthReady && auth.currentUser && bookings && settings) {
      const getSevenDaysAgoStr = () => {
        const d = new Date();
        d.setDate(d.getDate() - 7);
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        return `${yyyy}-${mm}-${dd}`;
      };

      const getAnonymizedBookingsList = () => {
        const sevenDaysAgo = getSevenDaysAgoStr();
        const filtered = bookings.filter((b) => b.date >= sevenDaysAgo);
        return filtered.map((b) => {
          const anonymizedPlayers = Array.isArray(b.players)
            ? b.players.map((_, idx) => `Spieler ${idx + 1}`)
            : [];
          return {
            id: b.id,
            date: b.date,
            time: b.time,
            court: b.court,
            isLocked: b.isLocked || false,
            hasBallMachine: b.hasBallMachine || false,
            players: anonymizedPlayers,
            reason: b.isLocked ? b.reason || "Sperre" : "Privatspiel",
          };
        });
      };

      const getClearBookingsList = () => {
        const sevenDaysAgo = getSevenDaysAgoStr();
        const filtered = bookings.filter((b) => b.date >= sevenDaysAgo);
        return filtered.map((b) => {
          return {
            id: b.id,
            date: b.date,
            time: b.time,
            court: b.court,
            isLocked: b.isLocked || false,
            hasBallMachine: b.hasBallMachine || false,
            players: Array.isArray(b.players) ? b.players : [],
            reason: b.isLocked ? b.reason || "Sperre" : "Privatspiel",
          };
        });
      };

      const syncPublicFeed = async () => {
        if (!auth.currentUser) return; // Prevent syncing if user logged out during timeout
        try {
          if (settings.feedAnonEnabled) {
            const list = getAnonymizedBookingsList();
            await savePublicBookings(currentVereinsId, list);
          } else {
            await savePublicBookings(currentVereinsId, []);
          }

          if (settings.feedRealEnabled) {
            const list = getClearBookingsList();
            await saveClearBookings(currentVereinsId, list);
          } else {
            await saveClearBookings(currentVereinsId, []);
          }

          // Always synchronize anonymous public weeks document in public_weeks/{YYYY-WW}
          await syncPublicWeekDocuments(bookings, currentVereinsId);
          console.log("Public feeds and anonymous week documents synchronized automatically.");
        } catch (err) {
          console.error("Failed to auto-sync public feeds:", err);
        }
      };

      const timer = setTimeout(() => {
        syncPublicFeed();
      }, 1200);
      return () => clearTimeout(timer);
    }
  }, [bookings, currentUser, currentVereinsId, settings, isAuthReady]);

  const isFullScreenLoginPage = Boolean(
    !isLoading &&
    !isSystemConfigLoading &&
    !isEmbeddedMode &&
    !effectiveCurrentUser &&
    !isPublicWochenplanRoute &&
    settings?.unauthenticatedViewMode !== "anonymous_reservation" &&
    !landingPageConfig?.is_enabled
  );

  // Prevent body/html scrolling ONLY on the dedicated full-screen login page
  useEffect(() => {
    if (isFullScreenLoginPage) {
      document.documentElement.style.overflow = "hidden";
      document.body.style.overflow = "hidden";
      document.body.style.position = "fixed";
      document.body.style.width = "100vw";
      document.body.style.height = "100vh";
      document.body.style.height = "100dvh";
    } else {
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.width = "";
      document.body.style.height = "";
    }
    return () => {
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
      document.body.style.position = "";
      document.body.style.width = "";
      document.body.style.height = "";
    };
  }, [isFullScreenLoginPage]);

  const performLogin = async (userParam: string, passParam: string): Promise<User> => {
    const u = await loginWithUsername(
      userParam,
      passParam,
      currentVereinsId,
    );

    const isSuper = isSuperAdmin(u) || u.role === Role.SUPER_ADMIN || (u as any).role === "super-admin" || u.vereinsId === "super-admin";

    // Synchronize tenant and pre-fetch club settings & active modules BEFORE revealing authenticated state
    let targetTenant = "";
    if (u.vereinsId && !isSuper) {
      const params = new URLSearchParams(window.location.search);
      const currentParam = params.get("tenant");
      const userClubIds = (u.clubs || []).map((c: any) => (c.vereinsId || c.id || '').toLowerCase().replace(/\s/g, ""));
      targetTenant = (currentParam && userClubIds.includes(currentParam.toLowerCase().replace(/\s/g, "")))
        ? currentParam.toLowerCase().replace(/\s/g, "")
        : u.vereinsId.toLowerCase().replace(/\s/g, "");
      
      if (params.get("tenant") !== targetTenant) {
        params.set("tenant", targetTenant);
        window.history.replaceState({}, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
      }
      setSelectedTenantId(targetTenant);

      try {
        const [freshSettings, freshLandingPage] = await Promise.all([
          fetchClubSettings(targetTenant),
          getLandingPageConfig(targetTenant).catch(() => null),
        ]);
        if (freshSettings) {
          setSettings(freshSettings);
          setIsSettingsLoaded(true);
          try {
            localStorage.setItem(`v2_cached_settings_${targetTenant}`, JSON.stringify(freshSettings));
            localStorage.setItem("v2_cached_settings", JSON.stringify(freshSettings));
          } catch {}
        }
        if (freshLandingPage) {
          setLandingPageConfig(freshLandingPage);
        }
      } catch (e) {
        console.warn("Pre-fetch club settings during login error:", e);
      }
    }

    setCurrentUser(u);
    setError("");
    setIsStartPageLoginModalOpen(false);
    if (isSuper) {
      const params = new URLSearchParams(window.location.search);
      params.delete("tenant");
      const newQuery = params.toString() ? `?${params.toString()}` : "";
      window.history.replaceState({}, "", `${window.location.pathname}${newQuery}${window.location.hash}`);
      setSelectedTenantId(null);
      setSuperAdminContext(null);
      setProxyUser(null);
      setView("superadmin" as any);
      setShowOnboardingModal(false);
    } else {
      const isPending = !!(u.onboarding_pending ?? (u as any).onboardingPending);
      if (isPending) {
        sessionStorage.removeItem(`onboarding_dismissed_${u.id || u.name}`);
        setShowOnboardingModal(true);
      } else {
        setShowOnboardingModal(false);
      }
    }

    // Deep Link Redirection
    const hash = window.location.hash;
    let targetPath = redirectTo;
    if (!targetPath) {
      const match = hash.match(/redirectTo=([^&]+)/);
      if (match) {
        targetPath = decodeURIComponent(match[1]);
      }
    }

    if (isSuper) {
      if (window.location.hash.includes("redirectTo=") || window.location.hash.includes("login")) {
        window.location.hash = "";
      }
    } else if (targetPath && (targetPath.startsWith("/events/") || targetPath.startsWith("events/") || targetPath.includes("events/"))) {
      const eventId = targetPath.replace(/^\/?events\//, "");
      setHighlightEventId(eventId);
      setView("tournaments");
      window.location.hash = `#/events/${eventId}`;
    } else if (pendingAuthAction) {
      const action = pendingAuthAction;
      setPendingAuthAction(null);
      setIsMoreMenuOpen(false);
      if (action.type === "profile") {
        setView("reservation");
        setShowProfile(true);
      } else {
        setView(action.view);
        const currentLang = (i18n.language as "de" | "en") || "de";
        const expectedSlug = getLocalizedSlugForView(action.view, currentLang);
        if (expectedSlug) {
          window.location.hash = expectedSlug;
        }
      }
    } else {
      setIsMoreMenuOpen(false);
      setView("reservation");
      if (window.location.hash.includes("redirectTo=") || window.location.hash.includes("login") || window.location.hash === "#startseite" || window.location.hash === "#/") {
        window.location.hash = "";
      }
    }
    return u;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoggingIn(true);

    try {
      await performLogin(loginForm.username, loginForm.password);
    } catch (err: any) {
      setError(err.message || "Benutzername oder Passwort falsch.");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (currentUser) {
      sessionStorage.removeItem(`onboarding_dismissed_${currentUser.id || currentUser.name}`);
    }
    await logout();
    setProxyUser(null);
    setSuperAdminContext(null);
    setCurrentUser(null);
    setShowOnboardingModal(false);

    if (settings?.unauthenticatedViewMode === "anonymous_reservation") {
      setView("reservation");
      window.location.hash = "";
    } else {
      const isStartActive = (settings.modules?.landing_page !== false) && (landingPageConfig?.is_enabled !== false);
      if (isStartActive) {
        setView("landing_page");
        window.location.hash = "#startseite";
      } else {
        setView("reservation");
        window.location.hash = "";
      }
    }
  };

  const handleSwitchClub = (newVereinsId: string, isExplicitSwitch = true) => {
    const toCanon = (v: any) => getCanonicalClubId(v) || String(v || "").trim().toLowerCase().replace(/\s/g, "");
    if (!newVereinsId || toCanon(newVereinsId) === toCanon(currentVereinsId)) return;

    const normNewId = newVereinsId.toLowerCase().replace(/\s/g, "");
    const normCanon = toCanon(newVereinsId);

    // Security check: Only allow arbitrary club switching for Superadmin (direct or Aufschalten, NOT when simulating a user).
    // When simulating a user (proxyUser OR Login as User) or as regular user, strictly allow ONLY their assigned clubs!
    const isDirectSuperAdmin = !proxyUser && !superAdminContext && isSuperAdmin(currentUser);
    const isSuperAdminAufschalten = !proxyUser && Boolean(superAdminContext) && (
      isSuperAdmin(currentUser) || String(currentUser?.id || "").startsWith("temp-admin-")
    );
    const canSwitchAnyClub = isDirectSuperAdmin || isSuperAdminAufschalten;

    if (!canSwitchAnyClub) {
      const activeUser = proxyUser || currentUser;
      const allowedClubs = (uniqueUserClubs || []).map((c: any) => toCanon(c.vereinsId || c.id));
      const userObjClubs = (activeUser?.clubs || []).map((c: any) => toCanon(typeof c === "string" ? c : (c.vereinsId || c.id)));
      if (activeUser?.vereinsId) {
        userObjClubs.push(toCanon(activeUser.vereinsId));
      }
      const allAllowed = Array.from(new Set([...allowedClubs, ...userObjClubs].filter(Boolean)));
      if (!allAllowed.includes(normCanon)) {
        console.warn("Blocked attempt to switch to unassigned club in proxy/user mode:", normNewId);
        return;
      }
    }

    const isNeuhausen = normCanon.includes("neuhausen");

    // Lookup target club metadata canonically
    const targetClub = allClubs.find((c) => toCanon(c.vereinsId || c.id) === normCanon) ||
      userClubs.find((c) => toCanon(c.vereinsId || c.id) === normCanon);

    const targetVereinsId = targetClub?.vereinsId || targetClub?.id || (normCanon === "tcsportsgeist" ? "tc-sportsgeist" : normNewId);
    const targetLogo = targetClub?.customHeaderLogoUrl || targetClub?.headerLogoUrl || targetClub?.customLogoUrl || targetClub?.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.logoUrl : "");
    const targetName = targetClub?.clubName || targetClub?.vereinsName || targetClub?.name || resolveClubName(targetVereinsId, isNeuhausen ? "SV Neuhausen" : undefined, allClubs);
    const targetColor = targetClub?.primaryColor || "#1b4332";
    const targetFont: "sans" | "serif" | "sporty" = targetClub?.headerFontFamily || (isNeuhausen ? "sans" : "serif");

    try {
      const targetMeta = {
        vereinsId: targetVereinsId,
        clubName: targetName,
        logoUrl: targetLogo,
        primaryColor: targetColor,
        headerFontFamily: targetFont,
      };
      localStorage.setItem("v2_switching_target_club", JSON.stringify(targetMeta));
      localStorage.setItem(`v2_club_badge_${targetVereinsId}`, JSON.stringify(targetMeta));

      const existingCached = localStorage.getItem(`v2_cached_settings_${targetVereinsId}`);
      const baseObj = existingCached ? JSON.parse(existingCached) : {};
      const newCached = {
        ...DEFAULT_SETTINGS,
        ...baseObj,
        ...(targetClub || {}),
        clubName: targetName,
        vereinsId: targetVereinsId,
        logoUrl: targetLogo,
        headerLogoUrl: targetLogo,
        primaryColor: targetColor,
        headerFontFamily: targetFont,
      };
      localStorage.setItem(`v2_cached_settings_${targetVereinsId}`, JSON.stringify(newCached));
      localStorage.setItem("v2_cached_settings", JSON.stringify(newCached));
    } catch (e) {
      console.warn("Error caching switch club:", e);
    }

    setSettings((prev) => ({
      ...prev,
      clubName: targetName,
      vereinsId: targetVereinsId,
      logoUrl: targetLogo,
      headerLogoUrl: targetLogo,
      primaryColor: targetColor,
      headerFontFamily: targetFont,
    }));
    if (isExplicitSwitch) {
      setIsSwitchingClub(true);
    }
    setIsLoading(true);

    setSelectedTenantId(targetVereinsId);
    if (isDirectSuperAdmin && currentUser) {
      setSuperAdminContext(currentUser);
      setView("reservation");
    } else if (isSuperAdminAufschalten && currentUser && String(currentUser.id || "").startsWith("temp-admin-")) {
      const updatedTempAdmin: User = {
        ...currentUser,
        id: `temp-admin-${targetVereinsId}`,
        vereinsId: targetVereinsId,
      };
      setCurrentUser(updatedTempAdmin);
      try {
        localStorage.setItem("v2_current_user", JSON.stringify(updatedTempAdmin));
      } catch {}
    }
    const params = new URLSearchParams(window.location.search);
    params.set("tenant", targetVereinsId);
    window.history.pushState({}, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
    setIsLoading(false);
  };

  const handleSuperAdminLoginAs = (tenantAdmin: User, targetClubId?: string) => {
    if (currentUser) {
      setSuperAdminContext(currentUser);
      try {
        localStorage.setItem("v2_superadmin_context", JSON.stringify(currentUser));
      } catch {}
    }

    const toCanon = (v: any) => getCanonicalClubId(v) || String(v || "").trim().toLowerCase().replace(/\s/g, "");
    // Validate and sanitize targetClubId against user's actual database clubs
    const assignedClubIds = (tenantAdmin.clubs || []).map((c: any) => toCanon(typeof c === "string" ? c : (c.vereinsId || c.id)));
    if (tenantAdmin.vereinsId) assignedClubIds.push(toCanon(tenantAdmin.vereinsId));

    let safeTargetClubId = targetClubId;
    if (safeTargetClubId) {
      const normSafe = toCanon(safeTargetClubId);
      if (assignedClubIds.length > 0 && !assignedClubIds.includes(normSafe)) {
        safeTargetClubId = tenantAdmin.vereinsId || assignedClubIds[0];
      }
    } else {
      safeTargetClubId = tenantAdmin.vereinsId || assignedClubIds[0] || "sv-neuhausen";
    }

    const normId = (safeTargetClubId || tenantAdmin.vereinsId || "sv-neuhausen").toLowerCase().replace(/\s/g, "");
    const userToSet = safeTargetClubId ? { ...tenantAdmin, vereinsId: safeTargetClubId } : tenantAdmin;
    setCurrentUser(userToSet);
    try {
      localStorage.setItem("v2_current_user", JSON.stringify(userToSet));
    } catch {}
    
    // Clubs des Proxy-Users laden, damit das Header-Dropdown korrekt aktualisiert wird
    const resolvedProxyClubs = getUserClubs(userToSet, allClubs);
    setUserClubs(resolvedProxyClubs);

    setProxyUser(null);
    try {
      localStorage.removeItem("v2_proxy_user");
    } catch {}
    setSelectedTenantId(normId);
    setView("reservation");

    // Synchronisiere Tenant State für Proxysitzung
    const isNeuhausen = normId.includes("neuhausen");
    const targetClub = allClubs.find((c) => (c.vereinsId || c.id || "").toLowerCase().replace(/\s/g, "") === normId);
    const targetLogo = targetClub?.customHeaderLogoUrl || targetClub?.headerLogoUrl || targetClub?.customLogoUrl || targetClub?.logoUrl || (isNeuhausen ? DEFAULT_SETTINGS.logoUrl : "");
    const targetName = targetClub?.clubName || targetClub?.vereinsName || targetClub?.name || resolveClubName(normId, isNeuhausen ? "SV Neuhausen" : undefined, allClubs);
    const targetColor = targetClub?.primaryColor || "#1b4332";
    const targetFont: "sans" | "serif" | "sporty" = targetClub?.headerFontFamily || (isNeuhausen ? "sans" : "serif");

    try {
      const targetMeta = {
        vereinsId: normId,
        clubName: targetName,
        logoUrl: targetLogo,
        primaryColor: targetColor,
        headerFontFamily: targetFont,
      };
      localStorage.setItem("v2_switching_target_club", JSON.stringify(targetMeta));
      localStorage.setItem(`v2_club_badge_${normId}`, JSON.stringify(targetMeta));
    } catch {}

    setSettings((prev) => ({
      ...prev,
      clubName: targetName,
      vereinsId: normId,
      logoUrl: targetLogo,
      headerLogoUrl: targetLogo,
      primaryColor: targetColor,
      headerFontFamily: targetFont,
    }));
    setIsSwitchingClub(true);

    const params = new URLSearchParams(window.location.search);
    params.set("tenant", normId);
    window.history.pushState({}, "", `${window.location.pathname}?${params.toString()}`);
  };

  const handleBook = async (
    date: string,
    startTime: string,
    endTime: string,
    court: string,
    players: string[],
    hasBallMachine: boolean,
    guestCount?: number,
    deleteId?: string,
    comment?: string,
    sendEditNotification = true,
    adultGuestCount?: number,
    youthGuestCount?: number,
    selectedResourceIds?: string[],
    options?: { skipCollisionCheck?: boolean },
  ): Promise<string | null> => {
    const startIndex = TIME_SLOTS.indexOf(startTime);
    const endIndex = TIME_SLOTS.indexOf(endTime);
    if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex)
      return "Ungültiger Zeitraum.";
    const slotsToBook = TIME_SLOTS.slice(startIndex, endIndex);

    const bookingUser = proxyUser || currentUser;
    const editingBooking = deleteId ? bookings.find((b) => b.id === deleteId) : null;
    const editingGroupToken = editingBooking?.group_token;

    // -------------------------------------------------------------------------
    // Player-Level Collision Detection (Cross-Facility & Cross-League Overlap Check)
    // -------------------------------------------------------------------------
    if (!options?.skipCollisionCheck) {
      const knownClubIds = (allClubs || []).map((c: any) => c.vereinsId || c.id).filter(Boolean);
      const cachedCrossClub = getCachedCrossClubAppointments(date);
      let playerCollision = null;

      if (cachedCrossClub) {
        const cKey = getCanonicalClubId(currentVereinsId);
        const mergedBookingsByClub = {
          ...cachedCrossClub.bookingsByClub,
          [cKey]: bookings,
        };
        playerCollision = checkPlayerCollisionSync(
          {
            date,
            startTime,
            endTime,
            players: [bookingUser, ...(players || [])].filter(Boolean),
            editingBookingId: deleteId,
            editingGroupToken,
            currentClubId: currentVereinsId,
            currentClubBookings: bookings,
            knownClubIds,
          },
          cachedCrossClub.matches,
          mergedBookingsByClub
        );
      } else {
        playerCollision = await checkPlayerCollisionAsync({
          date,
          startTime,
          endTime,
          players: [bookingUser, ...(players || [])].filter(Boolean),
          editingBookingId: deleteId,
          editingGroupToken,
          currentClubId: currentVereinsId,
          currentClubBookings: bookings,
          knownClubIds,
        });
      }

      if (playerCollision) {
        return playerCollision.errorMessage;
      }
    }

    const getSlotDateTime = (dStr: string, tStr: string): Date => {
      const [yr, mon, day] = dStr.split("-").map(Number);
      const [hr, min] = tStr.split(":").map(Number);
      return new Date(yr, mon - 1, day, hr, min, 0, 0);
    };

    // Reservation Rules Checks
    const isPrivilegedUser =
      bookingUser?.role === Role.ADMIN ||
      bookingUser?.role === Role.SUPER_ADMIN ||
      bookingUser?.role === "super-admin" ||
      bookingUser?.hauptAdmin === true;
    if (!isPrivilegedUser) {
      if (settings.modules?.guests === false && guestCount && guestCount > 0) {
        return "Gastspieler sind derzeit nicht erlaubt.";
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const now = new Date();

      // Check booking in the past
      const allowPast = settings.reservationRules?.allowPastBookings ?? true;
      if (!allowPast) {
        for (const time of slotsToBook) {
          if (getSlotDateTime(date, time) < now) {
            return "Buchungen dürfen nicht in der Vergangenheit getätigt werden.";
          }
        }

        // Check editing past booking
        if (deleteId) {
          const existing = bookings.find((b) => b.id === deleteId);
          if (existing) {
            const existingSlotTime = getSlotDateTime(
              existing.date,
              existing.time,
            );
            if (existingSlotTime < now) {
              return "Vergangene Buchungen dürfen nicht verschoben oder bearbeitet werden.";
            }
          }
        }
      }

      const isLeagueGame = comment?.includes("[Ligaspiel]");
      const bypassLimits = isLeagueGame && (settings.reservationRules.bypassRestrictionsForLeagueGames === true);

      // Check max weeks in advance
      const maxWeeks = settings.reservationRules?.maxAdvanceWeeks ?? 2;
      if (!bypassLimits && maxWeeks > 0) {
        const maxDaysInAdvance = maxWeeks * 7;
        const limitDate = new Date();
        limitDate.setDate(limitDate.getDate() + maxDaysInAdvance);
        limitDate.setHours(23, 59, 59, 999);

        if (getSlotDateTime(date, startTime) > limitDate) {
          return `Buchungen als Spieler sind maximal ${maxWeeks} ${maxWeeks === 1 ? "Woche" : "Wochen"} im Voraus erlaubt.`;
        }
      }

      // Check opening hours for this day of the week
      const targetDateObj = new Date(date);
      const weekday = targetDateObj.getDay(); // 0 is Sunday, ..., 6 is Saturday
      const dayRule = settings.reservationRules?.openingHours?.[
        String(weekday)
      ] || { start: "08:00", end: "21:00", closed: false };

      if (dayRule.closed) {
        return `Buchungen am ${["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"][weekday]} sind nicht möglich (geschlossen).`;
      }

      const ruleStartIdx = TIME_SLOTS.indexOf(dayRule.start || "08:00");
      const ruleEndIdx = TIME_SLOTS.indexOf(dayRule.end || "21:00");

      for (const slotTime of slotsToBook) {
        const slotIdx = TIME_SLOTS.indexOf(slotTime);
        if (slotIdx < ruleStartIdx || slotIdx >= ruleEndIdx) {
          return `Buchungen um ${slotTime} Uhr sind am ${["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"][weekday]} außerhalb der Öffnungszeiten (${dayRule.start} bis ${dayRule.end} Uhr).`;
        }
      }

      const fullName = bookingUser
        ? bookingUser.firstName || bookingUser.lastName
          ? `${bookingUser.firstName || ""} ${bookingUser.lastName || ""}`.trim()
          : bookingUser.name
        : "";

      // Check active bookings count
      const activeUserBookings = bookings.filter((b) => {
        if (deleteId && b.id === deleteId) return false;
        if (editingGroupToken && b.group_token === editingGroupToken) return false;
        if (new Date(b.date) < today) return false;
        return (
          b.players.includes(bookingUser?.name || "") ||
          b.players.includes(fullName)
        );
      });

      const maxActive = settings.reservationRules.maxActiveBookings;
      if (
        !deleteId &&
        !bypassLimits &&
        maxActive > 0 &&
        activeUserBookings.length + slotsToBook.length > maxActive
      ) {
        return `Du hast bereits das Limit von ${maxActive} aktiven Buchungen (Slots) pro Woche erreicht.`;
      }

      // Check bookings count per day for the target date
      const bookingsOnTargetDay = bookings.filter((b) => {
        if (deleteId && b.id === deleteId) return false;
        if (editingGroupToken && b.group_token === editingGroupToken) return false;
        if (b.date !== date) return false;
        return (
          b.players.includes(bookingUser?.name || "") ||
          b.players.includes(fullName)
        );
      });

      const maxPerDay = settings.reservationRules.maxBookingsPerDay ?? 2;
      if (
        !deleteId &&
        !bypassLimits &&
        maxPerDay > 0 &&
        bookingsOnTargetDay.length + slotsToBook.length > maxPerDay
      ) {
        return `Du darfst maximal ${maxPerDay} Buchungen (Slots) pro Tag vornehmen.`;
      }

      // Check weekly booking limit for target week
      const maxPerWeek = settings.reservationRules.maxBookingsPerWeek ?? 0;
      if (!deleteId && !bypassLimits && maxPerWeek > 0) {
        // Calculate Monday and Sunday of target date's week
        const targetD = new Date(date);
        const dayOfWeek = targetD.getDay(); // 0 is Sunday, 1 is Monday...
        const daysToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        
        const monday = new Date(targetD);
        monday.setDate(targetD.getDate() + daysToMonday);
        
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);

        const formatYMD = (d: Date) => {
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, '0');
          const dy = String(d.getDate()).padStart(2, '0');
          return `${y}-${m}-${dy}`;
        };
        const mondayStr = formatYMD(monday);
        const sundayStr = formatYMD(sunday);
        
        const bookingsOnTargetWeek = bookings.filter((b) => {
          if (deleteId && b.id === deleteId) return false;
          if (editingGroupToken && b.group_token === editingGroupToken) return false;
          if (b.date < mondayStr || b.date > sundayStr) return false;
          return (
            b.players.includes(bookingUser?.name || "") ||
            b.players.includes(fullName)
          );
        });

        if (bookingsOnTargetWeek.length + slotsToBook.length > maxPerWeek) {
          return `Du darfst maximal ${maxPerWeek} Buchungen (Slots) pro Woche vornehmen.`;
        }
      }
    }

    const rangeLocks = settings.rangeLocks || [];
    const recurringLocks = settings.recurringLocks || [];

    for (const time of slotsToBook) {
      if (isPrivilegedUser) {
        // 1. Check existing database bookings (excluding the one being updated via deleteId)
        const existingBooking = bookings.find(
          (b) =>
            b.id !== deleteId &&
            b.date === date &&
            b.time === time &&
            b.court === court,
        );
        if (existingBooking) {
          // If it's a regular booking OR if it is a lock but also an event (series booking), we cannot book over it.
          if (!existingBooking.isLocked || existingBooking.isEvent) {
            return `Besetzt um ${time} Uhr.`;
          }
        }

        // 2. Check Range Locks in settings. If there's an active range lock that is an event, we cannot overrides.
        const hasRangeEvent = rangeLocks.some((l) => {
          if (!l.courts.includes(court)) return false;
          if (date < l.startDate || date > l.endDate) return false;
          const sTime = l.startTime || "00:00";
          const eTime = l.endTime || "24:00";
          if (date === l.startDate && time < sTime) return false;
          if (date === l.endDate && time >= eTime) return false;
          return l.isEvent; // Occupied if it's an event (series booking)
        });
        if (hasRangeEvent) {
          return `Besetzt um ${time} Uhr (Serientermin).`;
        }

        // 3. Check Recurring Locks in settings. If there's an active recurring lock that is an event, we cannot overrides.
        const hasRecurringEvent = recurringLocks.some((l) => {
          const d = new Date(date);
          const day = d.getDay();
          if (day !== l.dayOfWeek) return false;
          if (!l.courts.includes(court)) return false;
          if (time < l.startTime || time >= l.endTime) return false;
          if (!l.isOngoing) {
            if (l.startDate && date < l.startDate) return false;
            if (l.endDate && date > l.endDate) return false;
          }
          return l.isEvent; // Occupied if it's an event (series booking)
        });
        if (hasRecurringEvent) {
          return `Besetzt um ${time} Uhr (Serientermin).`;
        }
      } else {
        // Standard user: any existing booking or manual lock blocks booking
        if (
          bookings.find(
            (b) =>
              b.id !== deleteId &&
              (!editingGroupToken || b.group_token !== editingGroupToken) &&
              b.date === date &&
              b.time === time &&
              b.court === court,
          )
        ) {
          return `Besetzt um ${time} Uhr.`;
        }
      }

      if (hasBallMachine || (selectedResourceIds && selectedResourceIds.length > 0)) {
        const maxMachines =
          settings.reservationRules.availableBallMachines ?? 1;
        const otherBookingsAtTime = bookings.filter(
          (b) =>
            b.id !== deleteId &&
            (!editingGroupToken || b.group_token !== editingGroupToken) &&
            b.date === date &&
            b.time === time &&
            b.court !== court,
        );

        if (selectedResourceIds && selectedResourceIds.length > 0) {
          for (const resId of selectedResourceIds) {
            const isResInUse = otherBookingsAtTime.some(
              (b) =>
                (b.selectedResourceIds && b.selectedResourceIds.includes(resId)) ||
                (resId.startsWith("ballmachine") && b.hasBallMachine),
            );
            if (isResInUse) {
              return `Um ${time} Uhr ist die ausgewählte Ausrüstung bereits vergeben.`;
            }
          }
        } else if (hasBallMachine) {
          const ballMachinesInUse = otherBookingsAtTime.filter((b) => b.hasBallMachine).length;
          if (ballMachinesInUse >= maxMachines) {
            return `Um ${time} Uhr sind bereits alle ${maxMachines} Ballmaschinen reserviert.`;
          }
        }
      }
    }

    let updatedBookings = deleteId
      ? bookings.filter((b) => b.id !== deleteId && (!editingGroupToken || b.group_token !== editingGroupToken))
      : bookings;
    const groupToken = "group_" + Math.random().toString(36).substr(2, 9);
    const newBookings: Booking[] = slotsToBook.map((time) => {
      const isGuest =
        (guestCount && guestCount > 0) ||
        players.some(
          (p) =>
            p.toLowerCase().includes("gastspieler") ||
            p.toLowerCase().includes("gast"),
        );
      const slotDocId = `slot_${date}_${time.replace(':', '-')}_${court.replace(/\s+/g, '_')}`;
      const effectiveHasBallMachine =
        hasBallMachine ||
        (selectedResourceIds?.some((id) => id.includes("ballmachine")) ?? false);
      const b: Booking = {
        id: slotDocId,
        date,
        time,
        court,
        players,
        guestCount,
        adultGuestCount,
        youthGuestCount,
        hasBallMachine: effectiveHasBallMachine,
        selectedResourceIds: selectedResourceIds || [],
        isLocked: false,
        bookedBy: editingBooking ? (editingBooking.bookedBy || editingBooking.userId || auth.currentUser?.uid || bookingUser?.id || "guest") : (auth.currentUser?.uid || bookingUser?.id || "guest"),
        userId: editingBooking ? (editingBooking.userId || editingBooking.bookedBy || auth.currentUser?.uid || bookingUser?.id || "guest") : (auth.currentUser?.uid || bookingUser?.id || "guest"),
        editingBookingId: deleteId,
        comment,
        group_token: groupToken,
        lastModifiedBy: editingBooking ? (bookingUser?.name || bookingUser?.id || "unbekannt") : undefined,
        lastModifiedAt: editingBooking ? new Date().toISOString() : undefined,
      };
      if (isGuest) {
        const feeCtx = buildBookingFeeContext({
          court,
          players,
          guestCount,
          adultGuestCount,
          youthGuestCount,
          date,
          time,
          durationMinutes: 60,
          allUsers: users,
        });
        const feeRes = calculateBookingFee(feeCtx, settings.feeSettings, settings.reservationRules);
        b.guestFee = feeRes.ratePerUnitEuro;
        b.guestBillingMode = feeRes.action.type === "PER_COURT_HOUR" ? "per_court" : "per_player";
        b.calculatedFeeCents = feeRes.totalCents;
        b.appliedFeeRuleId = feeRes.matchedRuleId;
        b.appliedFeeRuleName = feeRes.matchedRuleName;
        b.feeCalculationMode = feeRes.mode;
      }
      if (superAdminContext) {
        b.createdBy = editingBooking
          ? (editingBooking.createdBy || editingBooking.bookedBy || (bookingUser ? bookingUser.name || bookingUser.id : "unbekannt"))
          : (bookingUser ? bookingUser.name || bookingUser.id : "unbekannt");
        b.actionPerformedBy = superAdminContext.name || "superadmin";
        b.impersonatedBy = superAdminContext.name || "superadmin";
      } else {
        b.createdBy = editingBooking
          ? (editingBooking.createdBy || editingBooking.bookedBy || (bookingUser ? bookingUser.name || bookingUser.id : "unbekannt"))
          : (bookingUser ? bookingUser.name || bookingUser.id : "unbekannt");
        b.actionPerformedBy = bookingUser
          ? bookingUser.name || bookingUser.id
          : "unbekannt";
      }
      return b;
    });

    const idsToDeleteSet = new Set<string>();
    if (isPrivilegedUser) {
      bookings.forEach((b) => {
        if (
          b.date === date &&
          slotsToBook.includes(b.time) &&
          b.court === court &&
          b.isLocked &&
          !b.isEvent &&
          b.id
        ) {
          idsToDeleteSet.add(b.id);
        }
      });
    }
    if (deleteId) {
      if (editingGroupToken) {
        bookings.forEach((b) => {
          if (b.group_token === editingGroupToken && b.id) {
            idsToDeleteSet.add(b.id);
          }
        });
      } else {
        idsToDeleteSet.add(deleteId);
      }
    }
    const idsToDelete = Array.from(idsToDeleteSet);

    const affectedIds = new Set<string>([
      ...newBookings.map((b) => b.id),
      ...idsToDelete,
    ]);
    const previousAffected = bookings.filter((b) => affectedIds.has(b.id));

    // Optimistic UI update: Kalender zeigt Buchung sofort an
    setBookings((prev) => [
      ...prev.filter((b) => !affectedIds.has(b.id)),
      ...newBookings,
    ]);
    invalidateCollisionCache(date);

    // Sofortige lokale In-Memory-Synchronisation der Partner-Statistik
    const partnerUserIds = bookingUser?.id
      ? extractPartnerUserIds(bookingUser.id, players, users)
      : [];
    if (bookingUser?.id && partnerUserIds.length > 0) {
      const currentYear = new Date().getFullYear().toString();
      setUsers((prev) => {
        const userToUpdate = prev[bookingUser.id] || bookingUser;
        const currentStats = userToUpdate.partnerStats || {};
        const yearStats = { ...(currentStats[currentYear] || {}) };
        for (const pId of partnerUserIds) {
          yearStats[pId] = (yearStats[pId] || 0) + 1;
        }
        return {
          ...prev,
          [bookingUser.id]: {
            ...userToUpdate,
            partnerStats: {
              ...currentStats,
              [currentYear]: yearStats,
            },
          },
        };
      });
      if (currentUser?.id === bookingUser.id) {
        setCurrentUser((prev) => {
          if (!prev) return prev;
          const currentStats = prev.partnerStats || {};
          const yearStats = { ...(currentStats[currentYear] || {}) };
          for (const pId of partnerUserIds) {
            yearStats[pId] = (yearStats[pId] || 0) + 1;
          }
          return {
            ...prev,
            partnerStats: {
              ...currentStats,
              [currentYear]: yearStats,
            },
          };
        });
      }
    }

    // Hintergrund-Persistierung via einer einzigen atomaren Firestore-Transaktion
    void (async () => {
      try {
        await saveBookingsAtomic(currentVereinsId, newBookings, idsToDelete);

        if (bookingUser?.id && partnerUserIds.length > 0) {
          recordBookingPartnerStats(bookingUser.id, partnerUserIds);
        }

        if (deleteId && editingBooking && sendEditNotification) {
          const cancellationBase =
            typeof window !== "undefined" ? window.location.origin : "https://tennis-club.app";
          notifyBookingModifiedApi({
            bookingId: newBookings[0]?.id || deleteId,
            userId: bookingUser?.id,
            userName: bookingUser?.klarname || bookingUser?.name,
            userEmail: bookingUser?.email,
            courtName: court,
            date,
            time: `${startTime} - ${endTime}`,
            oldCourtName: editingBooking.court,
            oldDate: editingBooking.date,
            oldTime: editingBooking.time,
            players,
            cancellationLink: `${cancellationBase}/?tab=reservation`,
            comment,
            vereinsId: currentVereinsId,
            clubName: settings.clubName || currentVereinsId,
            users: users,
          }).catch((notifErr) => {
            console.warn(
              "Buchungsänderungsbenachrichtigung konnte nicht versendet werden (soft-catch):",
              notifErr
            );
          });
        }
      } catch (err: any) {
        setBookings((prev) => [
          ...prev.filter((b) => !affectedIds.has(b.id)),
          ...previousAffected,
        ]);
        invalidateCollisionCache(date);
        setBookingSyncError(
          err?.message || "Die Buchung konnte wegen eines Konflikts nicht gespeichert werden."
        );
      }
    })();

    return null;
  };

  const handleCancel = async (idOrIds: string | string[]): Promise<string | null> => {
    const inputIds = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    if (inputIds.length === 0) return null;

    const initialBookings = bookings.filter((b) => inputIds.includes(b.id));
    if (initialBookings.length === 0) return "Buchung wurde nicht gefunden.";

    const bookingUser = proxyUser || currentUser;
    const isCancelPrivileged =
      bookingUser?.role === Role.ADMIN ||
      bookingUser?.role === Role.SUPER_ADMIN ||
      bookingUser?.role === "super-admin" ||
      bookingUser?.hauptAdmin === true;
    if (!isCancelPrivileged) {
      const getSlotDateTime = (dStr: string, tStr: string): Date => {
        const [yr, mon, day] = dStr.split("-").map(Number);
        const [hr, min] = tStr.split(":").map(Number);
        return new Date(yr, mon - 1, day, hr, min, 0, 0);
      };

      const now = new Date();
      const allowPast = settings.reservationRules?.allowPastBookings ?? true;
      const cancelDeadline = settings.reservationRules.cancellationDeadlineMinutes ?? 30;

      for (const b of initialBookings) {
        const slotTime = getSlotDateTime(b.date, b.time);
        if (slotTime < now && !allowPast) {
          return "Buchungen in der Vergangenheit dürfen nicht storniert werden.";
        }
        if (cancelDeadline > 0) {
          const deadlineMs = cancelDeadline * 60 * 1000;
          if (now.getTime() > slotTime.getTime() - deadlineMs) {
            return `Stornierung fehlgeschlagen: Die Stornierungsfrist beträgt ${cancelDeadline} Minuten vor Spielbeginn. Bitte kontaktiere einen Administrator.`;
          }
        }
      }
    }

    const allIdsToDelete = new Set<string>(inputIds);
    for (const b of initialBookings) {
      if (b.group_token) {
        bookings.filter((x) => x.group_token === b.group_token).forEach((x) => allIdsToDelete.add(x.id));
      }
      if (b.lockGroupId) {
        bookings.filter((x) => x.lockGroupId === b.lockGroupId).forEach((x) => allIdsToDelete.add(x.id));
      }
    }
    const finalIds = Array.from(allIdsToDelete);
    const removedBookings = bookings.filter((b) => allIdsToDelete.has(b.id));
    const affectedDates = Array.from(
      new Set<string>(removedBookings.map((b) => b.date).filter((d): d is string => Boolean(d)))
    );

    // Optimistic update: Sofortiges Entfernen aller betroffenen Buchungen/Sperren auf einmal
    setBookings((prev) => prev.filter((b) => !allIdsToDelete.has(b.id)));
    affectedDates.forEach((d) => invalidateCollisionCache(d));

    // Atomare Löschung via writeBatch im Hintergrund mit Rollback bei Fehler
    void deleteBookingsBatch(currentVereinsId, finalIds).catch((err: any) => {
      setBookings((prev) => {
        const existingIds = new Set(prev.map((b) => b.id));
        const restored = removedBookings.filter((b) => !existingIds.has(b.id));
        return [...prev, ...restored];
      });
      affectedDates.forEach((d) => invalidateCollisionCache(d));
      setBookingSyncError(err?.message || "Fehler beim Stornieren.");
    });

    return null;
  };

  const handleLockRange = async (
    date: string,
    startTime: string,
    endTime: string,
    court: string | string[],
    reason: string,
    recurring: boolean,
    recurringUntil?: string,
    extraIdsToDelete?: string[],
  ) => {
    const startIndex = TIME_SLOTS.indexOf(startTime);
    const endIndex = TIME_SLOTS.indexOf(endTime);
    if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) return;
    const slotsToLock = TIME_SLOTS.slice(startIndex, endIndex);

    const courtList = Array.isArray(court) ? court : [court];
    const lockGroupId = `lock_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;

    let datesToLock: string[] = [];
    if (recurring) {
      if (recurringUntil) {
        const startD = new Date(date);
        const endD = new Date(recurringUntil);
        let w = 0;
        while (true) {
          const d = new Date(startD);
          d.setDate(d.getDate() + w * 7);
          if (d > endD) break;
          datesToLock.push(d.toISOString().split("T")[0]);
          w++;
          if (w > 100) break; // Safety limit
        }
      } else {
        for (let w = 0; w < 12; w++) {
          const d = new Date(date);
          d.setDate(d.getDate() + w * 7);
          datesToLock.push(d.toISOString().split("T")[0]);
        }
      }
    } else {
      datesToLock.push(date);
    }

    const deleteIdSet = new Set((extraIdsToDelete || []).filter(Boolean));

    // Bereits regulär von Mitgliedern gebuchte Slots ermitteln, um diese nicht zu überschreiben
    const regularBookedSet = new Set(
      bookings
        .filter((b) => !b.isLocked && datesToLock.includes(b.date) && courtList.includes(b.court))
        .map((b) => `${b.date}_${b.time}_${b.court}`)
    );

    const newBookingsToSave: Booking[] = [];
    for (const c of courtList) {
      for (const dateStr of datesToLock) {
        for (const time of slotsToLock) {
          if (regularBookedSet.has(`${dateStr}_${time}_${c}`)) {
            continue;
          }
          const finalId = `slot_${dateStr}_${time.replace(':', '-')}_${c.replace(/\s+/g, '_')}`;
          const booking: Booking = {
            id: finalId,
            lockGroupId,
            date: dateStr,
            time,
            court: c,
            players: [],
            isLocked: true,
            reason,
            hasBallMachine: false,
            bookedBy: currentUser?.id,
          };
          if (superAdminContext) {
            booking.createdBy = currentUser
              ? currentUser.name || currentUser.id
              : "unbekannt";
            booking.actionPerformedBy = superAdminContext.name || "superadmin";
            booking.impersonatedBy = superAdminContext.name || "superadmin";
          } else {
            booking.createdBy = currentUser
              ? currentUser.name || currentUser.id
              : "unbekannt";
            booking.actionPerformedBy = currentUser
              ? currentUser.name || currentUser.id
              : "unbekannt";
          }
          newBookingsToSave.push(booking);
        }
      }
    }

    if (newBookingsToSave.length === 0 && deleteIdSet.size === 0) return;

    // Optimistic UI Update: Alte Sperren entfernen & neue gesperrte Slots sofort anzeigen
    const newIds = new Set(newBookingsToSave.map((b) => b.id));
    const affectedIds = new Set<string>([...deleteIdSet, ...newIds]);
    const previousAffected = bookings.filter((b) => affectedIds.has(b.id));

    setBookings((prev) => [
      ...prev.filter((b) => !affectedIds.has(b.id)),
      ...newBookingsToSave,
    ]);
    datesToLock.forEach((d) => invalidateCollisionCache(d));

    // Atomares Schreiben & Löschen via Batch im Hintergrund mit Rollback bei Fehler
    void saveLockRangeBatch(currentVereinsId, newBookingsToSave, extraIdsToDelete)
      .then((skippedIds) => {
        if (skippedIds && skippedIds.length > 0) {
          const skippedSet = new Set(skippedIds);
          const restored = previousAffected.filter((b) => skippedSet.has(b.id));
          setBookings((prev) => [
            ...prev.filter((b) => !skippedSet.has(b.id)),
            ...restored,
          ]);
        }
        datesToLock.forEach((d) => invalidateCollisionCache(d));
      })
      .catch((err: any) => {
        setBookings((prev) => [
          ...prev.filter((b) => !affectedIds.has(b.id)),
          ...previousAffected,
        ]);
        datesToLock.forEach((d) => invalidateCollisionCache(d));
        setBookingSyncError(err?.message || "Fehler beim Speichern der Sperre.");
      });
  };

  const handleToggleRegistration = async (
    tournamentId: string,
    playerName?: string,
    comment?: string,
  ) => {
    if (!currentUser) return;
    const targetPlayer = playerName || currentUser.name;
    const t = tournaments.find((t) => t.id === tournamentId);
    if (t) {
      const isRegistered = t.participants.includes(targetPlayer);
      const newAuditLog = [...(t.auditLog || [])];
      newAuditLog.push({
        action: isRegistered ? "unregister" : "register",
        userName: targetPlayer,
        timestamp: new Date().toISOString(),
        actorName: currentUser.name,
      });
      const newComments = { ...(t.registrationComments || {}) };
      if (isRegistered) {
        delete newComments[targetPlayer];
      } else if (comment && comment.trim()) {
        newComments[targetPlayer] = comment.trim();
      }
      await updateTournament(currentVereinsId, tournamentId, {
        participants: isRegistered
          ? t.participants.filter((p) => p !== targetPlayer)
          : [...t.participants, targetPlayer],
        auditLog: newAuditLog,
        registrationComments: newComments,
      });
    }
  };

  const handleAddTournament = (
    tournamentData: Omit<Tournament, "id" | "participants">,
  ) => {
    const defaultAudit = [
      {
        action: "create" as const,
        userName: currentUser?.name || "Admin",
        timestamp: new Date().toISOString(),
      },
    ];
    const t = {
      ...tournamentData,
      id: Math.random().toString(36).substr(2, 9),
      participants: [],
      auditLog: defaultAudit,
    };
    saveTournament(currentVereinsId, t);
  };

  const handleDeleteTournament = (id: string) =>
    deleteTournament(currentVereinsId, id);

  // Determine badge and club name for Splash Screen accurately (primär Logo Anmelde- und Ladebildschirm, Fallback Header-Mini-Logo)
  const splashLogo = useMemo(() => {
    const isNeuhausen = currentVereinsId.includes("neuhausen");
    const explicitLogo = settings.customLogoUrl || settings.logoUrl || settings.customHeaderLogoUrl || settings.headerLogoUrl;
    if (explicitLogo && (isNeuhausen || explicitLogo !== DEFAULT_SETTINGS.logoUrl)) {
      return explicitLogo;
    }
    try {
      const switchingTargetStr = localStorage.getItem("v2_switching_target_club");
      if (switchingTargetStr) {
        const parsed = JSON.parse(switchingTargetStr);
        if (parsed?.vereinsId === currentVereinsId && parsed.logoUrl) {
          return parsed.logoUrl;
        }
      }
      const cachedBadgeStr = localStorage.getItem(`v2_club_badge_${currentVereinsId}`);
      if (cachedBadgeStr) {
        const cached = JSON.parse(cachedBadgeStr);
        if (cached?.logoUrl) return cached.logoUrl;
      }
      const clubsCacheStr = localStorage.getItem("v2_clubs_cache");
      if (clubsCacheStr) {
        const clubs = JSON.parse(clubsCacheStr);
        const match = clubs.find((c: any) => (c.vereinsId || c.id || "").toLowerCase().replace(/\s/g, "") === currentVereinsId);
        const l = match?.customLogoUrl || match?.logoUrl || match?.customHeaderLogoUrl || match?.headerLogoUrl;
        if (l) return l;
      }
    } catch {}
    if (isNeuhausen) {
      return DEFAULT_SETTINGS.logoUrl;
    }
    return null;
  }, [settings.customLogoUrl, settings.logoUrl, settings.customHeaderLogoUrl, settings.headerLogoUrl, currentVereinsId]);

  const splashClubName = useMemo(() => {
    if (settings.clubName && !["Tennisclub", "Tennis Club", "Verein"].includes(settings.clubName)) {
      return settings.clubName;
    }
    try {
      const cachedBadgeStr = localStorage.getItem(`v2_club_badge_${currentVereinsId}`);
      if (cachedBadgeStr) {
        const cached = JSON.parse(cachedBadgeStr);
        if (cached?.clubName) return cached.clubName;
      }
      const clubsCacheStr = localStorage.getItem("v2_clubs_cache");
      if (clubsCacheStr) {
        const clubs = JSON.parse(clubsCacheStr);
        const match = clubs.find((c: any) => (c.vereinsId || c.id || "").toLowerCase().replace(/\s/g, "") === currentVereinsId);
        if (match?.clubName || match?.vereinsName || match?.name) {
          return match.clubName || match.vereinsName || match.name;
        }
      }
    } catch {}
    if (currentVereinsId.includes("neuhausen")) return "SV Neuhausen";
    return currentVereinsId.replace(/-/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
  }, [settings.clubName, currentVereinsId]);

  const splashPrimaryColor = settings.primaryColor || "#1b4332";

  const splashHeaderFontFamily = useMemo<"sans" | "serif" | "sporty">(() => {
    if (settings.headerFontFamily) {
      return settings.headerFontFamily;
    }
    try {
      const switchingTargetStr = localStorage.getItem("v2_switching_target_club");
      if (switchingTargetStr) {
        const parsed = JSON.parse(switchingTargetStr);
        if (parsed?.vereinsId === currentVereinsId && parsed.headerFontFamily) {
          return parsed.headerFontFamily;
        }
      }
      const cachedBadgeStr = localStorage.getItem(`v2_club_badge_${currentVereinsId}`);
      if (cachedBadgeStr) {
        const cached = JSON.parse(cachedBadgeStr);
        if (cached?.headerFontFamily) return cached.headerFontFamily;
      }
      const clubsCacheStr = localStorage.getItem("v2_clubs_cache");
      if (clubsCacheStr) {
        const clubs = JSON.parse(clubsCacheStr);
        const match = clubs.find((c: any) => (c.vereinsId || c.id || "").toLowerCase().replace(/\s/g, "") === currentVereinsId);
        if (match?.headerFontFamily) return match.headerFontFamily;
      }
    } catch {}
    return String(currentVereinsId || "").toLowerCase().includes("neuhausen") ? "sans" : "serif";
  }, [settings.headerFontFamily, currentVereinsId]);

  const memberNavItems: Array<{
    id: string;
    label: string;
    IconComponent: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    show: boolean;
    barClass: string;
    dropdownClass: string;
  }> = [
    {
      id: "landing_page",
      label: t("nav.landing_page"),
      IconComponent: Home,
      show: (settings.modules?.landing_page !== false) && (landingPageConfig?.is_enabled !== false),
      barClass: "flex",
      dropdownClass: "hidden",
    },
    {
      id: "reservation",
      label: t("nav.reservation"),
      IconComponent: Calendar,
      show: true,
      barClass: "flex",
      dropdownClass: "hidden",
    },
    {
      id: "spielpartner",
      label: t("nav.spielpartner", "Spielpartner"),
      IconComponent: Users,
      show: settings.modules?.spielpartner !== false,
      barClass: "flex",
      dropdownClass: "hidden",
    },
    {
      id: "tournaments",
      label: t("nav.tournaments"),
      IconComponent: PartyPopper,
      show: settings.modules?.events !== false,
      barClass: "flex",
      dropdownClass: "hidden",
    },
    {
      id: "ranking",
      label: t("nav.ranking"),
      IconComponent: Medal,
      show: settings.modules?.ranking !== false,
      barClass: "flex",
      dropdownClass: "hidden",
    },
    {
      id: "championship",
      label: t("nav.championship"),
      IconComponent: Trophy,
      show: settings.modules?.championship === true,
      barClass: "flex",
      dropdownClass: "hidden",
    },
    {
      id: "league",
      label: t("nav.league"),
      IconComponent: Shield,
      show: isLeagueEnabled,
      barClass: "flex",
      dropdownClass: "hidden",
    },
    {
      id: "guests",
      label: t("nav.guests"),
      IconComponent: Ticket,
      show: isAdmin || settings.modules?.guests !== false,
      barClass: "hidden xl:flex",
      dropdownClass: "block xl:hidden",
    },
    {
      id: "arbeitseinsaetze",
      label: t("nav.arbeitseinsaetze"),
      IconComponent: Briefcase,
      show: settings.modules?.arbeitseinsaetze === true,
      barClass: "hidden 2xl:flex",
      dropdownClass: "block 2xl:hidden",
    },
  ];

  const adminNavItems: Array<{
    id: string;
    label: string;
    IconComponent: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    show: boolean;
    barClass: string;
    dropdownClass: string;
  }> = [
    {
      id: "reports",
      label: t("nav.reports"),
      IconComponent: BarChart3,
      show: isAdmin,
      barClass: "hidden xl:flex",
      dropdownClass: "block xl:hidden",
    },
    {
      id: "adminSettings",
      label: t("nav.adminSettings"),
      IconComponent: Settings,
      show: isAdmin,
      barClass: "flex",
      dropdownClass: "hidden",
    },
  ];

  const clubNavOrder = landingPageConfig?.nav_order || settings.navigationOrder;

  const sortedMemberNavItems = useMemo(() => {
    if (!clubNavOrder || !Array.isArray(clubNavOrder) || clubNavOrder.length === 0) {
      return memberNavItems;
    }
    const map = new Map(memberNavItems.map((item) => [item.id, item]));
    const result: typeof memberNavItems = [];
    for (const id of clubNavOrder) {
      const item = map.get(id);
      if (item) {
        result.push(item);
        map.delete(id);
      }
    }
    for (const item of map.values()) {
      result.push(item);
    }
    return result;
  }, [clubNavOrder, memberNavItems]);

  const desktopNavItems = [
    ...sortedMemberNavItems,
    ...adminNavItems,
  ];

  const hasDropdownItems = desktopNavItems.some(
    (item) => item.show && item.dropdownClass !== "hidden"
  );

  const isDropdownActive = desktopNavItems.some(
    (item) => item.show && item.dropdownClass !== "hidden" && view === item.id
  );

  // First-Run Setup & Auth Loading Guard:
  if (isSystemConfigLoading || (!isAuthReady && !currentUser)) {
    return (
      <ClubSplashScreen
        logoUrl={splashLogo}
        clubName={splashClubName}
        primaryColor={splashPrimaryColor}
        headerFontFamily={splashHeaderFontFamily}
        subtitle={isSwitchingClub ? "Wechsle zu" : ""}
      />
    );
  }

  if (!isInitialized) {
    return (
      <SetupWizard
        onSetupComplete={() => {
          refreshSystemConfig();
        }}
      />
    );
  }

  if (
    !isLoading &&
    settings.geloescht === true &&
    currentUser?.vereinsId !== "super-admin"
  ) {
    return (
      <div
        className="fixed inset-0 bg-slate-100 flex items-center justify-center p-4 z-50 overflow-hidden animate-fade-in font-sans"
      >
        <div
          className="absolute inset-0 bg-cover bg-center select-none"
          style={{
            backgroundImage: `url(${settings.loginBannerUrl || settings.bannerUrl})`,
            filter: "blur(8px)",
            transform: "scale(1.05)",
            opacity: 0.85,
          }}
        ></div>
        <div
          className="absolute inset-0 z-0"
          style={{
            background: `linear-gradient(to top right, #020617, ${settings.primaryColor || "#1b4332"}e6, rgba(15, 23, 42, 0.4))`,
          }}
        ></div>
        <div className="relative z-10 max-w-md w-full bg-white rounded-2xl p-8 border border-slate-200/80 shadow-sm text-center space-y-6 animate-in zoom-in-95 duration-200">
          <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center text-2xl mx-auto shadow-md border border-rose-150">
            <i className="fa-solid fa-trash-can animate-bounce"></i>
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-800 uppercase tracking-tighter">
              Verein im Papierkorb
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed font-sans font-medium">
              Der Verein{" "}
              <strong className="text-slate-800">
                "{settings.clubName || currentVereinsId}"
              </strong>{" "}
              befindet sich im Papierkorb. Der reguläre Zugriff ist daher
              gesperrt.
            </p>
          </div>

          <div className="bg-rose-50 border border-rose-100 rounded-2xl p-4 text-left space-y-2 shadow-sm">
            <p className="text-[10px] font-black uppercase text-rose-600 tracking-wider flex items-center gap-1.5 font-sans">
              <i className="fa-solid fa-circle-exclamation"></i>
              Papierkorbinfo
            </p>
            <p className="text-[11px] text-rose-800 font-semibold leading-relaxed font-sans">
              Der Verein wird nach Ablauf der 30-tägigen Backupfrist
              unumkehrbar und unwiderruflich gelöscht. Bei Fragen wende dich
              direkt an das Adminteam des übergeordneten Systems.
            </p>
          </div>

          <button
            onClick={() => {
              const params = new URLSearchParams(window.location.search);
              params.delete("tenant");
              window.location.search = params.toString();
            }}
            style={{
              backgroundColor: settings.primaryColor || "#1b4332",
              borderColor: settings.primaryColor || "#1b4332",
            }}
            className="w-full py-3.5 hover:brightness-110 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all shadow-md active:scale-95 border cursor-pointer"
          >
            Anderen Verein wählen
          </button>
        </div>
      </div>
    );
  }

  if (isPublicWochenplanRoute && publicTokenError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-100 font-sans">
        <div className="max-w-md w-full bg-white rounded-2xl p-8 border border-slate-200 shadow-sm text-center space-y-6">
          <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center text-2xl mx-auto shadow-md border border-red-100">
            <i className="fa-solid fa-triangle-exclamation"></i>
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-800 uppercase tracking-tighter">
              Fehler beim Laden
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed font-sans font-medium">
              {publicTokenError}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (isPublicWochenplanRoute && isSettingsLoaded && !settings?.publicCalendar?.enabled) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-slate-100 font-sans">
        <div className="max-w-md w-full bg-white rounded-2xl p-8 border border-slate-200 shadow-sm text-center space-y-6">
          <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center text-2xl mx-auto shadow-md border border-red-100">
            <i className="fa-solid fa-lock"></i>
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-800 uppercase tracking-tighter">
              403 - Zugriff verweigert
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed font-sans font-medium">
              Der öffentliche Wochenplan ist für diesen Verein aktuell deaktiviert.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!effectiveCurrentUser && !isPublicWochenplanRoute && settings?.unauthenticatedViewMode !== "anonymous_reservation") {
    if (!landingPageConfig?.is_enabled) {
      return (
      <>
        <style>{`
          :root {
            --color-primary: ${settings.primaryColor || "#1b4332"};
            --color-accent: ${settings.accentColor || "#c04d2b"};
            --color-accent-2: ${settings.accentColor2 || "#0f172a"};
            --color-accent-3: ${settings.accentColor3 || "#ccff00"};
          }
        `}</style>
        <div className="fixed inset-0 w-screen h-[100dvh] overflow-hidden flex items-center justify-center p-3 sm:p-6 md:p-10 text-slate-900 font-sans select-none">
          {/* Fixed Full Height Background Layers */}
          <div
            className="fixed inset-0 z-0 bg-cover bg-center bg-no-repeat blur-[6px] scale-105"
            style={{
              backgroundImage: `url(${isSuperadminRoute ? "https://images.unsplash.com/photo-1554068865-24cecd4e34b8?q=80&w=2070&auto=format&fit=crop" : settings.loginBannerUrl || settings.bannerUrl})`,
            }}
          ></div>
          <div
            className="fixed inset-0 z-[1] backdrop-brightness-75"
            style={{
              backgroundColor: `${isSuperadminRoute ? "#1b4332" : settings.primaryColor}CC`,
            }}
          ></div>
          <div className="w-full max-w-5xl lg:max-w-4xl z-10 bg-white/10 backdrop-blur-md rounded-2xl shadow-sm border border-white/20 overflow-hidden flex flex-col lg:flex-row items-stretch lg:min-h-[500px] max-h-[95dvh] lg:max-h-[500px]">
            {/* Left Column: Login Form */}
            <div className="w-full lg:w-1/2 bg-white p-6 sm:p-10 md:p-12 lg:p-8 flex flex-col justify-start lg:justify-center relative shadow-sm overflow-y-auto max-h-[90dvh] lg:max-h-none rounded-none lg:rounded-none select-text">
              <div className="max-w-md mx-auto w-full">
                <div className="w-[50px] h-[50px] sm:w-20 sm:h-20 lg:w-[64px] lg:h-[64px] mx-auto flex items-center justify-center mb-3 sm:mb-5 lg:mb-4">
                  {isSuperadminRoute ? (
                    <i className="fa-solid fa-server text-2xl sm:text-4xl lg:text-3xl text-[#1b4332]"></i>
                  ) : (settings.customLogoUrl || settings.logoUrl || settings.customHeaderLogoUrl || settings.headerLogoUrl) ? (
                    <img
                      src={settings.customLogoUrl || settings.logoUrl || settings.customHeaderLogoUrl || settings.headerLogoUrl}
                      alt="Club Logo"
                      className="w-full h-full object-contain drop-shadow-sm"
                    />
                  ) : !isSettingsLoaded ? (
                    <div className="w-8 h-8 border-2 border-slate-200 border-t-[var(--color-primary,#1b4332)] rounded-full animate-spin"></div>
                  ) : (
                    <i className="fa-solid fa-baseball text-3xl sm:text-4xl text-[var(--color-primary,#1b4332)]"></i>
                  )}
                </div>
                <h1
                  className="text-xl sm:text-3xl lg:text-3xl font-black tracking-tighter text-center leading-tight"
                  style={{
                    color: isSuperadminRoute
                      ? "#1b4332"
                      : settings.primaryColor,
                    fontFamily: isSuperadminRoute
                      ? "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
                      : "Georgia, Cambria, 'Times New Roman', Times, serif",
                  }}
                >
                  {isSuperadminRoute
                    ? "Platzbuchung Administrator Login"
                    : settings.clubName}
                </h1>
                <p className="text-slate-400 text-[8px] sm:text-[9px] lg:text-[8.5px] font-black uppercase tracking-widest mt-1 sm:mt-1.5 lg:mt-1.5 text-center mb-4 sm:mb-7 lg:mb-5">
                  {isSuperadminRoute
                    ? "Systemwartung & Verwaltung"
                    : t("auth.memberLogin", "Mitgliederlogin")}
                </p>

                {error && (
                  <div className="mb-4 bg-red-50 text-red-700 p-3 rounded-xl text-xs font-black border-2 border-red-100 flex items-center gap-2 shadow-sm animate-pulse">
                    <i className="fa-solid fa-circle-exclamation"></i> {error}
                  </div>
                )}

                <form
                  onSubmit={handleLogin}
                  className="space-y-4 sm:space-y-5 lg:space-y-3.5"
                >
                  <div>
                    <label className="block text-[9px] font-black text-slate-500 uppercase mb-1 tracking-widest">
                      Benutzername
                    </label>
                    <div className="relative">
                      <i className="fa-solid fa-user absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 text-xs"></i>
                      <input 
                        type="text"
                        value={loginForm.username}
                        onChange={(e) =>
                          setLoginForm({
                            ...loginForm,
                            username: e.target.value,
                          })
                        }
                        className="w-full pl-10 pr-4 border-2 border-slate-200 rounded-lg sm:rounded-xl lg:rounded-lg bg-slate-50 focus:border-[var(--color-accent)] outline-none font-bold text-xs sm:text-sm lg:text-xs transition-all py-1.5 sm:py-2 lg:py-1.5"
                        placeholder="Benutzername"
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[9px] font-black text-slate-500 uppercase mb-1 tracking-widest">
                      Passwort
                    </label>
                    <div className="relative">
                      <i className="fa-solid fa-lock absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 text-xs"></i>
                      <input 
                        type={showPassword ? "text" : "password"}
                        value={loginForm.password}
                        onChange={(e) =>
                          setLoginForm({
                            ...loginForm,
                            password: e.target.value,
                          })
                        }
                        className="w-full pl-10 pr-12 border-2 border-slate-200 rounded-lg sm:rounded-xl lg:rounded-lg bg-slate-50 focus:border-[var(--color-accent)] outline-none font-bold text-xs sm:text-sm lg:text-xs transition-all py-1.5 sm:py-2 lg:py-1.5"
                        placeholder="••••••••"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none p-1.5 cursor-pointer select-none transition-colors"
                        title={
                          showPassword
                            ? "Passwort verbergen"
                            : "Passwort anzeigen"
                        }
                      >
                        <i
                          className={`fa-solid ${showPassword ? "fa-eye-slash" : "fa-eye"} text-xs sm:text-sm`}
                        ></i>
                      </button>
                    </div>
                  </div>
                  <div className="mt-3 sm:mt-4 lg:mt-3">
                    <button
                      type="submit"
                      disabled={isLoggingIn}
                      className="w-full text-white rounded-xl shadow-md transition-all uppercase tracking-widest hover:text-white active:scale-95 flex items-center justify-center gap-2 cursor-pointer py-2.5 sm:py-2.5 lg:py-2 text-[11px] sm:text-xs font-black"
                      style={{
                        backgroundColor: isSuperadminRoute
                          ? "#1b4332"
                          : settings.primaryColor,
                        opacity: isLoggingIn ? 0.7 : 1,
                      }}
                    >
                      {isLoggingIn ? (
                        <i className="fa-solid fa-spinner fa-spin"></i>
                      ) : (
                        <>
                          <i className="fa-solid fa-right-to-bracket text-white"></i>
                          <span>Anmelden</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>

                {/* Mobile-only responsive Welcome Text */}
                {(() => {
                  const rawWelcomeText = isSuperadminRoute
                    ? "Diese Seite dient ausschließlich der Systemwartung und Administration. Spieler und Mitglieder verwenden bitte den von ihrem Verein mitgeteilten Link zur Buchungsseite, um sich anzumelden."
                    : settings.welcomeMessage ||
                      `Herzlich willkommen im modernisierten Reservierungssystem des ${settings.clubName || "Vereins"}! Organisiere deine Matches jetzt noch einfacher und behalte alle Events und Ranglisten stets im Blick.`;
                  const welcomeText = isSuperadminRoute
                    ? rawWelcomeText
                    : getTenantTranslation(rawWelcomeText, "welcomeMessage", settings, i18n.language);
                  const isLongWelcomeText = welcomeText.length > 190;

                  let teaser = welcomeText;
                  let rest = "";

                  if (isLongWelcomeText) {
                    let splitIdx = 190;
                    const firstNewline = welcomeText.indexOf("\n");
                    if (firstNewline !== -1 && firstNewline < 190) {
                      splitIdx = firstNewline;
                    } else {
                      const nextSpace = welcomeText.indexOf(" ", 190);
                      if (nextSpace !== -1 && nextSpace - 190 < 25) {
                        splitIdx = nextSpace;
                      }
                    }
                    teaser = welcomeText.slice(0, splitIdx);
                    rest = welcomeText.slice(splitIdx);
                  }

                  return (
                    <div className="mt-6 sm:mt-8 pt-4 sm:pt-5 border-t border-slate-100 lg:hidden text-center">
                      <div className="text-slate-500 text-[10.5px] sm:text-xs font-bold leading-relaxed text-left">
                        <RichTextRenderer
                          text={
                            teaser +
                            (!isWelcomeExpanded && isLongWelcomeText
                              ? "..."
                              : "")
                          }
                        />
                        {isLongWelcomeText && (
                          <div
                            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out overflow-hidden
                            ${
                              isWelcomeExpanded
                                ? "grid-rows-[1fr] opacity-100 mt-1.5"
                                : "grid-rows-[0fr] opacity-0"
                            }`}
                          >
                            <div className="min-h-0">
                              <RichTextRenderer text={rest} />
                            </div>
                          </div>
                        )}
                      </div>
                      {isLongWelcomeText && (
                        <button
                          type="button"
                          onClick={() =>
                            setIsWelcomeExpanded(!isWelcomeExpanded)
                          }
                          className="mt-2 text-[10px] font-black text-[var(--color-primary)] hover:text-slate-800 uppercase tracking-widest flex items-center justify-center gap-1 mx-auto cursor-pointer outline-none active:scale-95 transition-all"
                        >
                          <span>
                            {isWelcomeExpanded
                              ? "Weniger anzeigen"
                              : "Mehr anzeigen"}
                          </span>
                          <i
                            className={`fa-solid ${isWelcomeExpanded ? "fa-chevron-up" : "fa-chevron-down"} text-[8px]`}
                          ></i>
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Right Column: Dynamic decorative brand panel */}
            <div
              className="hidden lg:flex lg:w-1/2 relative flex-col justify-center p-6 sm:p-10 md:p-12 lg:p-8 overflow-hidden bg-cover bg-center select-text"
              style={{
                backgroundImage: `url(${isSuperadminRoute ? "https://images.unsplash.com/photo-1554068865-24cecd4e34b8?q=80&w=2070&auto=format&fit=crop" : settings.loginBannerUrl || settings.bannerUrl})`,
              }}
            >
              <div className="absolute inset-x-0 bottom-0 top-1/4 bg-gradient-to-t from-slate-950 via-slate-900/80 to-transparent z-0"></div>
              <div className="absolute inset-0 z-0 bg-black/10"></div>

              <div className="max-w-md mx-auto w-full relative z-10 lg:h-[340px] flex flex-col justify-end">
                <div>
                  <div className="text-white text-[13px] sm:text-sm lg:text-[13px] font-medium leading-relaxed drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]">
                    {isSuperadminRoute ? (
                      "Diese Seite dient ausschließlich der Systemwartung und Administration. Spieler und Mitglieder verwenden bitte den von ihrem Verein mitgeteilten Link zur Buchungsseite, um sich anzumelden."
                    ) : (
                      <RichTextRenderer
                        text={getTenantTranslation(
                          settings.welcomeMessage ||
                            `Herzlich willkommen im modernisierten Reservierungssystem des ${settings.clubName || "Vereins"}! Organisiere deine Matches jetzt noch einfacher und behalte alle Events und Ranglisten stets im Blick.`,
                          "welcomeMessage",
                          settings,
                          i18n.language
                        )}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </>
    );
    }
  }

  if (
    (!effectiveCurrentUser || Boolean(superAdminContext) || (
      effectiveCurrentUser.role !== Role.SUPER_ADMIN &&
      effectiveCurrentUser.vereinsId !== "super-admin" &&
      effectiveCurrentUser.vereinsId !== "system"
    )) &&
    isLoading
  ) {
    return (
      <ClubSplashScreen
        logoUrl={splashLogo}
        clubName={splashClubName}
        primaryColor={splashPrimaryColor}
        headerFontFamily={splashHeaderFontFamily}
        subtitle={isSwitchingClub ? "Wechsle zu" : ""}
      />
    );
  }

  if (
    !superAdminContext &&
    effectiveCurrentUser &&
    (effectiveCurrentUser.role === Role.SUPER_ADMIN || isSuperAdmin(effectiveCurrentUser))
  ) {
    return (
      <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-50 top-0 mt-0">
        <ErrorBoundary fallbackTitle="Superadmin Dashboard Fehler" fallbackMessage="Beim Laden des Superadmin Dashboards ist ein unerwarteter Fehler aufgetreten.">
          <SuperAdminDashboard
            currentUser={effectiveCurrentUser}
            onLogout={handleLogout}
            onLoginAs={handleSuperAdminLoginAs}
            onLanguageChange={handleLanguageChange}
          />
        </ErrorBoundary>
      </div>
    );
  }

  const desktopNav = (
    <motion.nav 
      key={`desktopNav_${currentVereinsId}_${currentUser ? "auth" : "guest"}`}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="hidden lg:flex bg-white/10 p-0.5 rounded-full shadow-sm gap-0.5 backdrop-blur-sm border border-white/10 relative items-center h-8"
    >
      {desktopNavItems
        .filter((item) => item.show)
        .map((item) => {
          const isActive = view === item.id;
          const IconComp = item.IconComponent;
          return (
            <motion.button
              layout
              transition={{ layout: { duration: 0.25, ease: "easeInOut" } }}
              key={item.id}
              onClick={() => {
                handleSetView(item.id as typeof view);
                closeMehrDropdown();
              }}
              className={`relative flex items-center justify-center px-3 h-[26px] text-[10px] font-medium tracking-wide rounded-full transition-colors cursor-pointer outline-none shrink-0 ${
                isActive
                  ? "text-white font-bold"
                  : "text-white/70 hover:text-white/90 hover:bg-white/5"
              } ${item.barClass}`}
            >
              {isActive && (
                <motion.div
                  layoutId="desktopNavIndicatorMain"
                  className="absolute inset-0 bg-white/20 rounded-full"
                  transition={{ type: "spring", stiffness: 400, damping: 40 }}
                />
              )}
              <span className="relative z-10 flex items-center justify-center gap-1.5 leading-none">
                <IconComp
                  className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                    isActive ? "text-white" : "text-white/70"
                  } ${item.id === "guests" ? "scale-110 -translate-y-[1px]" : ""}`}
                  strokeWidth={isActive ? 2.25 : 1.8}
                />
                <AnimatePresence mode="wait">
                  <motion.span
                    className="inline-flex items-center leading-none"
                    key={item.label}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                  >
                    {item.label}
                  </motion.span>
                </AnimatePresence>
              </span>
            </motion.button>
          );
        })}

      {hasDropdownItems && (
        <div
          className={`relative shrink-0 ${
            desktopNavItems.some(
              (i) => i.show && i.dropdownClass.includes("2xl:hidden")
            )
              ? "2xl:hidden"
              : "xl:hidden"
          }`}
          onMouseEnter={handleMehrMouseEnter}
          onMouseLeave={handleMehrMouseLeave}
        >
          <motion.button
            layout
            transition={{ layout: { duration: 0.25, ease: "easeInOut" } }}
            onClick={() => {
              if (isMehrDropdownOpen) {
                closeMehrDropdown();
              } else {
                handleMehrMouseEnter();
              }
            }}
            className={`relative flex items-center justify-center px-3 h-[26px] text-[10px] font-medium tracking-wide rounded-full transition-colors cursor-pointer outline-none shrink-0 ${
              isDropdownActive
                ? "text-white font-bold"
                : "text-white/70 hover:text-white/90 hover:bg-white/5"
            }`}
          >
            {isDropdownActive && (
              <motion.div
                layoutId="desktopNavIndicatorDropdown"
                className="absolute inset-0 bg-white/20 rounded-full"
                transition={{ type: "spring", stiffness: 400, damping: 40 }}
              />
            )}
            <span className="relative z-10 flex items-center justify-center gap-1.5">
              <AnimatePresence mode="wait">
                <motion.span
                  key={t("nav.more")}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                >
                  {t("nav.more")}
                </motion.span>
              </AnimatePresence>
              <ChevronDown
                className={`w-3 h-3 transition-transform duration-200 ${
                  isMehrDropdownOpen ? "rotate-180" : ""
                }`}
                strokeWidth={1.8}
              />
            </span>
          </motion.button>

          <AnimatePresence>
            {isMehrDropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-[90] bg-transparent"
                  onClick={closeMehrDropdown}
                />
                <motion.div
                  initial={{ opacity: 0, y: -4, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.97 }}
                  transition={{ duration: 0.15, ease: "easeOut" }}
                  className="absolute right-0 top-full pt-2 w-48 z-[100]"
                >
                  <div
                    className="rounded-xl shadow-xl p-1.5 border border-white/20 backdrop-blur-md flex flex-col gap-0.5"
                    style={{ backgroundColor: settings.primaryColor || "#1b4332" }}
                  >
                    {desktopNavItems
                      .filter((item) => item.show && item.dropdownClass !== "hidden")
                      .map((item) => {
                        const isActive = view === item.id;
                        const DropdownIconComp = item.IconComponent;
                        return (
                          <button
                            key={item.id}
                            onClick={() => {
                              handleSetView(item.id as typeof view);
                              closeMehrDropdown();
                            }}
                            className={`w-full text-left px-3 py-2 text-[10px] font-medium tracking-wide rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${item.dropdownClass} ${
                              isActive
                                ? "bg-white/20 text-white font-bold shadow-xs"
                                : "text-white/80 hover:text-white hover:bg-white/10"
                            }`}
                          >
                            <DropdownIconComp
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive ? "text-white" : "text-white/70"
                              } ${item.id === "guests" ? "scale-110 -translate-y-[1px]" : ""}`}
                              strokeWidth={isActive ? 2.25 : 1.8}
                            />
                            <span className="leading-none flex items-center">{item.label}</span>
                          </button>
                        );
                      })}
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      )}
    </motion.nav>
  );

  let mobileHeaderTitle = "";
  let MobileHeaderIconComp: React.ComponentType<{ className?: string; strokeWidth?: number }> | null = null;
  if (currentUser || isPublicGuestView(view)) {
    if (view === "landing_page") {
      mobileHeaderTitle = "Startseite";
      MobileHeaderIconComp = Home;
    }
    else if (view === "tournaments") { 
      mobileHeaderTitle = "Veranstaltungen"; 
      MobileHeaderIconComp = PartyPopper; 
    }
    else if (view === "ranking") { 
      mobileHeaderTitle = "Rangliste"; 
      MobileHeaderIconComp = Medal; 
    }
    else if (view === "arbeitseinsaetze") { 
      mobileHeaderTitle = "Arbeitseinsätze"; 
      MobileHeaderIconComp = Briefcase; 
    }
    else if (view === "spielpartner") { 
      mobileHeaderTitle = t("nav.spielpartner", "Spielpartner"); 
      MobileHeaderIconComp = Users; 
    }
    else if (view === "league") { 
      mobileHeaderTitle = "Liga"; 
      MobileHeaderIconComp = Trophy; 
    }
    else if (view === "championship") { 
      mobileHeaderTitle = t("nav.championship", "Meisterschaft"); 
      MobileHeaderIconComp = Trophy; 
    }
    else if (view === "reports") { 
      mobileHeaderTitle = t("reports.title", "Auswertungen"); 
      MobileHeaderIconComp = BarChart3; 
    }
    else if (view === "guests") { 
      mobileHeaderTitle = "Gastspiele"; 
      MobileHeaderIconComp = Ticket; 
    }
    else if (view === "adminSettings") { 
      mobileHeaderTitle = "Einstellungen"; 
      MobileHeaderIconComp = Settings; 
    }
    else if (view === "impressum") { 
      mobileHeaderTitle = "Impressum"; 
      MobileHeaderIconComp = Scale; 
    }
  }


  if (isEmbeddedMode) {
    return (
      <div className="w-full min-h-0 h-auto p-0 sm:p-1 bg-transparent flex flex-col justify-start font-sans">
        <style>{`
          html, body {
            background-color: transparent !important;
            margin: 0;
            padding: 0;
            overflow-x: auto;
          }
          :root {
            --color-primary: ${settings.primaryColor || "#1b4332"};
            --color-accent: ${settings.accentColor || "#c04d2b"};
            --color-accent-2: ${settings.accentColor2 || "#0f172a"};
            --color-accent-3: ${settings.accentColor3 || "#ccff00"};
          }
        `}</style>
        <EmbeddedCourtWidget
          clubId={currentVereinsId}
          clubName={settings.clubName}
          primaryColor={settings.primaryColor}
          courts={settings.courts || ["Platz 1", "Platz 2", "Platz 3"]}
          bookings={anonymizedBookings}
          rangeLocks={settings.rangeLocks}
          recurringLocks={settings.recurringLocks}
          currentUser={proxyUser || currentUser}
          defaultView={settings.widgetSettings?.defaultView || "day"}
          allowViewSwitch={settings.widgetSettings?.allowViewSwitch ?? true}
          showHeader={settings.widgetSettings?.showHeader ?? false}
          courtDisplay={settings.widgetSettings?.courtDisplay || "all"}
          widgetWidth={settings.widgetSettings?.widgetWidth || "wide"}
          widgetHeight={settings.widgetSettings?.widgetHeight || "medium"}
          iconShape={settings.widgetSettings?.iconShape || "round"}
          customColor={settings.widgetSettings?.customColor}
          onLogin={async (u, p) => {
            await performLogin(u, p);
          }}
          onSelectSlot={(court, time, date) => {
            const origin = window.location.origin;
            const url = new URL(origin);
            url.searchParams.set("tenant", currentVereinsId);
            url.searchParams.set("court", court);
            url.searchParams.set("time", time);
            url.searchParams.set("date", date);
            window.open(url.toString(), "_blank");
          }}
          onNavigateToFullApp={(court, time, date) => {
            const origin = window.location.origin;
            const url = new URL(origin);
            url.searchParams.set("tenant", currentVereinsId);
            if (court) url.searchParams.set("court", court);
            if (time) url.searchParams.set("time", time);
            if (date) url.searchParams.set("date", date);
            window.open(url.toString(), "_blank");
          }}
        />
      </div>
    );
  }

  return (
    <>
      <style>{`
        html, body {
          scroll-behavior: smooth;
        }
        
        :root {
          --color-primary: ${settings.primaryColor || "#1b4332"};
          --color-accent: ${settings.accentColor || "#c04d2b"};
          --color-accent-2: ${settings.accentColor2 || "#0f172a"};
          --color-accent-3: ${settings.accentColor3 || "#ccff00"};
        }
      `}</style>
      <Layout
        user={currentUser}
        isPublicWochenplanRoute={isPublicWochenplanRoute && !currentUser}
        onLogout={handleLogout}
        onOpenLogin={() => setIsStartPageLoginModalOpen(true)}
        onPerformLogin={performLogin}
        onShowImpressum={() => handleSetView("impressum")}
        onShowProfile={handleOpenProfile}
        news={getTenantTranslation(settings.news, "news", settings, i18n.language)}
        clubName={settings.clubName}
        headerFontFamily={settings.headerFontFamily}
        logoUrl={settings.headerLogoUrl || settings.logoUrl}
        bannerUrl={settings.bannerUrl}
        bannerPosition={settings.bannerPosition}
        bannerType={settings.bannerType}
        bannerColor={settings.bannerColor}
        bannerGradientStart={settings.bannerGradientStart}
        bannerGradientEnd={settings.bannerGradientEnd}
        primaryColor={settings.primaryColor}
        websiteUrl={settings.websiteUrl}
        hideWebsiteLink={settings.hideWebsiteLink}
        impressum={settings.impressum}
        desktopNav={desktopNav}
        onLogoClick={() =>
          handleSetView(
            !currentUser && settings.unauthenticatedViewMode === "anonymous_reservation"
              ? "reservation"
              : settings.modules?.landing_page !== false && landingPageConfig?.is_enabled !== false
                ? "landing_page"
                : "reservation"
          )
        }
        userClubs={uniqueUserClubs}
        currentVereinsId={currentVereinsId}
        onSwitchClub={handleSwitchClub}
        supportedLanguages={allowedClubLanguages}
        currentLanguage={(i18n.language as "de" | "en") || "de"}
        onLanguageChange={handleLanguageChange}
      >
        <div className={`w-full flex-grow flex flex-col min-h-0 ${!(isPublicWochenplanRoute && !currentUser) ? "px-3 sm:px-4 pt-3 pb-3 lg:p-0" : ""}`}>
          {superAdminContext && !proxyUser && (
            <div className="max-w-[1600px] w-full mx-auto pb-3 lg:px-4 lg:pt-3 lg:pb-0">
              <div className="bg-rose-50 border-2 border-rose-200 text-rose-900 px-5 py-3.5 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm animate-in slide-in-from-top-3 duration-300 select-none">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-rose-600 rounded-xl flex items-center justify-center text-white shadow-md shrink-0">
                  <i className="fa-solid fa-user-check text-lg"></i>
                </div>
                <div className="text-left">
                  <h4 className="font-black text-xs uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
                    <span>{t("proxy.superAdminModeActive", "⚠️ Proxymodus Aktiv (Super Admin)")}</span>
                  </h4>
                  <p className="text-xs font-bold text-slate-700">
                    {t("proxy.actingAs", "Du agierst aktuell als Proxy für:")}{" "}
                    <span className="font-black text-rose-600 underline">
                      {currentUser?.firstName || currentUser?.lastName
                        ? `${currentUser?.firstName || ""} ${currentUser?.lastName || ""}`.trim()
                        : currentUser?.klarname || currentUser?.name || t("common.user", "Benutzer")}
                    </span>{" "}
                    {t("proxy.inClub", "im Verein")}{" "}
                    <span className="font-black text-slate-900">
                      {uniqueUserClubs.find((c) => {
                        const cId = c.vereinsId || c.id;
                        return cId === currentVereinsId || (getCanonicalClubId(cId) && getCanonicalClubId(cId) === getCanonicalClubId(currentVereinsId));
                      })?.clubName || settings?.clubName || currentVereinsId}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  onClick={() => {
                    setCurrentUser(superAdminContext);
                    
                    if (superAdminContext?.clubs) {
                      setUserClubs(superAdminContext.clubs);
                    } else {
                      setUserClubs([]);
                    }

                    setSuperAdminContext(null);
                    setProxyUser(null);
                    localStorage.setItem("superadmin_active_tab", "accounts");
                    setView("superadmin");

                    // Clean up Tenant State
                    const params = new URLSearchParams(window.location.search);
                    params.delete("tenant");
                    const newQuery = params.toString() ? `?${params.toString()}` : "";
                    window.history.replaceState({}, "", `${window.location.pathname}${newQuery}${window.location.hash}`);
                    setSelectedTenantId(null);
                  }}
                  className="px-4 py-2 bg-rose-600 hover:bg-slate-900 text-white font-black uppercase text-[10px] tracking-wider rounded-xl transition-all shadow-sm shrink-0 active:scale-95 flex items-center gap-1.5 cursor-pointer"
                >
                  <i className="fa-solid fa-right-from-bracket"></i> {t("proxy.exitSession", "Proxysitzung beenden")}
                </button>
              </div>
            </div>
          </div>
          )}
          {proxyUser && (
            <div className="max-w-[1600px] w-full mx-auto pb-3 lg:px-4 lg:pt-3 lg:pb-0">
              <div className="bg-amber-50 border-2 border-amber-200 text-amber-900 px-5 py-3.5 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm animate-in slide-in-from-top-3 duration-300 select-none">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-amber-500 rounded-xl flex items-center justify-center text-white shadow-md shrink-0">
                    <i className="fa-solid fa-user-secret text-lg"></i>
                  </div>
                  <div className="text-left">
                    <h4 className="font-black text-xs uppercase tracking-wider text-amber-800">
                      {t("proxy.clubProxyActive", "Proxymodus Aktiv")}
                    </h4>
                    <p className="text-xs font-bold text-slate-700">
                      {t("proxy.actingAsUser", "Du agierst aktuell als")}{" "}
                      <span className="font-black text-amber-600 underline">
                        {proxyUser.lastName || proxyUser.firstName
                          ? `${proxyUser.firstName || ""} ${proxyUser.lastName || ""}`.trim()
                          : proxyUser.name}
                      </span>{" "}
                      (Login: {proxyUser.name}).
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (currentUser?.vereinsId) {
                      const cId = currentUser.vereinsId.toLowerCase().replace(/\s/g, "");
                      setSelectedTenantId(cId);
                      const params = new URLSearchParams(window.location.search);
                      params.set("tenant", cId);
                      window.history.pushState({}, "", `${window.location.pathname}?${params.toString()}`);
                    }
                    setProxyUser(null);
                  }}
                  className="px-3.5 py-2 bg-amber-600 hover:bg-black text-white font-black uppercase text-[9px] tracking-widest rounded-xl transition-all shadow-sm shrink-0 active:scale-95 flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-arrow-left-long"></i> {t("proxy.exitClubProxy", "Proxy beenden")}
                </button>
              </div>
            </div>
          )}

          
          {view !== "reservation" && !isMoreMenuOpen && mobileHeaderTitle && (
            <div className="lg:hidden bg-[var(--color-primary)] h-12 py-1.5 pl-3 pr-1.5 sm:pl-4 sm:pr-2 flex items-center justify-between gap-2.5 text-white shadow-md relative shrink-0 select-none mb-3 rounded-xl font-sans z-50">
              <h3 className="text-white font-black tracking-widest uppercase text-[11px] sm:text-xs flex items-center gap-2 min-w-0 truncate">
                {MobileHeaderIconComp && (
                  <MobileHeaderIconComp className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-white" strokeWidth={1.8} />
                )}
                <span className="truncate">{mobileHeaderTitle}</span>
              </h3>
              <MobileBackButton
                onClick={() => {
                  if (view === "adminSettings" && adminSettingsDirty) {
                    handleSetView("reservation");
                    return;
                  }
                  setView("reservation");
                  setIsMoreMenuOpen(true);
                }}
                label={t("common.back", "Zurück")}
              />
            </div>
          )}

          {/* Fixed Mobile Reservation Navigation Controller - Shell remains mounted to prevent flicker */}
          {view === "reservation" && !isMoreMenuOpen && (
            <div className="bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl p-1 shadow-sm flex flex-col gap-1 sticky top-[10px] z-[1000] lg:hidden mb-3 shrink-0">
              {showMobileCalendar ? (
                <div className="flex items-center justify-between h-10 w-full gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleCalendarNavigateMonth(-1)}
                    className="min-w-[44px] h-10 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-center text-[var(--color-primary)] active:scale-95 transition-all shadow-sm cursor-pointer outline-none shrink-0"
                    title="Vorheriger Monat"
                    aria-label="Vorheriger Monat"
                  >
                    <ChevronLeft className="w-4 h-4" strokeWidth={2.5} />
                  </button>

                  <div className="flex-1 h-10 px-2 flex items-center justify-center min-w-0 overflow-hidden">
                    <motion.span
                      key={`${calendarMonth.getFullYear()}-${calendarMonth.getMonth()}`}
                      initial={{ opacity: 0, y: calendarSwipeDirection > 0 ? 6 : -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: "easeOut" }}
                      className="text-[13px] font-black text-[var(--color-primary)] uppercase tracking-wide text-center truncate select-none leading-none pt-0.5 whitespace-nowrap"
                    >
                      {
                        [
                          "Januar",
                          "Februar",
                          "März",
                          "April",
                          "Mai",
                          "Juni",
                          "Juli",
                          "August",
                          "September",
                          "Oktober",
                          "November",
                          "Dezember",
                        ][calendarMonth.getMonth()]
                      }{" "}
                      {calendarMonth.getFullYear()}
                    </motion.span>
                  </div>

                  {(() => {
                    const now = new Date();
                    const isCurrentMonth =
                      calendarMonth.getFullYear() === now.getFullYear() &&
                      calendarMonth.getMonth() === now.getMonth();
                    const todayStr = getTodayStr();
                    if (isCurrentMonth && mobileSelectedDate === todayStr) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileSelectedDate(todayStr);
                          setTempSelectedDate(todayStr);
                          setCalendarMonth(new Date());
                          setMobileViewType("day");
                          setView("reservation");
                          setShowMobileCalendar(false);
                          setIsMoreMenuOpen(false);
                        }}
                        className="h-10 px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 border border-slate-200 active:scale-95 transition-all text-[var(--color-primary)] font-black text-[10px] uppercase tracking-wider cursor-pointer outline-none shrink-0"
                        title="Zu Heute springen"
                        aria-label="Zu Heute springen"
                      >
                        <i className="fa-solid fa-house text-[10px]"></i>
                        <span>Heute</span>
                      </button>
                    );
                  })()}

                  <button
                    type="button"
                    onClick={() => handleCalendarNavigateMonth(1)}
                    className="min-w-[44px] h-10 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-center text-[var(--color-primary)] active:scale-95 transition-all shadow-sm cursor-pointer outline-none shrink-0"
                    title="Nächster Monat"
                    aria-label="Nächster Monat"
                  >
                    <ChevronRight className="w-4 h-4" strokeWidth={2.5} />
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between h-10 gap-1.5">
                  <button
                    type="button"
                    disabled={isMobileBackDisabled}
                    onClick={() => handleNavigateMobileDate(-1)}
                    aria-label={mobileViewType === "day" ? "Vorheriger Tag" : "Vorherige Woche"}
                    title={mobileViewType === "day" ? "Vorheriger Tag" : "Vorherige Woche"}
                    className={`min-w-[44px] h-10 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-center text-[var(--color-primary)] transition-all shadow-sm outline-none shrink-0 ${
                      isMobileBackDisabled
                        ? "opacity-40 cursor-not-allowed pointer-events-none"
                        : "hover:bg-slate-100 active:scale-95 cursor-pointer"
                    }`}
                  >
                    <ChevronLeft className="w-4 h-4" strokeWidth={2.5} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTempSelectedDate(mobileSelectedDate);
                      setCalendarMonth(new Date(mobileSelectedDate));
                      setShowMobileCalendar(true);
                      setIsMoreMenuOpen(false);
                    }}
                    className="flex-1 h-10 px-2 rounded-xl hover:bg-slate-50 active:bg-slate-100 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 min-w-0 cursor-pointer outline-none"
                    title="Datum im Kalender wählen"
                    aria-label="Datum im Kalender wählen"
                  >
                    <span className="text-[13px] font-black text-[var(--color-primary)] uppercase tracking-wide text-center truncate select-none leading-none pt-0.5 whitespace-nowrap">
                      {mobileViewType === "day"
                        ? new Date(mobileSelectedDate).toLocaleDateString("de-DE", {
                            weekday: "short",
                            day: "2-digit",
                            month: "2-digit",
                          })
                        : (() => {
                            const wDates = getWeekDates(mobileSelectedDate);
                            return `${new Date(wDates[0]).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} — ${new Date(wDates[6]).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}`;
                          })()}
                    </span>
                  </button>

                  {mobileSelectedDate !== getTodayStr() && (
                    <button
                      type="button"
                      onClick={() => {
                        const today = getTodayStr();
                        setMobileSelectedDate(today);
                        setTempSelectedDate(today);
                      }}
                      className="h-10 px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 border border-slate-200 active:scale-95 transition-all text-[var(--color-primary)] font-black text-[10px] uppercase tracking-wider cursor-pointer outline-none shrink-0"
                      title="Zu Heute springen"
                      aria-label="Zu Heute springen"
                    >
                      <i className="fa-solid fa-house text-[10px]"></i>
                      <span>Heute</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleNavigateMobileDate(1)}
                    aria-label={mobileViewType === "day" ? "Nächster Tag" : "Nächste Woche"}
                    title={mobileViewType === "day" ? "Nächster Tag" : "Nächste Woche"}
                    className="min-w-[44px] h-10 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-center text-[var(--color-primary)] active:scale-95 transition-all shadow-sm cursor-pointer outline-none shrink-0"
                  >
                    <ChevronRight className="w-4 h-4" strokeWidth={2.5} />
                  </button>
                </div>
              )}
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={`${currentVereinsId}_${view}_${(window.innerWidth < 1024 && isMoreMenuOpen) ? "more" : "main"}_${(window.innerWidth < 1024 && showMobileCalendar) ? "cal" : "normal"}`}
              initial={window.innerWidth < 1024 ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={window.innerWidth < 1024 ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={window.innerWidth < 1024 ? { opacity: 0 } : { opacity: 0, y: -10 }}
              transition={window.innerWidth < 1024 ? { duration: 0.25 } : { duration: 0.16, ease: "easeInOut" }}
              className="w-full flex-grow flex flex-col min-h-0"
            >
              {showMobileCalendar && window.innerWidth < 1024 ? (
                <div className="w-full lg:animate-in lg:fade-in lg:duration-500 pb-0 select-none space-y-4">
                  {/* Content area */}
                  <div
                    onTouchStart={handleCalendarTouchStart}
                    onTouchEnd={handleCalendarTouchEnd}
                    className="bg-white rounded-2xl border border-slate-200 shadow-md w-full h-auto flex flex-col select-none mb-0 overflow-hidden touch-pan-y"
                  >
                    {/* Grid with swipe animation */}
                    <div className="overflow-hidden w-full">
                      <motion.div
                        key={`${calendarMonth.getFullYear()}-${calendarMonth.getMonth()}`}
                        initial={{ opacity: 0, x: calendarSwipeDirection * 45 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.18, ease: "easeOut" }}
                        className="p-2.5 sm:p-4 flex flex-col w-full"
                      >
                        <div className="grid grid-cols-7 text-center gap-1.5 mb-2 select-none shrink-0 w-full">
                          {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map(
                            (wd) => (
                              <span
                                key={wd}
                                className="text-[10px] sm:text-xs font-bold uppercase text-slate-500 py-0.5"
                              >
                                {wd}
                              </span>
                            ),
                          )}
                        </div>

                        <div className="grid grid-cols-7 gap-1.5 font-sans items-center">
                          {calendarDays.map((slot, index) => {
                            const isSelected =
                              slot.dateString === tempSelectedDate;
                            const todayStr = getTodayStr();
                            const isToday = slot.dateString === todayStr;

                            let dayStyleClass =
                              "bg-slate-50/90 text-slate-800 hover:bg-slate-100 active:bg-slate-200/80 border border-slate-200/80 font-bold";
                            if (!slot.isCurrentMonth) {
                              dayStyleClass =
                                "bg-transparent text-slate-400 hover:bg-slate-50 active:bg-slate-100 border border-slate-100 font-semibold";
                            }

                            if (isSelected) {
                              dayStyleClass =
                                "bg-[var(--color-primary)] text-white font-black shadow-md border border-[var(--color-primary)]";
                            } else if (isToday) {
                              dayStyleClass =
                                "border-2 border-[var(--color-primary)] text-[var(--color-primary)] bg-emerald-50/80 font-black";
                            }

                            return (
                                <button
                                  key={index}
                                  type="button"
                                  onClick={() => {
                                    setTempSelectedDate(slot.dateString);
                                    setMobileSelectedDate(slot.dateString);
                                    setMobileViewType("day");
                                    setView("reservation");
                                    setShowMobileCalendar(false);
                                    setIsMoreMenuOpen(false);
                                  }}
                                  className={`w-full min-h-[46px] sm:min-h-[52px] aspect-square rounded-xl flex items-center justify-center text-sm sm:text-base transition-all relative after:content-[''] after:absolute after:-inset-1 active:scale-95 cursor-pointer select-none ${dayStyleClass}`}
                                >
                                  {slot.day}
                                </button>
                              );
                            })}
                        </div>
                      </motion.div>
                    </div>
                  </div>
                </div>
              ) : view === "landing_page" && (currentUser || settings?.unauthenticatedViewMode !== "anonymous_reservation") ? (
                <div className="w-full flex-grow flex flex-col min-h-0">
                  <LandingPage
                    config={landingPageConfig || DEFAULT_LANDING_PAGE}
                    currentUser={proxyUser || currentUser}
                    onOpenLogin={() => setIsStartPageLoginModalOpen(true)}
                    onNavigateToBooking={() => handleSetView("reservation")}
                    onNavigateToWeekPlan={() => {
                      setMobileViewType("week");
                      setDesktopViewType("week");
                      handleSetView("reservation");
                    }}
                    onSelectSlot={(court, time, date) => {
                      setInitialBookingSlot({ court, time, date });
                      setMobileSelectedDate(date);
                      handleSetView("reservation");
                    }}
                    onNavigateToEvents={() => handleSetView("tournaments")}
                    onNavigateToChampionship={() => handleSetView("championship")}
                    clubName={settings.clubName}
                    logoUrl={settings.customHeaderLogoUrl || settings.headerLogoUrl || settings.customLogoUrl || settings.logoUrl}
                    onLogin={async (u, p) => {
                      await performLogin(u, p);
                    }}
                    loginError={error}
                    isLoggingIn={isLoggingIn}
                    onOpenTokenSetup={() => {
                      setTokenAuthModal({ token: "", userId: "", type: "initial" });
                    }}
                    currentVereinsId={currentVereinsId}
                    courts={settings.courts}
                    bookings={anonymizedBookings}
                    tournaments={tournaments}
                    users={users}
                    onToggleEventRegistration={handleToggleRegistration}
                    primaryColor={settings.primaryColor}
                  />
                  <div className="hidden">
                    <Dashboard
                      bookings={anonymizedBookings}
                      currentUser={proxyUser || currentUser}
                      users={users}
                      courts={settings.courts}
                      reservationRules={settings.reservationRules}
                      onBook={handleBook}
                      onCancel={handleCancel}
                      onLockRange={handleLockRange}
                      settings={settings}
                      userClubs={uniqueUserClubs}
                      allClubs={allClubs}
                      onSwitchClub={handleSwitchClub}
                      mobileViewType={mobileViewType}
                      onMobileViewTypeChange={setMobileViewType}
                      desktopViewType={desktopViewType}
                      onDesktopViewTypeChange={setDesktopViewType}
                      mobileSelectedDate={mobileSelectedDate}
                      onMobileSelectedDateChange={(d) => {
                        setMobileSelectedDate(d);
                      }}
                      isPublicWochenplan={!currentUser}
                      onPublicLoginSuccess={(loggedInUser) => {
                        setCurrentUser(loggedInUser);
                        const isSuper = isSuperAdmin(loggedInUser) || loggedInUser.role === Role.SUPER_ADMIN || (loggedInUser as any).role === "super-admin" || loggedInUser.vereinsId === "super-admin";
                        const isPending = !isSuper && !!(loggedInUser.onboarding_pending ?? (loggedInUser as any).onboardingPending);
                        if (isPending) {
                          sessionStorage.removeItem(`onboarding_dismissed_${loggedInUser.id || loggedInUser.name}`);
                          setShowOnboardingModal(true);
                        } else {
                          setShowOnboardingModal(false);
                        }
                      }}
                      initialBookingSlot={initialBookingSlot}
                      onClearInitialBookingSlot={() => setInitialBookingSlot(null)}
                    />
                  </div>
                </div>
              ) : view === "reports" && isAdmin ? (
                <div className="w-full flex-grow flex flex-col min-h-0">
                  <AdminReports
                    bookings={bookings}
                    users={users}
                    courts={settings.courts}
                    equipmentList={settings.equipmentList}
                    feeSettings={settings.feeSettings}
                  />
                </div>
              ) : view === "guests" && currentUser ? (
                <div className="w-full flex-grow flex flex-col min-h-0">
                  <AdminGuests
                    bookings={bookings}
                    users={users}
                    settings={settings}
                    currentUser={currentUser}
                    vereinsId={currentVereinsId}
                    isAdmin={isAdmin}
                    onSaveSettings={async (s) => {
                      await saveSettings(currentVereinsId, s);
                    }}
                  />
                </div>
              ) : view === "adminSettings" && isAdmin ? (
                <div className="w-full flex-grow flex flex-col min-h-0">
                  
                  <AdminSettings
                    users={users}
                    onUpdateUsers={async (u) => {
                      const currentKeys = new Set(Object.keys(u));
                      const previousKeys = Object.keys(users);
                      for (const [key, user] of Object.entries(u) as [
                        string,
                        User,
                      ][]) {
                        const prevUser = users[key];
                        if (
                          !prevUser ||
                          JSON.stringify(prevUser) !== JSON.stringify(user)
                        ) {
                          await saveUser(currentVereinsId, user);
                        }
                      }
                      for (const prevKey of previousKeys) {
                        if (!currentKeys.has(prevKey)) {
                          const deletedUser = users[prevKey];
                          await deleteUserDoc(currentVereinsId, prevKey, deletedUser?.id);
                        }
                      }
                    }}
                    bookings={bookings}
                    onUpdateBookings={() => {}} // deprecated for firestore sync
                    onSaveBooking={async (b) => {
                      const bookingToSave = { ...b };
                      const isGuest =
                        (bookingToSave.guestCount &&
                          bookingToSave.guestCount > 0) ||
                        (bookingToSave.players &&
                          bookingToSave.players.some(
                            (p) =>
                              p.toLowerCase().includes("gastspieler") ||
                              p.toLowerCase().includes("gast"),
                          ));
                      if (isGuest && bookingToSave.guestFee === undefined) {
                        const feeCtx = buildBookingFeeContext({
                          court: bookingToSave.court,
                          players: bookingToSave.players,
                          guestCount: bookingToSave.guestCount,
                          adultGuestCount: bookingToSave.adultGuestCount,
                          youthGuestCount: bookingToSave.youthGuestCount,
                          date: bookingToSave.date,
                          time: bookingToSave.time,
                          durationMinutes: 60,
                          allUsers: users,
                        });
                        const feeRes = calculateBookingFee(feeCtx, settings.feeSettings, settings.reservationRules);
                        bookingToSave.guestFee = feeRes.ratePerUnitEuro;
                        bookingToSave.guestBillingMode = feeRes.action.type === "PER_COURT_HOUR" ? "per_court" : "per_player";
                        bookingToSave.calculatedFeeCents = feeRes.totalCents;
                        bookingToSave.appliedFeeRuleId = feeRes.matchedRuleId;
                        bookingToSave.appliedFeeRuleName = feeRes.matchedRuleName;
                        bookingToSave.feeCalculationMode = feeRes.mode;
                      }
                      if (superAdminContext) {
                        bookingToSave.createdBy =
                          bookingToSave.createdBy ||
                          (currentUser
                            ? currentUser.name || currentUser.id
                            : "unbekannt");
                        bookingToSave.actionPerformedBy =
                          superAdminContext.name || "superadmin";
                        bookingToSave.impersonatedBy =
                          superAdminContext.name || "superadmin";
                      } else {
                        bookingToSave.createdBy =
                          bookingToSave.createdBy ||
                          (currentUser
                            ? currentUser.name || currentUser.id
                            : "unbekannt");
                        bookingToSave.actionPerformedBy =
                          bookingToSave.actionPerformedBy ||
                          (currentUser
                            ? currentUser.name || currentUser.id
                            : "unbekannt");
                      }
                      await saveBooking(currentVereinsId, bookingToSave);
                    }}
                     onDeleteBooking={async (idOrIds: string | string[]) => {
                       const inputIds = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
                       if (inputIds.length === 0) return;
                       const targetBookings = bookings.filter((b) => inputIds.includes(b.id));
                       const allIds = new Set<string>(inputIds);
                       for (const b of targetBookings) {
                         if (b.group_token) {
                           bookings.filter((x) => x.group_token === b.group_token).forEach((x) => allIds.add(x.id));
                         }
                         if (b.lockGroupId) {
                           bookings.filter((x) => x.lockGroupId === b.lockGroupId).forEach((x) => allIds.add(x.id));
                         }
                       }
                       const finalIds = Array.from(allIds);
                       setBookings((prev) => prev.filter((b) => !allIds.has(b.id)));
                       await deleteBookingsBatch(currentVereinsId, finalIds);
                     }}
                    currentUser={currentUser}
                    isSuperAdminImpersonating={!!superAdminContext}
                    settings={settings}
                    onUpdateSettings={(s) => {
                      const settingsToSave = { ...s };
                      if (superAdminContext) {
                        settingsToSave.lastEditedBy = currentUser
                          ? currentUser.name || currentUser.id
                          : "unbekannt";
                        settingsToSave.actionPerformedBy =
                          superAdminContext.name || "superadmin";
                        settingsToSave.impersonatedBy =
                          superAdminContext.name || "superadmin";
                      } else {
                        settingsToSave.lastEditedBy = currentUser
                          ? currentUser.name || currentUser.id
                          : "unbekannt";
                        settingsToSave.actionPerformedBy = currentUser
                          ? currentUser.name || currentUser.id
                          : "unbekannt";
                      }
                      setSettings(settingsToSave);
                      saveSettings(currentVereinsId, settingsToSave);
                      setAdminSettingsDirty(false);
                    }}
                    onDirtyChange={setAdminSettingsDirty}
                    triggerSave={triggerAdminSave}
                    rankings={rankings}
                    onUpdateRankings={(r) => saveRankings(currentVereinsId, r)}
                    tournaments={tournaments}
                    onAddTournament={handleAddTournament}
                    onUpdateTournament={(id, updates) =>
                      updateTournament(currentVereinsId, id, updates)
                    }
                    onDeleteTournament={handleDeleteTournament}
                    onActAsUser={(u) => {
                      setProxyUser(u);
                      if (u.vereinsId) {
                        const cleanTenant = u.vereinsId.toLowerCase().replace(/\s/g, "");
                        setSelectedTenantId(cleanTenant);
                        const params = new URLSearchParams(window.location.search);
                        params.set("tenant", cleanTenant);
                        window.history.pushState({}, "", `${window.location.pathname}?${params.toString()}`);
                      }
                      setView("reservation");
                    }}
                    onNavigateToChampionship={() => setView("championship")}
                    initialTab={adminInitialTab}
                    onUpdateLandingPageConfig={(newCfg) => setLandingPageConfig(newCfg)}
                    isGlobalChatbotEnabled={globalSystemSettings.chatbotEnabled !== false}
                  />
                </div>
              ) : view === "tournaments" && currentUser ? (
                <div className="w-full flex-grow flex flex-col min-h-0">
                  <Tournaments
                    tournaments={tournaments}
                    users={users}
                    currentUser={proxyUser || currentUser}
                    onToggleRegistration={handleToggleRegistration}
                    onAddTournament={handleAddTournament}
                    onUpdateTournament={(id, updates) => {
                      setTournaments((prev) =>
                        prev.map((t) => (t.id === id ? { ...t, ...updates } : t))
                      );
                      updateTournament(currentVereinsId, id, updates);
                    }}
                    onDeleteTournament={handleDeleteTournament}
                    highlightEventId={highlightEventId}
                  />
                </div>
              ) : view === "spielpartner" && currentUser ? (
                settings.modules?.spielpartner !== false || isAdmin ? (
                  <div className="w-full flex-grow flex flex-col min-h-0">
                    <SpielpartnerView
                      currentUser={proxyUser || currentUser}
                      clubId={currentVereinsId}
                      users={users}
                      settings={settings}
                      onSelectPartnerForBooking={(_partner) => {
                        handleSetView("reservation");
                      }}
                      userClubs={uniqueUserClubs}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full p-8 text-center text-slate-500">
                    <i className="fa-solid fa-lock text-4xl text-slate-300 mb-3"></i>
                    <h3 className="text-base font-bold text-slate-700">
                      {t('spielpartner.moduleInactiveTitle', 'Spielpartner nicht aktiv')}
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm">
                      {t(
                        'spielpartner.moduleInactiveDesc',
                        'Das Modul Spielpartner ist aktuell für diesen Verein in den Vereinseinstellungen nicht freigeschaltet.',
                      )}
                    </p>
                  </div>
                )
              ) : view === "ranking" && currentUser ? (
                <div className="w-full flex-grow flex flex-col min-h-0">
                  {rankings ? (
                    <RankingView
                      data={rankings}
                      users={users}
                      currentUser={proxyUser || currentUser}
                      settings={settings}
                      onUpdate={(r) =>
                        saveRankings(
                           currentVereinsId,
                          r as unknown as RankingState,
                        )
                      }
                    />
                  ) : (
                    <div className="text-center font-bold p-10 text-slate-500">
                      Lade Rangliste...
                    </div>
                  )}
                </div>
              ) : view === "arbeitseinsaetze" && currentUser ? (
                <div className="w-full flex-grow flex flex-col min-h-0">
                  <Arbeitseinsaetze
                    currentUser={proxyUser || currentUser}
                    users={users}
                    settings={settings}
                    onSaveSettings={async (s) => {
                      await saveSettings(currentVereinsId, s);
                    }}
                    primaryColor={settings.primaryColor}
                    accentColor={settings.accentColor}
                  />
                </div>
              ) : view === "league" && currentUser ? (
                isLeagueEnabled ? (
                  <div className="w-full flex-grow flex flex-col min-h-0">
                    <LeagueDashboard
                      currentUser={proxyUser || currentUser}
                      clubId={currentVereinsId}
                      users={users}
                      settings={settings}
                      bookings={bookings}
                      onBook={handleBook}
                      userClubs={uniqueUserClubs}
                      onSwitchClub={handleSwitchClub}
                      allClubs={allClubs}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full p-8 text-center text-slate-500">
                    <i className="fa-solid fa-lock text-4xl text-slate-300 mb-3"></i>
                    <h3 className="text-base font-bold text-slate-700">Liga nicht aktiv</h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm">
                      Die Liga ist aktuell für diesen Verein oder systemweit vom Superadministrator nicht freigeschaltet.
                    </p>
                  </div>
                )
              ) : view === "championship" && currentUser ? (
                settings.modules?.championship === true || isAdmin ? (
                  <div className="w-full flex-grow flex flex-col min-h-0">
                    <ChampionshipHub
                      currentUser={proxyUser || currentUser}
                      clubId={currentVereinsId}
                      users={users}
                      rankings={rankings}
                      onNavigateToReservations={() => setView("reservation")}
                      onNavigateToAdmin={() => {
                        setAdminInitialTab("championship");
                        handleSetView("adminSettings");
                      }}
                      clubName={settings.clubName || currentVereinsId}
                      logoUrl={settings.customHeaderLogoUrl || settings.headerLogoUrl || settings.customLogoUrl || settings.logoUrl}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full p-8 text-center text-slate-500">
                    <i className="fa-solid fa-lock text-4xl text-slate-300 mb-3"></i>
                    <h3 className="text-base font-bold text-slate-700">Meisterschaft nicht aktiv</h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm">
                      Das Modul Meisterschaft ist aktuell für diesen Verein in den Vereinseinstellungen nicht freigeschaltet.
                    </p>
                  </div>
                )
              ) : view === "impressum" ? (
                <Impressum
                  onBack={() => {
                    if (window.innerWidth < 1024) {
                      setView("reservation");
                      setIsMoreMenuOpen(true);
                    } else {
                      handleSetView("reservation");
                    }
                  }}
                  impressumText={settings.impressum}
                />
              ) : isMoreMenuOpen && window.innerWidth < 1024 ? (
                <div className="w-full lg:animate-in lg:fade-in lg:duration-500 pb-20 select-none">
                  {/* Content area */}
                  <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm w-full flex flex-col overflow-visible select-none p-3.5 relative">
                    <div className="grid grid-cols-2 gap-2">
                      {landingPageConfig?.is_enabled && (
                        <button
                          onClick={() => handleMoreTileClick("landing_page")}
                          className={`relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                            view === "landing_page"
                              ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                              : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                          }`}
                        >
                          <Home className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            Startseite
                          </span>
                        </button>
                      )}
                      {settings.modules?.spielpartner !== false && (
                        <button
                          onClick={() => handleMoreTileClick("spielpartner")}
                          className={`relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                            view === "spielpartner"
                              ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                              : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                          }`}
                        >
                          <Users className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            {t("nav.spielpartner", "Spielpartner")}
                          </span>
                        </button>
                      )}
                      {settings.modules?.events !== false && (
                        <button
                          onClick={() => handleMoreTileClick("tournaments")}
                          className={`relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                            view === "tournaments"
                              ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                              : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                          }`}
                        >
                          <PartyPopper className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            Veranstaltungen
                          </span>
                        </button>
                      )}

                      {settings.modules?.ranking !== false && (
                        <button
                          onClick={() => handleMoreTileClick("ranking")}
                          className={`relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                            view === "ranking"
                              ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                              : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                          }`}
                        >
                          <Medal className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            Rangliste
                          </span>
                        </button>
                      )}

                      {isLeagueEnabled && (
                        <button
                          onClick={() => handleMoreTileClick("league")}
                          className={`relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                            view === "league"
                              ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                              : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                          }`}
                        >
                          <Shield className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            Liga
                          </span>
                        </button>
                      )}

                      {settings.modules?.championship === true && (
                        <button
                          onClick={() => handleMoreTileClick("championship")}
                          className={`relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                            view === "championship"
                              ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                              : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                          }`}
                        >
                          <Trophy className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            {t("nav.championship", "Meisterschaft")}
                          </span>
                        </button>
                      )}

                      {settings.modules?.arbeitseinsaetze === true && (
                        <button
                          onClick={() => handleMoreTileClick("arbeitseinsaetze")}
                          className={`relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                            view === "arbeitseinsaetze"
                              ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                              : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                          }`}
                        >
                          <Briefcase className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            Arbeitseinsätze
                          </span>
                        </button>
                      )}


                      {!settings.hideWebsiteLink && (
                        <a
                          href={
                            settings.websiteUrl ||
                            "https://www.svneuhausen1947.de/tennis"
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700 font-bold text-center transition-all active:scale-[0.97] duration-150 h-16 w-full"
                        >
                          <ExternalLink className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            Website
                          </span>
                        </a>
                      )}

                      <button
                        onClick={() => handleMoreTileClick("impressum")}
                        className={`flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                          view === "impressum"
                            ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                            : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                        }`}
                      >
                        <Scale className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                        <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                          Impressum
                        </span>
                      </button>

                      {(isAdmin || settings.modules?.guests !== false) && (
                        <button
                          onClick={() => handleMoreTileClick("guests")}
                          className={`relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                            view === "guests"
                              ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                              : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                          }`}
                        >
                          <Ticket className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                          <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                            Gastspiele
                          </span>
                        </button>
                      )}

                      <button
                        onClick={handleOpenProfile}
                        className="relative flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700 font-bold text-center transition-all active:scale-[0.97] duration-150 h-16 w-full"
                      >
                        <UserCog className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                        <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                          Konto
                        </span>
                      </button>

                      {!shouldHidePwaInstall && (
                        isEmbeddedIframe() ? (
                          <a
                            href={getDirectInstallUrl()}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => setIsMoreMenuOpen(false)}
                            className="flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700 font-bold text-center transition-all active:scale-[0.97] duration-150 h-16 w-full cursor-pointer"
                          >
                            <Download className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                            <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                              App installieren
                            </span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setIsMoreMenuOpen(false);
                              triggerPwaInstall();
                            }}
                            className="flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700 font-bold text-center transition-all active:scale-[0.97] duration-150 h-16 w-full cursor-pointer"
                          >
                            <Download className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                            <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                              App installieren
                            </span>
                          </button>
                        )
                      )}

                      {isAdmin && (
                        <>
                          <button
                            onClick={() => handleMoreTileClick("reports")}
                            className={`flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                              view === "reports"
                                ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                                : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                            }`}
                          >
                            <BarChart3 className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                            <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                              {t("reports.title", "Auswertungen")}
                            </span>
                          </button>

                          <button
                            onClick={() => handleMoreTileClick("adminSettings")}
                            className={`flex flex-col items-center justify-center gap-1 p-1 rounded-xl border-2 text-center transition-all active:scale-[0.97] duration-150 h-16 w-full ${
                              view === "adminSettings"
                                ? "border-[var(--color-primary)] bg-slate-50 text-[var(--color-primary)] font-black"
                                : "border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/50 text-slate-700"
                            }`}
                          >
                            <Settings className="w-5 h-5 text-[var(--color-primary)] shrink-0" strokeWidth={1.8} />
                            <span className="text-[10px] font-black uppercase tracking-wider truncate w-full px-1">
                              Einstellungen
                            </span>
                          </button>
                        </>
                      )}
                    </div>

                    {/* Compact Drop-Up Vereinsswitcher directly above Angemeldet als / Logout */}
                    {uniqueUserClubs && uniqueUserClubs.length > 1 && (
                      <div className="mt-3.5 pt-3 border-t border-slate-100">
                        {isMobileClubDropdownOpen && (
                          <div
                            className="fixed inset-0 z-[1950]"
                            onClick={() => setIsMobileClubDropdownOpen(false)}
                          />
                        )}
                        <div className="relative z-[2000]">
                          <AnimatePresence>
                            {isMobileClubDropdownOpen && (
                              <motion.div
                                initial={{ opacity: 0, y: 8, scale: 0.97 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                                transition={{ duration: 0.16, ease: "easeOut" }}
                                className="absolute bottom-full left-0 right-0 mb-1.5 z-[2000]"
                              >
                                <div className="w-full bg-white rounded-xl border border-slate-200 shadow-xl py-1">
                                  <div className="px-3 py-1.5 text-[9px] font-black uppercase tracking-widest text-slate-400 border-b border-slate-100 flex items-center justify-between">
                                    <span>Verein wechseln</span>
                                    <i className="fa-solid fa-arrow-right-arrow-left text-[9px] text-[var(--color-primary)]"></i>
                                  </div>
                                  <div className="max-h-56 overflow-y-auto">
                                    {uniqueUserClubs.map((club) => {
                                      const clubId = club.id || club.vereinsId;
                                      const targetVereinsId = club.vereinsId || club.id;
                                      const targetCanon = getCanonicalClubId(targetVereinsId) || String(targetVereinsId).toLowerCase().replace(/\s/g, "");
                                      const currentCanon = getCanonicalClubId(currentVereinsId) || String(currentVereinsId || "").toLowerCase().replace(/\s/g, "");
                                      const isActive = targetVereinsId === currentVereinsId || (Boolean(targetCanon) && targetCanon === currentCanon);
                                      return (
                                        <button
                                          key={clubId}
                                          onClick={() => {
                                            handleSwitchClub(targetVereinsId);
                                            setIsMobileClubDropdownOpen(false);
                                            setIsMoreMenuOpen(false);
                                          }}
                                          className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between transition-colors cursor-pointer ${
                                            isActive
                                              ? "bg-[var(--color-primary)]/10 text-[var(--color-primary)] font-bold"
                                              : "text-slate-700 hover:bg-slate-50 font-medium"
                                          }`}
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <div className={`w-2 h-2 rounded-full shrink-0 ${isActive ? "bg-[var(--color-primary)]" : "bg-slate-300"}`} />
                                            <span className="truncate">{club.clubName || club.vereinsId}</span>
                                          </div>
                                          {isActive && (
                                            <i className="fa-solid fa-check text-xs text-[var(--color-primary)] shrink-0"></i>
                                          )}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>

                          <button
                            type="button"
                            onClick={() => setIsMobileClubDropdownOpen((prev) => !prev)}
                            className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200 text-slate-800 transition-all cursor-pointer text-xs font-bold active:scale-[0.98]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <i className="fa-solid fa-building-columns text-[var(--color-primary)] text-xs shrink-0"></i>
                              <span className="text-slate-500 font-normal">Verein:</span>
                              <span className="truncate text-slate-800 font-bold">
                                {uniqueUserClubs.find((c) => {
                                  const cId = c.vereinsId || c.id;
                                  return cId === currentVereinsId || (getCanonicalClubId(cId) && getCanonicalClubId(cId) === getCanonicalClubId(currentVereinsId));
                                })?.clubName || settings?.clubName || currentVereinsId}
                              </span>
                            </div>
                            <i className={`fa-solid fa-chevron-up text-slate-400 text-xs transition-transform duration-200 ${isMobileClubDropdownOpen ? "rotate-180" : ""}`}></i>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Fixed bottom Profile Card / Login or Logout Area */}
                  {currentUser ? (
                    <div className="fixed bottom-16 left-0 right-0 z-[1900] bg-white/95 backdrop-blur-md border-t border-slate-200 p-4 px-6 flex justify-between items-center shadow-[0_-4px_12px_rgba(0,0,0,0.03)] select-none">
                      <div className="flex items-center gap-3 text-left min-w-0">
                        <UserAvatar user={currentUser} size="sm" />
                        <div className="min-w-0">
                          <span className="block text-[9.5px] font-black uppercase tracking-widest text-slate-400">
                            Angemeldet als
                          </span>
                          <span className="block text-[13.5px] font-bold text-slate-800 truncate max-w-[170px]">
                            {(currentUser?.firstName || currentUser?.lastName)
                              ? `${currentUser?.firstName || ""} ${currentUser?.lastName || ""}`.trim()
                              : (currentUser?.klarname || currentUser?.name || "Benutzer")}
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          handleLogout();
                          setIsMoreMenuOpen(false);
                        }}
                        className="px-4 h-10 bg-red-600 hover:bg-black text-white font-medium rounded-xl transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer !text-sm shrink-0"
                        style={{ fontSize: "14px" }}
                      >
                        Abmelden
                        <i className="fa-solid fa-right-from-bracket text-[14px]"></i>
                      </button>
                    </div>
                  ) : (
                    <div className="fixed bottom-16 left-0 right-0 z-[1900] bg-white/95 backdrop-blur-md border-t border-slate-200 p-4 px-6 flex justify-between items-center shadow-[0_-4px_12px_rgba(0,0,0,0.03)] select-none">
                      <div className="flex items-center gap-3 text-left min-w-0">
                        <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                          <i className="fa-solid fa-user text-xs"></i>
                        </div>
                        <div className="min-w-0">
                          <span className="block text-[9.5px] font-black uppercase tracking-widest text-slate-400">
                            Status
                          </span>
                          <span className="block text-[13.5px] font-bold text-slate-600 truncate max-w-[170px]">
                            Nicht angemeldet
                          </span>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          setIsStartPageLoginModalOpen(true);
                          setIsMoreMenuOpen(false);
                        }}
                        className="px-4 h-10 bg-[var(--color-primary)] hover:brightness-95 text-white font-medium rounded-xl transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer !text-sm"
                        style={{ fontSize: "14px" }}
                      >
                        Anmelden
                        <i className="fa-solid fa-right-to-bracket text-[14px]"></i>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <Dashboard
                  bookings={anonymizedBookings}
                  currentUser={proxyUser || currentUser}
                  users={users}
                  courts={settings.courts}
                  reservationRules={settings.reservationRules}
                  onBook={handleBook}
                  onCancel={handleCancel}
                  onLockRange={handleLockRange}
                  settings={settings}
                  userClubs={uniqueUserClubs}
                  allClubs={allClubs}
                  onSwitchClub={handleSwitchClub}
                  mobileViewType={mobileViewType}
                  onMobileViewTypeChange={setMobileViewType}
                  desktopViewType={desktopViewType}
                  onDesktopViewTypeChange={setDesktopViewType}
                  mobileSelectedDate={mobileSelectedDate}
                  onMobileSelectedDateChange={(d) => {
                    setMobileSelectedDate(d);
                    handleSetView("reservation");
                  }}
                  isPublicWochenplan={!currentUser}
                  onPublicLoginSuccess={(loggedInUser) => {
                    setCurrentUser(loggedInUser);
                    const isSuper = isSuperAdmin(loggedInUser) || loggedInUser.role === Role.SUPER_ADMIN || (loggedInUser as any).role === "super-admin" || loggedInUser.vereinsId === "super-admin";
                    const isPending = !isSuper && !!(loggedInUser.onboarding_pending ?? (loggedInUser as any).onboardingPending);
                    if (isPending) {
                      sessionStorage.removeItem(`onboarding_dismissed_${loggedInUser.id || loggedInUser.name}`);
                      setShowOnboardingModal(true);
                    } else {
                      setShowOnboardingModal(false);
                    }
                  }}
                  initialBookingSlot={initialBookingSlot}
                  onClearInitialBookingSlot={() => setInitialBookingSlot(null)}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {pendingView && (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-sm border border-slate-200/80 animate-in zoom-in-95">
              <h3 className="font-black text-lg mb-2">
                Ungespeicherte Änderungen
              </h3>
              <p className="text-xs text-slate-500 mb-6">
                Möchtest du das Menü wirklich verlassen? Alle ungespeicherten
                Änderungen gehen dabei verloren.
              </p>
              <div className="flex flex-col gap-2">
                <button
                  onClick={() => {
                    setTriggerAdminSave((prev) => prev + 1);
                    setTimeout(() => {
                      setView(pendingView);
                      if (
                        window.innerWidth < 1024 &&
                        pendingView === "reservation"
                      ) {
                        setIsMoreMenuOpen(true);
                      }
                      setPendingView(null);
                    }, 100);
                  }}
                  className="w-full py-3 bg-[var(--color-primary,#1b4332)] hover:brightness-110 text-white rounded-xl font-bold text-xs transition-all cursor-pointer"
                >
                  Speichern & Verlassen
                </button>
                <button
                  onClick={() => {
                    setAdminSettingsDirty(false);
                    setView(pendingView);
                    if (
                      window.innerWidth < 1024 &&
                      pendingView === "reservation"
                    ) {
                      setIsMoreMenuOpen(true);
                    }
                    setPendingView(null);
                  }}
                  className="w-full py-3 bg-red-50 hover:bg-red-100 text-red-600 rounded-xl font-bold text-xs transition-colors"
                >
                  Änderungen verwerfen
                </button>
                <button
                  onClick={() => setPendingView(null)}
                  className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-colors"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          </div>
        )}

        {showProfile && (proxyUser || currentUser) && (
          <ProfileModal
            currentUser={(proxyUser || currentUser)!}
            loggedInUser={currentUser}
            allUsers={users}
            settings={settings}
            isGlobalChatbotEnabled={globalSystemSettings.chatbotEnabled !== false}
            onCloseStart={() => {
              if (window.innerWidth < 1024) {
                setIsMoreMenuOpen(true);
              }
            }}
            onClose={() => {
              setShowProfile(false);
            }}
            onSuccess={(updatedUser) => {
              if (proxyUser) {
                setProxyUser(updatedUser);
              } else {
                setCurrentUser(updatedUser);
              }
              // also update users list state so it immediately propagates on screens
              const key = updatedUser.name.toLowerCase().replace(/\s/g, '');
              setUsers((prev) => ({ ...prev, [key]: updatedUser }));
            }}
            primaryColor={settings.primaryColor}
          />
        )}

        {/* Multi-Tenant Member Onboarding Modal on Login */}
        {showOnboardingModal &&
          currentUser &&
          !!(currentUser.onboarding_pending ?? (currentUser as any).onboardingPending) &&
          !proxyUser && (
            <MemberOnboardingModal
              currentUser={currentUser}
              settings={settings}
              currentClubId={currentVereinsId}
              logoUrl={
                splashLogo ||
                settings.customLogoUrl ||
                settings.logoUrl ||
                settings.customHeaderLogoUrl ||
                settings.headerLogoUrl ||
                (currentVereinsId.includes("neuhausen") ? DEFAULT_SETTINGS.logoUrl : undefined)
              }
              clubName={settings.clubName}
              onSuccess={(updatedUser) => {
                setShowOnboardingModal(false);
                sessionStorage.removeItem(`onboarding_dismissed_${updatedUser.id || updatedUser.name}`);
                setCurrentUser(updatedUser);
                const key = (updatedUser.id || updatedUser.name).toLowerCase().replace(/\s/g, '');
                setUsers((prev) => ({ ...prev, [key]: updatedUser }));
                // Trigger Ace welcome callout bubble right after onboarding completion
                setTriggerAceWelcome(true);
              }}
              onClose={() => {
                setShowOnboardingModal(false);
                sessionStorage.setItem(`onboarding_dismissed_${currentUser.id || currentUser.name}`, "true");
              }}
            />
        )}

        {/* Floating Ace Tennis Assistant Mascot (Contextual AI Assistant) */}
        {globalSystemSettings.chatbotEnabled !== false && (
          <TennisAssistantWidget
            currentUser={currentUser}
            settings={settings}
            onUpdateUser={(updatedUser) => {
              setCurrentUser(updatedUser);
              const key = (updatedUser.id || updatedUser.name).toLowerCase().replace(/\s/g, '');
              setUsers((prev) => ({ ...prev, [key]: updatedUser }));
            }}
            primaryColor={settings.primaryColor}
            triggerWelcomeBubble={triggerAceWelcome}
            isGlobalChatbotEnabled={globalSystemSettings.chatbotEnabled !== false}
          />
        )}

        {/* Mobile Bottom Navigation Bar (YouTube style) */}
        {!isPublicWochenplanRoute && (
          <div className="fixed bottom-0 left-0 right-0 z-[2000] bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-5px_15px_-3px_rgba(0,0,0,0.05)] px-2 pb-[safe-area-inset-bottom] h-16 flex items-center justify-around lg:hidden select-none">
            {/* Tagesansicht */}
          <button
            type="button"
            onClick={() => {
              const todayStr = getTodayStr();
              if (view === "reservation" && mobileViewType === "day") {
                if (mobileSelectedDate !== todayStr) {
                  setMobileSelectedDate(todayStr);
                }
              } else {
                setMobileViewType("day");
                handleSetView("reservation");
              }
              setIsMoreMenuOpen(false);
              setShowMobileCalendar(false);
            }}
            className={`flex-1 flex flex-col items-center justify-center h-full transition-all active:scale-95 outline-none cursor-pointer ${
              view === "reservation" && mobileViewType === "day" && !showMobileCalendar
                ? "text-[var(--color-primary)] font-black"
                : "text-slate-400 hover:text-slate-600"
            }`}
          >
            <Calendar className="w-5 h-5" strokeWidth={view === "reservation" && mobileViewType === "day" && !showMobileCalendar ? 2.25 : 1.8} />
            <span className="text-[9px] font-black mt-1 uppercase tracking-wide">
              Tag
            </span>
          </button>

          {/* Wochenansicht */}
          <button
            type="button"
            onClick={() => {
              setMobileViewType("week");
              handleSetView("reservation");
              setIsMoreMenuOpen(false);
              setShowMobileCalendar(false);
            }}
            className={`flex-1 flex flex-col items-center justify-center h-full transition-all active:scale-95 outline-none cursor-pointer ${
              view === "reservation" && mobileViewType === "week" && !showMobileCalendar
                ? "text-[var(--color-primary)] font-black"
                : "text-slate-400 hover:text-slate-600"
            }`}
          >
            <CalendarRange className="w-5 h-5" strokeWidth={view === "reservation" && mobileViewType === "week" && !showMobileCalendar ? 2.25 : 1.8} />
            <span className="text-[9px] font-black mt-1 uppercase tracking-wide">
              Woche
            </span>
          </button>

          {/* Tag auswählen */}
          <button
            type="button"
            onClick={() => {
              if (showMobileCalendar && view === "reservation" && !isMoreMenuOpen) {
                setShowMobileCalendar(false);
              } else {
                setView("reservation");
                setTempSelectedDate(mobileSelectedDate);
                setCalendarMonth(new Date(mobileSelectedDate));
                setShowMobileCalendar(true);
                setIsMoreMenuOpen(false);
              }
            }}
            className={`flex-1 flex flex-col items-center justify-center h-full transition-all active:scale-95 outline-none cursor-pointer ${
              showMobileCalendar
                ? "text-[var(--color-primary)] font-black"
                : "text-slate-400 hover:text-slate-600"
            }`}
          >
            <Calendar className="w-5 h-5" strokeWidth={showMobileCalendar ? 2.25 : 1.8} />
            <span className="text-[9px] font-black mt-1 uppercase tracking-wide">
              Datum
            </span>
          </button>

          {/* Weiteres */}
          <button
            type="button"
            onClick={() => {
              if (view !== "reservation") {
                setView("reservation");
                setIsMoreMenuOpen(true);
              } else {
                setIsMoreMenuOpen((prev) => !prev);
              }
              setShowMobileCalendar(false);
            }}
            className={`flex-1 flex flex-col items-center justify-center h-full transition-all active:scale-95 outline-none cursor-pointer ${
              (isMoreMenuOpen || view !== "reservation") && !showMobileCalendar
                ? "text-[var(--color-primary)] font-black"
                : "text-slate-400 hover:text-slate-600"
            }`}
          >
            <MoreHorizontal className="w-5 h-5" strokeWidth={(isMoreMenuOpen || view !== "reservation") && !showMobileCalendar ? 2.25 : 1.8} />
            <span className="text-[9px] font-black mt-1 uppercase tracking-wide">
              Weiteres
            </span>
          </button>
        </div>
        )}
      </Layout>

      {isStartPageLoginModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 p-6 sm:p-8 animate-in zoom-in-95 duration-200 relative select-text">
            {/* Language Switcher in Login Modal */}
            {hasMultipleLanguages && (
              <div className="absolute left-4 top-4 flex items-center bg-slate-100 border border-slate-200 rounded-full p-0.5 text-slate-700 select-none">
                <button
                  type="button"
                  onClick={() => handleLanguageChange("de")}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide transition-all cursor-pointer flex items-center gap-1.5 ${
                    (i18n.language || "de").startsWith("de")
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                  title="Deutsch"
                >
                  <span className="w-3.5 h-3.5 rounded-full overflow-hidden shrink-0 inline-block shadow-3xs">
                    <GermanFlag />
                  </span>
                  <span>DE</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLanguageChange("en")}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide transition-all cursor-pointer flex items-center gap-1.5 ${
                    (i18n.language || "de").startsWith("en")
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                  title="English"
                >
                  <span className="w-3.5 h-3.5 rounded-full overflow-hidden shrink-0 inline-block shadow-3xs">
                    <UKFlag />
                  </span>
                  <span>EN</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setIsStartPageLoginModalOpen(false);
                setPendingAuthAction(null);
                setError("");
              }}
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-700 transition-colors w-8 h-8 rounded-full flex items-center justify-center hover:bg-slate-100 cursor-pointer"
              title="Schließen"
            >
              <i className="fa-solid fa-xmark text-lg"></i>
            </button>

            <div className="text-center space-y-2 pt-1 mb-5">
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto shadow-md text-white text-xl"
                style={{ backgroundColor: settings.primaryColor || "var(--color-primary)" }}
              >
                {settings.customHeaderLogoUrl || settings.headerLogoUrl || settings.customLogoUrl || settings.logoUrl ? (
                  <img
                    src={settings.customHeaderLogoUrl || settings.headerLogoUrl || settings.customLogoUrl || settings.logoUrl}
                    alt="Logo"
                    className="w-9 h-9 object-contain"
                  />
                ) : (
                  <LogIn className="w-6 h-6 text-white" />
                )}
              </div>
              <h3 className="text-lg font-black uppercase tracking-tight text-slate-800">
                {t("auth.clubLogin")}
              </h3>
              <p className="text-xs text-slate-500 font-medium leading-relaxed">
                {t("auth.loginRequiredNotice")}
              </p>
            </div>

            {error && (
              <div className="mb-4 bg-rose-50 text-rose-800 border border-rose-200 p-3 rounded-xl text-xs font-semibold flex items-center gap-2">
                <i className="fa-solid fa-circle-exclamation text-rose-600 shrink-0"></i>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1.5">
                  {t("auth.usernameOrEmail")}
                </label>
                <div className="relative">
                  <i className="fa-solid fa-user absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                  <input
                    type="text"
                    value={loginForm.username}
                    onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                    className="w-full h-11 pl-9 pr-3 text-sm font-medium bg-slate-50 border-2 border-slate-200 rounded-xl focus:bg-white focus:border-[var(--color-primary)] outline-none transition-all placeholder:text-slate-400 placeholder:font-normal"
                    placeholder={t("auth.usernameOrEmailPlaceholder")}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1.5">
                  {t("auth.password")}
                </label>
                <div className="relative">
                  <i className="fa-solid fa-lock absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={loginForm.password}
                    onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                    className="w-full h-11 pl-9 pr-10 text-sm font-medium bg-slate-50 border-2 border-slate-200 rounded-xl focus:bg-white focus:border-[var(--color-primary)] outline-none transition-all placeholder:text-slate-400 placeholder:font-normal"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <i className={`fa-solid ${showPassword ? "fa-eye-slash" : "fa-eye"} text-xs`}></i>
                  </button>
                </div>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={isLoggingIn}
                  style={{ backgroundColor: settings.primaryColor || "var(--color-primary)" }}
                  className="w-full h-10 rounded-xl text-white hover:brightness-95 text-xs font-bold transition-all shadow-md active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isLoggingIn ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin text-xs"></i>
                      <span>{t("auth.loggingIn")}</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="w-4 h-4" strokeWidth={2} />
                      <span>{t("auth.login")}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {tokenAuthModal && (
        <TokenPasswordSetupModal
          token={tokenAuthModal.token}
          userId={tokenAuthModal.userId}
          initialType={tokenAuthModal.type}
          onSuccess={(username) => {
            setLoginForm((prev) => ({ ...prev, username }));
            setTokenAuthModal(null);
            window.location.hash = "";
            setError("");
          }}
          onClose={() => {
            setTokenAuthModal(null);
            window.location.hash = "";
          }}
        />
      )}

      {!isEmbeddedMode && (
        <PwaInstallBanner
          clubName={settings.clubName || "SV Neuhausen Tennis"}
          primaryColor={settings.primaryColor || "#16422E"}
          hasMobileBottomNav={!isPublicWochenplanRoute}
          language={((i18n.language || "de").startsWith("en") ? "en" : "de")}
          logoUrl={
            settings.customHeaderLogoUrl ||
            settings.headerLogoUrl ||
            settings.customLogoUrl ||
            settings.logoUrl ||
            "/icons/icon-192x192.png"
          }
        />
      )}

      {bookingSyncError && (
        <div
          role="alert"
          className="fixed bottom-20 lg:bottom-6 right-4 left-4 sm:left-auto sm:max-w-md z-[100000] bg-red-600 text-white px-4 py-3 rounded-xl shadow-xl border border-red-500 flex items-start gap-3 animate-in fade-in slide-in-from-bottom-2"
        >
          <i className="fa-solid fa-circle-exclamation mt-0.5 shrink-0"></i>
          <p className="text-xs font-semibold leading-snug flex-1">{bookingSyncError}</p>
          <button
            type="button"
            onClick={() => setBookingSyncError(null)}
            aria-label="Fehlermeldung schließen"
            className="text-white/80 hover:text-white shrink-0 cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-sm"></i>
          </button>
        </div>
      )}
    </>
  );
};

export default App;
