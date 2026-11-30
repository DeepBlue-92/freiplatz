import React, { useState, useEffect, useRef } from "react";
import { User, Person } from "../types";
import {
  Trophy,
  Star,
  Flame,
  User as UserIcon,
  Medal,
  Zap,
  Shield,
  Crown,
  Beer,
  Coffee,
  Glasses as Sunglasses,
  Dumbbell,
  Target,
  Rocket,
  Heart,
} from "lucide-react";

export type AvatarSize = "xs" | "sm" | "md" | "lg" | "xl" | "2xl" | number;

const KNOWN_ICON_IDS = new Set([
  "tennis-ball",
  "racket",
  "trophy",
  "medal",
  "flame",
  "zap",
  "shield",
  "crown",
  "star",
  "beer",
  "coffee",
  "sunglasses",
  "dumbbell",
  "target",
  "rocket",
  "heart",
  "user",
]);

// Modulweiter Cache bereits geladener / fehlgeschlagener Bild-URLs für 0ms-Anzeige bei Tab-/Modalwechsel
const loadedAvatarUrls = new Set<string>();
const failedAvatarUrls = new Set<string>();
const preloadingAvatarUrls = new Set<string>();

/**
 * Lädt eindeutige Avatar-URLs priorisiert im Hintergrund vor,
 * damit Ranglisten und Kontaktmodals Bilder ohne Verzögerung darstellen.
 */
export function preloadAvatarUrls(urls: Array<string | null | undefined>, maxCount = 60): void {
  if (typeof window === "undefined" || !Array.isArray(urls)) return;
  let queued = 0;
  for (const rawUrl of urls) {
    if (queued >= maxCount) break;
    if (!rawUrl || typeof rawUrl !== "string") continue;
    const url = rawUrl.trim();
    if (!url || loadedAvatarUrls.has(url) || failedAvatarUrls.has(url) || preloadingAvatarUrls.has(url)) {
      continue;
    }
    if (url.startsWith("data:") || url.startsWith("blob:")) {
      loadedAvatarUrls.add(url);
      continue;
    }
    preloadingAvatarUrls.add(url);
    queued++;
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.onload = () => {
      loadedAvatarUrls.add(url);
      preloadingAvatarUrls.delete(url);
    };
    img.onerror = () => {
      failedAvatarUrls.add(url);
      preloadingAvatarUrls.delete(url);
    };
    img.src = url;
  }
}

export interface UserAvatarProps {
  user?: Partial<User | Person> | null;
  avatarUrl?: string | null;
  avatarIcon?: string | null;
  avatarColor?: string | null;
  name?: string;
  initials?: string;
  size?: AvatarSize;
  className?: string;
  showBorder?: boolean;
  borderColor?: string;
  fallbackMode?: "initials" | "icon";
  variant?: "green" | "dark" | "neutral" | "default";
  loading?: "eager" | "lazy";
  fetchPriority?: "high" | "low" | "auto";
}

export function hexToRgba(hex: string, alpha = 0.15): string {
  const cleanHex = hex.replace("#", "").trim();
  if (cleanHex.length === 3) {
    const r = parseInt(cleanHex[0] + cleanHex[0], 16);
    const g = parseInt(cleanHex[1] + cleanHex[1], 16);
    const b = parseInt(cleanHex[2] + cleanHex[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (cleanHex.length === 6) {
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

const ICON_DEFAULT_STYLES: Record<string, string> = {
  "tennis-ball": "bg-lime-100 text-lime-800",
  "racket": "bg-emerald-100 text-emerald-800",
  "trophy": "bg-yellow-100 text-amber-700",
  "medal": "bg-amber-100 text-amber-800",
  "flame": "bg-rose-100 text-rose-600",
  "shield": "bg-blue-100 text-blue-700",
  "crown": "bg-purple-100 text-purple-700",
  "star": "bg-indigo-100 text-indigo-700",
  "coffee": "bg-amber-100 text-amber-800",
  "beer": "bg-orange-100 text-orange-700",
  "sunglasses": "bg-amber-100 text-amber-700",
  "dumbbell": "bg-slate-200 text-slate-700",
  "zap": "bg-amber-100 text-amber-600",
  "target": "bg-red-100 text-red-600",
  "rocket": "bg-violet-100 text-violet-700",
  "heart": "bg-pink-100 text-pink-600",
  "user": "bg-slate-100 text-slate-700",
  "initials": "bg-slate-100 text-slate-700",
};

export type PlayerAvatarProps = UserAvatarProps;

const sizeClasses: Record<string, { box: string; icon: string; text: string }> = {
  xs: { box: "w-6 h-6", icon: "w-3.5 h-3.5", text: "text-[9px]" },
  sm: { box: "w-8 h-8", icon: "w-4 h-4", text: "text-xs" },
  md: { box: "w-10 h-10", icon: "w-5 h-5", text: "text-sm" },
  lg: { box: "w-14 h-14", icon: "w-7 h-7", text: "text-lg" },
  xl: { box: "w-20 h-20", icon: "w-10 h-10", text: "text-2xl" },
  "2xl": { box: "w-28 h-28", icon: "w-14 h-14", text: "text-3xl" },
};

/**
 * 0-Byte Bandwidth Tennisball Vektor SVG
 */
export const TennisBallSvg: React.FC<{ className?: string; color?: string }> = ({ className = "w-5 h-5", color }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
  >
    <circle cx="12" cy="12" r="10" fill={color ? `${color}30` : "#c3d928"} stroke={color || "#a3b817"} strokeWidth="1.5" />
    <path
      d="M4.5 5.5C8 8.5 8 15.5 4.5 18.5"
      stroke="#ffffff"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M19.5 5.5C16 8.5 16 15.5 19.5 18.5"
      stroke="#ffffff"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * 0-Byte Bandwidth Tennisschläger Vektor SVG
 */
export const TennisRacketSvg: React.FC<{ className?: string }> = ({ className = "w-5 h-5" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
  >
    <ellipse cx="14.5" cy="9.5" rx="6.5" ry="7.5" transform="rotate(45 14.5 9.5)" stroke="currentColor" strokeWidth="2" fill="none" />
    {/* Bespannung */}
    <path d="M12 4.5L17 14.5" stroke="currentColor" strokeWidth="0.75" opacity="0.6" strokeDasharray="1.5 1.5" />
    <path d="M9.5 7L19.5 12" stroke="currentColor" strokeWidth="0.75" opacity="0.6" strokeDasharray="1.5 1.5" />
    {/* Griff & Schaft */}
    <path d="M9.2 14.8L4 20" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    <path d="M3.5 19.5L4.5 20.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

export const UserAvatar: React.FC<UserAvatarProps> = ({
  user,
  avatarUrl: explicitUrl,
  avatarIcon: explicitIcon,
  avatarColor: explicitColor,
  name: explicitName,
  initials: explicitInitials,
  size = "md",
  className = "",
  showBorder = false,
  borderColor = "border-white",
  fallbackMode = "initials",
  variant = "default",
  loading = "lazy",
  fetchPriority = "auto",
}) => {
  const url = explicitUrl !== undefined ? explicitUrl : user?.avatarUrl;
  const rawIconId = explicitIcon !== undefined ? explicitIcon : user?.avatarIcon;
  const rawColor = explicitColor !== undefined ? explicitColor : (user as any)?.avatarColor;

  const isDataOrCached = Boolean(
    url && (url.startsWith("data:") || url.startsWith("blob:") || loadedAvatarUrls.has(url))
  );
  const [imageError, setImageError] = useState<boolean>(() => Boolean(url && failedAvatarUrls.has(url)));
  const [imageLoaded, setImageLoaded] = useState<boolean>(isDataOrCached);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!url) {
      setImageError(false);
      setImageLoaded(false);
      return;
    }
    if (failedAvatarUrls.has(url)) {
      setImageError(true);
      setImageLoaded(false);
      return;
    }
    setImageError(false);
    const alreadyCached =
      url.startsWith("data:") || url.startsWith("blob:") || loadedAvatarUrls.has(url);
    if (alreadyCached) {
      setImageLoaded(true);
      return;
    }
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      loadedAvatarUrls.add(url);
      setImageLoaded(true);
      return;
    }
    setImageLoaded(false);
  }, [url]);

  // Name ermitteln für Initialen oder Alt-Text
  const displayName =
    explicitName ||
    (user?.firstName && user?.lastName
      ? `${user.firstName} ${user.lastName}`
      : user?.firstName || user?.name || user?.klarname || "Benutzer");

  const getInitials = (str: string) => {
    if (!str) return "";
    const clean = str.replace(/[^\p{L}\p{N}\s]/gu, '').trim();
    if (!clean) return "";
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    if (parts.length === 1 && parts[0].length >= 2) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return (parts[0] || "").toUpperCase();
  };

  const initials = explicitInitials || (user as any)?.initials || getInitials(displayName);

  // Größenklassen auflösen
  const sizeConfig =
    typeof size === "string" ? sizeClasses[size] || sizeClasses.md : null;

  const numericTextClass =
    typeof size === "number"
      ? size <= 24
        ? "text-[9px]"
        : size <= 32
        ? "text-[10.5px]"
        : size <= 44
        ? "text-sm"
        : "text-lg"
      : "text-xs";

  const numericIconClass =
    typeof size === "number"
      ? size <= 28
        ? "w-3.5 h-3.5"
        : size <= 36
        ? "w-4 h-4"
        : "w-1/2 h-1/2"
      : "w-1/2 h-1/2";

  const dynamicStyle: React.CSSProperties =
    typeof size === "number"
      ? { width: `${size}px`, height: `${size}px`, minWidth: `${size}px`, minHeight: `${size}px` }
      : {};

  const borderClass = showBorder ? `border-2 ${borderColor}` : "";

  // 2. HIERARCHIE-STUFE 2 (auch als Sofort-Unterbau beim Laden von Stufe 1): Welches Icon soll angezeigt werden?
  let iconId = "user"; // Standard fallback
  
  if (rawIconId === "initials" && initials) {
    iconId = "initials";
  } else if (rawIconId && KNOWN_ICON_IDS.has(rawIconId)) {
    iconId = rawIconId;
  } else if (initials && fallbackMode === "initials") {
    iconId = "initials";
  }

  const hasCustomBg = className.includes("bg-");

  // Einheitliches Avatar-Schema:
  // Standard-Spieler: bg-slate-100 text-slate-700 font-medium
  // Eigener Account ("Du" / eingeloggter User): bg-emerald-100 text-emerald-800 font-semibold
  let defaultBg = "bg-slate-100 text-slate-700 font-medium";
  if (variant === "green") {
    defaultBg = "bg-emerald-100 text-emerald-800 font-semibold";
  } else if (variant === "dark") {
    defaultBg = "bg-slate-700 text-slate-100 font-medium";
  } else if (variant === "neutral") {
    defaultBg = "bg-slate-100 text-slate-700 font-medium";
  }

  // Wenn explizit variant="green" oder "neutral" gesetzt ist, immer das einheitliche Schema verwenden
  let iconBg = defaultBg;
  let customStyle: React.CSSProperties = { ...dynamicStyle };

  if (rawColor) {
    // Freie Farbwahl: Sanfter Pastel-Hintergrund + Akzentfarbe für Icon/Text
    iconBg = "";
    customStyle = {
      ...dynamicStyle,
      backgroundColor: hexToRgba(rawColor, 0.16),
      color: rawColor,
      borderColor: showBorder ? hexToRgba(rawColor, 0.35) : undefined,
    };
  } else if (variant === "green") {
    iconBg = "bg-emerald-100 text-emerald-800 font-semibold";
  } else if (variant === "dark") {
    iconBg = "bg-slate-700 text-slate-100 font-medium";
  } else if (variant === "neutral") {
    iconBg = "bg-slate-100 text-slate-700 font-medium";
  } else if (iconId === "user" || iconId === "initials") {
    iconBg = defaultBg;
  } else {
    // Harmonische, lebendige Icons statt tristem Grau
    iconBg = ICON_DEFAULT_STYLES[iconId] || defaultBg;
  }

  const showImage = Boolean(url && !imageError);

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 select-none transition-colors shadow-xs ${
        sizeConfig ? sizeConfig.box : ""
      } ${borderClass} ${hasCustomBg ? "" : iconBg} ${className}`}
      style={customStyle}
      title={displayName}
    >
      {/* Sofort sichtbarer Icon-/Initialen-Unterbau (kein Layout-Sprung während des Bild-Ladens) */}
      {(!showImage || !imageLoaded) && (
        <>
          {iconId === "tennis-ball" && (
            <TennisBallSvg className={sizeConfig ? sizeConfig.icon : numericIconClass} color={rawColor || undefined} />
          )}
          {iconId === "racket" && (
            <TennisRacketSvg className={sizeConfig ? sizeConfig.icon : numericIconClass} />
          )}
          {iconId === "trophy" && (
            <Trophy className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "medal" && (
            <Medal className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "flame" && (
            <Flame className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "zap" && (
            <Zap className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "shield" && (
            <Shield className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "crown" && (
            <Crown className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "star" && (
            <Star className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "beer" && (
            <Beer className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "coffee" && (
            <Coffee className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "sunglasses" && (
            <Sunglasses className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "dumbbell" && (
            <Dumbbell className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "target" && (
            <Target className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "rocket" && (
            <Rocket className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "heart" && (
            <Heart className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "user" && (
            <UserIcon className={sizeConfig ? sizeConfig.icon : numericIconClass} strokeWidth={2.2} />
          )}
          {iconId === "initials" && (
            <span className={`font-semibold tracking-wider uppercase ${sizeConfig ? sizeConfig.text : numericTextClass}`}>
              {initials}
            </span>
          )}
        </>
      )}

      {/* Stufe 1: Hochgeladenes Profilbild (0ms bei Cache-Hit, sonst sanft eingeblendet) */}
      {showImage && (
        <img
          ref={imgRef}
          src={url!}
          alt={displayName}
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          {...(fetchPriority !== "auto" ? ({ fetchPriority } as Record<string, string>) : {})}
          onLoad={() => {
            if (url) {
              loadedAvatarUrls.add(url);
              failedAvatarUrls.delete(url);
            }
            setImageLoaded(true);
          }}
          onError={() => {
            if (url) {
              failedAvatarUrls.add(url);
            }
            setImageError(true);
            setImageLoaded(false);
          }}
          className={`absolute inset-0 w-full h-full object-cover rounded-full ${
            isDataOrCached ? "opacity-100" : "transition-opacity duration-150 motion-reduce:transition-none"
          } ${imageLoaded ? "opacity-100" : "opacity-0"}`}
        />
      )}
    </div>
  );
};

export const PlayerAvatar = UserAvatar;
