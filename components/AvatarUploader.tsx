import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { User, Person } from "../types";
import { UserAvatar, TennisBallSvg, TennisRacketSvg, hexToRgba } from "./UserAvatar";
import { AvatarCropModal } from "./AvatarCropModal";
import {
  validateAvatarFile,
  AVATAR_ICON_OPTIONS,
  AVATAR_COLOR_PRESETS,
  deleteAvatarFromStorage,
} from "../services/avatarStorage";
import {
  Upload,
  Crop,
  Trash2,
  Sparkles,
  ChevronDown,
  Trophy,
  Star,
  Flame,
  User as UserIcon,
  AlertCircle,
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
  ShieldCheck,
  Palette,
  Pipette,
  Check,
  RotateCcw,
} from "lucide-react";

interface AvatarUploaderProps {
  user: Partial<User | Person>;
  userId: string;
  avatarUrl?: string | null;
  avatarIcon?: string | null;
  avatarColor?: string | null;
  onChange: (data: { avatarUrl?: string | null; avatarIcon?: string | null; avatarColor?: string | null }) => void;
  primaryColor?: string;
  hideTitle?: boolean;
  compact?: boolean;
  inlineIcons?: boolean;
}

export const AvatarUploader: React.FC<AvatarUploaderProps> = ({
  user,
  userId,
  avatarUrl: explicitUrl,
  avatarIcon: explicitIcon,
  avatarColor: explicitColor,
  onChange,
  primaryColor = "var(--color-primary)",
  hideTitle = false,
  compact = false,
  inlineIcons = false,
}) => {
  const { t } = useTranslation();
  const [internalAvatarUrl, setInternalAvatarUrl] = useState<string | null | undefined>(
    explicitUrl !== undefined ? explicitUrl : user?.avatarUrl
  );
  const [internalAvatarIcon, setInternalAvatarIcon] = useState<string>(
    explicitIcon !== undefined && explicitIcon !== null
      ? explicitIcon
      : user?.avatarIcon || "initials"
  );
  const [internalAvatarColor, setInternalAvatarColor] = useState<string | null | undefined>(
    explicitColor !== undefined ? explicitColor : (user as any)?.avatarColor || null
  );

  useEffect(() => {
    if (explicitUrl !== undefined) {
      setInternalAvatarUrl(explicitUrl);
    } else if (user?.avatarUrl !== undefined) {
      setInternalAvatarUrl(user.avatarUrl);
    }
  }, [explicitUrl, user?.avatarUrl]);

  useEffect(() => {
    if (explicitIcon !== undefined && explicitIcon !== null) {
      setInternalAvatarIcon(explicitIcon);
    } else if (user?.avatarIcon) {
      setInternalAvatarIcon(user.avatarIcon);
    }
  }, [explicitIcon, user?.avatarIcon]);

  useEffect(() => {
    if (explicitColor !== undefined) {
      setInternalAvatarColor(explicitColor);
    } else if ((user as any)?.avatarColor !== undefined) {
      setInternalAvatarColor((user as any).avatarColor);
    }
  }, [explicitColor, (user as any)?.avatarColor]);

  const activeAvatarUrl = internalAvatarUrl !== undefined ? internalAvatarUrl : user?.avatarUrl;
  const activeAvatarIcon = internalAvatarIcon || user?.avatarIcon || "initials";
  const activeAvatarColor = internalAvatarColor !== undefined ? internalAvatarColor : ((user as any)?.avatarColor || null);

  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [selectedImageSrc, setSelectedImageSrc] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<string | null>(null);
  const [showIconSelector, setShowIconSelector] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (file: File) => {
    setErrorMessage(null);
    setSuccessInfo(null);

    // 1. VALIDIERUNG VOR DEM READ:
    // Format (JPEG, PNG, WEBP, HEIC) & Größe (max 10 MB)
    const validation = validateAvatarFile(file);
    if (!validation.valid) {
      setErrorMessage(validation.error || t("avatar.invalidFile", "Ungültige Datei."));
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    // Einlesen im Browser
    const reader = new FileReader();
    reader.onload = () => {
      setSelectedImageSrc(reader.result as string);
      setCropModalOpen(true);
      if (fileInputRef.current) fileInputRef.current.value = "";
    };
    reader.onerror = () => {
      setErrorMessage(t("avatar.readError", "Fehler beim Einlesen des Bildes."));
    };
    reader.readAsDataURL(file);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileSelect(file);
  };

  const handleCropConfirm = (result: { avatarUrl: string | null; sizeKB?: number }) => {
    if (result.avatarUrl) {
      setInternalAvatarUrl(result.avatarUrl);
      setInternalAvatarIcon("initials");
      setShowIconSelector(false);
      onChange({ avatarUrl: result.avatarUrl, avatarIcon: null, avatarColor: activeAvatarColor });
      setSuccessInfo(t("avatar.savedSuccess", "Foto erfolgreich gespeichert."));
    } else {
      // Foto wurde entfernt
      setInternalAvatarUrl(null);
      setInternalAvatarIcon(activeAvatarIcon || "initials");
      onChange({ avatarUrl: null, avatarIcon: activeAvatarIcon || "initials", avatarColor: activeAvatarColor });
      setSuccessInfo(t("avatar.removedSuccess", "Profilbild erfolgreich entfernt."));
    }
  };

  const handleRemoveAvatar = async () => {
    setErrorMessage(null);
    try {
      if (activeAvatarUrl) {
        await deleteAvatarFromStorage(activeAvatarUrl);
      }
      setInternalAvatarUrl(null);
      setInternalAvatarIcon(activeAvatarIcon || "initials");
      onChange({ avatarUrl: null, avatarIcon: activeAvatarIcon || "initials", avatarColor: activeAvatarColor });
      setSuccessInfo(t("avatar.removedSuccess", "Profilbild erfolgreich entfernt."));
    } catch (err) {
      console.warn("Fehler beim Entfernen:", err);
    }
  };

  const handleSelectIcon = (iconId: string) => {
    setInternalAvatarUrl(null);
    setInternalAvatarIcon(iconId);
    onChange({ avatarUrl: null, avatarIcon: iconId, avatarColor: activeAvatarColor });
  };

  const handleSelectColor = (color: string | null) => {
    setSuccessInfo(null);
    setInternalAvatarColor(color);
    onChange({ avatarUrl: activeAvatarUrl, avatarIcon: activeAvatarIcon, avatarColor: color });
  };

  const isPresetColor = Boolean(
    activeAvatarColor &&
    AVATAR_COLOR_PRESETS.some(
      (p) => p.value.toLowerCase() === activeAvatarColor.toLowerCase()
    )
  );
  const isCustomColor = Boolean(activeAvatarColor && !isPresetColor);

  return (
    <div
      className={`bg-slate-50/70 border border-slate-200/80 rounded-2xl ${
        compact ? "p-3 space-y-2.5 sm:space-y-3" : "p-3 sm:p-5 space-y-2.5 sm:space-y-4"
      }`}
    >
      <div className={`flex flex-col sm:flex-row items-center ${compact ? "gap-2.5 sm:gap-3" : "gap-2.5 sm:gap-4"}`}>
        {/* Avatar Display */}
        <div className="relative group shrink-0">
          <UserAvatar
            user={user}
            avatarUrl={activeAvatarUrl}
            avatarIcon={activeAvatarIcon}
            avatarColor={activeAvatarColor}
            size={compact ? "lg" : "xl"}
            showBorder
            borderColor="border-white shadow-sm"
            className={
              !compact
                ? "ring-2 ring-slate-200/80 !w-14 !h-14 sm:!w-20 sm:!h-20 [&>svg]:!w-7 [&>svg]:!h-7 sm:[&>svg]:!w-10 sm:[&>svg]:!h-10 [&>span]:!text-lg sm:[&>span]:!text-2xl"
                : "ring-2 ring-slate-200/80"
            }
          />

          {activeAvatarUrl && (
            <button
              type="button"
              onClick={() => {
                setSelectedImageSrc(activeAvatarUrl);
                setCropModalOpen(true);
              }}
              className="absolute -bottom-1 -right-1 w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white border border-slate-300 shadow-sm flex items-center justify-center text-slate-600 hover:text-[var(--color-primary)] hover:border-[var(--color-primary)] transition-colors cursor-pointer"
              title={t("avatar.adjustCrop", "Ausschnitt anpassen")}
            >
              <Crop className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </button>
          )}
        </div>

        {/* Content & Actions */}
        <div className="flex-1 min-w-0 text-center sm:text-left space-y-0.5 sm:space-y-1">
          {!hideTitle && (
            <h4 className="text-sm font-bold text-slate-900 tracking-tight">
              {t("avatar.title", "Profilbild & Avatar")}
            </h4>
          )}

          <p className="text-xs text-slate-500 font-normal leading-snug sm:leading-relaxed">
            {activeAvatarUrl
              ? t("avatar.savedDesc", "Aktuelles Profilbild gespeichert. Du kannst jederzeit ein neues Foto hochladen oder ein Icon wählen.")
              : t("avatar.emptyDesc", "Lade ein Foto hoch oder wähle eines unserer Icons als Profilbild.")}
          </p>

          {/* Buttons */}
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 sm:gap-2 pt-1 sm:pt-1.5">
            <input
              ref={fileInputRef}
              id="avatar-file-upload-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/*"
              onChange={handleInputChange}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.value = "";
                }
                fileInputRef.current?.click();
              }}
              className="h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 hover:text-slate-900 text-[11px] sm:text-xs font-semibold flex items-center gap-1 sm:gap-1.5 transition-all shadow-sm active:scale-98 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              {t("avatar.uploadPhoto", "Bild hochladen")}
            </button>

            {!inlineIcons && (
              <button
                type="button"
                onClick={() => setShowIconSelector(!showIconSelector)}
                className={`h-8 sm:h-9 px-2.5 sm:px-3.5 rounded-xl border text-[11px] sm:text-xs font-semibold flex items-center gap-1 sm:gap-1.5 transition-all shadow-sm cursor-pointer whitespace-nowrap ${
                  showIconSelector
                    ? "bg-amber-50/80 border-amber-300 text-amber-900 ring-2 ring-amber-400/20"
                    : "bg-white border-slate-200 hover:bg-slate-50 text-slate-700"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>{t("avatar.chooseIconColor", "Icon & Farbe wählen")}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                    showIconSelector ? "rotate-180 text-amber-700" : "text-slate-400"
                  }`}
                />
              </button>
            )}

            {activeAvatarUrl && (
              <button
                type="button"
                onClick={handleRemoveAvatar}
                className="h-8 sm:h-9 px-2.5 sm:px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200/80 text-rose-700 text-[11px] sm:text-xs font-semibold flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                title={t("avatar.removePhotoTitle", "Foto entfernen")}
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                {t("avatar.removePhoto", "Entfernen")}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Icon Selector: Inline Compact Mode or Accordion Drawer */}
      {inlineIcons ? (
        <div className="border-t border-slate-200/60 pt-3 space-y-2.5 mt-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-amber-500" />
              <span>{t("avatar.chooseIconShort", "Icon & Farbe wählen")}</span>
            </span>
            {activeAvatarColor && (
              <button
                type="button"
                onClick={() => handleSelectColor(null)}
                className="text-[10px] font-medium text-slate-400 hover:text-slate-700 flex items-center gap-1 hover:underline transition-colors cursor-pointer"
                title={t("avatar.resetColorTooltip", "Auf Standard zurücksetzen")}
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>{t("avatar.resetColor", "Farbe zurücksetzen")}</span>
              </button>
            )}
          </div>

          {/* 18 Icons in 3x6 (mobile) / 2x9 (sm+) grid */}
          <div className="grid grid-cols-6 sm:grid-cols-9 gap-2 items-center justify-items-center py-1">
            {AVATAR_ICON_OPTIONS.map((opt) => {
              const isSelected = !activeAvatarUrl && activeAvatarIcon === opt.id;
              
              const displayName = user?.firstName && user?.lastName 
                ? `${user.firstName} ${user.lastName}` 
                : user?.firstName || user?.name || user?.klarname || "TK";
              const parts = displayName.trim().split(/\s+/);
              const initials = parts.length >= 2 
                ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() 
                : displayName.slice(0, 2).toUpperCase();

              const buttonCustomStyle = isSelected && activeAvatarColor
                ? {
                    backgroundColor: hexToRgba(activeAvatarColor, 0.18),
                    color: activeAvatarColor,
                  }
                : {};

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectIcon(opt.id)}
                  title={opt.name}
                  style={buttonCustomStyle}
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    isSelected && activeAvatarColor ? "" : `${opt.bgClass} ${opt.colorClass}`
                  } shadow-sm transition-all duration-150 cursor-pointer outline-none ${
                    isSelected
                      ? "ring-2 ring-[var(--color-primary)] ring-offset-1 ring-offset-white font-bold scale-105"
                      : "hover:scale-105 active:scale-95 opacity-85 hover:opacity-100"
                  }`}
                >
                  {opt.id === "initials" && <span className="font-bold text-xs tracking-tight select-none">{initials}</span>}
                  {opt.id === "user" && <UserIcon className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "tennis-ball" && <TennisBallSvg className="w-[18px] h-[18px] shrink-0" color={isSelected && activeAvatarColor ? activeAvatarColor : undefined} />}
                  {opt.id === "racket" && <TennisRacketSvg className="w-[18px] h-[18px] shrink-0" />}
                  {opt.id === "trophy" && <Trophy className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "medal" && <Medal className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "flame" && <Flame className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "shield" && <Shield className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "crown" && <Crown className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "star" && <Star className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "coffee" && <Coffee className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "beer" && <Beer className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "sunglasses" && <Sunglasses className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "dumbbell" && <Dumbbell className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "zap" && <Zap className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "target" && <Target className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "rocket" && <Rocket className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "heart" && <Heart className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                </button>
              );
            })}
          </div>

          {/* Color Presets & Pipette */}
          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-200/60">
            {AVATAR_COLOR_PRESETS.map((preset) => {
              const isSelected = activeAvatarColor?.toLowerCase() === preset.value.toLowerCase();
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => handleSelectColor(preset.value)}
                  title={preset.name}
                  className={`w-6 h-6 rounded-full transition-all duration-150 cursor-pointer relative flex items-center justify-center shadow-sm outline-none shrink-0 ${
                    isSelected
                      ? "ring-2 ring-[var(--color-primary)] ring-offset-1 ring-offset-white scale-110 z-10"
                      : "hover:scale-110 active:scale-95"
                  }`}
                  style={{ backgroundColor: preset.value }}
                >
                  {isSelected && (
                    <Check className="w-3 h-3 text-white drop-shadow-sm" strokeWidth={3} />
                  )}
                </button>
              );
            })}

            {/* Pipette / Regenbogen-Knopf */}
            <label
              title={isCustomColor ? t("avatar.customColorActive", `Eigene Farbe: ${activeAvatarColor}`, { color: activeAvatarColor }) : t("avatar.customColor", "Beliebige eigene Farbe wählen")}
              className={`w-6 h-6 rounded-full transition-all duration-150 relative flex items-center justify-center cursor-pointer shadow-sm outline-none shrink-0 ${
                isCustomColor
                  ? "ring-2 ring-[var(--color-primary)] ring-offset-1 ring-offset-white scale-110 z-10"
                  : "border border-slate-300 hover:border-slate-500 hover:scale-110 active:scale-95 bg-gradient-to-tr from-rose-500 via-amber-400 to-indigo-500"
              }`}
              style={isCustomColor ? { backgroundColor: activeAvatarColor } : {}}
            >
              <input
                type="color"
                value={activeAvatarColor || "#1b4332"}
                onChange={(e) => handleSelectColor(e.target.value)}
                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
              />
              {isCustomColor ? (
                <Check className="w-3 h-3 text-white drop-shadow-sm" strokeWidth={3} />
              ) : (
                <Pipette className="w-3 h-3 text-white drop-shadow-sm" />
              )}
            </label>
          </div>
        </div>
      ) : showIconSelector ? (
        <div className="bg-white border border-slate-200/80 rounded-xl p-4 space-y-3.5 animate-in fade-in slide-in-from-top-2 duration-150 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              {t("avatar.icons", "Icons")}
            </span>
          </div>

          <div className="grid grid-cols-6 gap-2.5 sm:gap-3 items-center justify-items-center py-1.5">
            {AVATAR_ICON_OPTIONS.map((opt) => {
              const isSelected = !activeAvatarUrl && activeAvatarIcon === opt.id;
              
              // Helper to compute initials just for the button
              const displayName = user?.firstName && user?.lastName 
                ? `${user.firstName} ${user.lastName}` 
                : user?.firstName || user?.name || user?.klarname || "TK";
              const parts = displayName.trim().split(/\s+/);
              const initials = parts.length >= 2 
                ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() 
                : displayName.slice(0, 2).toUpperCase();

              // If a custom color is active and this icon is selected, preview it in the custom color
              const buttonCustomStyle = isSelected && activeAvatarColor
                ? {
                    backgroundColor: hexToRgba(activeAvatarColor, 0.18),
                    color: activeAvatarColor,
                  }
                : {};

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectIcon(opt.id)}
                  title={opt.name}
                  style={buttonCustomStyle}
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 ${
                    isSelected && activeAvatarColor ? "" : `${opt.bgClass} ${opt.colorClass}`
                  } shadow-sm transition-all duration-150 cursor-pointer outline-none ${
                    isSelected
                      ? "ring-2 ring-[var(--color-primary)] ring-offset-2 ring-offset-white font-bold"
                      : "hover:scale-105 active:scale-95 opacity-85 hover:opacity-100"
                  }`}
                >
                  {opt.id === "initials" && <span className="font-bold text-xs tracking-wider select-none">{initials}</span>}
                  {opt.id === "user" && <UserIcon className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "tennis-ball" && <TennisBallSvg className="w-[18px] h-[18px] shrink-0" color={isSelected && activeAvatarColor ? activeAvatarColor : undefined} />}
                  {opt.id === "racket" && <TennisRacketSvg className="w-[18px] h-[18px] shrink-0" />}
                  {opt.id === "trophy" && <Trophy className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "medal" && <Medal className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "flame" && <Flame className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "shield" && <Shield className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "crown" && <Crown className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "star" && <Star className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "coffee" && <Coffee className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "beer" && <Beer className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "sunglasses" && <Sunglasses className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "dumbbell" && <Dumbbell className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "zap" && <Zap className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "target" && <Target className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "rocket" && <Rocket className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                  {opt.id === "heart" && <Heart className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />}
                </button>
              );
            })}
          </div>

          {/* Farbzeile */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-indigo-500" />
                {t("avatar.color", "Farbe")}
              </span>
              {activeAvatarColor && (
                <button
                  type="button"
                  onClick={() => handleSelectColor(null)}
                  className="text-xs font-medium text-slate-400 hover:text-slate-700 flex items-center gap-1 hover:underline transition-colors cursor-pointer"
                  title={t("avatar.resetColorTooltip", "Auf Standard zurücksetzen")}
                >
                  <RotateCcw className="w-3 h-3" />
                  {t("avatar.resetColor", "Zurücksetzen")}
                </button>
              )}
            </div>

            {/* Farbpalette */}
            <div className="flex items-center justify-between gap-1.5 py-0.5 max-w-md">
              {AVATAR_COLOR_PRESETS.map((preset) => {
                const isSelected = activeAvatarColor?.toLowerCase() === preset.value.toLowerCase();
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => handleSelectColor(preset.value)}
                    title={preset.name}
                    className={`flex-1 aspect-square max-w-[30px] min-w-[20px] rounded-full transition-all duration-150 cursor-pointer relative flex items-center justify-center shadow-2xs outline-none ${
                      isSelected
                        ? "ring-2 ring-[var(--color-primary)] ring-offset-2 ring-offset-white scale-110 z-10"
                        : "hover:scale-110 active:scale-95"
                    }`}
                    style={{ backgroundColor: preset.value }}
                  >
                    {isSelected && (
                      <Check className="w-3 h-3 text-white drop-shadow-xs" strokeWidth={3} />
                    )}
                  </button>
                );
              })}

              {/* Pipette / Regenbogen-Knopf */}
              <label
                title={isCustomColor ? t("avatar.customColorActive", `Eigene Farbe: ${activeAvatarColor}`, { color: activeAvatarColor }) : t("avatar.customColor", "Beliebige eigene Farbe wählen")}
                className={`flex-1 aspect-square max-w-[30px] min-w-[20px] rounded-full transition-all duration-150 relative flex items-center justify-center cursor-pointer shadow-sm outline-none ${
                  isCustomColor
                    ? "ring-2 ring-[var(--color-primary)] ring-offset-2 ring-offset-white scale-110 z-10"
                    : "border border-slate-300 hover:border-slate-500 hover:scale-110 active:scale-95 bg-gradient-to-tr from-rose-500 via-amber-400 to-indigo-500"
                }`}
                style={isCustomColor ? { backgroundColor: activeAvatarColor } : {}}
              >
                <input
                  type="color"
                  value={activeAvatarColor || "#1b4332"}
                  onChange={(e) => handleSelectColor(e.target.value)}
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
                {isCustomColor ? (
                  <Check className="w-3 h-3 text-white drop-shadow-sm" strokeWidth={3} />
                ) : (
                  <Pipette className="w-3 h-3 text-white drop-shadow-sm" />
                )}
              </label>
            </div>
          </div>
        </div>
      ) : null}

      {/* Error Message */}
      {errorMessage && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs font-bold flex items-start gap-2 animate-in fade-in duration-150">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Success Notice */}
      {successInfo && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-[11px] font-bold flex items-center gap-2 animate-in fade-in duration-150">
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{successInfo}</span>
        </div>
      )}

      {/* Cropper Modal */}
      <AvatarCropModal
        isOpen={cropModalOpen}
        imageSrc={selectedImageSrc}
        userId={userId}
        currentAvatarUrl={internalAvatarUrl}
        onClose={() => {
          setCropModalOpen(false);
          setSelectedImageSrc(null);
        }}
        onConfirm={handleCropConfirm}
        primaryColor={primaryColor}
      />
    </div>
  );
};

