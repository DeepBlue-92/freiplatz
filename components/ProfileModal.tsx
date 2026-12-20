import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { updateEmail, updatePassword } from "firebase/auth";
import { auth } from "../lib/firebase";
import { saveUser, isUsernameTakenGlobally, updateUserAiAssistant, ClubSettings, DEFAULT_ONBOARDING_SETTINGS } from "../services/db";
import { hashPasswordApi } from "../services/authClient";
import { User, Gender } from "../types";
import { UserNotificationSettings } from "../types/notifications";
import { DEFAULT_USER_NOTIFICATION_SETTINGS } from "../services/notificationTemplates";
import { parseDateToYYYYMMDD } from "../utils/playerHelper";
import { AvatarUploader } from "./AvatarUploader";
import { UserNotificationAccordion } from "./profile/UserNotificationAccordion";
import { MobileBackButton } from "./MobileBackButton";
import { GermanFlag, UKFlag } from "./Layout";


interface ProfileModalProps {
  currentUser: User;
  loggedInUser?: User | null;
  allUsers: Record<string, User>;
  onClose: () => void;
  onCloseStart?: () => void;
  onSuccess: (updatedUser: User) => void;
  primaryColor?: string;
  settings?: ClubSettings;
  isGlobalChatbotEnabled?: boolean;
}

const ProfileModal: React.FC<ProfileModalProps> = ({
  currentUser,
  loggedInUser,
  allUsers,
  onClose,
  onCloseStart,
  onSuccess,
  primaryColor = "var(--color-primary)",
  settings,
  isGlobalChatbotEnabled = true,
}) => {
  const { t, i18n } = useTranslation();
  const clubDefaultLanguage: "de" | "en" =
    (settings?.i18n?.defaultLanguage as "de" | "en") || "de";
  const allowedLanguages = Array.from(
    new Set(
      ((settings?.i18n?.supportedLanguages || [clubDefaultLanguage]) as ("de" | "en")[]).filter(
        (l): l is "de" | "en" => l === "de" || l === "en",
      ),
    ),
  );
  if (allowedLanguages.length === 0) allowedLanguages.push(clubDefaultLanguage);
  const hasMultipleLanguages = allowedLanguages.length > 1;

  const [username, setUsername] = useState(currentUser.name);
  const [language, setLanguage] = useState<"de" | "en">(
    currentUser.language || clubDefaultLanguage
  );
  const [firstName, setFirstName] = useState(() => {
    if (currentUser.firstName) return currentUser.firstName;
    const parts = (currentUser.name || "").trim().split(/\s+/);
    return parts[0] || "";
  });
  const [lastName, setLastName] = useState(() => {
    if (currentUser.lastName) return currentUser.lastName;
    const parts = (currentUser.name || "").trim().split(/\s+/);
    return parts.slice(1).join(" ") || "";
  });
  const [email, setEmail] = useState(() => {
    const e = currentUser.email || "";
    if (e.endsWith(".system.local")) return "";
    return e;
  });
  const [phone, setPhone] = useState(currentUser.phone || "");
  const [gender, setGender] = useState<Gender>(currentUser.gender || "m");
  const [birthDate, setBirthDate] = useState(() => parseDateToYYYYMMDD(currentUser.birthDate));
  const [showContactInfo, setShowContactInfo] = useState(
    currentUser.showContactInfo !== false
  );
  const [showAiAssistant, setShowAiAssistant] = useState(
    currentUser.showAiAssistant !== false
  );
  const [notificationSettings, setNotificationSettings] = useState<UserNotificationSettings>(() => {
    return (
      currentUser.notification_settings ||
      currentUser.notificationSettings ||
      currentUser.notificationPreferences ||
      DEFAULT_USER_NOTIFICATION_SETTINGS
    );
  });
  const [avatarUrl, setAvatarUrl] = useState<string | null>(currentUser.avatarUrl || null);
  const [avatarIcon, setAvatarIcon] = useState<string | null>(currentUser.avatarIcon || "initials");
  const [avatarColor, setAvatarColor] = useState<string | null>(currentUser.avatarColor || null);

  useEffect(() => {
    setAvatarUrl(currentUser.avatarUrl || null);
    setAvatarIcon(currentUser.avatarIcon || "initials");
    setAvatarColor(currentUser.avatarColor || null);
  }, [currentUser.avatarUrl, currentUser.avatarIcon, currentUser.avatarColor]);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [isAnimatingIn, setIsAnimatingIn] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const activeUser = loggedInUser || currentUser;
  const isAdmin = activeUser.role === "admin" || activeUser.role === "super-admin";

  const onboardingConfig = {
    ...DEFAULT_ONBOARDING_SETTINGS,
    ...(settings?.club_onboarding_settings || {}),
  };

  const fieldNamePermission = onboardingConfig.field_name || "EDITABLE";
  const fieldBirthdatePermission = onboardingConfig.field_birthdate || onboardingConfig.field_demographics || "READ_ONLY";
  const fieldGenderPermission = onboardingConfig.field_gender || onboardingConfig.field_demographics || "READ_ONLY";

  const isNameDisabled = !isAdmin && fieldNamePermission === "READ_ONLY";
  const isBirthdateDisabled = !isAdmin && fieldBirthdatePermission === "READ_ONLY";
  const isGenderDisabled = !isAdmin && fieldGenderPermission === "READ_ONLY";

  const isGenderCollected = settings?.collectGender !== false;
  const isBirthdateCollected = settings?.collectBirthdate !== false;

  const showGenderField = fieldGenderPermission !== "HIDDEN" && (isAdmin || isGenderCollected);
  const showBirthdateField = fieldBirthdatePermission !== "HIDDEN" && (isAdmin || isBirthdateCollected);

  const showSection1 =
    fieldNamePermission !== "HIDDEN" || showBirthdateField || showGenderField || hasMultipleLanguages;

  // Info notice is shown ONLY if at least one displayed field in this section is set to 'READ_ONLY'
  const hasDisplayedReadOnlyField =
    (fieldNamePermission !== "HIDDEN" && fieldNamePermission === "READ_ONLY") ||
    (showBirthdateField && fieldBirthdatePermission === "READ_ONLY") ||
    (showGenderField && fieldGenderPermission === "READ_ONLY");

  const showAdminNotice = !isAdmin && hasDisplayedReadOnlyField;

  useEffect(() => {
    let innerRaf = 0;
    const outerRaf = requestAnimationFrame(() => {
      innerRaf = requestAnimationFrame(() => {
        setIsAnimatingIn(true);
      });
    });
    return () => {
      cancelAnimationFrame(outerRaf);
      cancelAnimationFrame(innerRaf);
    };
  }, []);

  const handleClose = () => {
    if (onCloseStart) {
      onCloseStart();
    }
    const isMobileViewport = window.innerWidth < 1024;
    setIsClosing(true);
    setIsAnimatingIn(false);
    setTimeout(() => {
      onClose();
    }, isMobileViewport ? 250 : 200);
  };

  
  const handleToggleAiAssistant = async (newValue: boolean) => {
    setShowAiAssistant(newValue);
    try {
      await updateUserAiAssistant(currentUser.id, newValue);
      onSuccess({
        ...currentUser,
        showAiAssistant: newValue,
      });
    } catch (err) {
      console.error("Fehler beim Aktualisieren des KI-Assistenten:", err);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    const normalizedNewUsername = username.trim();
    if (!normalizedNewUsername) {
      setError(t("profile.usernameEmpty", "Der Benutzername darf nicht leer sein."));
      return;
    }

    // Determine clean first and last names
    let effectiveFirstName = firstName.trim();
    let effectiveLastName = lastName.trim();

    if (!effectiveFirstName) {
      const parts = normalizedNewUsername.split(/\s+/);
      effectiveFirstName = parts[0] || normalizedNewUsername;
      if (!effectiveLastName && parts.length > 1) {
        effectiveLastName = parts.slice(1).join(" ");
      }
    }

    if (newPassword) {
      if (newPassword.length < 4) {
        setError(t("profile.passwordTooShort", "Das neue Passwort muss mindestens 4 Zeichen lang sein."));
        return;
      }
      if (newPassword !== confirmPassword) {
        setError(t("profile.passwordsDoNotMatch", "Die Passwörter stimmen nicht überein."));
        return;
      }
    }

    const usernameChanged =
      normalizedNewUsername.toLowerCase() !== currentUser.name.toLowerCase();

    if (usernameChanged) {
      const isTakenLocally = Object.values(allUsers).some(
        (u: User) =>
          u.id !== currentUser.id &&
          u.name.toLowerCase() === normalizedNewUsername.toLowerCase()
      );
      if (isTakenLocally) {
        setError(t("profile.usernameTakenClub", "Dieser Benutzername ist in diesem Verein bereits vergeben."));
        return;
      }

      try {
        const isTakenGlobally = await isUsernameTakenGlobally(normalizedNewUsername, currentUser.id);
        if (isTakenGlobally) {
          setError(t("profile.usernameTakenGlobal", "Dieser Benutzername ist systemweit bereits vergeben."));
          return;
        }
      } catch (checkErr) {
        console.warn("Could not check global username:", checkErr);
      }
    }

    setIsSaving(true);
    setError("");
    setSuccessMessage("");

    try {
      if (newPassword && auth.currentUser) {
        const authPwd =
          newPassword.length < 6 ? `${newPassword}-tennis` : newPassword;
        await updatePassword(auth.currentUser, authPwd);
      }

      const oldEmail = currentUser.email || "";
      let finalEmail = email.trim();
      const isSystemAdmin =
        currentUser.role === "admin" &&
        currentUser.name.toLowerCase() === "system admin";

      const effectiveVereinsId = (settings?.vereinsId || settings?.id || currentUser.vereinsId || "sv-neuhausen")
        .toLowerCase()
        .trim();

      if (usernameChanged && !isSystemAdmin && !finalEmail) {
        const emailSlug = normalizedNewUsername
          .toLowerCase()
          .replace(/\s/g, "");
        finalEmail = `${emailSlug}@${effectiveVereinsId}.system.local`;
      }

      if (finalEmail && finalEmail.toLowerCase() !== oldEmail.toLowerCase() && auth.currentUser) {
        try {
          await updateEmail(auth.currentUser, finalEmail);
        } catch (emailErr: any) {
          console.warn(
            "Could not update Firebase Auth email:",
            emailErr
          );
        }
      }

      const persistedLanguage: "de" | "en" = hasMultipleLanguages
        ? language
        : (currentUser.language || clubDefaultLanguage);
      const effectiveActiveLanguage: "de" | "en" = allowedLanguages.includes(persistedLanguage)
        ? persistedLanguage
        : allowedLanguages.includes(clubDefaultLanguage)
          ? clubDefaultLanguage
          : allowedLanguages[0];

      let newPasswordHash: string | undefined;
      if (newPassword) {
        newPasswordHash = await hashPasswordApi(newPassword);
      }

      const updatedUser: User = {
        ...currentUser,
        name: normalizedNewUsername,
        firstName: effectiveFirstName,
        lastName: effectiveLastName,
        email: finalEmail,
        phone: phone.trim(),
        ...(showGenderField ? { gender } : {}),
        ...(showBirthdateField ? { birthDate: birthDate ? birthDate.trim() : null } : {}),
        ...(hasMultipleLanguages ? { language } : {}),
        showContactInfo,
        showAiAssistant,
        avatarUrl: avatarUrl || null,
        avatarIcon: avatarIcon || "initials",
        avatarColor: avatarColor || null,
        notification_settings: notificationSettings,
        notificationSettings: notificationSettings,
        notificationPreferences: notificationSettings,
        password: "",
        ...(newPasswordHash ? { passwordHash: newPasswordHash } : {}),
      };

      await saveUser(effectiveVereinsId, updatedUser);
      i18n.changeLanguage(effectiveActiveLanguage);
      localStorage.setItem("app_language", effectiveActiveLanguage);
      const { passwordHash: _omitHash, ...safeReturnedUser } = updatedUser;
      onSuccess({ ...safeReturnedUser, password: "" });
      setSuccessMessage(t("profile.saveSuccess", "Profil erfolgreich gespeichert!"));
      setTimeout(() => {
        handleClose();
      }, 500);
    } catch (err: any) {
      console.error("Profile update error:", err);
      setSuccessMessage("");
      let errMsg = t("profile.saveError", "Fehler beim Speichern des Profils.");
      if (err.code === "auth/requires-recent-login") {
        errMsg =
          t("profile.reauthRequired", "Aus Sicherheitsgründen musst du dein Passwort oder deine Logindaten ändern, indem du dich kurz aus- und wieder einloggst.");
      } else if (err.message) {
        errMsg = err.message;
      }
      setError(errMsg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-[99999] flex justify-end lg:bg-slate-900/60 lg:backdrop-blur-[2px] bg-slate-100 transition-opacity ease-out lg:ease-[cubic-bezier(0.16,1,0.3,1)] ${
        !isAnimatingIn || isClosing ? "opacity-0" : "opacity-100"
      } ${
        isClosing
          ? "pointer-events-none duration-[250ms] lg:duration-200"
          : "pointer-events-auto duration-[250ms]"
      }`}
      onClick={handleClose}
    >
      <div
        className={`w-full lg:w-[450px] h-[100dvh] lg:h-[100vh] bg-slate-100 lg:bg-white lg:shadow-2xl flex flex-col lg:transform lg:transition-transform lg:ease-[cubic-bezier(0.16,1,0.3,1)] pointer-events-auto ${
          !isAnimatingIn || isClosing ? "lg:translate-x-full" : "lg:translate-x-0"
        } ${isClosing ? "lg:duration-200" : "lg:duration-[250ms]"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 sm:px-4 pt-3 lg:p-0 shrink-0">
          <div
            className="bg-[var(--color-primary)] h-12 py-1.5 pr-1.5 pl-3.5 lg:px-4 lg:py-0 flex items-center justify-between gap-2.5 text-white shadow-md relative shrink-0 select-none rounded-xl lg:rounded-none font-sans"
            style={{ backgroundColor: primaryColor }}
          >
            <h3 className="text-white font-black tracking-widest uppercase text-[11px] sm:text-xs flex items-center gap-2 min-w-0 truncate">
              <i className="fa-solid fa-user-pen text-sm shrink-0"></i>
              <span className="truncate">{t("profile.editProfile", "Profil bearbeiten")}</span>
            </h3>

            <MobileBackButton
              onClick={handleClose}
              label={t("common.back", "Zurück")}
              className="lg:hidden"
            />

            <button
              type="button"
              onClick={handleClose}
              className="hidden lg:flex text-white/70 hover:text-white transition-colors bg-white/10 hover:bg-white/20 w-7 h-7 rounded-full items-center justify-center backdrop-blur-sm shrink-0 relative z-10 text-sm font-medium cursor-pointer"
              title={t("common.close", "Schließen")}
            >
              <i className="fa-solid fa-xmark text-base"></i>
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSave}
          className="flex-1 overflow-y-auto flex flex-col justify-between select-text"
        >
          <div className="flex-1 lg:p-6 px-3 sm:px-4 pt-3 pb-4">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-3.5 sm:p-4 lg:p-0 lg:border-none lg:bg-transparent lg:rounded-none lg:shadow-none space-y-4 lg:space-y-6">
              {error && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-bold leading-relaxed flex gap-2 items-start animate-pulse">
                  <i className="fa-solid fa-circle-exclamation mt-0.5 text-red-600"></i>
                  <p>{error}</p>
                </div>
              )}

              {successMessage && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-bold leading-relaxed flex items-center gap-2 animate-in fade-in duration-200 shadow-2xs">
                  <i className="fa-solid fa-circle-check text-emerald-600 text-sm shrink-0"></i>
                  <span>{successMessage}</span>
                </div>
              )}

              {/* Avatar-Uploader mit Hard-Bandwidth-Protection (WebP <= 25 KB & 0-Byte Vektor Fallback) */}
              <AvatarUploader
                user={currentUser}
                userId={currentUser.id || currentUser.name}
                avatarUrl={avatarUrl}
                avatarIcon={avatarIcon}
                avatarColor={avatarColor}
                onChange={({ avatarUrl: newUrl, avatarIcon: newIcon, avatarColor: newColor }) => {
                  if (newUrl !== undefined && newUrl !== null) {
                    setAvatarUrl(newUrl);
                    setAvatarIcon(null);
                  } else if (newIcon !== undefined && newIcon !== null) {
                    setAvatarIcon(newIcon);
                    setAvatarUrl(null);
                  } else {
                    if (newUrl === null) setAvatarUrl(null);
                    if (newIcon === null) setAvatarIcon(null);
                  }
                  if (newColor !== undefined) {
                    setAvatarColor(newColor);
                  }
                }}
                primaryColor={primaryColor}
              />

              {/* Section 1: Realer Name & Geschlecht */}
              {showSection1 && (
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100 pb-1.5 flex items-center gap-1.5">
                    <i className="fa-solid fa-address-card text-[11px]"></i>
                    {t("profile.personalData", "Persönliche Daten")}
                  </h4>
                  <div className="grid grid-cols-2 gap-4">
                    {fieldNamePermission !== "HIDDEN" && (
                      <>
                        <div>
                          <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                            {t("common.firstName", "Vorname")} <span className="text-red-500">*</span>
                          </label>
                          <input 
                            type="text"
                            value={firstName}
                            onChange={(e) => setFirstName(e.target.value)}
                            placeholder="Max"
                            disabled={isNameDisabled}
                            className={`w-full h-8 px-3 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm placeholder:font-normal placeholder:text-slate-400 font-sans font-medium ${
                              isNameDisabled
                                ? "disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed"
                                : ""
                            }`}
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                            {t("common.lastName", "Nachname")} <span className="text-red-500">*</span>
                          </label>
                          <input 
                            type="text"
                            value={lastName}
                            onChange={(e) => setLastName(e.target.value)}
                            placeholder="Mustermann"
                            disabled={isNameDisabled}
                            className={`w-full h-8 px-3 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm placeholder:font-normal placeholder:text-slate-400 font-sans font-medium ${
                              isNameDisabled
                                ? "disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed"
                                : ""
                            }`}
                          />
                        </div>
                      </>
                    )}
                    {showGenderField && (
                      <div>
                        <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                          {t("profile.gender", "Geschlecht")}
                        </label>
                        <select
                          value={gender}
                          onChange={(e) => setGender(e.target.value as Gender)}
                          disabled={isGenderDisabled}
                          className="w-full h-8 px-3 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer font-sans font-medium"
                        >
                          <option value="m">{t("profile.male", "männlich")}</option>
                          <option value="w">{t("profile.female", "weiblich")}</option>
                        </select>
                      </div>
                    )}
                    {showBirthdateField && (
                      <div>
                        <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                          {t("profile.birthdate", "Geburtsdatum")}
                        </label>
                        <input 
                          type="date"
                          min="1900-01-01"
                          max="2099-12-31"
                          value={birthDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val.length <= 10) {
                              setBirthDate(val);
                            }
                          }}
                          disabled={isBirthdateDisabled}
                          className="w-full h-8 px-3 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm text-slate-800 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed font-sans font-medium"
                        />
                      </div>
                    )}
                    {hasMultipleLanguages && (
                      <div className="col-span-2">
                        <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                          {t("profile.language", "Sprache")}
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setLanguage("de")}
                            className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl border-2 transition-all cursor-pointer font-sans text-xs font-semibold ${
                              language === "de"
                                ? "border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-slate-900 shadow-xs"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full overflow-hidden shrink-0 inline-block shadow-xs border border-slate-200/80">
                              <GermanFlag />
                            </span>
                            <span>Deutsch (DE)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setLanguage("en")}
                            className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl border-2 transition-all cursor-pointer font-sans text-xs font-semibold ${
                              language === "en"
                                ? "border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-slate-900 shadow-xs"
                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                            }`}
                          >
                            <span className="w-4 h-4 rounded-full overflow-hidden shrink-0 inline-block shadow-xs border border-slate-200/80">
                              <UKFlag />
                            </span>
                            <span>English (EN)</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  {showAdminNotice && (
                    <div className="mt-2 text-[10px] text-slate-400 font-medium px-1 flex items-start gap-1.5">
                      <i className="fa-solid fa-circle-info mt-0.5 text-blue-400"></i>
                      {t("profile.adminNotice", "Stammdaten zur Ligazuordnung. Änderungen bitte über den Administrator anfragen.")}
                    </div>
                  )}
                </div>
              )}

              {/* Section 1.5: Kontaktdaten & WhatsApp Link */}
              <div className="space-y-4 pt-1">
                <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100 pb-1.5 flex items-center gap-1.5">
                  <i className="fa-solid fa-address-book text-[11px]"></i>
                  {t("profile.contactInfo", "Kontaktinformationen")}
                </h4>
                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                      {t("profile.email", "E-Mail-Adresse")}
                    </label>
                    <input 
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@beispiel.de"
                      className="w-full h-8 px-3 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm placeholder:font-normal placeholder:text-slate-400 font-sans font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                      {t("profile.phone", "Telefonnummer")}
                    </label>
                    <input 
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+49 170 1234567"
                      className="w-full h-8 px-3 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm placeholder:font-normal placeholder:text-slate-400 font-sans font-medium"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Account Login Settings */}
              <div className="space-y-4 pt-1">
                <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100 pb-1.5 flex items-center gap-1.5">
                  <i className="fa-solid fa-key text-[11px]"></i>
                  {t("profile.credentialsSection", "Zugangsdaten & Passwort")}
                </h4>

                <div>
                  <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                    {t("profile.usernameLogin", "Benutzername (Login)")}
                  </label>
                  <input 
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t("common.username", "Benutzername")}
                    className="w-full h-8 px-3 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm placeholder:font-normal placeholder:text-slate-400 font-sans font-medium"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="relative">
                    <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                      {t("profile.newPassword", "Neues Passwort")}
                    </label>
                    <div className="relative">
                      <input 
                        type={showPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full h-8 px-3 pr-9 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm placeholder:font-normal placeholder:text-slate-400 font-sans font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                        title={showPassword ? t("common.hidePassword", "Passwort verbergen") : t("common.showPassword", "Passwort anzeigen")}
                      >
                        <i className={`fa-solid ${showPassword ? "fa-eye-slash" : "fa-eye"} text-xs leading-none`}></i>
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                      {t("profile.confirmPassword", "Bestätigen")}
                    </label>
                    <input 
                      type={showPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full h-8 px-3 py-1 border-2 border-slate-200 rounded-xl bg-white focus:border-[var(--color-primary)] outline-none transition-all text-sm placeholder:font-normal placeholder:text-slate-400 font-sans font-medium"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: App Hilfen & Privatsphäre */}
              <div className="space-y-3 pt-2">
                <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100 pb-1.5 flex items-center gap-1.5">
                  <i className="fa-solid fa-sliders text-[11px]"></i>
                  {t("profile.privacySection", "Privatsphäre & App-Anzeige")}
                </h4>
                {isGlobalChatbotEnabled !== false && (
                  <label className="flex items-center gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100 transition-colors">
                    <input
                      type="checkbox"
                      checked={showAiAssistant}
                      onChange={(e) => handleToggleAiAssistant(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-[var(--color-primary)] focus:ring-[var(--color-primary)] cursor-pointer"
                    />
                    <div>
                      <span className="text-xs font-bold text-slate-800 block">{t("profile.enableAceAssistant", 'Assistent "Ace" aktivieren')}</span>
                    </div>
                  </label>
                )}
                <label className="flex items-center gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100 transition-colors">
                  <input
                    type="checkbox"
                    checked={showContactInfo}
                    onChange={(e) => setShowContactInfo(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-[var(--color-primary)] focus:ring-[var(--color-primary)] cursor-pointer font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">{t("profile.showContactInfo", "E-Mail und Telefonnummer für andere Spieler anzeigen")}</span>
                  </div>
                </label>
              </div>

              {/* Section 4: Persönliche Benachrichtigungen (Einklappbares Accordion, nur sichtbar wenn mind. eine Kategorie aktiv) */}
              <UserNotificationAccordion
                settings={notificationSettings}
                onChange={setNotificationSettings}
                clubId={(settings?.vereinsId || settings?.id || currentUser.vereinsId || "sv-neuhausen").toLowerCase().trim()}
                primaryColor={primaryColor}
                clubSettings={settings}
              />
            </div>
          </div>

          <div className="p-4 lg:p-6 bg-white border-t border-slate-100 shrink-0 sticky bottom-0 z-10">
            {error && (
              <div className="mb-3 p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-xs font-bold leading-relaxed flex gap-2 items-start">
                <i className="fa-solid fa-circle-exclamation mt-0.5 text-red-600 shrink-0"></i>
                <p>{error}</p>
              </div>
            )}
            {successMessage && (
              <div className="mb-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-xs font-bold leading-relaxed flex gap-2 items-center">
                <i className="fa-solid fa-circle-check text-emerald-600 shrink-0"></i>
                <span>{successMessage}</span>
              </div>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="w-full text-white rounded-2xl uppercase tracking-widest transition-all shadow-md active:scale-95 disabled:opacity-50 inline-flex items-center justify-center gap-2 h-11 px-4 text-sm font-bold whitespace-nowrap cursor-pointer"
              style={{ backgroundColor: successMessage ? '#16a34a' : primaryColor }}
            >
              {isSaving ? (
                <>
                  <i className="fa-solid fa-circle-notch animate-spin text-sm"></i>
                  <span>{t("profile.saving", "Wird gespeichert...")}</span>
                </>
              ) : successMessage ? (
                <>
                  <i className="fa-solid fa-check text-sm"></i>
                  <span>{t("profile.saveSuccess", "Erfolgreich gespeichert")}</span>
                </>
              ) : (
                <>
                  <i className="fa-solid fa-floppy-disk text-sm"></i>
                  <span>{t("profile.saveProfile", "Profil speichern")}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProfileModal;
