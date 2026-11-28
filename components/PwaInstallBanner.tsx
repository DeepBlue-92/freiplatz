import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Download,
  Share,
  PlusSquare,
  X,
  MoreVertical,
  ExternalLink,
  Copy,
  Check,
  CheckCircle2,
} from "lucide-react";

interface PwaInstallBannerProps {
  clubName?: string;
  primaryColor?: string;
  logoUrl?: string;
  hasMobileBottomNav?: boolean;
  language?: "de" | "en";
}

declare global {
  interface Window {
    __deferredPwaPrompt?: any;
  }
}

export const triggerPwaInstall = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("open-pwa-install"));
  }
};

export const isStandaloneApp = (): boolean => {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as any).standalone === true ||
    document.referrer.includes("android-app://")
  );
};

export const isMobileDevice = (): boolean => {
  if (typeof window === "undefined") return false;
  const ua = (window.navigator.userAgent || "").toLowerCase();
  return (
    /android|iphone|ipad|ipod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1)
  );
};

export const shouldHideMobilePwaInstall = (): boolean => {
  if (isStandaloneApp()) return true;
  if (!isMobileDevice()) return false;
  try {
    return Boolean(localStorage.getItem("pwa_installed_at"));
  } catch {
    return false;
  }
};

export const useShouldHidePwaInstall = (): boolean => {
  const [shouldHide, setShouldHide] = useState<boolean>(() => shouldHideMobilePwaInstall());

  useEffect(() => {
    const syncState = () => {
      if (isStandaloneApp()) {
        try {
          localStorage.setItem("pwa_installed_at", String(Date.now()));
        } catch {
          // ignore storage errors
        }
      }
      setShouldHide(shouldHideMobilePwaInstall());
    };

    syncState();

    // Android Chromium native installed-app check (mobile only)
    const navAny = window.navigator as any;
    if (isMobileDevice() && typeof navAny.getInstalledRelatedApps === "function") {
      navAny
        .getInstalledRelatedApps()
        .then((apps: any[]) => {
          if (Array.isArray(apps) && apps.length > 0) {
            try {
              localStorage.setItem("pwa_installed_at", String(Date.now()));
            } catch {
              // ignore storage errors
            }
            setShouldHide(true);
          }
        })
        .catch(() => {
          // ignore unsupported / permission errors
        });
    }

    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    window.addEventListener("appinstalled", syncState);
    window.addEventListener("pwa-install-state-changed", syncState);
    window.addEventListener("storage", syncState);
    if (mediaQuery?.addEventListener) {
      mediaQuery.addEventListener("change", syncState);
    }

    return () => {
      window.removeEventListener("appinstalled", syncState);
      window.removeEventListener("pwa-install-state-changed", syncState);
      window.removeEventListener("storage", syncState);
      if (mediaQuery?.removeEventListener) {
        mediaQuery.removeEventListener("change", syncState);
      }
    };
  }, []);

  return shouldHide;
};

export const isEmbeddedIframe = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

export const getDirectInstallUrl = (): string => {
  if (typeof window === "undefined") return "/";
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("install", "1");
    return url.toString();
  } catch {
    return "/";
  }
};

type InstallEnvironment =
  | "iframe"
  | "in_app"
  | "ios_safari"
  | "ios_other"
  | "samsung"
  | "android_brave"
  | "android_other"
  | "desktop";

const detectInstallEnvironment = (): InstallEnvironment => {
  if (typeof window === "undefined") return "desktop";

  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }
  if (inIframe) return "iframe";

  const ua = (window.navigator.userAgent || "").toLowerCase();
  const isInApp =
    /fban|fbav|instagram|whatsapp|line|micromessenger|snapchat|linkedin|wv\)/i.test(ua);
  if (isInApp) return "in_app";

  const isIos =
    /iphone|ipad|ipod/.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  if (isIos) {
    const isSafari = /safari/.test(ua) && !/crios|fxios|edgios|opios|brave/.test(ua);
    return isSafari ? "ios_safari" : "ios_other";
  }

  if (/samsungbrowser/.test(ua)) return "samsung";

  const isAndroid = /android/.test(ua);
  if (isAndroid) {
    const isBrave = Boolean((window.navigator as any).brave) || /brave/.test(ua);
    return isBrave ? "android_brave" : "android_other";
  }

  return "desktop";
};

export const PwaInstallBanner: React.FC<PwaInstallBannerProps> = ({
  clubName = "SV Neuhausen Tennis",
  primaryColor = "#16422E",
  logoUrl = "/icons/icon-192x192.png",
  hasMobileBottomNav = true,
  language = "de",
}) => {
  const isEn = language === "en";
  const [deferredPrompt, setDeferredPrompt] = useState<any>(() =>
    typeof window !== "undefined" ? window.__deferredPwaPrompt || null : null
  );
  const [isVisible, setIsVisible] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showInstalledToast, setShowInstalledToast] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const environment = useMemo(() => detectInstallEnvironment(), []);

  useEffect(() => {
    if (isStandaloneApp()) {
      return;
    }

    const syncGlobalPrompt = () => {
      if (window.__deferredPwaPrompt) {
        setDeferredPrompt(window.__deferredPwaPrompt);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      window.__deferredPwaPrompt = e;
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      window.__deferredPwaPrompt = null;
      setDeferredPrompt(null);
      setIsVisible(false);
      setShowGuideModal(false);
      setShowInstalledToast(true);
      try {
        localStorage.setItem("pwa_installed_at", String(Date.now()));
      } catch {
        // ignore storage errors
      }
      window.dispatchEvent(new CustomEvent("pwa-install-state-changed"));
    };

    syncGlobalPrompt();
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("pwa-prompt-available", syncGlobalPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    let shouldPromptImmediately = false;
    try {
      const currentUrl = new URL(window.location.href);
      if (currentUrl.searchParams.get("install") === "1") {
        shouldPromptImmediately = true;
        currentUrl.searchParams.delete("install");
        window.history.replaceState({}, "", currentUrl.toString());
      }
    } catch {
      // ignore URL parsing errors
    }

    const mobile = isMobileDevice();

    let dismissedUntil: string | null = null;
    let installedAt: string | null = null;
    try {
      dismissedUntil = localStorage.getItem("pwa_prompt_dismissed_until");
      installedAt = localStorage.getItem("pwa_installed_at");
    } catch {
      // ignore storage errors
    }

    const isDismissed = Boolean(dismissedUntil && parseInt(dismissedUntil, 10) > Date.now());
    const alreadyInstalled = Boolean(installedAt);

    let timer: ReturnType<typeof setTimeout> | undefined;
    if (shouldPromptImmediately && !isEmbeddedIframe() && !(mobile && alreadyInstalled)) {
      setIsVisible(true);
    } else if (!isDismissed && !alreadyInstalled && mobile) {
      timer = setTimeout(() => {
        setIsVisible(true);
      }, 3000);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("pwa-prompt-available", syncGlobalPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!showInstalledToast) return;
    const t = setTimeout(() => setShowInstalledToast(false), 3500);
    return () => clearTimeout(t);
  }, [showInstalledToast]);

  const handleDismiss = useCallback(() => {
    setIsVisible(false);
    try {
      const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
      localStorage.setItem("pwa_prompt_dismissed_until", String(Date.now() + thirtyDaysMs));
    } catch {
      // ignore storage errors
    }
  }, []);

  const triggerNativePrompt = useCallback(async () => {
    const promptEvent = deferredPrompt || window.__deferredPwaPrompt;
    if (!promptEvent) {
      return false;
    }

    try {
      await promptEvent.prompt();
      const choiceResult = await promptEvent.userChoice;
      window.__deferredPwaPrompt = null;
      setDeferredPrompt(null);

      if (choiceResult?.outcome === "accepted") {
        setIsVisible(false);
        setShowGuideModal(false);
        try {
          localStorage.setItem("pwa_installed_at", String(Date.now()));
        } catch {
          // ignore storage errors
        }
        window.dispatchEvent(new CustomEvent("pwa-install-state-changed"));
      } else {
        // User intentionally cancelled the native OS dialog – close banner without nagging
        handleDismiss();
      }
      return true;
    } catch (err) {
      console.warn("Install prompt failed, fallback to modal:", err);
      window.__deferredPwaPrompt = null;
      setDeferredPrompt(null);
      return false;
    }
  }, [deferredPrompt, handleDismiss]);

  const handleInstallClick = useCallback(async () => {
    const handledNatively = await triggerNativePrompt();
    if (!handledNatively) {
      setIsVisible(false);
      setShowGuideModal(true);
    }
  }, [triggerNativePrompt]);

  useEffect(() => {
    const handleTrigger = () => {
      handleInstallClick();
    };
    window.addEventListener("open-pwa-install", handleTrigger);
    return () => {
      window.removeEventListener("open-pwa-install", handleTrigger);
    };
  }, [handleInstallClick]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!isVisible && !showGuideModal && !showInstalledToast) {
    return null;
  }

  const subtitleMap: Record<InstallEnvironment, string> = isEn
    ? {
        iframe: "Preview window detected",
        in_app: "In-App Browser",
        ios_safari: "Apple iOS (Safari)",
        ios_other: "Apple iOS Browser",
        samsung: "Samsung Internet",
        android_brave: "Brave / Android Browser",
        android_other: "Chrome / Android Browser",
        desktop: "Desktop Browser",
      }
    : {
        iframe: "Vorschau-Ansicht erkannt",
        in_app: "In-App-Browser",
        ios_safari: "Apple iOS (Safari)",
        ios_other: "Apple iOS Browser",
        samsung: "Samsung Internet",
        android_brave: "Brave / Android Browser",
        android_other: "Chrome / Android Browser",
        desktop: "Desktop-Browser",
      };

  return (
    <>
      {/* Installed Toast */}
      {showInstalledToast && (
        <div
          role="status"
          className={`fixed ${
            hasMobileBottomNav ? "bottom-20 lg:bottom-6" : "bottom-4 lg:bottom-6"
          } left-3 right-3 sm:left-auto sm:right-6 sm:w-80 z-[2200] bg-emerald-600 text-white rounded-2xl shadow-2xl px-4 py-3 flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4`}
        >
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span className="text-xs font-semibold">
            {isEn
              ? `${clubName} has been added to your home screen.`
              : `${clubName} wurde erfolgreich als App installiert.`}
          </span>
        </div>
      )}

      {/* Floating Bottom Banner (positioned cleanly above mobile bottom navigation) */}
      {isVisible && !showGuideModal && (
        <aside
          role="region"
          aria-label={isEn ? "Install App" : "App Installation"}
          className={`fixed ${
            hasMobileBottomNav ? "bottom-20 lg:bottom-6" : "bottom-4 lg:bottom-6"
          } left-3 right-3 sm:left-auto sm:right-6 sm:w-96 z-[2100] bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl shadow-2xl p-4 text-slate-800 transition-all duration-300 animate-in fade-in slide-in-from-bottom-5`}
        >
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={isEn ? "Close notice" : "Hinweis schließen"}
            className="absolute top-2.5 right-2.5 w-7 h-7 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-start gap-3.5 pr-6">
            <div className="w-12 h-12 flex-shrink-0 rounded-xl overflow-hidden bg-white p-1 border border-slate-200 shadow-xs flex items-center justify-center">
              <img
                src={logoUrl}
                alt={clubName}
                className="w-full h-full object-contain"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = "/icons/icon-192x192.png";
                }}
              />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="font-bold text-sm text-slate-900 truncate">{clubName}</h4>
              <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                {isEn
                  ? "Install on your home screen for fast 1-tap access."
                  : "Als App auf deinem Startbildschirm für schnellen 1-Klick-Zugriff."}
              </p>
            </div>
          </div>

          <div className="mt-3.5 flex items-center gap-2">
            {environment === "iframe" ? (
              <a
                href={getDirectInstallUrl()}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleDismiss}
                style={{ backgroundColor: primaryColor }}
                className="flex-1 py-2.5 px-3 rounded-xl text-white font-semibold text-xs hover:brightness-110 active:scale-[0.98] transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{isEn ? "Install App" : "App installieren"}</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={handleInstallClick}
                style={{ backgroundColor: primaryColor }}
                className="flex-1 py-2.5 px-3 rounded-xl text-white font-semibold text-xs hover:brightness-110 active:scale-[0.98] transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{isEn ? "Install App" : "App installieren"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDismiss}
              className="py-2.5 px-3 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {isEn ? "Later" : "Später"}
            </button>
          </div>
        </aside>
      )}

      {/* Centered High-Z-Index Install Guide Modal (never obscured by bottom nav) */}
      {showGuideModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="bg-white w-full max-w-sm rounded-3xl p-5 sm:p-6 shadow-2xl border border-slate-200 text-slate-800 max-h-[calc(100dvh-2rem)] overflow-y-auto animate-in fade-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex justify-between items-start gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl overflow-hidden bg-white p-1 border border-slate-200 shrink-0 shadow-xs">
                  <img
                    src={logoUrl}
                    alt={clubName}
                    className="w-full h-full object-contain"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = "/icons/icon-192x192.png";
                    }}
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base text-slate-900 truncate">
                    {isEn ? "Install App" : "App installieren"}
                  </h3>
                  <p className="text-xs text-slate-500 truncate">{subtitleMap[environment]}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label={isEn ? "Close" : "Schließen"}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* If browser supplied deferredPrompt late, offer instant 1-click button */}
            {deferredPrompt && environment !== "iframe" && (
              <button
                type="button"
                onClick={triggerNativePrompt}
                style={{ backgroundColor: primaryColor }}
                className="w-full mb-4 py-2.5 px-4 rounded-xl text-white font-semibold text-xs hover:brightness-110 active:scale-[0.98] transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{isEn ? "Install directly now" : "Jetzt direkt installieren"}</span>
              </button>
            )}

            {/* Environment-specific instructions */}
            {environment === "iframe" && (
              <div className="space-y-3 my-3 text-xs text-slate-600">
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 leading-relaxed">
                  {isEn
                    ? "Direct app installation is blocked inside the embedded preview. Open the app in its own browser tab to install it with 1 tap."
                    : "In der eingebetteten Vorschau blockiert der Browser die direkte App-Installation. Öffne die App einfach in einem eigenen Browser-Tab, um sie dort direkt zu installieren."}
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  <a
                    href={typeof window !== "undefined" ? window.location.href : "/"}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ backgroundColor: primaryColor }}
                    className="w-full py-2.5 px-4 rounded-xl text-white font-semibold text-xs hover:brightness-110 active:scale-[0.98] transition-all shadow-sm flex items-center justify-center gap-2"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>{isEn ? "Open in browser tab" : "Im Browser-Tab öffnen"}</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="w-full py-2 px-4 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    <span>
                      {copiedLink
                        ? isEn
                          ? "Link copied"
                          : "Link kopiert"
                        : isEn
                          ? "Copy link"
                          : "Link kopieren"}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {environment === "in_app" && (
              <div className="space-y-3 my-4 text-xs text-slate-600">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                  {isEn
                    ? "In-app browsers (e.g. WhatsApp or Instagram) do not support installing apps directly."
                    : "In-App-Browser (z. B. WhatsApp oder Instagram) unterstützen keine direkte App-Installation."}
                </div>
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                    <ExternalLink className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "1. Open in Chrome / Safari" : "1. In Chrome / Safari öffnen"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Tap the menu (⋮) or Share icon and choose “Open in browser”."
                        : "Tippe auf Menü (⋮) oder Teilen und wähle „Im Browser öffnen“."}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="w-full py-2 px-4 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>
                    {copiedLink
                      ? isEn
                        ? "Link copied"
                        : "Link kopiert"
                      : isEn
                        ? "Copy link for browser"
                        : "Link für Browser kopieren"}
                  </span>
                </button>
              </div>
            )}

            {(environment === "ios_safari" || environment === "ios_other") && (
              <div className="space-y-3 my-4 text-xs text-slate-600">
                {environment === "ios_other" && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] leading-snug">
                    {isEn
                      ? "Tip: On iPhone/iPad, installation works best via Safari."
                      : "Hinweis: Auf dem iPhone/iPad funktioniert die Installation am zuverlässigsten direkt über Safari."}
                  </div>
                )}

                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0">
                    <Share className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "1. Tap Share" : "1. Teilen antippen"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Tap the Share icon in the browser toolbar."
                        : "Tippe unten bzw. oben in der Leiste auf das Teilen-Symbol."}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                    <PlusSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "2. Add to Home Screen" : "2. Zum Home-Bildschirm"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Scroll down in the share sheet and select “Add to Home Screen”."
                        : "Scrolle im Menü etwas nach unten und tippe darauf."}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center flex-shrink-0 font-bold text-xs">
                    3
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "3. Confirm “Add”" : "3. Mit „Hinzufügen“ bestätigen"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Tap “Add” in the top right — done!"
                        : "Oben rechts bestätigen – fertig!"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {environment === "samsung" && (
              <div className="space-y-3 my-4 text-xs text-slate-600">
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                    <Download className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "1. Download icon or menu" : "1. Download-Symbol oder Menü"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Tap the ↓ icon in the address bar or the 3 lines (≡) at the bottom."
                        : "Tippe auf das ↓ Symbol in der Adressleiste oder unten auf die 3 Striche (≡)."}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0">
                    <PlusSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "2. Add page to Home screen" : "2. Zum Startbildschirm hinzufügen"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Select “Add page to” → “Home screen”."
                        : "Wähle „Seite hinzufügen zu“ → „Startbildschirm“."}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {(environment === "android_brave" || environment === "android_other") && (
              <div className="space-y-3 my-4 text-xs text-slate-600">
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                    <MoreVertical className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "1. Open browser menu" : "1. Browser-Menü öffnen"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Tap the 3 dots (⋮) in the top or bottom bar of your browser."
                        : "Tippe oben oder unten im Browser auf die 3 Punkte (⋮)."}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center flex-shrink-0">
                    <Download className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "2. Select “Install app”" : "2. „App installieren“ wählen"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Tap “Install app” or “Add to Home screen”."
                        : "Wähle im Menü „App installieren“ oder „Zum Startbildschirm hinzufügen“."}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {environment === "desktop" && (
              <div className="space-y-3 my-4 text-xs text-slate-600">
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                    <Download className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">
                      {isEn ? "1. Address bar or browser menu" : "1. Adressleiste oder Menü"}
                    </span>
                    <p className="text-slate-500 text-[11px] leading-snug">
                      {isEn
                        ? "Click the Install icon (⊕) in the address bar or open the browser menu → “Install app”."
                        : "Klicke rechts in der Adressleiste auf das Install-Symbol oder wähle im Menü „App installieren“."}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Primary Close Button */}
            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              style={environment === "iframe" ? undefined : { backgroundColor: primaryColor }}
              className={`w-full py-2.5 rounded-xl font-semibold text-xs transition-all cursor-pointer mt-2 ${
                environment === "iframe"
                  ? "bg-slate-100 hover:bg-slate-200 text-slate-700"
                  : "text-white hover:brightness-110 active:scale-[0.98] shadow-sm"
              }`}
            >
              {environment === "iframe"
                ? isEn
                  ? "Close"
                  : "Schließen"
                : isEn
                  ? "Got it"
                  : "Verstanden"}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
