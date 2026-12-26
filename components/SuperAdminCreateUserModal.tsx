import React, { useState } from "react";
import { Role } from "../types";
import { doc, setDoc } from "firebase/firestore";
import { db } from "../lib/firebase";
import { hashPasswordApi } from "../services/authClient";
import { useTranslation } from "react-i18next";
import {
  checkUsernameAvailabilityGlobal,
  normalizeLoginUsername,
  reserveUsernameAtomically,
  UsernameConflictResult,
} from "../services/usernameRegistry";
import { addExistingPersonToClub } from "../services/duplicateDetection";
import UsernameConflictModal from "./admin/UsernameConflictModal";
import SuperAdminDrawer, {
  SA_DRAWER_BTN_PRIMARY_CLASS,
  SA_DRAWER_BTN_SECONDARY_CLASS,
  SA_DRAWER_INPUT_CLASS,
  SA_DRAWER_LABEL_CLASS,
  SA_DRAWER_SECTION_TITLE_CLASS,
  SA_DRAWER_SELECT_CLASS,
} from "./admin/SuperAdminDrawer";

interface Props {
  onClose: () => void;
  clubs: any[];
  onUserCreated: () => void;
  onOpenDuplicateScanner?: () => void;
}

export default function SuperAdminCreateUserModal({
  onClose,
  clubs,
  onUserCreated,
  onOpenDuplicateScanner,
}: Props) {
  const { t } = useTranslation();
  const [form, setForm] = useState({
    username: "",
    firstName: "",
    lastName: "",
    password: "",
    passwordConfirm: "",
    email: "",
    phone: "",
    gender: "m",
    birthDate: "",
    language: "de" as "de" | "en",
    showContactInfo: true,
    clubAssignments: {} as Record<string, Role>,
    mustChangePassword: true,
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [conflictModal, setConflictModal] = useState<{
    username: string;
    conflict: UsernameConflictResult;
  } | null>(null);

  const generateRandomPassword = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let pwd = "";
    for (let i = 0; i < 8; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setForm({ ...form, password: pwd, mustChangePassword: true });
  };

  const toggleClub = (id: string) => {
    const newAssignments = { ...form.clubAssignments };
    if (newAssignments[id]) {
      delete newAssignments[id];
    } else {
      newAssignments[id] = Role.MITGLIED;
    }
    setForm({ ...form, clubAssignments: newAssignments });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim()) {
      setError("Vorname und Nachname sind Pflichtfelder.");
      return;
    }
    if (!form.username.trim() || !form.password.trim()) {
      setError("Benutzername und Passwort sind Pflichtfelder.");
      return;
    }
    if (form.password !== form.passwordConfirm) {
      setError("Die Passwörter stimmen nicht überein.");
      return;
    }
    const selectedClubIds = Object.keys(form.clubAssignments);
    if (selectedClubIds.length === 0) {
      setError("Bitte weise dem Benutzer mindestens einen Verein zu.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      const rawUsername = form.username.trim();
      const normalizedUsername = normalizeLoginUsername(rawUsername);
      if (!normalizedUsername) {
        setError("Bitte gib einen gültigen Benutzernamen ein.");
        setLoading(false);
        return;
      }

      // Check global uniqueness across /usernames and raw /users docs BEFORE writing anything
      const conflict = await checkUsernameAvailabilityGlobal(normalizedUsername);
      if (conflict.exists) {
        setConflictModal({ username: rawUsername, conflict });
        setLoading(false);
        return;
      }

      const firstName = form.firstName.trim();
      const lastName = form.lastName.trim();
      const fullName = `${firstName} ${lastName}`.trim();
      const displayName = fullName || rawUsername;
      const klarname = fullName || rawUsername;

      // Erster gewählter Verein als primärer Tenant
      const primaryTenant = selectedClubIds[0];
      const primaryRole = form.clubAssignments[primaryTenant];
      const docId = `${normalizedUsername}_${primaryTenant}`;

      const backendRole = primaryRole === Role.ADMIN ? "admin" : "spieler";
      const passwordHash = await hashPasswordApi(form.password.trim());

      const clubIds = selectedClubIds.map((cId) => cId.toLowerCase().replace(/\s/g, ""));
      const adminClubIds = selectedClubIds
        .filter((cId) => form.clubAssignments[cId] === Role.ADMIN)
        .map((cId) => cId.toLowerCase().replace(/\s/g, ""));

      const userData: any = {
        id: docId,
        username: normalizedUsername,
        name: displayName,
        displayName: displayName,
        klarname: klarname,
        firstName: firstName,
        lastName: lastName,
        gender: form.gender,
        birthDate: form.birthDate || null,
        language: form.language || "de",
        showContactInfo: form.showContactInfo,
        role: backendRole,
        tenantId: primaryTenant,
        vereinsId: primaryTenant,
        clubIds,
        adminClubIds,
        passwordHash,
        email: form.email.trim(),
        is_placeholder_email: false,
        phone: form.phone.trim(),
        mustChangePassword: form.mustChangePassword,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        clubs: selectedClubIds.map((cId) => {
          const club = clubs.find((c) => c.vereinsId === cId);
          return {
            id: cId,
            vereinsId: cId,
            clubName: club ? club.vereinsName || club.name || cId : cId,
            role: form.clubAssignments[cId],
          };
        }),
      };

      await setDoc(doc(db, "users", docId), userData);

      // Reserve username atomically in global registry
      await reserveUsernameAtomically(normalizedUsername, docId, primaryTenant, "legacy");

      // Create canonical membership records under vereine/{cId}/mitglieder/{docId}
      for (const cId of selectedClubIds) {
        try {
          const memRole = form.clubAssignments[cId];
          const club = clubs.find((c) => c.vereinsId === cId);
          await setDoc(
            doc(db, "vereine", cId, "mitglieder", docId),
            {
              id: docId,
              personId: docId,
              userId: normalizedUsername,
              vereinId: cId,
              clubName: club ? club.vereinsName || club.name || cId : cId,
              role: memRole,
              active: true,
              email: form.email.trim(),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
        } catch (memErr) {
          console.warn(`Could not create membership record in club ${cId}:`, memErr);
        }
      }

      onUserCreated();
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Fehler beim Erstellen des Benutzers.");
      setLoading(false);
    }
  };

  const handleAssignExistingAccount = async () => {
    if (!conflictModal?.conflict?.userId) return;
    setLoading(true);
    setError("");
    try {
      const targetUserId = conflictModal.conflict.userId;
      const selectedClubIds = Object.keys(form.clubAssignments);
      for (const cId of selectedClubIds) {
        const club = clubs.find((c) => c.vereinsId === cId);
        const clubName = club ? club.vereinsName || club.name || cId : cId;
        await addExistingPersonToClub(targetUserId, cId, form.clubAssignments[cId], clubName);
      }
      setConflictModal(null);
      onUserCreated();
    } catch (err: any) {
      setConflictModal(null);
      setError(err?.message || "Fehler beim Übernehmen des bestehenden Kontos.");
      setLoading(false);
    }
  };

  return (
    <SuperAdminDrawer
      title={t("superadmin.modalCreateUserTitle")}
      subtitle={t("superadmin.modalCreateUserSubtitle")}
      subtitleIcon="fa-user-plus"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className={`flex-1 ${SA_DRAWER_BTN_SECONDARY_CLASS}`}
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            form="superadmin-create-user-form"
            disabled={loading}
            className={`flex-1 ${SA_DRAWER_BTN_PRIMARY_CLASS}`}
          >
            {loading ? (
              <i className="fa-solid fa-spinner fa-spin"></i>
            ) : (
              <i className="fa-solid fa-check"></i>
            )}
            {t("superadmin.createUserBtn")}
          </button>
        </>
      }
      overlayChildren={
        conflictModal ? (
          <UsernameConflictModal
            username={conflictModal.username}
            conflict={conflictModal.conflict}
            isSuperAdmin={true}
            loading={loading}
            onClose={() => setConflictModal(null)}
            onAssignExisting={handleAssignExistingAccount}
            onOpenScanner={
              onOpenDuplicateScanner
                ? () => {
                    setConflictModal(null);
                    onClose();
                    onOpenDuplicateScanner();
                  }
                : undefined
            }
          />
        ) : null
      }
    >
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-600 text-[11px] font-medium rounded-xl flex items-center gap-2">
          <i className="fa-solid fa-triangle-exclamation"></i>
          <span>{error}</span>
        </div>
      )}

      <form id="superadmin-create-user-form" onSubmit={handleSubmit} className="space-y-5">
        {/* 1. PERSÖNLICHE DATEN */}
        <div className="space-y-3">
          <h3 className={SA_DRAWER_SECTION_TITLE_CLASS}>
            {t("superadmin.sectionPersonalData")}
          </h3>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("superadmin.firstName")} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.firstName}
                onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                className={SA_DRAWER_INPUT_CLASS}
                placeholder={t("superadmin.firstName")}
              />
            </div>
            <div>
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("superadmin.lastName")} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                className={SA_DRAWER_INPUT_CLASS}
                placeholder={t("superadmin.lastName")}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("superadmin.gender")}
              </label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className={SA_DRAWER_SELECT_CLASS}
              >
                <option value="m">{t("superadmin.genderMale")}</option>
                <option value="w">{t("superadmin.genderFemale")}</option>
              </select>
            </div>
            <div>
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("superadmin.birthDate")}
              </label>
              <input
                type="date"
                min="1900-01-01"
                max="2099-12-31"
                value={form.birthDate}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.length <= 10) {
                    setForm({ ...form, birthDate: val });
                  }
                }}
                className={SA_DRAWER_INPUT_CLASS}
              />
            </div>
            <div className="col-span-2">
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("common.language")}
              </label>
              <select
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value as "de" | "en" })}
                className={SA_DRAWER_SELECT_CLASS}
              >
                <option value="de">Deutsch (DE)</option>
                <option value="en">English (EN)</option>
              </select>
            </div>
          </div>
        </div>

        {/* 2. KONTAKTINFORMATIONEN */}
        <div className="space-y-3">
          <h3 className={SA_DRAWER_SECTION_TITLE_CLASS}>
            {t("superadmin.sectionContactInfo")}
          </h3>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("common.email")} <span className="text-slate-400 font-normal normal-case">(optional)</span>
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={SA_DRAWER_INPUT_CLASS}
                placeholder="name@beispiel.de"
              />
            </div>
            <div>
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("superadmin.phoneOptional")}
              </label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={SA_DRAWER_INPUT_CLASS}
                placeholder="+49 ..."
              />
            </div>
          </div>
        </div>

        {/* 3. ZUGANGSDATEN & PASSWORT */}
        <div className="space-y-3">
          <h3 className={SA_DRAWER_SECTION_TITLE_CLASS}>
            {t("superadmin.sectionCredentials")}
          </h3>
          <div>
            <label className={SA_DRAWER_LABEL_CLASS}>
              {t("superadmin.username")} <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              className={SA_DRAWER_INPUT_CLASS}
              placeholder="z. B. max.mustermann oder mmustermann"
              required
            />
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("superadmin.password")} <span className="text-red-500">*</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value, mustChangePassword: false })}
                  className={SA_DRAWER_INPUT_CLASS}
                  placeholder={`${t("superadmin.password")}...`}
                  required
                />
                <button
                  type="button"
                  onClick={() => {
                    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
                    let pwd = "";
                    for (let i = 0; i < 8; i++) {
                      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
                    }
                    setForm({ ...form, password: pwd, passwordConfirm: pwd, mustChangePassword: true });
                  }}
                  className="h-8 px-3 bg-[#e47726]/10 text-[#e47726] rounded-xl hover:bg-[#e47726]/20 transition-colors font-bold text-xs shrink-0 flex items-center justify-center cursor-pointer"
                  title={t("superadmin.generatePasswordTooltip")}
                >
                  <i className="fa-solid fa-key"></i>
                </button>
              </div>
            </div>
            <div>
              <label className={SA_DRAWER_LABEL_CLASS}>
                {t("superadmin.passwordConfirm")} <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={form.passwordConfirm}
                onChange={(e) => setForm({ ...form, passwordConfirm: e.target.value })}
                className={SA_DRAWER_INPUT_CLASS}
                placeholder={`${t("superadmin.passwordConfirm")}...`}
                required
              />
            </div>
          </div>
        </div>

        {/* 4. PRIVATSPHÄRE & APP-ANZEIGE */}
        <div className="space-y-3">
          <h3 className={SA_DRAWER_SECTION_TITLE_CLASS}>
            {t("superadmin.sectionPrivacy")}
          </h3>
          <label className="flex items-center gap-3 cursor-pointer group p-3 rounded-xl bg-slate-50 border border-slate-200">
            <input
              type="checkbox"
              checked={form.showContactInfo}
              onChange={(e) => setForm({ ...form, showContactInfo: e.target.checked })}
              className="w-4 h-4 rounded accent-[#e47726]"
            />
            <span className="text-sm font-bold text-slate-700 group-hover:text-slate-900">
              {t("superadmin.shareContactInfoLabel")}
            </span>
          </label>
        </div>

        {/* 5. VEREINS- & ROLLENZUORDNUNG */}
        <div className="space-y-3">
          <h3 className={SA_DRAWER_SECTION_TITLE_CLASS}>
            {t("superadmin.sectionClubsRoles")} <span className="text-red-500">*</span>
          </h3>
          <div className="grid grid-cols-1 gap-2">
            {clubs.map((c) => {
              const isSelected = !!form.clubAssignments[c.vereinsId];
              return (
                <div
                  key={c.vereinsId}
                  className={`flex flex-col gap-2.5 p-3 rounded-xl border-2 transition-all ${
                    isSelected
                      ? "border-[#e47726] bg-[#e47726]/5"
                      : "border-slate-200 bg-slate-50/50 hover:border-slate-300"
                  }`}
                >
                  <label className="flex items-center gap-3 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleClub(c.vereinsId)}
                      className="w-4 h-4 accent-[#e47726]"
                    />
                    <span className="text-sm font-bold text-slate-700 truncate">
                      {c.vereinsName || c.name || c.vereinsId}
                    </span>
                  </label>

                  {isSelected && (
                    <div className="pl-7">
                      <select
                        value={form.clubAssignments[c.vereinsId]}
                        onChange={(e) => setForm({
                          ...form,
                          clubAssignments: {
                            ...form.clubAssignments,
                            [c.vereinsId]: e.target.value as Role
                          }
                        })}
                        className={SA_DRAWER_SELECT_CLASS}
                      >
                        <option value={Role.MITGLIED}>{t("superadmin.roleMemberPlayer")}</option>
                        <option value={Role.ADMIN}>{t("superadmin.roleClubAdmin")}</option>
                      </select>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

      </form>
    </SuperAdminDrawer>
  );
}
