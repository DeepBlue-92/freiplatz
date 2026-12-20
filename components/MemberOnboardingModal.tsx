import React, { useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { updatePassword } from "firebase/auth";
import { auth } from "../lib/firebase";
import {
  User,
  Gender,
  ClubOnboardingSettings,
} from "../types";
import { ClubSettings, DEFAULT_SETTINGS } from "../services/db";
import { completeMemberOnboarding } from "../services/onboardingService";
import { hashPasswordApi } from "../services/authClient";
import { parseDateToYYYYMMDD } from "../utils/playerHelper";
import { OnboardingHero } from "./onboarding/OnboardingHero";
import { OnboardingBentoCards } from "./onboarding/OnboardingBentoCards";
import { AlertCircle, ArrowRight } from "lucide-react";

interface MemberOnboardingModalProps {
  currentUser: User;
  settings: ClubSettings;
  currentClubId: string;
  logoUrl?: string | null;
  clubName?: string;
  isPreview?: boolean;
  onSuccess: (updatedUser: User) => void;
  onClose?: () => void;
}

export const MemberOnboardingModal: React.FC<MemberOnboardingModalProps> = ({
  currentUser,
  settings,
  currentClubId,
  logoUrl,
  clubName,
  isPreview = false,
  onSuccess,
  onClose,
}) => {
  const activeLogoUrl = React.useMemo(() => {
    // 1. Explicitly passed logoUrl
    if (logoUrl) return logoUrl;

    const isNeuhausen = (currentClubId || "").toLowerCase().includes("neuhausen");

    // 2. Settings attached to modal (primär Logo Anmelde- und Ladebildschirm, Fallback Header-Mini-Logo)
    const explicitLogo =
      settings.customLogoUrl ||
      settings.logoUrl ||
      settings.customHeaderLogoUrl ||
      settings.headerLogoUrl;
    if (explicitLogo && (isNeuhausen || explicitLogo !== DEFAULT_SETTINGS.logoUrl)) {
      return explicitLogo;
    }

    // 3. User's clubs (match by active tenant currentClubId, NEVER by default/first club)
    if (currentUser?.clubs && Array.isArray(currentUser.clubs)) {
      const normalizedCurrent = (currentClubId || "").toLowerCase().replace(/\s/g, "");
      const matchedClub = currentUser.clubs.find((c: any) => {
        const cId = (c.vereinsId || c.id || c.clubId || "").toLowerCase().replace(/\s/g, "");
        return cId === normalizedCurrent;
      });
      if (matchedClub) {
        const l =
          (matchedClub as any).customLogoUrl ||
          matchedClub.logoUrl ||
          (matchedClub as any).customHeaderLogoUrl ||
          (matchedClub as any).headerLogoUrl;
        if (l) return l;
      }
    }

    // 4. Cached target or badge for current tenant
    try {
      const switchingTargetStr = localStorage.getItem("v2_switching_target_club");
      if (switchingTargetStr) {
        const parsed = JSON.parse(switchingTargetStr);
        if (parsed?.vereinsId === currentClubId && parsed.logoUrl) {
          return parsed.logoUrl;
        }
      }
      const cachedBadgeStr = localStorage.getItem(`v2_club_badge_${currentClubId}`);
      if (cachedBadgeStr) {
        const cached = JSON.parse(cachedBadgeStr);
        if (cached?.logoUrl) return cached.logoUrl;
      }
      const clubsCacheStr = localStorage.getItem("v2_clubs_cache");
      if (clubsCacheStr) {
        const clubs = JSON.parse(clubsCacheStr);
        const match = clubs.find(
          (c: any) =>
            (c.vereinsId || c.id || "").toLowerCase().replace(/\s/g, "") ===
            (currentClubId || "").toLowerCase().replace(/\s/g, "")
        );
        const l =
          match?.customLogoUrl ||
          match?.logoUrl ||
          match?.customHeaderLogoUrl ||
          match?.headerLogoUrl;
        if (l) return l;
      }
    } catch {}

    // 5. Fallback for Neuhausen or explicit fallback
    if (isNeuhausen) {
      return DEFAULT_SETTINGS.logoUrl;
    }

    return explicitLogo || null;
  }, [logoUrl, settings, currentClubId, currentUser]);
  const onboardingConfig: ClubOnboardingSettings = settings.club_onboarding_settings || {
    enable_onboarding: false,
    auto_enable_for_new_users: true,
    welcome_title: "Willkommen in unserem Tennisclub!",
    welcome_description:
      "Wir freuen uns, dich auf unserer modernen Plattform zu begrüßen. Bitte nimm dir kurz Zeit, deine Stammdaten zu überprüfen und bei Bedarf zu aktualisieren.",
    show_animation: true,
    field_name: "EDITABLE",
    field_demographics: "READ_ONLY",
    field_avatar: "EDITABLE",
    field_password: "EDITABLE",
  };

  // Form states initialized with currentUser data
  const [firstName, setFirstName] = useState(currentUser?.firstName || "");
  const [lastName, setLastName] = useState(currentUser?.lastName || "");
  const [gender, setGender] = useState<Gender>(currentUser?.gender || "m");
  const [birthDate, setBirthDate] = useState(() => parseDateToYYYYMMDD(currentUser?.birthDate));
  const [avatarUrl, setAvatarUrl] = useState<string | null>(currentUser?.avatarUrl || null);
  const [avatarIcon, setAvatarIcon] = useState<string | null>(currentUser?.avatarIcon || "initials");
  const [avatarColor, setAvatarColor] = useState<string | null>(currentUser?.avatarColor || null);

  // Password fields (only relevant if field_password === 'EDITABLE')
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Lock body and html scroll when modal is active to completely prevent background page movement
  React.useEffect(() => {
    const originalBodyOverflow = document.body.style.overflow;
    const originalBodyPosition = document.body.style.position;
    const originalBodyWidth = document.body.style.width;
    const originalHtmlOverflow = document.documentElement.style.overflow;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    // Non-passive wheel handler on the window or backdrop to cancel any background scroll attempts
    const preventBackgroundWheel = (e: WheelEvent) => {
      const modalEl = document.getElementById("member-onboarding-modal");
      if (!modalEl) {
        e.preventDefault();
        return;
      }
      // If the wheel event target is outside the modal card, prevent default
      if (!modalEl.contains(e.target as Node)) {
        e.preventDefault();
        return;
      }

      // If inside the modal, only allow scrolling inside scrollable containers
      let target = e.target as HTMLElement | null;
      let canScroll = false;
      while (target && target !== modalEl) {
        if (target.scrollHeight > target.clientHeight) {
          const style = window.getComputedStyle(target);
          if (style.overflowY === "auto" || style.overflowY === "scroll") {
            // Check if scrolling up at top or scrolling down at bottom
            const isAtTop = target.scrollTop <= 0 && e.deltaY < 0;
            const isAtBottom = target.scrollTop + target.clientHeight >= target.scrollHeight - 1 && e.deltaY > 0;
            if (!isAtTop && !isAtBottom) {
              canScroll = true;
              break;
            }
          }
        }
        target = target.parentElement;
      }

      if (!canScroll) {
        e.preventDefault();
      }
    };

    window.addEventListener("wheel", preventBackgroundWheel, { passive: false });
    window.addEventListener("touchmove", preventBackgroundWheel, { passive: false });

    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.body.style.position = originalBodyPosition;
      document.body.style.width = originalBodyWidth;
      document.documentElement.style.overflow = originalHtmlOverflow;
      window.removeEventListener("wheel", preventBackgroundWheel);
      window.removeEventListener("touchmove", preventBackgroundWheel);
    };
  }, []);

  const primaryColor = settings.primaryColor || "var(--color-primary, #1b4332)";

  // Field permissions
  const fieldName = onboardingConfig.field_name;
  const fieldDemographics = onboardingConfig.field_demographics;
  const fieldAvatar = onboardingConfig.field_avatar;
  const fieldPassword = onboardingConfig.field_password;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Validate passwords if password reset is allowed and user entered one
    if (fieldPassword === "EDITABLE" && (newPassword || confirmPassword)) {
      if (newPassword.length < 8) {
        setErrorMessage("Das neue Passwort muss mindestens 8 Zeichen lang sein.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setErrorMessage("Die Passwörter stimmen nicht überein.");
        return;
      }
    }

    setIsSubmitting(true);

    try {
      let onboardingPasswordHash: string | undefined;
      if (fieldPassword === "EDITABLE" && newPassword) {
        onboardingPasswordHash = await hashPasswordApi(newPassword);
        if (auth.currentUser) {
          try {
            const authPwd = newPassword.length < 6 ? `${newPassword}-tennis` : newPassword;
            await updatePassword(auth.currentUser, authPwd);
          } catch (authErr) {
            console.warn("Could not directly update Firebase Auth password during onboarding:", authErr);
          }
        }
      }

      const updatedUser: User = {
        ...currentUser,
        ...(fieldName === "EDITABLE"
          ? {
              firstName: firstName.trim() || null,
              lastName: lastName.trim() || null,
              klarname: `${firstName.trim()} ${lastName.trim()}`.trim() || currentUser.name,
            }
          : {}),
        ...(fieldDemographics === "EDITABLE"
          ? {
              gender: gender || "m",
              birthDate: birthDate ? birthDate.trim() : null,
            }
          : {}),
        ...(fieldAvatar === "EDITABLE"
          ? {
              avatarUrl: avatarUrl || null,
              avatarIcon: avatarIcon || "initials",
              avatarColor: avatarColor || null,
            }
          : {}),
        password: "",
        ...(onboardingPasswordHash
          ? {
              passwordHash: onboardingPasswordHash,
              mustChangePassword: false,
            }
          : {}),
        // By confirming, onboarding is marked as completed
        onboarding_pending: false,
        onboardingPending: false,
      };

      const persistedUser = await completeMemberOnboarding({
        currentUser,
        currentClubId,
        updatedUser,
        isPreview,
        editableFields: {
          name: fieldName === "EDITABLE",
          demographics: fieldDemographics === "EDITABLE",
          avatar: fieldAvatar === "EDITABLE",
          password: fieldPassword === "EDITABLE",
        },
        passwordHash: onboardingPasswordHash,
      });
      const { passwordHash: _omitHash, ...safeUser } = persistedUser as User & { passwordHash?: string };
      onSuccess({ ...safeUser, password: "" });
    } catch (err: any) {
      setErrorMessage(
        err.message || "Fehler beim Speichern der Onboarding-Daten. Bitte versuche es erneut."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemindLater = () => {
    if (onClose) {
      onClose();
    }
  };

  const renderFooterActions = (idSuffix?: string) => (
    <>
      <button
        type="button"
        id={idSuffix ? `onboarding-remind-later-button-${idSuffix}` : "onboarding-remind-later-button"}
        onClick={handleRemindLater}
        title="Das Onboarding wird für diese Sitzung ausgeblendet und beim nächsten Anmelden erneut angezeigt."
        className="text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-800 transition-colors px-2 py-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
      >
        Später anzeigen
      </button>

      <button
        type="submit"
        id={idSuffix ? `onboarding-submit-button-${idSuffix}` : "onboarding-submit-button"}
        disabled={isSubmitting}
        className="px-5 sm:px-6 py-2 sm:py-2.5 rounded-xl bg-[var(--color-primary,#1b4332)] hover:bg-black text-white font-bold text-xs sm:text-sm tracking-wide shadow-md hover:shadow-lg transition-all active:scale-98 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isSubmitting ? (
          <>
            <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            <span>Wird gespeichert...</span>
          </>
        ) : (
          <>
            <span>Bestätigen</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </>
        )}
      </button>
    </>
  );

  const modalContent = (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-4 md:p-6 bg-slate-900/60 backdrop-blur-sm overflow-hidden"
      onWheel={(e) => {
        // Prevent mouse wheel outside the modal card from scrolling anything behind
        if (e.target === e.currentTarget) {
          e.preventDefault();
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 14 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        id="member-onboarding-modal"
        className="w-full md:max-w-4xl lg:max-w-5xl bg-white rounded-3xl shadow-2xl border border-slate-200/90 overflow-hidden my-auto flex flex-col max-h-[92dvh] md:max-h-[90vh] md:min-h-[580px]"
      >
        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 min-h-0 overflow-hidden md:grid md:grid-cols-12 md:gap-7 lg:gap-8 md:items-stretch md:p-6 lg:p-7"
        >
          {/* Mobile: ein gemeinsamer Scrollbereich (Wappen + Text + Felder); Desktop: md:contents für 2-Spalten-Grid */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-5 pb-3 sm:px-6 sm:pt-6 sm:pb-4 space-y-4 md:space-y-0 md:contents">
            {/* LEFT COLUMN (Hero / Welcome - md:col-span-5) */}
            <div className="w-full md:col-span-5 shrink-0 flex flex-col justify-center">
              <OnboardingHero
                welcomeTitle={onboardingConfig.welcome_title}
                welcomeDescription={onboardingConfig.welcome_description}
                primaryColor={primaryColor}
                showAnimation={true}
                logoUrl={activeLogoUrl}
                clubName={clubName || settings.clubName}
                headerFontFamily={
                  settings.headerFontFamily ||
                  ((currentClubId || "").toLowerCase().includes("neuhausen") ? "sans" : "serif")
                }
              />
            </div>

            {/* RIGHT COLUMN (Form & Bento Cards - md:col-span-7) */}
            <div className="w-full md:col-span-7 md:flex md:flex-col md:h-full md:min-h-0 md:overflow-hidden">
              {errorMessage && (
                <div className="hidden md:flex mb-2.5 p-2.5 bg-red-50/90 border border-red-200 rounded-xl text-red-700 text-xs sm:text-sm font-medium items-center gap-2 animate-in fade-in duration-200">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Scrollable form container on desktop; flows inside unified mobile scroll area */}
              <div className="md:overflow-y-auto md:max-h-[calc(90vh-110px)] md:pr-1.5 md:py-0.5 md:overscroll-contain">
                <OnboardingBentoCards
                  currentUser={currentUser}
                  fieldName={fieldName}
                  fieldDemographics={fieldDemographics}
                  fieldAvatar={fieldAvatar}
                  fieldPassword={fieldPassword}
                  firstName={firstName}
                  setFirstName={setFirstName}
                  lastName={lastName}
                  setLastName={setLastName}
                  gender={gender}
                  setGender={setGender}
                  birthDate={birthDate}
                  setBirthDate={setBirthDate}
                  avatarUrl={avatarUrl}
                  setAvatarUrl={setAvatarUrl}
                  avatarIcon={avatarIcon}
                  setAvatarIcon={setAvatarIcon}
                  avatarColor={avatarColor}
                  setAvatarColor={setAvatarColor}
                  newPassword={newPassword}
                  setNewPassword={setNewPassword}
                  confirmPassword={confirmPassword}
                  setConfirmPassword={setConfirmPassword}
                  showPassword={showPassword}
                  setShowPassword={setShowPassword}
                  primaryColor={primaryColor}
                />
              </div>

              {/* Desktop Footer (bleibt im rechten Grid-Bereich) */}
              <div className="hidden md:flex pt-3 mt-auto items-center justify-end gap-4 bg-white shrink-0">
                {renderFooterActions()}
              </div>
            </div>
          </div>

          {/* Mobile Sticky Footer (außerhalb des Scrollbereichs fest verankert) */}
          <div className="md:hidden shrink-0 border-t border-slate-100 bg-white px-4 py-3 sm:px-6 flex flex-col gap-2">
            {errorMessage && (
              <div className="p-2.5 bg-red-50/90 border border-red-200 rounded-xl text-red-700 text-xs font-medium flex items-center gap-2 animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                <span>{errorMessage}</span>
              </div>
            )}
            <div className="flex items-center justify-end gap-3">
              {renderFooterActions("mobile")}
            </div>
          </div>
        </form>
      </motion.div>
    </div>
  );

  return typeof document !== "undefined"
    ? createPortal(modalContent, document.body)
    : modalContent;
};

export default MemberOnboardingModal;
