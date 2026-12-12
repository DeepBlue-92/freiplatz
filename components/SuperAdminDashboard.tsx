import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import SuperAdminLeagueEligibilityList from "./SuperAdminLeagueEligibilityList";
import SuperAdminPointsManagement from "./SuperAdminPointsManagement";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";
import {
  listenToClubs,
  saveClub,
  toggleClubActive,
  deleteClub,
  softDeleteClub,
  restoreClub,
  listenToUsers,
  saveUser,
  listenToBookings,
  checkAndPerformWeeklyBackup,
  createBackup,
  restoreBackup,
  listenToBackups,
  checkAndPerformGlobalWeeklyBackup,
  createGlobalBackup,
  restoreGlobalBackup,
  listenToGlobalBackups,
  listenToSystemUpdates,
  saveSystemUpdates,
  listenToGlobalSystemSettings,
  saveGlobalSystemSettings,
  GlobalSystemSettings,
  performClubMigration,
  listenToMemberships,
  DEFAULT_DYNAMIC_LEAGUES,
} from "../services/db";
import { Role, User, Booking, Person, Mitgliedschaft, LeagueConfigVersion, LeagueMatch, DynamicLeague } from "../types";
import { findSystemDuplicates, mergePersons, DuplicatePair, getIgnoredDuplicatePairs, ignoreDuplicatePair } from "../services/duplicateDetection";
import { checkLeagueMergeConflicts, recalculateLeaguePointsFrom, LEAGUE_MATCHES_COLLECTION } from "../services/league";
import {
  getLeagueConfigVersions,
  saveLeagueConfigVersion,
  deleteLeagueConfigVersion,
  listenToDynamicLeagues,
  ensureLeagueBaseRules,
  saveDynamicLeague,
  toggleDynamicLeagueStatus,
  reorderDynamicLeagues,
  archiveDynamicLeague,
  restoreDynamicLeague,
  resetLeagueTestData,
  getLeagueMatchCount,
} from "../services/league";
import ClubBackupsPanel from "./ClubBackupsPanel";
import { LeagueRuleEditor } from "./LeagueRuleEditor";
import { RichTextRenderer, RichTextEditorToolbar } from "./RichText";
import { motion, AnimatePresence } from "motion/react";
import SuperAdminUserPurgeTab from "./SuperAdminUserPurgeTab";
import SuperAdminPendingMatchesWidget from "./SuperAdminPendingMatchesWidget";
import SuperAdminQuotaWidget from "./SuperAdminQuotaWidget";
import { exportLeagueToExcel } from "../services/leagueExport";
import { useTranslation } from "react-i18next";
import { hashPasswordApi } from "../services/authClient";
import { useConfirm } from "../contexts/ConfirmContext";

export default function SuperAdminDashboard({
  currentUser,
  onLogout,
  onLoginAs,
  onLanguageChange,
}: {
  currentUser: User;
  onLogout: () => void;
  onLoginAs?: (user: User) => void;
  onLanguageChange?: (lang: "de" | "en") => void;
}) {
  const { t, i18n } = useTranslation();
  const confirm = useConfirm();
  const [clubs, setClubs] = useState<any[]>([]);
  const [showNewClubModal, setShowNewClubModal] = useState(false);
  const [newClubForm, setNewClubForm] = useState({
    vereinsId: "",
    vereinsName: "",
    enableLeague: false,
  });
  const [deleteModalClub, setDeleteModalClub] = useState<any | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [editClubModalClub, setEditClubModalClub] = useState<any | null>(null);
  const [editClubForm, setEditClubForm] = useState({
    vereinsId: "",
    vereinsName: "",
    enableLeague: false,
  });
  const [editClubError, setEditClubError] = useState<string | null>(null);

  // States for tenant ID modification / migration
  const [newClubIdInput, setNewClubIdInput] = useState("");
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [migrationLoading, setMigrationLoading] = useState(false);
  const [migrationSuccess, setMigrationSuccess] = useState<string | null>(null);

  // States for club creation and deletion conflict
  const [createClubError, setCreateClubError] = useState<string | null>(null);
  const [showOverwriteConflict, setShowOverwriteConflict] = useState<
    any | null
  >(null);
  const [isCreatingProgress, setIsCreatingProgress] = useState(false);

  // Helper state for permanent deletion in recycle bin table
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeletingPermanently, setIsDeletingPermanently] = useState(false);

  // States for expandable Admin lists
  const [selectedClubId, setSelectedClubId] = useState<string | null>(null);
  const [clubMembers, setClubMembers] = useState<User[]>([]);

  const [resetPasswordModalUser, setResetPasswordModalUser] =
    useState<User | null>(null);
  const [resetPasswordNewPassword, setResetPasswordNewPassword] = useState("");
  const [resetPasswordError, setResetPasswordError] = useState<string | null>(
    null,
  );
  const [resetPasswordLoading, setResetPasswordLoading] = useState(false);
  const [clubForReset, setClubForReset] = useState<string | null>(null);
  const [showResetPasswordInput, setShowResetPasswordInput] = useState(false);

  // --- Tab States ---
  const [activeTab, setActiveTabState] = useState<
    "allgemein" | "backup" | "recycle-bin" | "duplicates" | "hobbyliga" | "accounts" | "einstellungen"
  >(() => {
    const saved = localStorage.getItem("superadmin_active_tab");
    if (saved && ["allgemein", "backup", "recycle-bin", "duplicates", "hobbyliga", "accounts", "einstellungen"].includes(saved)) {
      return saved as any;
    }
    return "allgemein";
  });

  const setActiveTab = (tab: "allgemein" | "backup" | "recycle-bin" | "duplicates" | "hobbyliga" | "accounts" | "einstellungen") => {
    setActiveTabState(tab);
    localStorage.setItem("superadmin_active_tab", tab);
  };

  // --- Global System Settings (Chatbot & SuperAdmin Flags) ---
  const [globalSettings, setGlobalSettings] = useState<GlobalSystemSettings>(() => {
    try {
      const cached = localStorage.getItem("system_chatbot_enabled");
      return { chatbotEnabled: cached !== "false" };
    } catch {
      return { chatbotEnabled: true };
    }
  });
  const [savingGlobalSettings, setSavingGlobalSettings] = useState(false);
  const [globalSettingsSuccess, setGlobalSettingsSuccess] = useState<string | null>(null);

  useEffect(() => {
    const unsub = listenToGlobalSystemSettings((s) => {
      setGlobalSettings(s);
    });
    return () => unsub();
  }, []);

  const handleToggleGlobalChatbot = async (enabled: boolean) => {
    setSavingGlobalSettings(true);
    setGlobalSettingsSuccess(null);
    try {
      await saveGlobalSystemSettings(
        { chatbotEnabled: enabled },
        currentUser.name || currentUser.username || "SuperAdmin"
      );
      setGlobalSettingsSuccess(
        enabled
          ? "Der Chatbot 'Ace' wurde global für alle Tenants aktiviert."
          : "Der Chatbot 'Ace' wurde global für alle Tenants deaktiviert."
      );
      setTimeout(() => {
        setGlobalSettingsSuccess(null);
      }, 4000);
    } catch (err: any) {
      console.error("Fehler beim Speichern der Systemeinstellungen:", err);
    } finally {
      setSavingGlobalSettings(false);
    }
  };

  // --- Dynamic Leagues CRUD States ---
  const [dynamicLeagues, setDynamicLeagues] = useState<DynamicLeague[]>([]);
  const [dynamicLeaguesLoading, setDynamicLeaguesLoading] = useState<boolean>(true);
  const [isLeagueModalOpen, setIsLeagueModalOpen] = useState<boolean>(false);
  const [editingLeague, setEditingLeague] = useState<DynamicLeague | null>(null);
  const [leagueFormData, setLeagueFormData] = useState<{
    id?: string;
    name: string;
    description: string;
    active: boolean;
    allowedGenders?: ("m" | "w" | "u")[];
    minAge?: number | null;
    maxAge?: number | null;
  }>({
    name: "",
    description: "",
    active: true,
    allowedGenders: ["m", "w", "u"],
    minAge: null,
    maxAge: null,
  });
  const [savingLeague, setSavingLeague] = useState<boolean>(false);
  const [leagueNotification, setLeagueNotification] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [selectedLeagueFilter, setSelectedLeagueFilter] = useState<string>("all");
  const [leagueStatusFilter, setLeagueStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [managingRulesLeague, setManagingRulesLeague] = useState<{ id: string; name: string } | null>(null);
  const [leagueMatchCounts, setLeagueMatchCounts] = useState<Record<string, number>>({});
  const [leagueToArchive, setLeagueToArchive] = useState<DynamicLeague | null>(null);
  const [archiveLeagueLoading, setArchiveLeagueLoading] = useState<boolean>(false);
  const [leagueToResetTestData, setLeagueToResetTestData] = useState<DynamicLeague | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState<string>("");
  const [resetTestDataLoading, setResetTestDataLoading] = useState<boolean>(false);
  const [exportingLeagueId, setExportingLeagueId] = useState<string | null>(null);

  // --- Hobbyliga Config States ---
  const [configVersions, setConfigVersions] = useState<LeagueConfigVersion[]>([]);
  const [configVersionsLoading, setConfigVersionsLoading] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [editingConfigId, setEditingConfigId] = useState<string | null>(null);
  const [configFormData, setConfigFormData] = useState({
    leagueId: "",
    effective_date: new Date().toISOString().split('T')[0],
    base_points_win: 5,
    base_points_loss: 5,
    inactivity_deduction_per_week: 5,
    logistic_factor: 0.05,
    max_bonus: 45,
  });
  const [showConfigConfirmModal, setShowConfigConfirmModal] = useState<"save" | "delete" | null>(null);
  const [deleteTargetConfigId, setDeleteTargetConfigId] = useState<string | null>(null);
  const [recalculatingConfig, setRecalculatingConfig] = useState(false);
  const [isSimulatorExpanded, setIsSimulatorExpanded] = useState<boolean>(false);
  const [configNotification, setConfigNotification] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);

  const loadConfigVersions = useCallback(async () => {
    setConfigVersionsLoading(true);
    try {
      let versions = await getLeagueConfigVersions();
      setConfigVersions(versions || []);
    } catch (err) {
      console.error("Error loading league config versions:", err);
    } finally {
      setConfigVersionsLoading(false);
    }
  }, []);

  // Subscribe to dynamic leagues from database
  useEffect(() => {
    setDynamicLeaguesLoading(true);
    const unsubscribe = listenToDynamicLeagues((leagues) => {
      setDynamicLeagues(leagues || []);
      setDynamicLeaguesLoading(false);
      ensureLeagueBaseRules(leagues || [])
        .then(() => loadConfigVersions())
        .catch((err) => console.error("Fehler beim Anlegen der Ligabasiswerte:", err));
    });
    return () => unsubscribe();
  }, [loadConfigVersions]);

  // Real-time listener for league match counts
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, LEAGUE_MATCHES_COLLECTION), (snap) => {
      const counts: Record<string, number> = {};
      snap.forEach((d) => {
        const match = d.data();
        const lId = match.leagueId || "open_mixed";
        counts[lId] = (counts[lId] || 0) + 1;
      });
      setLeagueMatchCounts(counts);
    }, (err) => {
      console.warn("Could not listen to league matches:", err);
    });
    return () => unsubscribe();
  }, []);

  const availableLeagues = useMemo(() => {
    return dynamicLeagues;
  }, [dynamicLeagues]);

  const validConfigVersions = useMemo(() => {
    return configVersions.filter(ver => {
      if (ver.is_base_rule && (!ver.leagueId || ver.leagueId === "base_rule_20000101")) return true;
      return dynamicLeagues.some(l => l.id === ver.leagueId);
    });
  }, [configVersions, dynamicLeagues]);

  const handleOpenNewLeagueModal = () => {
    setEditingLeague(null);
    setLeagueFormData({
      name: "",
      description: "",
      active: true,
      allowedGenders: ["m", "w", "u"],
      minAge: null,
      maxAge: null,
    });
    setIsLeagueModalOpen(true);
  };

  const handleOpenEditLeagueModal = (league: DynamicLeague) => {
    setEditingLeague(league);
    setLeagueFormData({
      id: league.id,
      name: league.name,
      description: league.description || "",
      active: league.active !== false,
      allowedGenders: league.allowedGenders || ["m", "w", "u"],
      minAge: league.minAge !== undefined && league.minAge !== null ? league.minAge : null,
      maxAge: league.maxAge !== undefined && league.maxAge !== null ? league.maxAge : null,
    });
    setIsLeagueModalOpen(true);
  };

  const handleSaveLeague = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leagueFormData.name.trim()) return;
    setSavingLeague(true);
    try {
      const minAge =
        leagueFormData.minAge !== undefined &&
        leagueFormData.minAge !== null &&
        (leagueFormData.minAge as any) !== "" &&
        !isNaN(Number(leagueFormData.minAge))
          ? Number(leagueFormData.minAge)
          : null;

      const maxAge =
        leagueFormData.maxAge !== undefined &&
        leagueFormData.maxAge !== null &&
        (leagueFormData.maxAge as any) !== "" &&
        !isNaN(Number(leagueFormData.maxAge))
          ? Number(leagueFormData.maxAge)
          : null;

      await saveDynamicLeague({
        id: editingLeague?.id || undefined,
        name: leagueFormData.name.trim(),
        description: leagueFormData.description ? leagueFormData.description.trim() : "",
        active: leagueFormData.active,
        allowedGenders: leagueFormData.allowedGenders || ["m", "w", "u"],
        minAge,
        maxAge,
        displayOrder: editingLeague?.displayOrder,
      });
      setIsLeagueModalOpen(false);
      setLeagueNotification({
        text: `Liga "${leagueFormData.name.trim()}" erfolgreich ${editingLeague ? "aktualisiert" : "angelegt"}.`,
        type: "success",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
    } catch (err: any) {
      console.error("Error saving league:", err);
      setLeagueNotification({
        text: `Fehler beim Speichern der Liga: ${err.message || err}`,
        type: "error",
      });
    } finally {
      setSavingLeague(false);
    }
  };

  const handleToggleLeagueActive = async (league: DynamicLeague) => {
    const nextStatus = !league.active;
    try {
      await toggleDynamicLeagueStatus(league.id, nextStatus);
      setLeagueNotification({
        text: `Liga "${league.name}" ist jetzt ${nextStatus ? "Aktiv" : "Inaktiv"}.`,
        type: "success",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
    } catch (err: any) {
      console.error("Error toggling league status:", err);
      setLeagueNotification({
        text: `Fehler beim Ändern des Status: ${err.message || err}`,
        type: "error",
      });
    }
  };

  const handleMoveLeagueOrder = async (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= dynamicLeagues.length) return;

    const newLeagues = [...dynamicLeagues];
    const [moved] = newLeagues.splice(index, 1);
    newLeagues.splice(targetIndex, 0, moved);

    const reorderedWithOrder = newLeagues.map((l, idx) => ({ ...l, displayOrder: idx }));
    setDynamicLeagues(reorderedWithOrder);

    try {
      await reorderDynamicLeagues(reorderedWithOrder);
      setLeagueNotification({
        text: `Priorität aktualisiert: "${moved.name}" ist jetzt auf Rang #${targetIndex + 1}.`,
        type: "success",
      });
      setTimeout(() => setLeagueNotification(null), 3000);
    } catch (err: any) {
      console.error("Error reordering leagues:", err);
      setLeagueNotification({
        text: `Fehler beim Ändern der Reihenfolge: ${err.message || err}`,
        type: "error",
      });
    }
  };

  const handleDeactivateAndKeepModal = async (league: DynamicLeague) => {
    try {
      await toggleDynamicLeagueStatus(league.id, false);
      if (leagueToResetTestData && leagueToResetTestData.id === league.id) {
        setLeagueToResetTestData({ ...leagueToResetTestData, active: false, isActive: false, status: "inactive" });
      }
      setLeagueNotification({
        text: `Liga "${league.name}" wurde auf Inaktiv gesetzt. Die Löschsperre ist jetzt aufgehoben.`,
        type: "success",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
    } catch (err: any) {
      console.error("Error setting league to inactive:", err);
      setLeagueNotification({
        text: `Fehler beim Inaktivieren der Liga: ${err.message || err}`,
        type: "error",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
    }
  };

  const handleConfirmArchiveLeague = async () => {
    if (!leagueToArchive) return;
    setArchiveLeagueLoading(true);
    try {
      await archiveDynamicLeague(leagueToArchive.id);
      setLeagueNotification({
        text: `Liga "${leagueToArchive.name}" wurde archiviert (inaktiviert). Zugeordnete Profile wurden freigegeben.`,
        type: "success",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
      setLeagueToArchive(null);
    } catch (err: any) {
      console.error("Error archiving league:", err);
      setLeagueNotification({
        text: `Fehler beim Archivieren: ${err.message || err}`,
        type: "error",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
    } finally {
      setArchiveLeagueLoading(false);
    }
  };

  const handleRestoreLeague = async (league: DynamicLeague) => {
    try {
      await restoreDynamicLeague(league.id);
      setLeagueNotification({
        text: `Liga "${league.name}" wurde erfolgreich wiederhergestellt (aktiviert).`,
        type: "success",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
    } catch (err: any) {
      console.error("Error restoring league:", err);
      setLeagueNotification({
        text: `Fehler beim Wiederherstellen: ${err.message || err}`,
        type: "error",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
    }
  };

  const handleConfirmResetTestData = async () => {
    if (!leagueToResetTestData) return;
    if (leagueToResetTestData.active) {
      setLeagueNotification({
        text: "Löschsperre aktiv: Die Liga muss vor dem Testdatenreset zuerst inaktiviert werden.",
        type: "error",
      });
      return;
    }
    if (resetConfirmText.trim().toLowerCase() !== "löschen") {
      setLeagueNotification({
        text: "Bitte tippe zur Bestätigung exakt das Wort 'löschen' ein.",
        type: "error",
      });
      return;
    }
    setResetTestDataLoading(true);
    try {
      const res = await resetLeagueTestData(leagueToResetTestData.id, leagueToResetTestData.name);
      setLeagueNotification({
        text: `Testdaten für "${leagueToResetTestData.name}" wurden zurückgesetzt (${res.matchesDeleted} Matches, ${res.profilesReset} Profile). Ein automatischer Sicherheitssnapshot (${res.backupName}) wurde im Backupbereich gesichert.`,
        type: "success",
      });
      setTimeout(() => setLeagueNotification(null), 6000);
      
      // Update local match counts to 0
      setLeagueMatchCounts(prev => ({
        ...prev,
        [leagueToResetTestData.id]: 0
      }));
      
      setLeagueToResetTestData(null);
      setResetConfirmText("");
    } catch (err: any) {
      console.error("Error resetting league test data:", err);
      setLeagueNotification({
        text: err.message || "Fehler beim Zurücksetzen der Testdaten.",
        type: "error",
      });
      setTimeout(() => setLeagueNotification(null), 5000);
    } finally {
      setResetTestDataLoading(false);
    }
  };

  const handleExportLeague = async (league: DynamicLeague) => {
    setExportingLeagueId(league.id);
    try {
      const uMap: Record<string, any> = {};
      Object.values(usersByClub).flat().forEach((u) => {
        if (u && u.id) uMap[u.id] = u;
      });
      await exportLeagueToExcel({
        leagueId: league.id,
        leagueName: league.name,
        usersMap: uMap,
      });
      setLeagueNotification({
        text: `Excel-Export für Liga "${league.name}" wurde erfolgreich erstellt und heruntergeladen!`,
        type: "success",
      });
      setTimeout(() => setLeagueNotification(null), 4000);
    } catch (err: any) {
      console.error("Error exporting league to Excel:", err);
      setLeagueNotification({
        text: `Fehler beim Excel-Export: ${err.message || err}`,
        type: "error",
      });
      setTimeout(() => setLeagueNotification(null), 5000);
    } finally {
      setExportingLeagueId(null);
    }
  };

  const getLeaguePermissionText = (league: DynamicLeague) => {
    const genders = league.allowedGenders;
    const nameNorm = (league.name || "").toLowerCase();
    const idNorm = (league.id || "").toLowerCase();
    const minAge = league.minAge;
    const maxAge = league.maxAge;

    let genderText = t("superadmin.genderOpen", "Offen");

    if (genders && genders.length > 0) {
      const hasM = genders.includes("m");
      const hasW = genders.includes("w");
      const hasU = genders.includes("u");

      if ((hasM && hasW) || hasU || genders.length >= 3) {
        genderText = t("superadmin.genderOpen", "Offen");
      } else if (hasM && !hasW) {
        genderText = t("superadmin.genderMen", "Herren");
      } else if (hasW && !hasM) {
        genderText = t("superadmin.genderWomen", "Damen");
      }
    } else if (idNorm.includes("damen") || nameNorm.includes("damen") || nameNorm.includes("frauen")) {
      genderText = t("superadmin.genderWomen", "Damen");
    } else if (idNorm.includes("herren") || nameNorm.includes("herren") || nameNorm.includes("männer")) {
      genderText = t("superadmin.genderMen", "Herren");
    }

    const hasMinAge = typeof minAge === "number" && !isNaN(minAge);
    const hasMaxAge = typeof maxAge === "number" && !isNaN(maxAge);

    let ageText = t("superadmin.allAges", "Alle Alter");
    if (hasMinAge && hasMaxAge) {
      ageText = `${minAge}–${maxAge} ${t("superadmin.yearsShort", "J.")}`;
    } else if (hasMinAge) {
      ageText = `${t("superadmin.ageFrom", "ab")} ${minAge} ${t("superadmin.yearsShort", "J.")}`;
    } else if (hasMaxAge) {
      ageText = `${t("superadmin.ageTo", "bis")} ${maxAge} ${t("superadmin.yearsShort", "J.")}`;
    }

    return (
      <span className="text-slate-600 text-xs">
        {genderText} &bull; {ageText}
      </span>
    );
  };
  const [usersByClub, setUsersByClub] = useState<Record<string, User[]>>({});
  const [membershipsByClub, setMembershipsByClub] = useState<Record<string, Mitgliedschaft[]>>({});
  const [revealedInitialPassword, setRevealedInitialPassword] = useState<
    Record<string, boolean>
  >({});

  // --- Duplicate Detection & Merging states ---
  const [duplicateFilterLevel, setDuplicateFilterLevel] = useState<string>("all");
  const [duplicateTenantFilter, setDuplicateTenantFilter] = useState<"all" | "intra" | "cross">("all");
  const [mergeLoadingId, setMergeLoadingId] = useState<string | null>(null);
  const [ignoredPairs, setIgnoredPairs] = useState<string[]>([]);
  const [ignoreLoadingId, setIgnoreLoadingId] = useState<string | null>(null);
  const [pairMergeTargets, setPairMergeTargets] = useState<Record<string, string>>({});
  const [selectedPairIds, setSelectedPairIds] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [batchLoading, setBatchLoading] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; message: string } | null>(null);
  const [batchConfirmData, setBatchConfirmData] = useState<{ pairs: DuplicatePair[]; totalConflicts: number } | null>(null);
  const [mergeConfirmData, setMergeConfirmData] = useState<{pair: DuplicatePair, targetId: string, conflictCount: number} | null>(null);

  // --- Changelog / System updates states ---
  const [changelogText, setChangelogText] = useState("");
  const [changelogSavedText, setChangelogSavedText] = useState("");
  const [changelogSavedBy, setChangelogSavedBy] = useState("");
  const [changelogLastUpdated, setChangelogLastUpdated] = useState("");
  const [saveLoading, setSaveLoading] = useState(false);
  const [changelogNotification, setChangelogNotification] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineFormRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement;
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    link.href = "/superadmin-favicon.svg";
    document.title = "Freiplatz - Admin Dashboard";
  }, []);

  useEffect(() => {
    const unsub = listenToClubs(setClubs);
    getIgnoredDuplicatePairs().then(setIgnoredPairs).catch(console.error);
    return () => unsub();
  }, []);

  useEffect(() => {
    if (editClubModalClub) {
      setNewClubIdInput(editClubModalClub.vereinsId);
      setMigrationError(null);
      setMigrationSuccess(null);
    }
  }, [editClubModalClub]);

  const handleOpenNewConfigModal = () => {
    setEditingConfigId(null);
    setConfigFormData({
      effective_date: new Date().toISOString().split('T')[0],
      base_points_win: 5,
      base_points_loss: 5,
      inactivity_deduction_per_week: 5,
      logistic_factor: 0.05,
      max_bonus: 45,
    });
    inlineFormRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleOpenEditConfigModal = (ver: LeagueConfigVersion) => {
    const targetLeague = availableLeagues.find((l) => l.id === ver.leagueId) || {
      id: ver.leagueId || (ver.is_base_rule ? "base_rule_20000101" : "herren"),
      name: ver.is_base_rule ? "Basisregelwerk (Universal)" : (availableLeagues.find((l) => l.id === ver.leagueId)?.name || ver.leagueId || "Hobbyliga"),
    };
    setManagingRulesLeague(targetLeague);
  };

  const handleFormSubmitConfig = (e: React.FormEvent) => {
    e.preventDefault();
    setShowConfigConfirmModal("save");
  };

  const handleConfirmSaveConfig = async () => {
    setRecalculatingConfig(true);
    setConfigNotification(null);
    try {
      await saveLeagueConfigVersion({
        id: editingConfigId || undefined,
        leagueId: configFormData.leagueId || undefined,
        effective_date: configFormData.effective_date,
        created_by: "Superadmin",
        base_points_win: configFormData.base_points_win,
        base_points_loss: configFormData.base_points_loss,
        inactivity_deduction_per_week: configFormData.inactivity_deduction_per_week,
        logistic_factor: Math.round((parseFloat(String(configFormData.logistic_factor).replace(',', '.')) || 0.05) * 10000) / 10000,
        max_bonus: configFormData.max_bonus,
      });

      await loadConfigVersions();
      setShowConfigConfirmModal(null);
      setConfigNotification({
        text: `Konfiguration ab ${configFormData.effective_date} gespeichert. Alle betroffenen Matches wurden in Echtzeit neu berechnet.`,
        type: "success",
      });
      setTimeout(() => setConfigNotification(null), 6000);
    } catch (err: any) {
      console.error("Error saving config version:", err);
      setConfigNotification({
        text: `Fehler beim Speichern: ${err.message || err}`,
        type: "error",
      });
    } finally {
      setRecalculatingConfig(false);
    }
  };

  const handleConfirmDeleteConfig = async () => {
    if (!deleteTargetConfigId) return;
    setRecalculatingConfig(true);
    setConfigNotification(null);
    try {
      await deleteLeagueConfigVersion(deleteTargetConfigId);
      await loadConfigVersions();
      setShowConfigConfirmModal(null);
      setDeleteTargetConfigId(null);
      setConfigNotification({
        text: "Konfiguration gelöscht. Alle betroffenen Matches wurden mit dem vorherigen Regelwerk neu berechnet.",
        type: "success",
      });
      setTimeout(() => setConfigNotification(null), 6000);
    } catch (err: any) {
      console.error("Error deleting config version:", err);
      setConfigNotification({
        text: `Fehler beim Löschen: ${err.message || err}`,
        type: "error",
      });
    } finally {
      setRecalculatingConfig(false);
    }
  };

  // Subscribe to system updates / global changelog
  useEffect(() => {
    const unsub = listenToSystemUpdates((updates) => {
      if (updates) {
        setChangelogText(updates.text || "");
        setChangelogSavedText(updates.text || "");
        setChangelogSavedBy(updates.updatedBy || "System");
        setChangelogLastUpdated(updates.lastUpdated || "");
      }
    });
    return () => unsub();
  }, []);

  const handleSaveChangelog = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveLoading(true);
    setChangelogNotification(null);
    try {
      await saveSystemUpdates(changelogText, "Superadmin");
      setChangelogSavedText(changelogText);
      setChangelogNotification({
        text: "Das Changelog und die Systemupdates wurden erfolgreich systemweit für alle Vereinsadministratoren gespeichert.",
        type: "success",
      });
      setTimeout(() => setChangelogNotification(null), 5000);
    } catch (err: any) {
      setChangelogNotification({
        text: `Fehler beim Speichern: ${err.message || err}`,
        type: "error",
      });
    } finally {
      setSaveLoading(false);
    }
  };

  // Background Cleanup for expired Recycle Bin clubs (>30 days old)
  useEffect(() => {
    if (clubs.length === 0) return;
    const now = Date.now();
    const thirtyDaysInMs = 30 * 24 * 60 * 60 * 1000;

    clubs.forEach(async (club) => {
      if (club.geloescht === true && club.deletedAt) {
        const deletedTime = new Date(club.deletedAt).getTime();
        if (now - deletedTime >= thirtyDaysInMs) {
          console.warn(
            `Automatic permanent deletion triggered for ${club.vereinsId} (past 30 days backup-period)`,
          );
          try {
            await deleteClub(club.vereinsId);
          } catch (err) {
            console.error(
              `Failed to auto-delete expired club ${club.vereinsId}:`,
              err,
            );
          }
        }
      }
    });
  }, [clubs]);

  // Real-time listener for club members
  useEffect(() => {
    if (!selectedClubId) {
      setClubMembers([]);
      return;
    }
    const unsub = listenToUsers(selectedClubId, (usersRecord) => {
      const list = Object.values(usersRecord);
      setClubMembers(list);
    });
    return () => unsub();
  }, [selectedClubId]);

  const activeClubIdsKey = useMemo(() => {
    return clubs
      .filter(
        (c) =>
          c.vereinsId !== "super-admin" &&
          c.vereinsId !== "system" &&
          c.geloescht !== true,
      )
      .map((c) => c.vereinsId)
      .sort()
      .join(",");
  }, [clubs]);

  // Subscribe to users for ALL clubs to show member counts
  useEffect(() => {
    if (!activeClubIdsKey) {
      setUsersByClub({});
      setMembershipsByClub({});
      return;
    }

    const clubIdList = activeClubIdsKey.split(",").filter(Boolean);
    const unsubscribes: (() => void)[] = [];

    clubIdList.forEach((clubVereinsId) => {
      try {
        const unsubU = listenToUsers(clubVereinsId, (usersRec) => {
          setUsersByClub((prev) => ({
            ...prev,
            [clubVereinsId]: Object.values(usersRec),
          }));
        });
        unsubscribes.push(unsubU);

        const unsubM = listenToMemberships(clubVereinsId, (membershipsList) => {
          setMembershipsByClub((prev) => ({
            ...prev,
            [clubVereinsId]: membershipsList,
          }));
        });
        unsubscribes.push(unsubM);
      } catch (err) {
        console.error(`Error subscribing for ${clubVereinsId}:`, err);
      }
    });

    return () => {
      unsubscribes.forEach((unsub) => unsub());
    };
  }, [activeClubIdsKey]);

  // Aggregate all unique persons and all memberships across clubs
  const allPersons = useMemo(() => {
    const map = new Map<string, Person>();
    try {
      Object.values(usersByClub || {}).forEach((userList: any) => {
        if (!Array.isArray(userList)) return;
        userList.forEach((u) => {
          if (u && u.id && !map.has(u.id)) {
            map.set(u.id, u);
          }
        });
      });
    } catch (err) {
      console.error("Error aggregating allPersons:", err);
    }
    return Array.from(map.values());
  }, [usersByClub]);

  const allMemberships = useMemo(() => {
    try {
      return Object.values(membershipsByClub || {}).flat().filter(Boolean);
    } catch (err) {
      console.error("Error aggregating allMemberships:", err);
      return [];
    }
  }, [membershipsByClub]);

  // Subscribe to all league matches and global backups for SuperAdmin Purge Tab
  const [allLeagueMatches, setAllLeagueMatches] = useState<LeagueMatch[]>([]);
  const [globalBackups, setGlobalBackups] = useState<any[]>([]);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, LEAGUE_MATCHES_COLLECTION), (snap) => {
      const list: LeagueMatch[] = snap.docs.map((d) => ({ id: d.id, ...d.data() } as LeagueMatch));
      setAllLeagueMatches(list);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = listenToGlobalBackups((bList) => {
      setGlobalBackups(bList);
    });
    return () => unsub();
  }, []);

  const allSystemDuplicates = useMemo(() => {
    return findSystemDuplicates(allPersons, allMemberships, ignoredPairs);
  }, [allPersons, allMemberships, ignoredPairs]);

  const filteredDuplicates = useMemo(() => {
    let filtered = allSystemDuplicates || [];

    if (duplicateFilterLevel === "very_high") {
      filtered = filtered.filter((d) => d && d.score >= 85);
    } else if (duplicateFilterLevel === "high") {
      filtered = filtered.filter((d) => d && d.score >= 65 && d.score < 85);
    } else if (duplicateFilterLevel === "medium") {
      filtered = filtered.filter((d) => d && d.score >= 40 && d.score < 65);
    }

    if (duplicateTenantFilter !== "all") {
      filtered = filtered.filter((pair) => {
        if (!pair || !pair.personA || !pair.personB) return false;
        const msA = Array.isArray(pair.membershipsA) ? pair.membershipsA : [];
        const msB = Array.isArray(pair.membershipsB) ? pair.membershipsB : [];
        const isIntraTenant =
          msA.some((ma) => msB.some((mb) => ma && mb && ma.vereinId === mb.vereinId)) ||
          (pair.personA.vereinsId &&
            pair.personB.vereinsId &&
            pair.personA.vereinsId === pair.personB.vereinsId);
        if (duplicateTenantFilter === "intra") return isIntraTenant;
        if (duplicateTenantFilter === "cross") return !isIntraTenant;
        return true;
      });
    }

    return filtered;
  }, [allSystemDuplicates, duplicateFilterLevel, duplicateTenantFilter]);

  const ITEMS_PER_PAGE = 30;
  const totalPages = Math.ceil(filteredDuplicates.length / ITEMS_PER_PAGE) || 1;
  const paginatedDuplicates = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredDuplicates.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredDuplicates, currentPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [duplicateFilterLevel, duplicateTenantFilter]);

  const isAllPageSelected = paginatedDuplicates.length > 0 && paginatedDuplicates.every((p) => selectedPairIds.includes(p.id));
  const isAllFilteredSelected = filteredDuplicates.length > 0 && filteredDuplicates.every((p) => selectedPairIds.includes(p.id));

  const toggleSelectPair = (pairId: string) => {
    setSelectedPairIds((prev) =>
      prev.includes(pairId) ? prev.filter((id) => id !== pairId) : [...prev, pairId]
    );
  };

  const toggleSelectAllPage = () => {
    if (isAllPageSelected) {
      const pageIds = paginatedDuplicates.map((p) => p.id);
      setSelectedPairIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      const pageIds = paginatedDuplicates.map((p) => p.id);
      setSelectedPairIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const toggleSelectAllFiltered = () => {
    if (isAllFilteredSelected) {
      setSelectedPairIds([]);
    } else {
      setSelectedPairIds(filteredDuplicates.map((p) => p.id));
    }
  };

  const handleBatchMergeClick = async () => {
    const selectedPairs = filteredDuplicates.filter((p) => selectedPairIds.includes(p.id));
    if (selectedPairs.length === 0) return;

    setBatchLoading(true);
    let totalConflicts = 0;

    try {
      const conflictResults = await Promise.all(
        selectedPairs.map(async (pair) => {
          const targetId = pairMergeTargets[pair.id] || pair.personA.id;
          const sourceId = pair.personA.id === targetId ? pair.personB.id : pair.personA.id;
          const count = await checkLeagueMergeConflicts(targetId, sourceId);
          return count;
        })
      );

      totalConflicts = conflictResults.reduce((sum, c) => sum + c, 0);

      if (totalConflicts > 0) {
        setBatchConfirmData({ pairs: selectedPairs, totalConflicts });
        setBatchLoading(false);
      } else {
        await executeBatchMerge(selectedPairs);
      }
    } catch (err: any) {
      alert("Fehler bei der Konfliktprüfung: " + err.message);
      setBatchLoading(false);
    }
  };

  const executeBatchMerge = async (selectedPairs: DuplicatePair[]) => {
    setBatchLoading(true);
    setBatchProgress({
      current: 0,
      total: selectedPairs.length,
      message: "Zusammenführung wird gestartet...",
    });

    let globalOldestDate: string | null = null;
    let successCount = 0;

    for (let i = 0; i < selectedPairs.length; i++) {
      const pair = selectedPairs[i];
      const targetId = pairMergeTargets[pair.id] || pair.personA.id;
      const sourceId = pair.personA.id === targetId ? pair.personB.id : pair.personA.id;

      setBatchProgress({
        current: i + 1,
        total: selectedPairs.length,
        message: `Zusammenführung ${i + 1} von ${selectedPairs.length}: ${pair.personA.firstName} ${pair.personA.lastName} & ${pair.personB.firstName} ${pair.personB.lastName}...`,
      });

      try {
        const res = await mergePersons(targetId, sourceId, { skipRecalculation: true });
        if (res.oldestMatchDate) {
          if (!globalOldestDate || new Date(res.oldestMatchDate) < new Date(globalOldestDate)) {
            globalOldestDate = res.oldestMatchDate;
          }
        }
        successCount++;
      } catch (err: any) {
        console.error(`Fehler bei Paar ${pair.id}:`, err);
      }
    }

    if (globalOldestDate) {
      setBatchProgress({
        current: selectedPairs.length,
        total: selectedPairs.length,
        message: "Neuberechnung der Hobbyligapunktehistorie ab Stichtag...",
      });
      try {
        await recalculateLeaguePointsFrom(globalOldestDate);
      } catch (err: any) {
        console.error("Fehler bei Punkteneuberechnung:", err);
      }
    }

    const processedIds = new Set(selectedPairs.map((p) => p.id));
    setSelectedPairIds((prev) => prev.filter((id) => !processedIds.has(id)));

    setBatchProgress(null);
    setBatchLoading(false);
    alert(`${successCount} von ${selectedPairs.length} ausgewählten Personenpaaren wurden erfolgreich zusammengeführt.`);
  };

  const getMergedClubsAndRolesForPair = (pair: DuplicatePair) => {
    const clubNameMap = new Map<string, string>();
    clubs.forEach((c) => {
      const id = c.vereinsId || c.id;
      if (id) {
        clubNameMap.set(id, c.vereinsName || c.name || id);
      }
    });

    const clubRoleMap = new Map<string, string>();

    const processPerson = (p: Person, memberships?: Mitgliedschaft[]) => {
      const pRole = p.role;
      if (p.vereinsId) {
        const id = p.vereinsId;
        const r = (pRole === Role.ADMIN || (pRole as any) === "admin") ? "Admin" : "Spieler";
        if (!clubRoleMap.has(id) || r === "Admin") clubRoleMap.set(id, r);
      }
      if (Array.isArray(p.clubs)) {
        p.clubs.forEach((c: any) => {
          const id = typeof c === "string" ? c : (c.vereinsId || c.id);
          const r = (typeof c === "object" && (c.role === Role.ADMIN || c.role === "admin")) ? "Admin" : "Spieler";
          if (id) {
            if (!clubRoleMap.has(id) || r === "Admin") clubRoleMap.set(id, r);
          }
        });
      }
      if (Array.isArray(memberships)) {
        memberships.forEach((m) => {
          if (m.vereinId) {
            const r = (m.role === Role.ADMIN || (m.role as any) === "admin") ? "Admin" : "Spieler";
            if (!clubRoleMap.has(m.vereinId) || r === "Admin") clubRoleMap.set(m.vereinId, r);
          }
        });
      }
    };

    processPerson(pair.personA, pair.membershipsA);
    processPerson(pair.personB, pair.membershipsB);

    const formatted: { clubName: string; role: string; fullLabel: string }[] = [];

    clubRoleMap.forEach((roleLabel, clubId) => {
      if (clubId && clubId !== "super-admin" && clubId !== "system") {
        const name = clubNameMap.get(clubId) || clubId;
        formatted.push({
          clubName: name,
          role: roleLabel,
          fullLabel: `[${name}: ${roleLabel}]`,
        });
      }
    });

    return formatted.length > 0 ? formatted : [{ clubName: "Keine spezifischen Vereine", role: "Spieler", fullLabel: "[Keine spezifischen Vereine: Spieler]" }];
  };

  const handlePreCheckMerge = async (pair: DuplicatePair, targetId: string) => {
    setMergeLoadingId(pair.id);
    try {
      const sourceId = pair.personA.id === targetId ? pair.personB.id : pair.personA.id;
      const count = await checkLeagueMergeConflicts(targetId, sourceId);
      setMergeConfirmData({ pair, targetId, conflictCount: count });
    } catch(e: any) {
      alert("Fehler bei der Konfliktprüfung: " + e.message);
    } finally {
      setMergeLoadingId(null);
    }
  };

  const handleExecuteMerge = async (pair: DuplicatePair, targetId: string) => {
    const sourceId = pair.personA.id === targetId ? pair.personB.id : pair.personA.id;
    
    setMergeLoadingId(pair.id);

    try {
      await mergePersons(targetId, sourceId);
    } catch (err: any) {
      alert(err.message || "Fehler beim Zusammenführen der Personendatensätze.");
    } finally {
      setMergeLoadingId(null);
    }
  };

  const handleIgnorePair = async (pair: DuplicatePair) => {
    try {
      setIgnoreLoadingId(pair.id);
      await ignoreDuplicatePair(pair.personA.id, pair.personB.id);
      setIgnoredPairs(prev => {
        const pId = [pair.personA.id, pair.personB.id].sort().join("_");
        return prev.includes(pId) ? prev : [...prev, pId];
      });
    } catch (error) {
      console.error("Error ignoring duplicate pair", error);
      alert("Fehler beim Ignorieren der Dublette.");
    } finally {
      setIgnoreLoadingId(null);
    }
  };

  const handleCreateClub = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateClubError(null);
    setShowOverwriteConflict(null);

    if (!newClubForm.vereinsId || !newClubForm.vereinsName) return;

    const normalizedNewId = newClubForm.vereinsId
      .toLowerCase()
      .replace(/\s/g, "");
    if (!/^[a-zA-Z0-9\-]+$/.test(normalizedNewId)) {
      setCreateClubError(
        "Die Mandanten-ID darf nur Buchstaben, Zahlen und Bindestriche enthalten.",
      );
      return;
    }

    // Check if the club already exists (either active or soft-deleted)
    const existingClub = clubs.find((c) => c.vereinsId === normalizedNewId);
    if (existingClub) {
      if (existingClub.geloescht === true) {
        // Soft-deleted conflict! Highlight this so they can decide what to do
        setShowOverwriteConflict(existingClub);
        return;
      } else {
        // Active conflict! Block.
        setCreateClubError(
          `Die Vereins-ID '${normalizedNewId}' wird bereits aktiv von '${existingClub.clubName || existingClub.vereinsName}' verwendet.`,
        );
        return;
      }
    }

    try {
      setIsCreatingProgress(true);
      await saveClub({
        vereinsId: normalizedNewId,
        vereinsName: newClubForm.vereinsName.trim(),
        aktiv: true,
        plaetze: 2,
        enableLeague: newClubForm.enableLeague,
      });
      setShowNewClubModal(false);
      setNewClubForm({ vereinsId: "", vereinsName: "", enableLeague: false });
    } catch (err: any) {
      setCreateClubError("Fehler beim Erstellen des Vereins: " + err.message);
    } finally {
      setIsCreatingProgress(false);
    }
  };

  const handleResolveConflictRestore = async (clubId: string) => {
    try {
      setIsCreatingProgress(true);
      await restoreClub(clubId);
      if (newClubForm.vereinsName) {
        await saveClub({
          vereinsId: clubId,
          vereinsName: newClubForm.vereinsName.trim(),
          aktiv: true,
        });
      }
      setShowNewClubModal(false);
      setShowOverwriteConflict(null);
      setNewClubForm({ vereinsId: "", vereinsName: "", enableLeague: false });
    } catch (err: any) {
      setCreateClubError("Fehler bei der Wiederherstellung: " + err.message);
    } finally {
      setIsCreatingProgress(false);
    }
  };

  const handleResolveConflictOverwrite = async (clubId: string) => {
    try {
      setIsCreatingProgress(true);
      // Clean up previous subcollections completely so they are fully deleted, then recreate
      await deleteClub(clubId);
      await saveClub({
        vereinsId: clubId,
        vereinsName: newClubForm.vereinsName.trim(),
        aktiv: true,
        plaetze: 2,
      });
      setShowNewClubModal(false);
      setShowOverwriteConflict(null);
      setNewClubForm({ vereinsId: "", vereinsName: "" });
    } catch (err: any) {
      setCreateClubError("Fehler beim Überschreiben: " + err.message);
    } finally {
      setIsCreatingProgress(false);
    }
  };

  const handleMigrateId = async () => {
    setMigrationError(null);
    setMigrationSuccess(null);
    if (!editClubModalClub) return;

    const oldId = editClubModalClub.vereinsId;
    const rawNewId = newClubIdInput.trim().toLowerCase().replace(/\s/g, "");

    if (!rawNewId) {
      setMigrationError("Bitte eine neue Mandanten-ID eingeben.");
      return;
    }

    if (!/^[a-zA-Z0-9\-]+$/.test(rawNewId)) {
      setMigrationError(
        "Die ID darf nur Buchstaben, Zahlen und Bindestriche enthalten.",
      );
      return;
    }

    if (rawNewId === oldId) {
      setMigrationError("Die neue ID ist identisch mit der alten ID.");
      return;
    }

    const existing = clubs.find((c) => c.vereinsId === rawNewId);
    if (existing) {
      setMigrationError(
        `Die ID '${rawNewId}' wird bereits für einen anderen Verein verwendet (${existing.clubName || existing.vereinsName}).`,
      );
      return;
    }

    try {
      setMigrationLoading(true);
      await performClubMigration(oldId, rawNewId);
      setMigrationSuccess(
        `Vereins-ID erfolgreich von '${oldId}' nach '${rawNewId}' geändert!`,
      );
      setSelectedClubId(rawNewId);

      setTimeout(() => {
        setEditClubModalClub(null);
        setEditClubError(null);
        setMigrationSuccess(null);
      }, 2500);
    } catch (err: any) {
      setMigrationError("Fehler beim Ändern der ID: " + err.message);
    } finally {
      setMigrationLoading(false);
    }
  };

  const handleEditClub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editClubForm.vereinsName) {
      setEditClubError("Bitte einen Vereinsnamen angeben.");
      return;
    }
    try {
      await saveClub({
        vereinsId: editClubForm.vereinsId,
        vereinsName: editClubForm.vereinsName.trim(),
        aktiv:
          editClubModalClub.aktiv !== undefined
            ? editClubModalClub.aktiv
            : true,
        enableLeague: editClubForm.enableLeague,
      });
      setEditClubModalClub(null);
      setEditClubError(null);
    } catch (err: any) {
      setEditClubError("Fehler beim Speichern: " + err.message);
    }
  };

  const handleToggle = async (vereinsId: string, current: boolean) => {
    await toggleClubActive(vereinsId, !current);
  };

  const handleConfirmDelete = async (vereinsId: string) => {
    if (deleteConfirmText.toLowerCase().trim() !== "löschen") {
      setDeleteError("Bitte tippe das Wort 'löschen' exakt ein.");
      return;
    }

    const clubPlayers = (usersByClub[vereinsId] || []).filter(
      (u) => u.role !== Role.ADMIN && u.role !== Role.SUPER_ADMIN,
    );

    if (clubPlayers.length > 0) {
      setDeleteError("Löschen blockiert: Es gibt noch aktive Spieler.");
      return;
    }

    try {
      await softDeleteClub(vereinsId);
      setDeleteModalClub(null);
      setDeleteConfirmText("");
      setDeleteError(null);
    } catch (err: any) {
      setDeleteError("Fehler beim Löschen des Vereins: " + err.message);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordModalUser || !clubForReset || !resetPasswordNewPassword)
      return;
    if (resetPasswordNewPassword.length < 4) {
      setResetPasswordError("Passwort muss mindestens 4 Zeichen lang sein.");
      return;
    }
    setResetPasswordLoading(true);
    setResetPasswordError(null);
    try {
      const passwordHash = await hashPasswordApi(resetPasswordNewPassword);
      const updatedUser: User = {
        ...resetPasswordModalUser,
        password: "",
        passwordHash,
      };
      await saveUser(clubForReset, updatedUser);
      setResetPasswordModalUser(null);
      setResetPasswordNewPassword("");
      setClubForReset(null);
    } catch (err: any) {
      console.error(err);
      setResetPasswordError("Fehler beim Zurücksetzen: " + err.message);
    } finally {
      setResetPasswordLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 relative z-50 flex flex-col items-center py-6 sm:py-10 px-4 md:px-8 top-0 mt-0">
      <div className="w-full max-w-7xl bg-white shadow-xl rounded-2xl overflow-hidden border border-slate-200 p-6 md:p-8">
        {/* Header Section */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 border-b border-slate-100 pb-6 gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#e47726] flex items-center justify-center text-white shadow-sm shadow-orange-500/20 shrink-0">
              <i className="fa-solid fa-calendar-check text-lg"></i>
            </div>
            <span className="text-2xl font-black tracking-tight text-slate-900 leading-none">
              Frei<span className="text-[#e47726]">platz</span>
            </span>
          </div>
          <div className="flex items-center gap-3">
            {/* Language Switcher Toggle */}
            <div className="flex items-center bg-slate-100 border border-slate-200 rounded-xl p-0.5 shadow-xs">
              <button
                type="button"
                onClick={() => {
                  if (onLanguageChange) onLanguageChange("de");
                  else i18n.changeLanguage("de");
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                  (i18n.language || "de").startsWith("de")
                    ? "bg-[#e47726] text-white shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                title="Deutsch"
              >
                DE
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onLanguageChange) onLanguageChange("en");
                  else i18n.changeLanguage("en");
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer ${
                  (i18n.language || "").startsWith("en")
                    ? "bg-[#e47726] text-white shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
                title="English"
              >
                EN
              </button>
            </div>

            <button
              onClick={onLogout}
              className="px-3.5 py-2 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 hover:border-rose-200 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 active:scale-95 shadow-xs"
            >
              <i className="fa-solid fa-arrow-right-from-bracket text-xs"></i> {t("superadmin.logout", "Abmelden")}
            </button>
          </div>
        </div>

        {/* Tab Switch Navigation */}
        <div className="flex flex-nowrap bg-slate-100 p-1.5 rounded-xl mb-8 max-w-full overflow-x-auto whitespace-nowrap border border-slate-200 shadow-sm hide-scrollbar gap-1 sm:gap-2">
          <button
            onClick={() => setActiveTab("allgemein")}
            className={`flex-1 shrink-0 px-4 py-1.5 sm:py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "allgemein"
                ? "bg-[#e47726] text-white shadow-sm border border-[#e47726]"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-200"
            }`}
          >
            <i className="fa-solid fa-table-list text-[11px]"></i>
            {t("superadmin.tabGeneral", "Allgemein")}
          </button>
          <button
            onClick={() => setActiveTab("accounts")}
            className={`flex-1 shrink-0 px-4 py-1.5 sm:py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "accounts"
                ? "bg-[#e47726] text-white shadow-sm border border-[#e47726]"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-200"
            }`}
          >
            <i className="fa-solid fa-user-shield text-[11px]"></i>
            {t("superadmin.tabUsers", "Benutzer")}
          </button>
          <button
            onClick={() => setActiveTab("duplicates")}
            className={`flex-1 shrink-0 px-4 py-1.5 sm:py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "duplicates"
                ? "bg-[#e47726] text-white shadow-sm border border-[#e47726]"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-200"
            }`}
          >
            <i className="fa-solid fa-users text-[11px]"></i>
            {t("superadmin.tabDuplicates", "Dubletten")}
            {allSystemDuplicates.length > 0 && (
              <span className="ml-1 px-1.5 py-0.5 text-[9px] font-black rounded-full bg-amber-500 text-white">
                {allSystemDuplicates.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab("hobbyliga")}
            className={`flex-1 shrink-0 px-4 py-1.5 sm:py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "hobbyliga"
                ? "bg-[#e47726] text-white shadow-sm border border-[#e47726]"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-200"
            }`}
          >
            <i className="fa-solid fa-trophy text-[11px]"></i>
            {t("superadmin.tabLeague", "Liga")}
          </button>
          <button
            onClick={() => setActiveTab("recycle-bin")}
            className={`flex-1 shrink-0 px-4 py-1.5 sm:py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "recycle-bin"
                ? "bg-[#e47726] text-white shadow-sm border border-[#e47726]"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-200"
            }`}
          >
            <i className="fa-solid fa-trash-can text-[11px]"></i>
            {t("superadmin.tabTrash", "Papierkorb")}
          </button>

          <button
            onClick={() => setActiveTab("backup")}
            className={`flex-1 shrink-0 px-4 py-1.5 sm:py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "backup"
                ? "bg-[#e47726] text-white shadow-sm border border-[#e47726]"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-200"
            }`}
          >
            <i className="fa-solid fa-clock-rotate-left text-[11px]"></i>
            {t("superadmin.tabBackup", "Backup")}
          </button>
          <button
            onClick={() => setActiveTab("einstellungen")}
            className={`flex-1 shrink-0 px-4 py-1.5 sm:py-2 rounded-lg text-[10px] sm:text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === "einstellungen"
                ? "bg-[#e47726] text-white shadow-sm border border-[#e47726]"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-200"
            }`}
          >
            <i className="fa-solid fa-sliders text-[11px]"></i>
            {t("superadmin.tabOptions", "Einstellungen")}
          </button>
        </div>

        {/* Tab Contents */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.16, ease: "easeInOut" }}
            className="w-full"
          >
            {activeTab === "allgemein" ? (
              <div className="space-y-6">
                <SuperAdminQuotaWidget />
                <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
                  {/* Header & Description */}
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-100 pb-5">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#e47726] text-lg shrink-0">
                        <i className="fa-solid fa-table-list"></i>
                      </div>
                      <div>
                        <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">
                          {t("superadmin.clubs", "Vereine")}
                        </h2>
                        <p className="text-xs text-slate-500 font-medium leading-relaxed mt-0.5 max-w-3xl">
                          {t("superadmin.subtitle", "Globale Systemverwaltung & Mandantensteuerung")}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={() => setShowNewClubModal(true)}
                      className="px-4 py-2.5 bg-[#e47726] hover:bg-[#c8631b] text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all shadow-md active:scale-95 flex items-center gap-2 cursor-pointer shrink-0"
                    >
                      <i className="fa-solid fa-plus text-amber-200"></i>
                      {t("superadmin.newClub", "Neuer Verein")}
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                        <th className="px-6 py-4 font-black">
                          {t("superadmin.colTenantId", "Vereins-ID (Mandant)")}
                        </th>
                        <th className="px-6 py-4 font-black">
                          {t("superadmin.colDisplayName", "Anzeigename")}
                        </th>
                        <th className="px-6 py-4 font-black text-center">
                          {t("superadmin.colUsers", "Benutzer")}
                        </th>
                        <th className="px-6 py-4 font-black text-center">
                          {t("superadmin.colStatus", "Status")}
                        </th>
                        <th className="px-6 py-4 font-black text-right">
                          {t("superadmin.colActions", "Aktionen")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {clubs
                        .filter(
                          (c) =>
                            c.vereinsId !== "super-admin" &&
                            c.vereinsId !== "system" &&
                            c.geloescht !== true,
                        )
                        .map((club) => {
                          return (
                            <tr
                              key={club.vereinsId}
                              className="hover:bg-slate-50/50 transition-colors"
                            >
                              <td className="px-6 py-4 font-mono text-slate-600 font-bold">
                                {club.vereinsId}
                              </td>
                              <td className="px-6 py-4 font-medium text-slate-800">
                                <span>{club.clubName}</span>
                              </td>
                              <td className="px-6 py-4 text-center font-bold text-slate-600">
                                {usersByClub[club.vereinsId]?.length || 0}
                              </td>
                              <td className="px-6 py-4 text-center">
                                <span
                                  className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider ${club.aktiv ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}
                                >
                                  {club.aktiv ? t("superadmin.active", "Aktiv") : t("superadmin.locked", "Gesperrt")}
                                </span>
                              </td>
                              <td className="px-6 py-4 text-right space-x-2">
                                <button
                                  onClick={() =>
                                    window.open(`/${club.vereinsId}#login`, "_blank")
                                  }
                                  className="text-slate-400 hover:text-[var(--color-accent)] transition-colors p-1.5 cursor-pointer"
                                  title={t("superadmin.loginPageTooltip", "Anmeldeseite aufrufen")}
                                >
                                  <i className="fa-solid fa-arrow-up-right-from-square"></i>
                                </button>
                                <button
                                  onClick={() => {
                                    setEditClubModalClub(club);
                                    setEditClubForm({
                                      vereinsId: club.vereinsId,
                                      vereinsName:
                                        club.clubName || club.vereinsName || "",
                                      enableLeague: club.modules?.league === true,
                                    });
                                    setEditClubError(null);
                                  }}
                                  className="text-slate-400 hover:text-blue-600 transition-colors p-1.5 cursor-pointer"
                                  title={t("superadmin.editTooltip", "Bearbeiten")}
                                >
                                  <i className="fa-solid fa-pen-to-square"></i>
                                </button>
                                <button
                                  onClick={() =>
                                    handleToggle(club.vereinsId, club.aktiv)
                                  }
                                  className="text-slate-400 hover:text-slate-700 transition-colors p-1.5 cursor-pointer"
                                  title={club.aktiv ? t("superadmin.lockTooltip", "Sperren") : t("superadmin.unlockTooltip", "Aktivieren")}
                                >
                                  <i
                                    className={`fa-solid ${club.aktiv ? "fa-ban text-amber-500" : "fa-check text-emerald-500"}`}
                                  ></i>
                                </button>
                                <button
                                  onClick={() => {
                                    setDeleteModalClub(club);
                                    setDeleteConfirmText("");
                                    setDeleteError(null);
                                  }}
                                  className="text-slate-400 hover:text-rose-500 transition-colors p-1.5 mr-2 cursor-pointer"
                                  title={t("superadmin.deleteTooltip", "Löschen")}
                                >
                                  <i className="fa-solid fa-trash-can"></i>
                                </button>
                                {onLoginAs && (
                                  <button
                                    onClick={() => {
                                      onLoginAs({
                                        id: `temp-admin-${club.vereinsId}`,
                                        name: "systemadmin",
                                        klarname: "Systemadmin",
                                        role: Role.ADMIN,
                                        hauptAdmin: true,
                                        vereinsId: club.vereinsId,
                                        createdAt: new Date().toISOString(),
                                      });
                                    }}
                                    className="bg-emerald-50 hover:bg-emerald-600 hover:text-white text-[#117154] font-black text-[10px] uppercase px-2.5 py-1.5 rounded-xl border border-emerald-200/80 transition-all duration-200 active:scale-95 inline-flex items-center gap-1 cursor-pointer shadow-xs"
                                    title={t("superadmin.directAccessTooltip", "Direkt auf diesen Mandanten aufschalten (Direct Tenant Access)")}
                                  >
                                    <i className="fa-solid fa-right-to-bracket text-[10px]"></i>
                                    {t("superadmin.directAccess", "Aufschalten")}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      {clubs.filter(
                        (c) =>
                          c.vereinsId !== "super-admin" &&
                          c.vereinsId !== "system" &&
                          c.geloescht !== true,
                      ).length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className="px-6 py-8 text-center text-slate-400 font-medium"
                          >
                            {t("superadmin.noClubsFound", "Keine Vereine angelegt.")}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
            ) : activeTab === "backup" ? (
              <div className="bg-white rounded-2xl border-2 border-slate-200 p-6 shadow-sm">
                <ClubBackupsPanel />
              </div>
            ) : activeTab === "recycle-bin" ? (
              /* RECYCLE BIN PANEL */
              <div className="space-y-6 font-sans">
                <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
                  {/* Header & Policy */}
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-100 pb-5">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#e47726] text-lg shrink-0">
                        <i className="fa-solid fa-trash-can"></i>
                      </div>
                      <div>
                        <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">
                          {t("superadmin.trashPolicyTitle", "Papierkorbrichtlinie")}
                        </h2>
                        <p className="text-xs text-slate-500 font-medium leading-relaxed mt-0.5 max-w-3xl">
                          {t("superadmin.trashPolicyP1", "Hier aufgelistete Vereine wurden soft-gelöscht. Sie bleiben exakt 30 Tage lang als Sicherheitsbackup gespeichert, um bei Fehlern eine schnelle Wiederherstellung zu ermöglichen.")}{" "}
                          {t("superadmin.trashPolicyP2", "Nach Ablauf der 30 Tage wird der Verein mitsamt allen Einstellungen, Mitgliedern und historischen Verläufen automatisch und endgültig gelöscht.")}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-sm bg-white">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                          <th className="px-6 py-4 font-black">{t("superadmin.colTenantId", "Vereins-ID")}</th>
                          <th className="px-6 py-4 font-black">{t("superadmin.colDisplayName", "Anzeigename")}</th>
                          <th className="px-6 py-4 font-black">{t("superadmin.colDeletedAt", "Gelöscht am")}</th>
                          <th className="px-6 py-4 font-black text-center">
                            {t("superadmin.colRemainingDays", "Frist verbleibend")}
                          </th>
                          <th className="px-6 py-4 font-black text-right">
                            {t("superadmin.colActions", "Aktionen")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {clubs
                          .filter((c) => c.geloescht === true)
                          .map((club) => {
                            const daysElapsed = club.deletedAt
                              ? (Date.now() -
                                  new Date(club.deletedAt).getTime()) /
                                (1000 * 60 * 60 * 24)
                              : 0;
                            const daysRemaining = Math.max(
                              1,
                              30 - Math.ceil(daysElapsed),
                            );

                            return (
                              <tr
                                key={club.vereinsId}
                                className="hover:bg-slate-50/50 transition-colors"
                              >
                                <td className="px-6 py-4 font-mono text-slate-600 font-bold">
                                  {club.vereinsId}
                                </td>
                                <td className="px-6 py-4 font-medium text-slate-800">
                                  {club.clubName}
                                </td>
                                <td className="px-6 py-4 text-slate-500 font-medium font-mono whitespace-nowrap">
                                  {club.deletedAt
                                    ? new Date(club.deletedAt).toLocaleString(
                                        i18n.language.startsWith("en") ? "en-US" : "de-DE",
                                        {
                                          day: "2-digit",
                                          month: "2-digit",
                                          year: "numeric",
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        },
                                      )
                                    : "-"}
                                </td>
                                <td className="px-6 py-4 text-center">
                                  <span className="px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider bg-rose-50 border border-rose-100 text-rose-700 inline-block font-sans">
                                    {daysRemaining}{" "}
                                    {daysRemaining === 1 ? t("superadmin.day", "Tag") : t("superadmin.days", "Tage")} {t("superadmin.daysRemaining", "übrig")}
                                  </span>
                                </td>
                                <td className="px-6 py-4 text-right whitespace-nowrap">
                                  {confirmDeleteId === club.vereinsId ? (
                                    <div className="inline-flex items-center gap-1.5 justify-end">
                                      <span className="text-[10px] font-bold text-rose-600 uppercase">
                                        {t("superadmin.confirmPermanentDelete", "Sicher? Daten gehen verloren!")}
                                      </span>
                                      <button
                                        disabled={isDeletingPermanently}
                                        onClick={async () => {
                                          try {
                                            setIsDeletingPermanently(true);
                                            await deleteClub(club.vereinsId);
                                            setConfirmDeleteId(null);
                                          } catch (err: any) {
                                            alert(
                                              "Fehler beim endgültigen Löschen: " +
                                                err.message,
                                            );
                                          } finally {
                                            setIsDeletingPermanently(false);
                                          }
                                        }}
                                        className="bg-[#b7092c] hover:bg-[#8f041b] disabled:opacity-50 text-white px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer inline-flex items-center gap-1 animate-pulse"
                                      >
                                        <i className="fa-solid fa-fire text-[10px]"></i>
                                        {isDeletingPermanently
                                          ? "..."
                                          : t("common.yes", "Ja")}
                                      </button>
                                      <button
                                        disabled={isDeletingPermanently}
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all border border-slate-200 cursor-pointer"
                                      >
                                        {t("common.no", "Nein")}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center gap-2 justify-end">
                                      <button
                                        onClick={async () => {
                                          try {
                                            await restoreClub(club.vereinsId);
                                          } catch (err: any) {
                                            alert(
                                              "Fehler beim Wiederherstellen des Vereins: " +
                                                err.message,
                                            );
                                          }
                                        }}
                                        className="bg-[#e47726] hover:bg-[#c8631b] text-white px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-95 border border-[#e47726] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                      >
                                        <i className="fa-solid fa-rotate-left"></i>
                                        {t("superadmin.restore", "Wiederherstellen")}
                                      </button>
                                      <button
                                        onClick={() =>
                                          setConfirmDeleteId(club.vereinsId)
                                        }
                                        className="bg-rose-50 hover:bg-rose-100 text-rose-700 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all border border-rose-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                        title={t("superadmin.deletePermanently", "Endgültig löschen")}
                                      >
                                        <i className="fa-solid fa-trash-can"></i>
                                        {t("superadmin.deletePermanently", "Endgültig löschen")}
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        {clubs.filter((c) => c.geloescht === true).length ===
                          0 && (
                          <tr>
                            <td
                              colSpan={5}
                              className="px-6 py-12 text-center text-slate-400 font-semibold font-sans"
                            >
                              {t("superadmin.trashEmpty", "Der Papierkorb ist leer. Keine gelöschten Vereine vorhanden.")}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : activeTab === "duplicates" ? (
              /* DUBLETTENERKENNUNG UND ZUSAMMENFÜHRUNG (SUPER-ADMIN ONLY) */
              <div className="space-y-6 font-sans">
                <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
                  {/* Header & Filters */}
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-200 pb-5">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#e47726] text-lg shrink-0">
                        <i className="fa-solid fa-users"></i>
                      </div>
                      <div>
                        <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">
                          {t("superadmin.duplicatesTitle", "Dublettenerkennung")}
                        </h2>
                        <p className="text-xs text-slate-500 font-medium leading-relaxed mt-0.5 max-w-3xl">
                          {t("superadmin.duplicatesSubtitle", "Systemweite Analyse zur Identifikation mehrfach angelegter Personen. Vereine verwalten nur Mitgliedschaften. Als Superadmin kannst du identische Personen manuell zusammenführen.")}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 shrink-0">
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                          {t("superadmin.relevance", "Relevanz:")}
                        </label>
                        <select
                          value={duplicateFilterLevel}
                          onChange={(e) => setDuplicateFilterLevel(e.target.value)}
                          className="bg-white border-2 border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-[#e47726] font-sans font-medium"
                        >
                          <option value="all">{t("superadmin.allRelevanceLevels", "Alle Relevanzstufen")} ({allSystemDuplicates.length})</option>
                          <option value="very_high">{t("superadmin.veryHighMatch", "Sehr hohe Übereinstimmung (≥85%)")}</option>
                          <option value="high">{t("superadmin.highMatch", "Hohe Übereinstimmung (65-84%)")}</option>
                          <option value="medium">{t("superadmin.mediumMatch", "Mittlere Übereinstimmung (40-64%)")}</option>
                        </select>
                      </div>
                      
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                          {t("superadmin.type", "Typ:")}
                        </label>
                        <select
                          value={duplicateTenantFilter}
                          onChange={(e) => setDuplicateTenantFilter(e.target.value as "all" | "intra" | "cross")}
                          className="bg-white border-2 border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-[#e47726] font-sans font-medium"
                        >
                          <option value="all">{t("superadmin.allTypes", "Alle Typen")}</option>
                          <option value="intra">{t("superadmin.intraTenant", "Intra-Tenant (Selber Verein)")}</option>
                          <option value="cross">{t("superadmin.crossTenant", "Cross-Tenant (Unterschiedl. Vereine)")}</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Batch Selection & Pagination Info Bar */}
                  {filteredDuplicates.length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-700">
                        <span className="bg-white text-slate-800 px-3 py-1 rounded-lg border border-slate-200 shadow-2xs">
                          <i className="fa-solid fa-list-ol mr-1.5 text-slate-400"></i>
                          {t("superadmin.filteredCount", "Gefiltert:")} <strong>{filteredDuplicates.length}</strong> {t("superadmin.of", "von")} <strong>{allSystemDuplicates.length}</strong> {t("superadmin.ofPairs", "Paarungen")}
                        </span>
                        <span className="bg-orange-50 text-orange-800 px-3 py-1 rounded-lg border border-orange-200">
                          <i className="fa-solid fa-eye mr-1.5 text-[#e47726]"></i>
                          {t("superadmin.showing", "Anzeige:")} <strong>{(currentPage - 1) * 30 + 1} - {Math.min(currentPage * 30, filteredDuplicates.length)}</strong> ({t("superadmin.pageOf", "Seite")} {currentPage} {t("superadmin.of", "von")} {totalPages})
                        </span>
                        {selectedPairIds.length > 0 && (
                          <span className="bg-purple-50 text-purple-800 px-3 py-1 rounded-lg border border-purple-200 font-black">
                            <i className="fa-solid fa-check-square mr-1.5 text-purple-600"></i>
                            {t("superadmin.selectedCount", "{count} ausgewählt").replace("{count}", String(selectedPairIds.length))}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={toggleSelectAllPage}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold border bg-white border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shadow-2xs"
                        >
                          {isAllPageSelected ? t("superadmin.deselectPage", "Seite abwählen") : t("superadmin.selectPage", "Diese Seite auswählen (30)")}
                        </button>
                        <button
                          onClick={toggleSelectAllFiltered}
                          className="px-3 py-1.5 rounded-xl text-xs font-bold border bg-white border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shadow-2xs"
                        >
                          {isAllFilteredSelected ? t("superadmin.deselectAllFiltered", "Alle abwählen") : `${t("superadmin.selectAllFiltered", "Alle gefilterten auswählen")} (${filteredDuplicates.length})`}
                        </button>

                        {selectedPairIds.length > 0 && (
                          <button
                            onClick={handleBatchMergeClick}
                            disabled={batchLoading}
                            className="bg-[#e47726] hover:bg-[#c8631b] disabled:opacity-50 text-white px-4 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center gap-2 cursor-pointer border border-[#e47726]"
                          >
                            {batchLoading ? (
                              <i className="fa-solid fa-circle-notch fa-spin"></i>
                            ) : (
                              <i className="fa-solid fa-layer-group"></i>
                            )}
                            {t("superadmin.batchMergeBtn", "Auswahl zusammenführen")} ({selectedPairIds.length})
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Batch Progress Bar Indicator */}
                  {batchProgress && (
                    <div className="bg-white border-2 border-orange-200/80 rounded-2xl p-5 shadow-sm space-y-3 animate-in fade-in duration-200">
                      <div className="flex justify-between items-center text-xs font-black uppercase tracking-wider">
                        <span className="flex items-center gap-2 text-[#e47726]">
                          <i className="fa-solid fa-spinner fa-spin text-sm"></i>
                          {t("superadmin.batchProcessingRunning", "Stapelverarbeitung läuft...")}
                        </span>
                        <span className="font-mono text-slate-700 text-xs font-bold bg-orange-50/80 px-2.5 py-1 rounded-lg border border-orange-200/60 shadow-2xs">
                          {batchProgress.current} / {batchProgress.total} ({Math.round((batchProgress.current / batchProgress.total) * 100)}%)
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden border border-slate-200/80 p-0.5">
                        <div
                          className="bg-[#e47726] h-full rounded-full transition-all duration-300 shadow-xs"
                          style={{ width: `${Math.max(5, (batchProgress.current / batchProgress.total) * 100)}%` }}
                        ></div>
                      </div>
                      <p className="text-xs text-slate-600 font-medium leading-relaxed flex items-center gap-2">
                        <i className="fa-solid fa-gear fa-spin text-slate-400 text-[10px]"></i>
                        {batchProgress.message}
                      </p>
                    </div>
                  )}

                  {filteredDuplicates.length === 0 ? (
                    <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-10 text-center space-y-3">
                      <div className="w-12 h-12 bg-orange-50 text-[#e47726] rounded-2xl flex items-center justify-center mx-auto text-xl">
                        <i className="fa-solid fa-user-check"></i>
                      </div>
                      <h3 className="text-sm font-bold text-slate-700">{t("superadmin.noDuplicatesFound", "Keine potentiellen Dubletten gefunden")}</h3>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        {t("superadmin.duplicatesEmptyDesc", "Alle aktuell registrierten Personen weisen eindeutige Stammdaten auf.")}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {paginatedDuplicates.map((pair) => {
                        const isSelected = selectedPairIds.includes(pair.id);
                        const levelColor =
                          pair.score >= 85
                            ? "bg-rose-100 text-rose-800 border-rose-200"
                            : pair.score >= 65
                            ? "bg-amber-100 text-amber-800 border-amber-200"
                            : "bg-blue-100 text-blue-800 border-blue-200";

                        const isIntraTenant = pair.membershipsA.some(ma => pair.membershipsB.some(mb => ma.vereinId === mb.vereinId)) || (pair.personA.vereinsId && pair.personB.vereinsId && pair.personA.vereinsId === pair.personB.vereinsId);

                        return (
                          <div
                            key={pair.id}
                            className={`bg-white border-2 rounded-2xl p-5 shadow-sm space-y-4 transition-all ${
                              isSelected ? "border-[#e47726] ring-2 ring-orange-500/20 bg-orange-50/10" : "border-slate-200 hover:border-slate-300"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                              <div className="flex items-center gap-3">
                                {/* Checkbox for pair */}
                                <label
                                  onClick={(e) => e.stopPropagation()}
                                  className={`flex items-center gap-2 px-3 py-1 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                                    isSelected
                                      ? "bg-[#e47726] text-white border-[#e47726]"
                                      : "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleSelectPair(pair.id)}
                                    className="w-4 h-4 accent-[#e47726] rounded cursor-pointer font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                                  />
                                  <span>{isSelected ? t("superadmin.selectedBadge", "Ausgewählt") : t("superadmin.selectPair", "Auswählen")}</span>
                                </label>

                                <span className={`px-3 py-1 rounded-full text-xs font-black uppercase border ${levelColor}`}>
                                  {pair.level} ({pair.score}%)
                                </span>
                                {isIntraTenant ? (
                                  <span className="px-3 py-1 rounded-full text-xs font-black uppercase border bg-purple-100 text-purple-800 border-purple-200" title={t("superadmin.intraTenantTitle", "Beide Profile sind mindestens in einem identischen Verein registriert.")}>
                                    <i className="fa-solid fa-house-user mr-1"></i> {t("superadmin.intraTenantBadge", "Intra-Tenant")}
                                  </span>
                                ) : (
                                  <span className="px-3 py-1 rounded-full text-xs font-black uppercase border bg-slate-100 text-slate-800 border-slate-200" title={t("superadmin.crossTenantTitle", "Profile stammen aus vollkommen unterschiedlichen Vereinen.")}>
                                    <i className="fa-solid fa-globe mr-1"></i> {t("superadmin.crossTenantBadge", "Cross-Tenant")}
                                  </span>
                                )}
                                <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500">
                                  <span>{t("superadmin.criteriaPrefix", "Übereinstimmende Kriterien:")}</span>
                                  {pair.matchedFields.map((f, idx) => (
                                    <span key={idx} className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-bold text-[10px]">
                                      {f}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleIgnorePair(pair)}
                                  disabled={ignoreLoadingId === pair.id || batchLoading}
                                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-sm active:scale-95 border border-slate-200 flex items-center gap-2 cursor-pointer disabled:opacity-50"
                                >
                                  {ignoreLoadingId === pair.id ? (
                                    <i className="fa-solid fa-spinner fa-spin"></i>
                                  ) : (
                                    <i className="fa-solid fa-eye-slash"></i>
                                  )}
                                  {t("superadmin.notADuplicate", "Kein Duplikat")}
                                </button>
                                <button
                                  disabled={mergeLoadingId === pair.id || batchLoading}
                                  onClick={() => handlePreCheckMerge(pair, pairMergeTargets[pair.id] || pair.personA.id)}
                                  className="bg-[#e47726] hover:bg-[#c8631b] disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-95 border border-[#e47726] flex items-center gap-2 cursor-pointer"
                                >
                                  {mergeLoadingId === pair.id ? (
                                    <i className="fa-solid fa-circle-notch fa-spin"></i>
                                  ) : (
                                    <i className="fa-solid fa-code-merge"></i>
                                  )}
                                  {t("superadmin.mergePersons", "Personen zusammenführen")}
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                              {/* Person A */}
                              <div 
                                className={`rounded-xl p-4 border-2 transition-all cursor-pointer ${
                                  (pairMergeTargets[pair.id] || pair.personA.id) === pair.personA.id
                                    ? "bg-orange-50/40 border-[#e47726] shadow-sm"
                                    : "bg-slate-50 border-slate-200 hover:border-slate-300"
                                }`}
                                onClick={() => setPairMergeTargets(prev => ({ ...prev, [pair.id]: pair.personA.id }))}
                              >
                                <div className="flex items-center justify-between font-bold text-slate-700 border-b border-slate-200/60 pb-2 mb-2">
                                  <div className="flex items-center gap-2">
                                    <input className="w-4 h-4 accent-[#e47726] font-sans font-medium"
                                      type="radio"
                                      checked={(pairMergeTargets[pair.id] || pair.personA.id) === pair.personA.id}
                                      onChange={() => setPairMergeTargets(prev => ({ ...prev, [pair.id]: pair.personA.id }))}
                                    />
                                    <span className="text-slate-900 font-black text-sm">
                                      {pair.personA.firstName} {pair.personA.lastName}
                                    </span>
                                  </div>
                                  <span className="font-mono text-[10px] bg-slate-200 text-slate-600 px-2 py-0.5 rounded">
                                    ID: {pair.personA.id}
                                  </span>
                                </div>
                                <div className="space-y-1 text-slate-600">
                                  <p><strong>{t("superadmin.emailLabel", "E-Mail:")}</strong> {pair.personA.is_placeholder_email || (pair.personA.email && pair.personA.email.startsWith("no-email.") && pair.personA.email.endsWith("@internal.app")) ? t("superadmin.noEmailProvided", "[Keine E-Mail hinterlegt]") : (pair.personA.email || t("superadmin.noEmailProvided", "[Keine E-Mail hinterlegt]"))}</p>
                                  <p><strong>{t("superadmin.phoneLabel", "Telefon:")}</strong> {pair.personA.phone || t("superadmin.noPhoneProvided", "(Keine)")}</p>
                                  <p><strong>{t("superadmin.genderLabel", "Geschlecht:")}</strong> {pair.personA.gender === "w" ? t("superadmin.genderWomen", "Damen") : t("superadmin.genderMen", "Herren")}</p>
                                  <p>
                                    <strong>{t("superadmin.clubMembershipsLabel", "Mitglied in Vereinen:")}</strong>{" "}
                                    {pair.membershipsA.length > 0
                                      ? pair.membershipsA.map((m) => m.vereinId).join(", ")
                                      : pair.personA.vereinsId || "-"}
                                  </p>
                                </div>
                              </div>

                              {/* Person B */}
                              <div 
                                className={`rounded-xl p-4 border-2 transition-all cursor-pointer ${
                                  (pairMergeTargets[pair.id] || pair.personA.id) === pair.personB.id
                                    ? "bg-orange-50/40 border-[#e47726] shadow-sm"
                                    : "bg-slate-50 border-slate-200 hover:border-slate-300"
                                }`}
                                onClick={() => setPairMergeTargets(prev => ({ ...prev, [pair.id]: pair.personB.id }))}
                              >
                                <div className="flex items-center justify-between font-bold text-slate-700 border-b border-slate-200/60 pb-2 mb-2">
                                  <div className="flex items-center gap-2">
                                    <input className="w-4 h-4 accent-[#e47726] font-sans font-medium"
                                      type="radio"
                                      checked={(pairMergeTargets[pair.id] || pair.personA.id) === pair.personB.id}
                                      onChange={() => setPairMergeTargets(prev => ({ ...prev, [pair.id]: pair.personB.id }))}
                                    />
                                    <span className="text-slate-900 font-black text-sm">
                                      {pair.personB.firstName} {pair.personB.lastName}
                                    </span>
                                  </div>
                                  <span className="font-mono text-[10px] bg-slate-200 text-slate-600 px-2 py-0.5 rounded">
                                    ID: {pair.personB.id}
                                  </span>
                                </div>
                                <div className="space-y-1 text-slate-600">
                                  <p><strong>{t("superadmin.emailLabel", "E-Mail:")}</strong> {pair.personB.is_placeholder_email || (pair.personB.email && pair.personB.email.startsWith("no-email.") && pair.personB.email.endsWith("@internal.app")) ? t("superadmin.noEmailProvided", "[Keine E-Mail hinterlegt]") : (pair.personB.email || t("superadmin.noEmailProvided", "[Keine E-Mail hinterlegt]"))}</p>
                                  <p><strong>{t("superadmin.phoneLabel", "Telefon:")}</strong> {pair.personB.phone || t("superadmin.noPhoneProvided", "(Keine)")}</p>
                                  <p><strong>{t("superadmin.genderLabel", "Geschlecht:")}</strong> {pair.personB.gender === "w" ? t("superadmin.genderWomen", "Damen") : t("superadmin.genderMen", "Herren")}</p>
                                  <p>
                                    <strong>{t("superadmin.clubMembershipsLabel", "Mitglied in Vereinen:")}</strong>{" "}
                                    {pair.membershipsB.length > 0
                                      ? pair.membershipsB.map((m) => m.vereinId).join(", ")
                                      : pair.personB.vereinsId || "-"}
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {/* Pagination Controls */}
                      {totalPages > 1 && (
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-slate-200 pt-4 mt-6">
                          <button
                            disabled={currentPage === 1}
                            onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                            className="w-full sm:w-auto px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:hover:bg-white cursor-pointer shadow-sm flex items-center justify-center gap-2"
                          >
                            <i className="fa-solid fa-chevron-left"></i> {t("superadmin.previous30", "Vorherige 30")}
                          </button>
                          <span className="text-xs font-bold text-slate-600">
                            {t("superadmin.pageOf", "Seite")} {currentPage} {t("superadmin.of", "von")} {totalPages} ({filteredDuplicates.length} {t("superadmin.ofPairs", "Paarungen")})
                          </span>
                          <button
                            disabled={currentPage === totalPages}
                            onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                            className="w-full sm:w-auto px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:hover:bg-white cursor-pointer shadow-sm flex items-center justify-center gap-2"
                          >
                            {t("superadmin.next30", "Nächste 30")} <i className="fa-solid fa-chevron-right"></i>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            
            ) : activeTab === "hobbyliga" ? (
              /* HOBBYLIGA-EINSTELLUNGEN (SUPER-ADMIN EFFECTIVE DATE HISTORISIERUNG & DYNAMISCHE LIGEN) */
              <div className="space-y-6 font-sans">
                {/* 1. LIGEN & KATEGORIEN VERWALTEN (CRUD SEKTION) */}
                <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#e47726] text-lg shrink-0">
                        <i className="fa-solid fa-layer-group"></i>
                      </div>
                      <div>
                        <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">
                          {t("superadmin.manageCategoriesTitle", "Ligen verwalten")}
                        </h2>
                        <p className="text-xs text-slate-500 font-medium leading-relaxed mt-0.5 max-w-3xl">
                          {t("superadmin.manageCategoriesDesc", "Erstelle und verwalte die Wettbewerbskategorien der vereinsübergreifenden Hobbyliga (z.B. Herren, Damen). Ligen können nur inaktiviert werden, um historische Matches nicht zu beschädigen.")}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleOpenNewLeagueModal}
                      className="px-4 py-2.5 bg-[#e47726] hover:bg-[#c8631b] text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center gap-2 cursor-pointer shrink-0"
                    >
                      <i className="fa-solid fa-plus"></i>
                      {t("superadmin.newLeagueBtn", "Neue Liga anlegen")}
                    </button>
                  </div>

                  {/* League Notification Banner */}
                  {leagueNotification && (
                    <div
                      className={`p-3.5 rounded-xl text-xs font-bold border flex items-center gap-2 ${
                        leagueNotification.type === "success"
                          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                          : "bg-rose-50 text-rose-800 border-rose-200"
                      }`}
                    >
                      <i
                        className={`fa-solid ${
                          leagueNotification.type === "success"
                            ? "fa-circle-check text-emerald-600"
                            : "fa-triangle-exclamation text-rose-600"
                        }`}
                      ></i>
                      <span>{leagueNotification.text}</span>
                    </div>
                  )}

                  {/* Waterfall Rule Explanation Banner */}
                  <div className="p-3.5 bg-orange-50/50 border border-orange-200 rounded-xl text-xs flex items-start gap-3 text-slate-800">
                    <div className="w-6 h-6 rounded-lg bg-orange-100 border border-orange-300 flex items-center justify-center text-[#e47726] text-xs shrink-0 mt-0.5">
                      <i className="fa-solid fa-water"></i>
                    </div>
                    <div className="flex-1">
                      <span className="font-black text-slate-900 block text-xs">
                        {t("superadmin.waterfallExplanationTitle", "Waterfallevaluierung & Priorität (First Match Wins)")}
                      </span>
                      <p className="mt-0.5 text-[11px] text-slate-600 leading-relaxed font-medium">
                        {t("superadmin.waterfallExplanationText", "Die Reihenfolge der Ligen (von oben nach unten) entscheidet über die automatische Spielerzuordnung. Jeder Spieler fällt in die erste aktive Liga, für deren Kriterien (Geschlecht/Zielgruppe) er berechtigt ist. Nutze die Pfeiltasten (▲ / ▼), um die Rangfolge festzulegen.")}
                      </p>
                    </div>
                  </div>

                  {/* Filter Pills */}
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold">
                      <button
                        type="button"
                        onClick={() => setLeagueStatusFilter("all")}
                        className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                          leagueStatusFilter === "all"
                            ? "bg-white text-slate-900 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {t("superadmin.filterAll", "Alle")} ({dynamicLeagues.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeagueStatusFilter("active")}
                        className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                          leagueStatusFilter === "active"
                            ? "bg-white text-emerald-700 shadow-2xs"
                            : "text-slate-600 hover:text-emerald-700"
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        {t("superadmin.filterActive", "Aktiv")} ({dynamicLeagues.filter(l => l.active).length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setLeagueStatusFilter("inactive")}
                        className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                          leagueStatusFilter === "inactive"
                            ? "bg-white text-slate-700 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                        {t("superadmin.filterInactive", "Inaktiv / Archiviert")} ({dynamicLeagues.filter(l => !l.active).length})
                      </button>
                    </div>
                  </div>

                  {/* Ligentisch / Cards */}
                  {dynamicLeaguesLoading ? (
                    <div className="py-8 text-center text-slate-400 font-bold flex flex-col items-center gap-2">
                      <i className="fa-solid fa-circle-notch fa-spin text-lg text-[#e47726]"></i>
                      <span className="text-xs">{t("superadmin.loadingLeagues", "Lade Ligen...")}</span>
                    </div>
                  ) : dynamicLeagues.length === 0 ? (
                    <div className="py-8 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs font-medium">
                      {t("superadmin.noLeaguesFound", "Keine Ligen vorhanden. Klicke auf \"+ Neue Liga anlegen\".")}
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full text-left border-collapse table-fixed min-w-[1050px]">
                        <thead>
                          <tr className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider border-b border-slate-200">
                            <th className="h-8 px-3 py-1.5 text-center w-[70px] font-sans font-medium">{t("superadmin.colPriority", "Priorität")}</th>
                            <th className="px-5 py-3.5 font-black w-[15%]">{t("superadmin.colLeagueName", "Ligenname")}</th>
                            <th className="px-5 py-3.5 font-black w-[15%]">{t("superadmin.colEligibility", "Berechtigung")}</th>
                            <th className="px-5 py-3.5 font-black w-[20%]">{t("superadmin.colDescription", "Beschreibung")}</th>
                            <th className="h-8 px-3 py-1.5 text-center w-[8%] font-sans font-medium">{t("superadmin.colMatchesCount", "Spiele")}</th>
                            <th className="px-5 py-3.5 font-black text-center w-[10%]">{t("superadmin.colStatusBadge", "Status")}</th>
                            <th className="px-5 py-3.5 font-black text-right">{t("superadmin.backup.colActions", "Aktionen")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs font-semibold text-slate-700">
                          {dynamicLeagues
                            .filter((league) => {
                              if (leagueStatusFilter === "active") return league.active;
                              if (leagueStatusFilter === "inactive") return !league.active;
                              return true;
                            })
                            .map((league, idx) => {
                            const originalIdx = dynamicLeagues.findIndex(l => l.id === league.id);
                            const mCount = leagueMatchCounts[league.id] || 0;
                            const canDelete = mCount === 0;

                            return (
                            <tr key={league.id} className="hover:bg-slate-50/70 transition-colors">
                              {/* 1. Priorität / Reordering Arrows */}
                              <td className="px-4 py-4 text-center">
                                <div className="flex items-center justify-center gap-1.5">
                                  <span className="w-6 h-6 rounded-md bg-slate-100 border border-slate-200 text-[11px] font-black text-slate-700 flex items-center justify-center">
                                    #{originalIdx + 1}
                                  </span>
                                  <div className="flex flex-col gap-0.5">
                                    <button
                                      type="button"
                                      disabled={originalIdx === 0}
                                      onClick={() => handleMoveLeagueOrder(originalIdx, "up")}
                                      title="Priorität nach oben verschieben"
                                      className="w-5 h-5 rounded bg-slate-100 hover:bg-[#e47726] hover:text-white disabled:opacity-30 disabled:hover:bg-slate-100 disabled:hover:text-slate-700 text-slate-700 flex items-center justify-center text-[9px] transition-colors cursor-pointer disabled:cursor-not-allowed"
                                    >
                                      <i className="fa-solid fa-chevron-up"></i>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={originalIdx === dynamicLeagues.length - 1}
                                      onClick={() => handleMoveLeagueOrder(originalIdx, "down")}
                                      title="Priorität nach unten verschieben"
                                      className="w-5 h-5 rounded bg-slate-100 hover:bg-[#e47726] hover:text-white disabled:opacity-30 disabled:hover:bg-slate-100 disabled:hover:text-slate-700 text-slate-700 flex items-center justify-center text-[9px] transition-colors cursor-pointer disabled:cursor-not-allowed"
                                    >
                                      <i className="fa-solid fa-chevron-down"></i>
                                    </button>
                                  </div>
                                </div>
                              </td>

                              {/* 2. Ligenname */}
                              <td className="px-5 py-4 font-bold truncate">
                                <span className="text-slate-900 font-black text-sm block truncate" title={league.name}>
                                  {league.name}
                                </span>
                              </td>

                              {/* 3. Berechtigung */}
                              <td className="px-5 py-4 truncate" title={(() => {
                                const genders = league.allowedGenders;
                                const hasM = genders?.includes("m");
                                const hasW = genders?.includes("w");
                                const hasU = genders?.includes("u");
                                let genderText = "Offen";
                                if (genders && genders.length > 0) {
                                  if ((hasM && hasW) || hasU || genders.length >= 3) genderText = "Offen";
                                  else if (hasM && !hasW) genderText = "Herren";
                                  else if (hasW && !hasM) genderText = "Damen";
                                }
                                let ageText = "Alle Alter";
                                if (typeof league.minAge === "number" && typeof league.maxAge === "number") ageText = `${league.minAge}–${league.maxAge} J.`;
                                else if (typeof league.minAge === "number") ageText = `ab ${league.minAge} J.`;
                                else if (typeof league.maxAge === "number") ageText = `bis ${league.maxAge} J.`;
                                return `${genderText} • ${ageText}`;
                              })()}>
                                {getLeaguePermissionText(league)}
                              </td>

                              {/* 4. Beschreibung */}
                              <td className="px-5 py-4 text-slate-600 text-xs truncate" title={league.description || ''}>
                                {league.description || (
                                  <span className="text-slate-400 italic text-[11px]">{t("superadmin.noDescription", "Keine Beschreibung")}</span>
                                )}
                              </td>

                              {/* 5. Registrierte Spiele */}
                              <td className="px-4 py-4 text-center">
                                <span
                                  className="text-[11px] font-bold text-slate-700"
                                  title={mCount > 0 ? t("superadmin.matchesRegistered", { count: mCount, defaultValue: `${mCount} Match(es) registriert` }) : t("superadmin.noMatchesYet", "Noch keine Matches eingetragen")}
                                >
                                  {mCount} {mCount === 1 ? t("superadmin.matchSingular", "Spiel") : t("superadmin.matchesPlural", "Spiele")}
                                </span>
                              </td>

                              {/* 6. Status */}
                              <td className="px-5 py-4 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleToggleLeagueActive(league)}
                                  title={league.active ? "Klicken zum Deaktivieren" : "Klicken zum Aktivieren"}
                                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black transition-all cursor-pointer border ${
                                    league.active
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100"
                                      : "bg-slate-100 text-slate-500 border-slate-300 hover:bg-slate-200"
                                  }`}
                                >
                                  <span
                                    className={`w-2 h-2 rounded-full ${
                                      league.active ? "bg-emerald-500 animate-pulse" : "bg-slate-400"
                                    }`}
                                  ></span>
                                  <span>{league.active ? t("superadmin.active", "Aktiv") : t("superadmin.inactive", "Inaktiv")}</span>
                                </button>
                              </td>

                              {/* 7. Aktionen */}
                              <td className="px-5 py-4 text-right">
                                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    disabled={exportingLeagueId === league.id}
                                    onClick={() => handleExportLeague(league)}
                                    className="px-2.5 py-1.5 bg-white hover:bg-emerald-50 text-emerald-800 rounded-lg text-xs font-bold transition-all border border-emerald-200 cursor-pointer inline-flex items-center gap-1.5 shadow-2xs group"
                                    title="Komplette Liga als Excel (.xlsx) exportieren"
                                  >
                                    {exportingLeagueId === league.id ? (
                                      <i className="fa-solid fa-circle-notch fa-spin text-emerald-700"></i>
                                    ) : (
                                      <i className="fa-solid fa-file-excel text-emerald-600"></i>
                                    )}
                                    <span>{exportingLeagueId === league.id ? "Exportiert..." : t("superadmin.exportExcelBtn", "Excel")}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setManagingRulesLeague({ id: league.id, name: league.name })}
                                    className="px-2.5 py-1.5 bg-white hover:bg-amber-50 text-amber-800 rounded-lg text-xs font-bold transition-all border border-amber-200 cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
                                    title="Punkteregeln und Stichtage bearbeiten"
                                  >
                                    <i className="fa-solid fa-sliders text-amber-700"></i>
                                    {t("superadmin.parametersBtn", "Parameter")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditLeagueModal(league)}
                                    className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-bold transition-all border border-slate-200 cursor-pointer inline-flex items-center gap-1.5 shadow-2xs"
                                  >
                                    <i className="fa-solid fa-pen-to-square text-slate-500"></i>
                                    {t("common.edit", "Bearbeiten")}
                                  </button>
                                  {mCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setLeagueToResetTestData(league);
                                        setResetConfirmText("");
                                      }}
                                      className="px-2.5 py-1.5 bg-white hover:bg-purple-50 text-purple-700 rounded-lg text-xs font-bold transition-all border border-purple-200 inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                                      title={league.active ? "Testdaten zurücksetzen (Erfordert Inaktivierung der Liga)" : "Dynamische Testdaten dieser inaktiven Liga zurücksetzen"}
                                    >
                                      <i className="fa-solid fa-eraser text-purple-600"></i>
                                      <span>{t("superadmin.resetTestDataBtn", "Testdaten zurücksetzen")}</span>
                                    </button>
                                  )}
                                  {league.active ? (
                                    <button
                                      type="button"
                                      onClick={() => setLeagueToArchive(league)}
                                      className="px-2.5 py-1.5 bg-white hover:bg-amber-50 text-amber-800 rounded-lg text-xs font-bold transition-all border border-amber-200 inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                                      title="Liga archivieren / inaktivieren und Spielerzuordnungen freigeben"
                                    >
                                      <i className="fa-solid fa-box-archive text-amber-700"></i>
                                      <span>{t("superadmin.archiveBtn", "Archivieren")}</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleRestoreLeague(league)}
                                      className="px-2.5 py-1.5 bg-white hover:bg-emerald-50 text-emerald-700 rounded-lg text-xs font-bold transition-all border border-emerald-200 inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                                      title="Inaktive Liga wiederherstellen (auf aktiv setzen)"
                                    >
                                      <i className="fa-solid fa-rotate-left text-emerald-600"></i>
                                      <span>{t("superadmin.restoreLeagueBtn", "Wiederherstellen")}</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* 2. STICHTAG-REGELWERK VERWALTUNG */}
                <div className="bg-white border-2 border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-4 border-b border-slate-100">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#e47726] text-lg shrink-0">
                        <i className="fa-solid fa-calendar-check"></i>
                      </div>
                      <div>
                        <h2 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                          {t("superadmin.effectiveRulesTitle", "Stichtagsregelwerk & Historisierung")}
                        </h2>
                        <p className="text-xs text-slate-500 font-medium leading-relaxed mt-0.5 max-w-3xl">
                          {t("superadmin.effectiveRulesDesc", "Verwalte zeitgesteuerte Regelwerke für die Punkteberechnung der Hobbyliga. Jedes Regelwerk gilt ab 00:00:00 Uhr des jeweiligen Stichtags (Effective Date) für die ausgewählte Liga. Änderungen oder Löschungen lösen eine automatische, chronologische Neuberechnung aller betroffenen Matches in Echtzeit aus.")}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Notification Banner */}
                  {configNotification && (
                    <div
                      className={`p-4 rounded-xl text-xs font-bold border flex items-center gap-2 mb-4 ${
                        configNotification.type === "success"
                          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                          : "bg-rose-50 text-rose-800 border-rose-200"
                      }`}
                    >
                      <i
                        className={`fa-solid ${
                          configNotification.type === "success"
                            ? "fa-circle-check text-emerald-600"
                            : "fa-triangle-exclamation text-rose-600"
                        }`}
                      ></i>
                      <span>{configNotification.text}</span>
                    </div>
                  )}

                  {/* Recalculating Overlay Spinner if recalculatingConfig is true */}
                  {recalculatingConfig && (
                    <div className="bg-orange-50 border border-orange-200 text-orange-900 rounded-xl p-4 text-xs font-bold flex items-center gap-3 mb-4 animate-pulse">
                      <i className="fa-solid fa-circle-notch fa-spin text-[#e47726] text-base"></i>
                      <div>
                        <p className="font-extrabold uppercase">{t("superadmin.recalculatingNoticeTitle", "Automatische Neuberechnung läuft...")}</p>
                        <p className="font-normal text-[11px] text-orange-800">
                          {t("superadmin.recalculatingNoticeDesc", "Alle Hobbyligamatches und Spielerpunkte werden chronologisch anhand der Stichtagsregelwerke neu verarbeitet.")}
                        </p>
                      </div>
                    </div>
                  )}

                    {/* Replaced by the per-league editor above. Keeping this legacy
                        form hidden prevents selecting the same league twice. */}
                    <div className="hidden" aria-hidden="true">
                    {(() => {
                      const isEditingBaseRule = Boolean(
                        editingConfigId &&
                        configVersions.find(
                          (v) =>
                            v.id === editingConfigId &&
                            (v.effective_date === "2000-01-01" || v.is_base_rule === true || v.id === "base_rule_20000101")
                        )
                      );

                      return (
                        <div ref={inlineFormRef} className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-sm space-y-6 mb-8">
                          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl bg-[#1b4332]/10 flex items-center justify-center text-[#1b4332]">
                                <i className="fa-solid fa-sliders text-base"></i>
                              </div>
                              <div>
                                <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight flex items-center gap-2">
                                  {isEditingBaseRule
                                    ? "Basisregelwerk bearbeiten (System Default)"
                                    : editingConfigId
                                    ? "Stichtagsregelwerk bearbeiten"
                                    : "Neues Stichtagsregelwerk anlegen"}
                                  {isEditingBaseRule && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase tracking-wider">
                                      Fixiert (01.01.2000)
                                    </span>
                                  )}
                                </h3>
                                <p className="text-[11px] text-slate-500 font-medium">
                                  {isEditingBaseRule
                                    ? "Passe die universellen Standardparameter des Basisregelwerks an. Der Stichtag bleibt unveränderlich auf 01.01.2000 fixiert."
                                    : "Definiere Parameter und simuliere deren mathematische Auswirkungen direkt in Echtzeit."}
                                </p>
                              </div>
                            </div>

                            {editingConfigId && (
                              <div className="flex items-center gap-2">
                                <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border ${
                                  isEditingBaseRule
                                    ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                                    : "bg-amber-50 text-amber-800 border-amber-200"
                                }`}>
                                  <i className="fa-solid fa-pen-to-square"></i> Bearbeitungsmodus
                                </span>
                                <button
                                  type="button"
                                  onClick={handleOpenNewConfigModal}
                                  className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-all border border-slate-200 cursor-pointer"
                                >
                                  Als neues Regelwerk anlegen
                                </button>
                              </div>
                            )}
                          </div>

                          <form onSubmit={handleFormSubmitConfig} className="space-y-6">
                            {/* Eingabefelder Grid */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                              <div>
                                <label className="block text-xs font-black uppercase text-slate-600 flex items-center gap-1.5 mb-1.5">
                                  <i className="fa-solid fa-trophy text-slate-400"></i>
                                  Liga auswählen <span className="text-rose-500">*</span>
                                </label>
                                <select
                                  required
                                  disabled={isEditingBaseRule}
                                  value={configFormData.leagueId}
                                  onChange={(e) => setConfigFormData({ ...configFormData, leagueId: e.target.value })}
                                  className={`w-full border rounded-xl px-3.5 py-2 text-sm font-bold transition-all ${
                                    isEditingBaseRule
                                      ? "bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed"
                                      : "bg-slate-50 border-slate-300 text-slate-800 focus:outline-none focus:border-[#1b4332] focus:bg-white"
                                  }`}
                                >
                                  <option value="">-- Bitte Liga wählen --</option>
                                  {availableLeagues.map((l) => (
                                    <option key={l.id} value={l.id}>
                                      {l.name} {l.active ? "" : "(Inaktiv)"}
                                    </option>
                                  ))}
                                </select>
                                <p className="text-[10px] text-slate-400 mt-1">
                                  Dieses Regelwerk gilt exklusiv für Matches dieser Liga.
                                </p>
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-1.5">
                                  <label className="block text-xs font-black uppercase text-slate-600 flex items-center gap-1.5">
                                    <i className="fa-solid fa-calendar-day text-slate-400"></i>
                                    Stichtag (Effective Date)
                                  </label>
                                  {isEditingBaseRule && (
                                    <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded flex items-center gap-1">
                                      <i className="fa-solid fa-lock text-[9px]"></i> Read-Only
                                    </span>
                                  )}
                                </div>
                                <input
                                  type="date"
                                  required
                                  disabled={isEditingBaseRule}
                                  value={configFormData.effective_date}
                                  onChange={(e) => {
                                    if (!isEditingBaseRule) {
                                      setConfigFormData({ ...configFormData, effective_date: e.target.value });
                                    }
                                  }}
                                  className={`w-full border rounded-xl px-3.5 py-2 text-sm font-bold transition-all ${
                                    isEditingBaseRule
                                      ? "bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed"
                                      : "bg-slate-50 border-slate-300 text-slate-800 focus:outline-none focus:border-[#1b4332] focus:bg-white"
                                  }`}
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                  {isEditingBaseRule
                                    ? "Fixiert auf 01.01.2000 als garantierter Basisrückfallwert."
                                    : "Gilt ab 00:00:00 Uhr dieses Tages."}
                                </p>
                              </div>

                              <div>
                                <label className="block text-xs font-black uppercase text-slate-600 mb-1.5 flex items-center gap-1.5">
                                  <i className="fa-solid fa-circle-plus text-emerald-600"></i>
                                  Base Points Gewinn
                                </label>
                                <input
                                  type="number"
                                  required
                                  min={0}
                                  value={configFormData.base_points_win}
                                  onChange={(e) => setConfigFormData({ ...configFormData, base_points_win: Number(e.target.value) })}
                                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 focus:outline-none focus:border-[#1b4332] focus:bg-white transition-all font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                  Fixer Teilnahmegewinn pro gespieltem Sieg.
                                </p>
                              </div>

                              <div>
                                <label className="block text-xs font-black uppercase text-slate-600 mb-1.5 flex items-center gap-1.5">
                                  <i className="fa-solid fa-circle-minus text-rose-500"></i>
                                  Base Points Niederlage
                                </label>
                                <input
                                  type="number"
                                  required
                                  min={0}
                                  value={configFormData.base_points_loss}
                                  onChange={(e) => setConfigFormData({ ...configFormData, base_points_loss: Number(e.target.value) })}
                                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 focus:outline-none focus:border-[#1b4332] focus:bg-white transition-all font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                  Fixer Wert/Trostpunkt bei Niederlagen.
                                </p>
                              </div>

                              <div>
                                <label className="block text-xs font-black uppercase text-slate-600 mb-1.5 flex items-center gap-1.5">
                                  <i className="fa-solid fa-award text-amber-500"></i>
                                  Max. Bonus
                                </label>
                                <input
                                  type="number"
                                  required
                                  min={0}
                                  value={configFormData.max_bonus}
                                  onChange={(e) => setConfigFormData({ ...configFormData, max_bonus: Number(e.target.value) })}
                                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 focus:outline-none focus:border-[#1b4332] focus:bg-white transition-all font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                  Maximaler logistischer Bonus für Siege.
                                </p>
                              </div>

                              <div>
                                <label className="block text-xs font-black uppercase text-slate-600 mb-1.5 flex items-center gap-1.5">
                                  <i className="fa-solid fa-wave-square text-indigo-500"></i>
                                  Steigungsfaktor k (Logistisch)
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  required
                                  min={0.0001}
                                  max={1}
                                  value={configFormData.logistic_factor}
                                  onChange={(e) => {
                                    const rawVal = e.target.value.replace(',', '.');
                                    const parsed = parseFloat(rawVal);
                                    const rounded = isNaN(parsed) ? 0 : Math.round(parsed * 10000) / 10000;
                                    setConfigFormData({ ...configFormData, logistic_factor: rounded });
                                  }}
                                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 focus:outline-none focus:border-[#1b4332] focus:bg-white transition-all font-mono font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                  Steilheit der S-Kurve / Sensitivität (z. B. 0.05).
                                </p>
                              </div>

                              <div>
                                <label className="block text-xs font-black uppercase text-slate-600 mb-1.5 flex items-center gap-1.5">
                                  <i className="fa-solid fa-hourglass-half text-rose-600"></i>
                                  Inaktivität / W.
                                </label>
                                <input
                                  type="number"
                                  required
                                  min={0}
                                  value={configFormData.inactivity_deduction_per_week}
                                  onChange={(e) => setConfigFormData({ ...configFormData, inactivity_deduction_per_week: Number(e.target.value) })}
                                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-800 focus:outline-none focus:border-[#1b4332] focus:bg-white transition-all font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">
                                  Punkteabzug pro inaktiver Woche.
                                </p>
                              </div>
                            </div>

                            {/* LIVE-BEISPIELRECHNER & MATHEMATISCHE AUFSCHLÜSSELUNG (SIMULATIONS-SANDBOX / COLLAPSIBLE ACCORDION) */}
                            <div className="bg-[#081c15] rounded-2xl p-4 sm:p-5 text-slate-100 border border-[#1b4332] shadow-lg shadow-black/25 transition-all">
                              {/* Header Bar with Toggle */}
                              <div
                                onClick={() => setIsSimulatorExpanded(!isSimulatorExpanded)}
                                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer select-none ${
                                  isSimulatorExpanded ? "pb-4 border-b border-[#1b4332]" : ""
                                }`}
                              >
                                <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 rounded-xl bg-[#1b4332] flex items-center justify-center text-[#52b788] border border-[#2d6a4f]/60 shrink-0">
                                    <i className="fa-solid fa-calculator text-sm"></i>
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="w-2 h-2 rounded-full bg-[#52b788] animate-pulse shrink-0"></span>
                                      <h4 className="text-xs font-black uppercase tracking-wider text-[#52b788]">
                                        Livevorschau & Tuningsimulator
                                      </h4>
                                    </div>
                                    <p className="text-[11px] text-[#95d5b2] font-medium mt-0.5 hidden sm:block">
                                      Mathematische Modellierung & Liveberechnung bei Parameteränderungen
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 self-end sm:self-auto">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#74c69d] bg-[#0b291e] px-2.5 py-1 rounded-lg border border-[#1b4332] hidden md:inline-block">
                                    Echtzeitberechnung
                                  </span>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setIsSimulatorExpanded(!isSimulatorExpanded);
                                    }}
                                    className="px-3.5 py-1.5 bg-[#1b4332] hover:bg-[#2d6a4f] text-[#d8f3dc] hover:text-white border border-[#2d6a4f] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                                  >
                                    <span>{isSimulatorExpanded ? "Simulator ausblenden" : "Simulator anzeigen"}</span>
                                    <i
                                      className={`fa-solid ${
                                        isSimulatorExpanded ? "fa-chevron-up" : "fa-chevron-down"
                                      } text-[10px] text-[#52b788] transition-transform duration-200`}
                                    ></i>
                                  </button>
                                </div>
                              </div>

                              {/* Collapsible Content */}
                              {isSimulatorExpanded && (
                                <div className="space-y-4 pt-4 animate-in fade-in zoom-in-95 duration-200">
                                  {/* Formelschema Erklärung */}
                                  <div className="bg-[#0b291e]/90 border border-[#1b4332] rounded-xl p-3.5 text-xs text-slate-200 font-mono space-y-2">
                                    <div className="text-[10px] font-sans font-bold text-[#74c69d] uppercase tracking-wider">
                                      Mathematische Formelschritte:
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-slate-100 font-bold text-[11px]">
                                      <div className="bg-[#081c15] h-8 px-3 py-1 rounded-lg border border-[#1b4332] font-sans font-medium">
                                        <span className="text-[#95d5b2] text-[10px] font-sans block font-semibold mb-0.5">
                                          1. Ratingdifferenz:
                                        </span>
                                        <span className="text-white">d = Rating_Gegner - Rating_Spieler</span>
                                      </div>
                                      <div className="bg-[#081c15] h-8 px-3 py-1 rounded-lg border border-[#1b4332] font-sans font-medium">
                                        <span className="text-[#95d5b2] text-[10px] font-sans block font-semibold mb-0.5">
                                          2. Logistischer Bonus:
                                        </span>
                                        <span className="text-white">Bonus = Max_Bonus / (1 + e^(-K * d))</span>
                                      </div>
                                      <div className="bg-[#081c15] h-8 px-3 py-1 rounded-lg border border-[#1b4332] font-sans font-medium">
                                        <span className="text-[#95d5b2] text-[10px] font-sans block font-semibold mb-0.5">
                                          3. Endergebnis:
                                        </span>
                                        <span className="text-[#52b788] font-black">Punkte = Base_Gewinn + Bonus</span>
                                      </div>
                                    </div>
                                  </div>

                                  {/* 3 Match Szenarien */}
                                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
                                    {[
                                      {
                                        title: "Ausgeglichenes Match",
                                        subtitle: "100 vs. 100 Pkt.",
                                        playerPts: 100,
                                        oppPts: 100,
                                        badgeStyle: "bg-[#081c15] text-[#52b788] border-[#2d6a4f]/70",
                                      },
                                      {
                                        title: "Underdogsieg",
                                        subtitle: "80 vs. 120 Pkt.",
                                        playerPts: 80,
                                        oppPts: 120,
                                        badgeStyle: "bg-[#081c15] text-[#52b788] border-[#40916c] font-black",
                                      },
                                      {
                                        title: "Favoritensieg",
                                        subtitle: "120 vs. 80 Pkt.",
                                        playerPts: 120,
                                        oppPts: 80,
                                        badgeStyle: "bg-[#081c15] text-[#95d5b2] border-[#2d6a4f]/60",
                                      },
                                    ].map((sc, idx) => {
                                      const baseWin = Number(configFormData.base_points_win) || 0;
                                      const maxBonus = Number(configFormData.max_bonus) || 0;
                                      const k = Number(configFormData.logistic_factor) || 0.001;

                                      const d = sc.oppPts - sc.playerPts;
                                      const expVal = Math.exp(-k * d);
                                      const bonus = maxBonus / (1 + expVal);
                                      const total = baseWin + bonus;

                                      return (
                                        <div
                                          key={idx}
                                          className="bg-[#0b291e] border border-[#1b4332] rounded-xl p-4 flex flex-col justify-between space-y-3 shadow-xs"
                                        >
                                          <div className="space-y-3">
                                            <div className="flex items-center justify-between gap-2 border-b border-[#1b4332] pb-2">
                                              <span className="text-xs font-black uppercase text-white flex items-center gap-1.5">
                                                <i className="fa-solid fa-gamepad text-[#52b788]"></i>
                                                {sc.title}
                                              </span>
                                              <span className={`text-[10px] px-2 py-0.5 rounded-full border ${sc.badgeStyle}`}>
                                                {sc.subtitle}
                                              </span>
                                            </div>

                                            <div className="space-y-2 text-xs">
                                              <div className="bg-[#081c15] border border-[#1b4332]/70 h-8 px-3 py-1 rounded-lg space-y-1.5 font-mono text-[11px] font-sans font-medium">
                                                <div>
                                                  <span className="text-[#95d5b2] text-[10px] font-sans block font-semibold">
                                                    1. Ratingdifferenz:
                                                  </span>
                                                  <span className="text-white font-bold">
                                                    d = {sc.oppPts} - {sc.playerPts} = <span className="text-[#52b788] font-extrabold">{d >= 0 ? `+${d}` : d}</span>
                                                  </span>
                                                </div>

                                                <div className="pt-1.5 border-t border-[#1b4332]">
                                                  <span className="text-[#95d5b2] text-[10px] font-sans block font-semibold">
                                                    2. Sigmoidbonus (Formel & Einsetzung):
                                                  </span>
                                                  <span className="text-white font-bold break-all text-[11px] block mt-0.5">
                                                    {maxBonus} / (1 + e^(-{k} * {d})) = <span className="text-[#52b788] font-black">+{bonus.toFixed(1)} Pkt.</span>
                                                  </span>
                                                </div>
                                              </div>

                                              <div className="h-8 px-3 py-1 bg-[#081c15] border border-[#2d6a4f]/60 rounded-lg text-[#d8f3dc] text-[11px] leading-relaxed font-sans font-medium">
                                                <span className="font-black text-[#52b788] block mb-0.5 text-[10px] uppercase tracking-wider">
                                                  3. Gesamtergebnis:
                                                </span>
                                                Teilnahme: <span className="font-mono text-[#74c69d] font-bold">+{baseWin.toFixed(1)}</span> | Logistischer Gegnerbonus: <span className="font-mono text-[#52b788] font-bold">+{bonus.toFixed(1)}</span> | Gesamt: <span className="font-mono text-white font-black text-xs">+{total.toFixed(1)} Pkt.</span>
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Aktionsbuttons */}
                            <div className="flex flex-col sm:flex-row gap-3 pt-2">
                              <button
                                type="submit"
                                className="flex-1 py-3 bg-[#1b4332] hover:bg-black text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer flex items-center justify-center gap-2"
                              >
                                <i className="fa-solid fa-floppy-disk text-sm"></i>
                                {isEditingBaseRule ? "Basisregelwerk speichern & Neuberechnung starten" : "Änderungen speichern & Neuberechnung starten"}
                              </button>

                              <button
                                type="button"
                                onClick={handleOpenNewConfigModal}
                                className="py-3 px-6 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-slate-200 cursor-pointer flex items-center justify-center gap-2"
                              >
                                <i className="fa-solid fa-arrow-rotate-left text-sm"></i>
                                Abbrechen / Zurücksetzen
                              </button>
                            </div>
                          </form>
                        </div>
                      );
                    })()}
                    </div>

                  {/* Filter bar by League */}
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4 pt-1">
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mr-1">
                        <i className="fa-solid fa-filter text-slate-400"></i>
                        {t("superadmin.filterByLeague", "Filter nach Liga:")}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedLeagueFilter("all")}
                        className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                          selectedLeagueFilter === "all"
                            ? "bg-[#e47726] text-white border-[#e47726] shadow-xs"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        {t("superadmin.allLeagues", "Alle Ligen")} ({validConfigVersions.length})
                      </button>
                      {availableLeagues.map((l) => {
                        const count = validConfigVersions.filter((v) => v.leagueId === l.id).length;
                        return (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => setSelectedLeagueFilter(l.id)}
                            className={`px-3 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                              selectedLeagueFilter === l.id
                                ? "bg-[#e47726] text-white border-[#e47726] shadow-xs"
                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                            }`}
                          >
                            {l.name} {count > 0 ? `(${count})` : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Config Versions Table */}
                  {configVersionsLoading ? (
                    <div className="py-12 text-center text-slate-400 font-bold flex flex-col items-center gap-2">
                      <i className="fa-solid fa-circle-notch fa-spin text-xl text-[#e47726]"></i>
                      <span>{t("superadmin.loadingConfigs", "Lade Konfigurationen...")}</span>
                    </div>
                  ) : validConfigVersions.length === 0 ? (
                    <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-10 text-center space-y-3">
                      <p className="text-xs text-slate-500 font-bold">
                        {t("superadmin.noConfigsFound", "Keine Versionen vorhanden.")}
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-100/80 text-slate-500 text-[11px] uppercase tracking-wider border-b border-slate-200">
                            <th className="px-5 py-3.5 font-black">{t("superadmin.colEffectiveDate", "Stichtag")}</th>
                            <th className="px-5 py-3.5 font-black">{t("superadmin.colConfigType", "Typ")}</th>
                            <th className="px-5 py-3.5 font-black">{t("superadmin.colLeague", "Liga")}</th>
                            <th className="px-5 py-3.5 font-black text-center">{t("superadmin.colWinLossBase", "Sieg / Niederlage Base")}</th>
                            <th className="px-5 py-3.5 font-black text-center">{t("superadmin.colMaxBonus", "Max. Bonus")}</th>
                            <th className="px-5 py-3.5 font-black text-center">{t("superadmin.colScalingK", "Skalierung (k)")}</th>
                            <th className="px-5 py-3.5 font-black text-center">{t("superadmin.colInactivityWeek", "Inaktivität / Woche")}</th>
                            <th className="px-5 py-3.5 font-black text-right">{t("superadmin.backup.colActions", "Aktionen")}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs font-semibold text-slate-700">
                          {validConfigVersions
                            .filter((ver) => {
                              if (selectedLeagueFilter === "all") return true;
                              return ver.leagueId === selectedLeagueFilter;
                            })
                            .map((ver, idx) => {
                            const todayStr = new Date().toISOString().split('T')[0];
                            const isBaseRule = ver.effective_date === "2000-01-01" && Boolean(ver.leagueId);
                            const isCurrent = !isBaseRule && ver.effective_date <= todayStr && (
                              idx === configVersions.length - 1 || configVersions[idx + 1].effective_date > todayStr
                            );
                            const isFuture = !isBaseRule && ver.effective_date > todayStr;

                            return (
                              <tr key={ver.id} className={`hover:bg-slate-50/80 transition-colors ${isBaseRule ? 'bg-indigo-50/20' : ''}`}>
                                <td className="px-5 py-4 font-bold">
                                  <span className="font-mono text-slate-900 text-sm font-black">
                                    {ver.effective_date}
                                  </span>
                                </td>
                                <td className="px-5 py-4 font-medium text-slate-600">
                                  {isBaseRule ? t("superadmin.baseRuleset", "Basisregelwerk") : t("superadmin.customAdjustment", "Anpassung")}
                                </td>
                                <td className="px-5 py-4 font-semibold text-slate-800">
                                  {(() => {
                                    const leagueObj = availableLeagues.find((l) => l.id === ver.leagueId);
                                    return leagueObj ? leagueObj.name : ver.leagueId ? ver.leagueId : t("superadmin.allLeagues", "Alle Ligen");
                                  })()}
                                </td>
                                <td className="px-5 py-4 text-center font-mono font-bold text-slate-800">
                                  <span className="text-emerald-700">+{ver.base_points_win ?? 5}</span>
                                  <span className="text-slate-400 mx-1">/</span>
                                  <span className="text-emerald-700">+{ver.base_points_loss ?? 5} Pkt.</span>
                                </td>
                                <td className="px-5 py-4 text-center font-mono font-bold text-amber-700">
                                  +{ver.max_bonus} Pkt.
                                </td>
                                <td className="px-5 py-4 text-center font-mono font-bold text-indigo-700">
                                  {ver.logistic_factor}
                                </td>
                                <td className="px-5 py-4 text-center font-mono font-bold text-rose-700">
                                  -{ver.inactivity_deduction_per_week} Pkt.
                                </td>
                                <td className="px-5 py-4 text-right">
                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      onClick={() => handleOpenEditConfigModal(ver)}
                                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-all border border-slate-200 cursor-pointer"
                                    >
                                      {t("superadmin.editRuleBtn", "Bearbeiten")}
                                    </button>
                                    {isBaseRule ? (
                                      <span
                                        title={t("superadmin.fixedBaseRuleTooltip", "Das Basisregelwerk (01.01.2000) ist unveränderlich und kann nicht gelöscht werden.")}
                                        className="px-2.5 py-1.5 bg-slate-100 text-slate-400 rounded-lg text-[11px] font-bold border border-slate-200 select-none flex items-center gap-1"
                                      >
                                        <i className="fa-solid fa-lock text-[10px]"></i>
                                        {t("superadmin.fixedBaseRuleBadge", "Fixiert")}
                                      </span>
                                    ) : (
                                      <button
                                        onClick={() => {
                                          setDeleteTargetConfigId(ver.id);
                                          setShowConfigConfirmModal("delete");
                                        }}
                                        className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold transition-all border border-rose-200 cursor-pointer"
                                      >
                                        {t("superadmin.deleteRuleBtn", "Löschen")}
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* 3. OFFENE ERGEBNISSE (WIDGET) */}
                <SuperAdminPendingMatchesWidget 
                  allMatches={allLeagueMatches}
                  allPersons={allPersons}
                  currentUser={currentUser}
                />

                {/* 4. SPIELER-PUNKTEVERWALTUNG & KORREKTUR-TOOL */}
                <SuperAdminPointsManagement
                  allPersons={allPersons}
                  dynamicLeagues={dynamicLeagues}
                  currentUser={currentUser}
                />

                <SuperAdminLeagueEligibilityList 
                  allPersons={allPersons}
                  dynamicLeagues={dynamicLeagues}
                />
              </div>
            ) : activeTab === "accounts" ? (
              <SuperAdminUserPurgeTab
                allPersons={allPersons}
                clubs={clubs.filter(
                  (c) =>
                    c.geloescht !== true &&
                    c.deleted !== true &&
                    !c.deletedAt &&
                    c.vereinsId !== "super-admin" &&
                    c.vereinsId !== "system"
                )}
                allMemberships={allMemberships}
                allLeagueMatches={allLeagueMatches}
                globalBackups={globalBackups}
                onLoginAs={onLoginAs}
              />
            ) : activeTab === "einstellungen" ? (
              <div className="space-y-6">
                <div className="bg-white rounded-2xl border-2 border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
                  {/* Header */}
                  <div className="border-b border-slate-100 pb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-[#e47726] text-lg shrink-0">
                        <i className="fa-solid fa-sliders"></i>
                      </div>
                      <div>
                        <h2 className="text-base font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                          {t("superadmin.optionsTitle", "Systemeinstellungen")}
                        </h2>
                        <p className="text-xs text-slate-500 font-medium leading-relaxed mt-0.5 max-w-3xl">
                          {t("superadmin.optionsSubtitle", "Zentrale Konfigurationen und globale Featureflags für alle Vereine und Mandanten.")}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        {t("superadmin.tenantsCount", "Mandanten:")}
                      </span>
                      <span className="px-2.5 py-1 bg-slate-100 border border-slate-200 text-slate-700 text-xs font-black rounded-lg">
                        {t("superadmin.globalClubs", "Global ({count} Vereine)").replace("{count}", String(clubs.length))}
                      </span>
                    </div>
                  </div>

                  {/* Feedback Notification */}
                  {globalSettingsSuccess && (
                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-bold flex items-center gap-2 animate-in fade-in duration-200">
                      <i className="fa-solid fa-circle-check text-emerald-600 text-sm"></i>
                      <span>{globalSettingsSuccess}</span>
                    </div>
                  )}

                  {/* Section: Chatbot & Assistant */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                        <i className="fa-solid fa-robot text-[#e47726]"></i>
                        {t("superadmin.chatbotTitle", "KI-Chatbot & Assistent (\"Ace\")")}
                      </h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                          globalSettings.chatbotEnabled !== false
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-rose-50 text-rose-700 border-rose-200"
                        }`}
                      >
                        {globalSettings.chatbotEnabled !== false ? t("superadmin.active", "Aktiv") : t("superadmin.filterInactive", "Inaktiv")}
                      </span>
                    </div>

                    {/* Setting Card */}
                    <div className="p-5 sm:p-6 bg-slate-50 rounded-2xl border border-slate-200/90 space-y-4">
                      <label className="flex items-start gap-4 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={globalSettings.chatbotEnabled !== false}
                          onChange={(e) => handleToggleGlobalChatbot(e.target.checked)}
                          disabled={savingGlobalSettings}
                          className="mt-1 w-5 h-5 rounded-md border-slate-300 text-[#e47726] focus:ring-[#e47726] accent-[#e47726] cursor-pointer disabled:opacity-50"
                        />
                        <div className="flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-800">
                              {t("superadmin.chatbotToggle", "Chatbot global für alle Tenants aktivieren")}
                            </span>
                            {savingGlobalSettings && (
                              <span className="text-[11px] text-slate-400 italic">
                                {t("superadmin.saving", "Speichere...")}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 leading-relaxed">
                            {t("superadmin.chatbotDesc", "Aktiviert oder deaktiviert den KI-Assistenten \"Ace\" systemweit über alle Vereine und Mandanten hinweg.")}
                          </p>
                          <div className="pt-2 text-[11px] text-slate-600 bg-white/80 p-3 rounded-xl border border-slate-200/60 space-y-1">
                            <div className="flex items-center gap-1.5 font-bold text-slate-700">
                              <i className="fa-solid fa-circle-info text-[#e47726]"></i>
                              {t("superadmin.chatbotEffect", "Auswirkung bei Deaktivierung:")}
                            </div>
                            <ul className="list-disc pl-4 space-y-0.5 text-slate-500">
                              <li>{t("superadmin.chatbotEffect1", "Der schwebende Chatbotbutton (\"Ace\") wird auf der gesamten Plattform für alle Benutzer ausgeblendet.")}</li>
                              <li>{t("superadmin.chatbotEffect2", "Die Einstellungsoption „Assistent \"Ace\" aktivieren“ wird aus den Benutzermenüs aller User (Profil) automatisch entfernt.")}</li>
                            </ul>
                          </div>
                        </div>
                      </label>

                      {globalSettings.lastUpdated && (
                        <div className="pt-3 border-t border-slate-200/60 flex items-center justify-between text-[10px] text-slate-400">
                          <span>
                            {t("superadmin.lastUpdated", "Zuletzt geändert:")} {new Date(globalSettings.lastUpdated).toLocaleString(i18n.language.startsWith("en") ? "en-US" : "de-DE")}
                          </span>
                          {globalSettings.updatedBy && (
                            <span>{t("superadmin.updatedBy", "Durch:")} {globalSettings.updatedBy}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>

      {showNewClubModal && (
        <div className="fixed inset-0 bg-[#1b4332]/30 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-md shadow-sm p-8 -200/80">
            <h2 className="text-xl font-bold text-[#1b4332] uppercase tracking-tighter flex items-center justify-between mb-6">
              Neuen Verein anlegen
              <button
                onClick={() => {
                  setShowNewClubModal(false);
                  setCreateClubError(null);
                  setShowOverwriteConflict(null);
                }}
                className="text-slate-400 hover:text-rose-600 transition-colors text-base"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </h2>

            {showOverwriteConflict ? (
              <div className="space-y-5">
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 text-sm text-amber-800 space-y-3">
                  <p className="font-extrabold flex items-center gap-2 text-base text-amber-900">
                    <i className="fa-solid fa-circle-exclamation text-lg"></i>
                    Vereins-ID im Papierkorb gefunden!
                  </p>
                  <p className="text-xs leading-relaxed font-semibold">
                    Der Verein{" "}
                    <span className="font-mono bg-amber-100 px-1.5 py-0.5 rounded text-amber-950">
                      "{showOverwriteConflict.vereinsId}"
                    </span>{" "}
                    (
                    <span className="italic">
                      "
                      {showOverwriteConflict.clubName ||
                        showOverwriteConflict.vereinsName}
                      "
                    </span>
                    ) wurde im Papierkorb gefunden und ist noch nicht endgültig
                    gelöscht.
                  </p>
                  <p className="text-xs font-medium">
                    Mit welchen Optionen fortfahren?
                  </p>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={isCreatingProgress}
                    onClick={() =>
                      handleResolveConflictRestore(
                        showOverwriteConflict.vereinsId,
                      )
                    }
                    className="w-full py-3 bg-[#e47726] hover:bg-[#c8631b] text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all shadow active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                  >
                    {isCreatingProgress
                      ? "Wiederherstellen..."
                      : "Wiederherstellen & Aktivieren"}
                  </button>

                  <button
                    type="button"
                    disabled={isCreatingProgress}
                    onClick={async () => {
                      const confirmed = await confirm({
                        title: "Verein überschreiben",
                        message: `Möchtest du "${showOverwriteConflict.vereinsId}" und alle zugehörigen Daten wirklich unwiderruflich löschen, um den Verein komplett frisch neu anzulegen?`,
                        confirmLabel: "Komplett überschreiben",
                        variant: "danger",
                      });
                      if (confirmed) {
                        handleResolveConflictOverwrite(
                          showOverwriteConflict.vereinsId,
                        );
                      }
                    }}
                    className="w-full py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition-all shadow active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                  >
                    {isCreatingProgress
                      ? "Überschreiben..."
                      : "Komplett überschreiben & Neu anlegen"}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowOverwriteConflict(null)}
                    className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs uppercase tracking-wider rounded-xl transition-all border border-slate-200 cursor-pointer"
                  >
                    Abbrechen / Andere ID wählen
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateClub} className="space-y-5">
                <div>
                  <label className="block text-[11px] font-black uppercase text-slate-500 mb-1.5 ml-1 tracking-wider">
                    Mandanten-ID (slug)
                  </label>
                  <input 
                    autoFocus
                    required
                    pattern="[a-zA-Z0-9\-]+"
                    value={newClubForm.vereinsId}
                    onChange={(e) =>
                      setNewClubForm({
                        ...newClubForm,
                        vereinsId: e.target.value.toLowerCase(),
                      })
                    }
                    placeholder="z.b. tennis-club"
                    className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 text-sm text-slate-700 focus:outline-none focus:border-[#e47726] transition-colors py-2 font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                  />
                  <p className="text-[10px] text-slate-400 mt-1 ml-1 font-medium">
                    Nur Buchstaben, Zahlen und Bindestriche.
                  </p>
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase text-slate-500 mb-1.5 ml-1 tracking-wider">
                    Vereinsname
                  </label>
                  <input 
                    required
                    value={newClubForm.vereinsName}
                    onChange={(e) =>
                      setNewClubForm({
                        ...newClubForm,
                        vereinsName: e.target.value,
                      })
                    }
                    placeholder="z.B. Tennisclub"
                    className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 text-sm text-slate-700 focus:outline-none focus:border-[#e47726] transition-colors py-2 font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                  />
                </div>

                {createClubError && (
                  <p className="text-xs text-rose-600 bg-rose-50 border border-rose-100 rounded-xl h-8 px-3 py-1 font-sans font-medium">
                    {createClubError}
                  </p>
                )}

                <div className="pt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewClubModal(false);
                      setCreateClubError(null);
                    }}
                    className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-widest transition-colors border border-slate-200 cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingProgress}
                    className="flex-1 bg-[#e47726] hover:bg-[#c8631b] text-white rounded-xl uppercase tracking-widest shadow-md transition-all active:scale-95 border border-[#e47726] disabled:opacity-50 items-center py-2.5 text-sm font-bold cursor-pointer"
                  >
                    {isCreatingProgress ? "Wird erstellt..." : "Erstellen"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {deleteModalClub &&
        (() => {
          const clubPlayers = (
            usersByClub[deleteModalClub.vereinsId] || []
          ).filter((u) => u.role !== Role.ADMIN && u.role !== Role.SUPER_ADMIN);
          const hasPlayers = clubPlayers.length > 0;
          const isBlocked = hasPlayers;

          return (
            <div className="fixed inset-0 bg-[#1b4332]/30 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
              <div className="border-none outline-none bg-white rounded-2xl w-full max-w-md shadow-sm p-8 -200/80">
                <h2 className="text-xl font-bold text-rose-600 uppercase tracking-tighter flex items-center justify-between mb-2">
                  Verein löschen
                  <button
                    onClick={() => setDeleteModalClub(null)}
                    className="text-slate-400 hover:text-slate-700 transition-colors text-base"
                  >
                    <i className="fa-solid fa-xmark"></i>
                  </button>
                </h2>
                <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mb-6">
                  Mandant:{" "}
                  <span className="font-mono text-slate-600">
                    {deleteModalClub.vereinsId}
                  </span>
                </p>

                {isBlocked ? (
                  <div className="space-y-4">
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs font-semibold text-rose-700 space-y-2">
                      <p className="font-extrabold text-[13px] text-rose-800 flex items-center gap-1.5">
                        <i className="fa-solid fa-triangle-exclamation"></i>
                        Löschen blockiert
                      </p>
                      <p>
                        Dieser Verein kann zur Sicherheit nicht gelöscht werden,
                        da noch sensible Daten vorhanden sind:
                      </p>
                      <ul className="list-disc list-inside space-y-1 pl-1 mt-2">
                        {hasPlayers && (
                          <li>
                            <strong>{clubPlayers.length}</strong>{" "}
                            Spieler/Mitglied(er) vorhanden
                          </li>
                        )}
                      </ul>
                    </div>

                    <p className="text-xs text-slate-500 leading-relaxed">
                      Bitte melde dich in der Vereinsverwaltung von{" "}
                      <span className="font-bold">
                        "{deleteModalClub.clubName}"
                      </span>{" "}
                      an, und lösche dort zuerst alle Buchungen und
                      Spieler/Mitglieder.
                    </p>

                    <div className="pt-4">
                      <button
                        type="button"
                        onClick={() => setDeleteModalClub(null)}
                        className="w-full py-3 bg-[#1b4332] hover:bg-black text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-colors border border-[#1b4332]"
                      >
                        Abbrechen
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-xs text-[#1b4332] font-semibold flex items-start gap-2">
                      <i className="fa-solid fa-circle-check text-base mt-0.5"></i>
                      <div>
                        <p className="font-extrabold text-[13px]">
                          Bedingungen erfüllt
                        </p>
                        <p className="mt-1">
                          Keine aktiven Spieler gefunden. Der Verein kann sicher
                          gelöscht werden.
                        </p>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      Möchtest du den Verein{" "}
                      <strong className="text-slate-800">
                        "{deleteModalClub.clubName}"
                      </strong>{" "}
                      wirklich unwiderruflich löschen? Alle verbleibenden
                      Einstellungen und der Systemzugang für Administratoren
                      gehen verloren.
                    </p>

                    <div>
                      <label className="block text-[11px] font-black uppercase text-slate-500 mb-1.5 ml-1 tracking-wider">
                        Bestätigung eintippen
                      </label>
                      <input 
                        type="text"
                        required
                        value={deleteConfirmText}
                        onChange={(e) => setDeleteConfirmText(e.target.value)}
                        placeholder="löschen"
                        className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 text-sm text-slate-700 focus:outline-none focus:border-rose-500 transition-colors placeholder:text-slate-300 placeholder: font-mono py-2 font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                      />
                      <p className="text-[10px] text-slate-400 mt-1.5 ml-1 font-medium">
                        Bitte tippe exakt{" "}
                        <strong className="text-rose-600 font-mono">
                          löschen
                        </strong>{" "}
                        ein, um fortzufahren.
                      </p>
                    </div>

                    {deleteError && (
                      <p className="text-xs text-rose-600 font-bold bg-rose-50 border border-rose-100 rounded px-3 py-2">
                        {deleteError}
                      </p>
                    )}

                    <div className="pt-2 flex gap-3">
                      <button
                        type="button"
                        onClick={() => setDeleteModalClub(null)}
                        className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-widest transition-colors border border-slate-200"
                      >
                        Abbrechen
                      </button>
                      <button
                        type="button"
                        disabled={
                          deleteConfirmText.toLowerCase().trim() !== "löschen"
                        }
                        onClick={() =>
                          handleConfirmDelete(deleteModalClub.vereinsId)
                        }
                        className={`flex-1 py-3 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all border shadow-md active:scale-95 ${
                          deleteConfirmText.toLowerCase().trim() === "löschen"
                            ? "bg-rose-600 hover:bg-rose-700 border-rose-600 shadow-rose-600/20"
                            : "bg-slate-300 border-slate-300 cursor-not-allowed shadow-none"
                        }`}
                      >
                        Verein löschen
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

      {editClubModalClub && (
        <div className="fixed inset-0 bg-[#1b4332]/30 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-md shadow-sm p-8 -200/80 overflow-y-auto max-h-[92vh]">
            <h2 className="text-xl font-bold text-[#1b4332] uppercase tracking-tighter flex items-center justify-between mb-6">
              Vereinsdaten bearbeiten
              <button
                onClick={() => setEditClubModalClub(null)}
                className="text-slate-400 hover:text-rose-600 transition-colors text-base"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </h2>
            <form onSubmit={handleEditClub} className="space-y-5">
              <div>
                <label className="block text-[11px] font-black uppercase text-slate-500 mb-1.5 ml-1 tracking-wider">
                  Mandanten-ID (Nicht direkt editierbar)
                </label>
                <input className="w-full bg-slate-100 border-2 border-slate-200 rounded-xl px-4 text-slate-400 cursor-not-allowed p-2 text-sm placeholder: placeholder: placeholder: font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                />
                <p className="text-[10px] text-slate-400 mt-1 ml-1 font-medium">
                  Die ID ist Standard-ID zur Anmeldung dieses Vereins.
                </p>
              </div>
              <div>
                <label className="block text-[11px] font-black uppercase text-slate-500 mb-1.5 ml-1 tracking-wider">
                  Vereinsname
                </label>
                <input 
                  required
                  value={editClubForm.vereinsName}
                  onChange={(e) =>
                    setEditClubForm({
                      ...editClubForm,
                      vereinsName: e.target.value,
                    })
                  }
                  placeholder="z.B. Tennisclub"
                  className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl px-4 text-sm text-slate-700 focus:outline-none focus:border-[#1b4332] transition-colors py-2 font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                />
              </div>
              <div className="flex items-start gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <input
                  type="checkbox"
                  id="editEnableLeague"
                  checked={editClubForm.enableLeague}
                  onChange={(e) =>
                    setEditClubForm({
                      ...editClubForm,
                      enableLeague: e.target.checked,
                    })
                  }
                  className="w-5 h-5 accent-[#1b4332] shrink-0 mt-0.5 cursor-pointer font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                />
                <div className="flex-1 min-w-0">
                  <label htmlFor="editEnableLeague" className="block text-sm font-bold text-slate-700 cursor-pointer">
                    Hobbyliga &amp; Regelwerk aktivieren
                  </label>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Schaltet das Modul für die vereinsübergreifende Hobbyliga und die Regelvalidierung frei.
                  </p>
                  <div className="mt-2 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg h-8 px-3 py-1 flex items-start gap-2 leading-relaxed font-sans font-medium">
                    <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5 shrink-0 text-xs"></i>
                    <span>
                      <strong>Achtung:</strong> Das Deaktivieren schaltet die automatische Validierung von Forderungs- und Ligaregeln für diesen Verein global aus.
                    </span>
                  </div>
                </div>
              </div>

              {editClubError && (
                <p className="text-xs text-rose-600 font-bold bg-rose-50 border border-rose-100 rounded px-3 py-2">
                  {editClubError}
                </p>
              )}

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setEditClubModalClub(null)}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-sm uppercase tracking-wider transition-colors border border-slate-200"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-[#117154] hover:bg-[#0c4a37] text-white rounded-xl uppercase tracking-wider shadow-lg transition-all active:scale-95 border border-[#117154] items-center py-2.5 text-sm font-medium"
                >
                  Speichern
                </button>
              </div>

              {/* Advanced Section: Change ID / Migrate */}
              <div className="border-t border-slate-200 pt-5 mt-5 space-y-4">
                <h3 className="text-xs font-black uppercase text-amber-700 tracking-wider flex items-center gap-1.5 ml-1">
                  <i className="fa-solid fa-triangle-exclamation"></i>
                  Erweiterte Funktion: Vereins-ID ändern
                </h3>
                <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-[11px] text-amber-800 leading-relaxed font-semibold">
                  Dies migriert alle Mitglieder, Spielerdokumente, Buchungen,
                  Turniere und Einstellungen sicher auf eine neue ID und löscht
                  die alte ID anschließend.
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase text-slate-500 mb-1.5 ml-1 tracking-wider">
                    Neue Vereins-ID (bspw. djk-furth)
                  </label>
                  <div className="flex gap-2">
                    <input 
                      pattern="[a-zA-Z0-9\-]+"
                      value={newClubIdInput}
                      onChange={(e) =>
                        setNewClubIdInput(
                          e.target.value.toLowerCase().replace(/\s/g, ""),
                        )
                      }
                      placeholder="z.B. djk-furth"
                      className="flex-1 bg-slate-50 border-2 border-slate-200 rounded-xl px-4 text-xs text-slate-700 focus:outline-none focus:border-amber-500 transition-colors py-2 font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                    />
                    <button
                      type="button"
                      disabled={migrationLoading}
                      onClick={async () => {
                        const confirmed = await confirm({
                          title: "Vereins-ID wirklich ändern?",
                          message: `Von: "${editClubForm.vereinsId}"\nNach: "${newClubIdInput}"\n\nDies verschiebt dauerhaft alle zugehörigen Daten wie Buchungen, Turnierdaten, Platzbelegungen und Spieler.`,
                          confirmLabel: "ID ändern",
                          variant: "danger",
                        });
                        if (confirmed) {
                          handleMigrateId();
                        }
                      }}
                      className="bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white px-4 rounded-xl text-xs font-black uppercase tracking-wider transition-all active:scale-95 border border-amber-600 cursor-pointer whitespace-nowrap"
                    >
                      {migrationLoading ? "Wandelt..." : "ID ändern"}
                    </button>
                  </div>
                </div>

                {migrationError && (
                  <p className="text-xs text-rose-600 font-bold bg-rose-50 border border-rose-100 rounded-lg px-3 py-2">
                    {migrationError}
                  </p>
                )}

                {migrationSuccess && (
                  <p className="text-xs text-emerald-600 font-bold bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2 flex items-center gap-1.5">
                    <i className="fa-solid fa-circle-check"></i>
                    {migrationSuccess}
                  </p>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
      {resetPasswordModalUser && (
        <div className="fixed inset-0 bg-[#1b4332]/30 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-sm shadow-sm p-8 -200/80">
            <h2 className="text-xl font-bold text-[#1b4332] uppercase tracking-tighter flex items-center justify-between mb-2">
              Passwort setzen
              <button
                onClick={() => {
                  setResetPasswordModalUser(null);
                  setResetPasswordNewPassword("");
                  setResetPasswordError(null);
                  setClubForReset(null);
                  setShowResetPasswordInput(false);
                }}
                className="text-slate-400 hover:text-rose-600 transition-colors text-base"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </h2>
            <p className="text-xs text-slate-500 mb-6 leading-relaxed">
              Neues Passwort für Admin{" "}
              <strong className="text-slate-700">
                {resetPasswordModalUser.klarname || resetPasswordModalUser.name}
              </strong>{" "}
              festlegen.
            </p>
            <form onSubmit={handleResetPassword} className="space-y-5">
              <div>
                <label className="block text-[11px] font-black uppercase text-slate-500 mb-1.5 ml-1 tracking-wider">
                  Neues Passwort
                </label>
                <div className="relative">
                  <input 
                    type={showResetPasswordInput ? "text" : "password"}
                    required
                    minLength={4}
                    value={resetPasswordNewPassword}
                    onChange={(e) =>
                      setResetPasswordNewPassword(e.target.value)
                    }
                    placeholder="********"
                    className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl pl-4 pr-12 text-sm text-slate-700 focus:outline-none focus:border-blue-500 transition-colors py-2 font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setShowResetPasswordInput(!showResetPasswordInput)
                    }
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none p-1.5 cursor-pointer select-none transition-colors"
                    title={
                      showResetPasswordInput
                        ? "Passwort verbergen"
                        : "Passwort anzeigen"
                    }
                  >
                    <i
                      className={`fa-solid ${showResetPasswordInput ? "fa-eye-slash" : "fa-eye"} text-sm`}
                    ></i>
                  </button>
                </div>
              </div>

              {resetPasswordError && (
                <p className="text-xs text-rose-600 font-bold bg-rose-50 border border-rose-100 rounded px-3 py-2">
                  {resetPasswordError}
                </p>
              )}

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setResetPasswordModalUser(null);
                    setResetPasswordNewPassword("");
                    setResetPasswordError(null);
                    setClubForReset(null);
                    setShowResetPasswordInput(false);
                  }}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-widest transition-colors border border-slate-200"
                  disabled={resetPasswordLoading}
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={resetPasswordLoading}
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white rounded-xl uppercase tracking-widest shadow-lg transition-all active:scale-95 disabled:opacity-50 disabled:active:scale-100 disabled:cursor-not-allowed items-center py-2.5 text-sm font-medium"
                >
                  {resetPasswordLoading ? (
                    <i className="fa-solid fa-circle-notch fa-spin"></i>
                  ) : (
                    "Zurücksetzen"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single Duplicate Pair Merge Confirmation Modal */}
      {mergeConfirmData && (
        <div className="fixed inset-0 bg-[#1b4332]/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4 font-sans animate-in fade-in duration-200">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-lg sm:max-w-xl shadow-2xl overflow-hidden -200 space-y-0">
            {/* Modal Header */}
            <div className="bg-[#1b4332] text-white p-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-emerald-300 text-lg shrink-0">
                  <i className="fa-solid fa-code-merge"></i>
                </div>
                <div>
                  <h3 className="text-base font-black uppercase tracking-tight text-white">
                    Personenzusammenführung
                  </h3>
                  <p className="text-xs text-emerald-200 font-medium">
                    Duplikate vereinen & Vereinsmitgliedschaften bündeln
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMergeConfirmData(null)}
                className="text-emerald-200 hover:text-white transition-colors text-lg p-1 cursor-pointer"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5">
              {(() => {
                const { pair, targetId, conflictCount } = mergeConfirmData;
                const targetPerson = pair.personA.id === targetId ? pair.personA : pair.personB;
                const sourcePerson = pair.personA.id === targetId ? pair.personB : pair.personA;
                const mergedClubRoles = getMergedClubsAndRolesForPair(pair);

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 block">
                          Zielaccount (Wird behalten)
                        </span>
                        <p className="font-extrabold text-slate-900 text-sm">
                          {targetPerson.firstName || targetPerson.lastName
                            ? `${targetPerson.firstName || ""} ${targetPerson.lastName || ""}`.trim()
                            : targetPerson.name}
                        </p>
                        <p className="text-slate-500 text-[11px] font-mono">ID: {targetPerson.id}</p>
                      </div>

                      <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 space-y-1">
                        <span className="text-[10px] font-black uppercase tracking-wider text-rose-700 block">
                          Quelle (Wird zusammengeführt)
                        </span>
                        <p className="font-extrabold text-slate-900 text-sm">
                          {sourcePerson.firstName || sourcePerson.lastName
                            ? `${sourcePerson.firstName || ""} ${sourcePerson.lastName || ""}`.trim()
                            : sourcePerson.name}
                        </p>
                        <p className="text-slate-500 text-[11px] font-mono">ID: {sourcePerson.id}</p>
                      </div>
                    </div>

                    {/* Requirement 4: Clear representation of bundled clubs and roles after merge */}
                    <div className="bg-blue-50/80 border-2 border-blue-200 rounded-xl p-4 text-xs space-y-2.5">
                      <div className="flex items-center gap-2 text-blue-900 font-extrabold text-xs uppercase tracking-wide">
                        <i className="fa-solid fa-building-columns text-blue-600 text-sm"></i>
                        Nach dem Merge verknüpft in:
                      </div>
                      <div className="flex flex-wrap gap-2 pt-0.5">
                        {mergedClubRoles.map((item, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-blue-200 rounded-lg shadow-2xs font-bold text-slate-800 text-xs">
                            <span className="font-extrabold text-blue-950">{item.clubName}:</span>
                            <span className={`text-[10px] uppercase font-black px-1.5 py-0.5 rounded ${
                              item.role === "Admin" 
                                ? "bg-amber-100 text-amber-800 border border-amber-300" 
                                : "bg-emerald-100 text-emerald-800 border border-emerald-300"
                            }`}>
                              {item.role}
                            </span>
                          </span>
                        ))}
                      </div>
                      <p className="text-[11px] text-slate-500 font-medium pt-0.5">
                        Alle vereinsspezifischen Spielerprofile, Matchhistorien, Berechtigungen und Buchungen beider Accounts werden vollständig zusammengeführt.
                      </p>
                    </div>

                    {/* Conflict Warning if direct match conflict */}
                    {conflictCount > 0 && (
                      <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 text-xs text-amber-950 flex items-start gap-3">
                        <i className="fa-solid fa-triangle-exclamation text-amber-600 text-base shrink-0 mt-0.5"></i>
                        <div className="space-y-1">
                          <p className="font-extrabold text-amber-900">
                            Achtung: {conflictCount} direkte Hobbyligamatchkonflikte
                          </p>
                          <p className="text-[11px] text-amber-800 font-medium leading-relaxed">
                            Diese beiden Personen haben in der Vergangenheit gegeneinander gespielt. Diese direkten Duelle werden storniert, damit das Konto nicht gegen sich selbst gewertet wird.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setMergeConfirmData(null)}
                        className="py-3 px-6 sm:px-8 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-slate-200 cursor-pointer text-center shrink-0"
                      >
                        Abbrechen
                      </button>
                      <button
                        type="button"
                        disabled={mergeLoadingId === pair.id}
                        onClick={async () => {
                          const p = mergeConfirmData.pair;
                          const tId = mergeConfirmData.targetId;
                          setMergeConfirmData(null);
                          await handleExecuteMerge(p, tId);
                        }}
                        className="flex-1 min-w-0 bg-[#1b4332] hover:bg-[#153326] disabled:opacity-50 text-white rounded-xl uppercase tracking-wider shadow-lg transition-all active:scale-95 border border-[#1b4332] py-3 px-4 text-xs font-black flex items-center justify-center cursor-pointer text-center"
                      >
                        {mergeLoadingId === pair.id ? (
                          <span className="inline-flex items-center justify-center gap-2">
                            <i className="fa-solid fa-circle-notch fa-spin"></i>
                            <span>Führe zusammen...</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap">
                            <i className="fa-solid fa-check text-sm shrink-0"></i>
                            <span>Zusammenführung bestätigen</span>
                          </span>
                        )}
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Batch Duplicate Pairs Merge Confirmation Modal */}
      {batchConfirmData && (
        <div className="fixed inset-0 bg-[#1b4332]/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4 font-sans animate-in fade-in duration-200">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-lg sm:max-w-xl shadow-2xl overflow-hidden -200 space-y-0">
            <div className="bg-[#1b4332] text-white p-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-emerald-300 text-lg shrink-0">
                  <i className="fa-solid fa-layer-group"></i>
                </div>
                <div>
                  <h3 className="text-base font-black uppercase tracking-tight text-white">
                    Stapelzusammenführung Bestätigen
                  </h3>
                  <p className="text-xs text-emerald-200 font-medium">
                    {batchConfirmData.pairs.length} Personenpaare verarbeiten
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBatchConfirmData(null)}
                className="text-emerald-200 hover:text-white transition-colors text-lg p-1 cursor-pointer"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="bg-blue-50 border-2 border-blue-200 rounded-xl p-4 text-xs space-y-2">
                <div className="flex items-center gap-2 text-blue-900 font-extrabold text-xs uppercase tracking-wide">
                  <i className="fa-solid fa-building-columns text-blue-600 text-sm"></i>
                  Tenant & Mitgliedschaften
                </div>
                <p className="text-slate-800 font-bold leading-relaxed">
                  Für alle {batchConfirmData.pairs.length} ausgewählten Paarungen werden die Vereinsmitgliedschaften (Setunion aller Tenants) und lokalen Daten (Matchhistorie, Buchungen, Arbeitseinsätze) vollständig im jeweiligen Zielaccount gebündelt.
                </p>
              </div>

              {batchConfirmData.totalConflicts > 0 && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 text-xs text-amber-950 flex items-start gap-3">
                  <i className="fa-solid fa-triangle-exclamation text-amber-600 text-base shrink-0 mt-0.5"></i>
                  <div className="space-y-1">
                    <p className="font-extrabold text-amber-900">
                      Insgesamt {batchConfirmData.totalConflicts} direkte Matchkonflikte
                    </p>
                    <p className="text-[11px] text-amber-800 font-medium leading-relaxed">
                      Direkte Duelle zwischen zusammengeführten Konten werden storniert, um Selbstduelle zu verhindern.
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setBatchConfirmData(null)}
                  className="py-3 px-6 sm:px-8 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-slate-200 cursor-pointer text-center shrink-0"
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const pairs = batchConfirmData.pairs;
                    setBatchConfirmData(null);
                    await executeBatchMerge(pairs);
                  }}
                  className="flex-1 min-w-0 bg-[#1b4332] hover:bg-[#153326] text-white rounded-xl uppercase tracking-wider shadow-lg transition-all active:scale-95 border border-[#1b4332] py-3 px-4 text-xs font-black flex items-center justify-center cursor-pointer text-center"
                >
                  <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap">
                    <i className="fa-solid fa-check text-sm shrink-0"></i>
                    <span>Alle {batchConfirmData.pairs.length} Paarungen zusammenführen</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Dynamic League Create / Edit Modal */}
      {isLeagueModalOpen && (
        <div className="fixed inset-0 bg-[#1b4332]/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4 font-sans">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-md shadow-2xl p-6 -200 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3 text-slate-800">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 font-bold">
                  <i className="fa-solid fa-trophy"></i>
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                    {editingLeague ? "Liga bearbeiten" : "Neue Liga anlegen"}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    {editingLeague ? "Passe den Namen und die Beschreibung an." : "Erstelle eine neue Wettbewerbskategorie."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsLeagueModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-base"></i>
              </button>
            </div>

            <form onSubmit={handleSaveLeague} className="space-y-4">
              <div>
                <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                  Ligenname <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="z.B. Herren, Damen, Herren Einzel"
                  value={leagueFormData.name}
                  onChange={(e) => setLeagueFormData({ ...leagueFormData, name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl h-8 px-3 py-1 text-sm text-slate-900 focus:outline-none focus:border-[#1b4332] focus:bg-white transition-all placeholder:font-normal placeholder:text-slate-400 font-sans font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-black uppercase text-slate-700 mb-1">
                  Beschreibung <span className="text-slate-400 font-normal text-[11px]">(optional)</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="Optionale Details zur Kategorie..."
                  value={leagueFormData.description}
                  onChange={(e) => setLeagueFormData({ ...leagueFormData, description: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:border-[#1b4332] focus:bg-white transition-all font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                />
              </div>

              <div>
                <label className="block text-xs font-black uppercase text-slate-700 mb-2">
                  Status
                </label>
                <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
                  <input
                    type="checkbox"
                    checked={leagueFormData.active}
                    onChange={(e) => setLeagueFormData({ ...leagueFormData, active: e.target.checked })}
                    className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-900 block">
                      {leagueFormData.active ? "Status: Aktiv" : "Status: Inaktiv"}
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      {leagueFormData.active
                        ? "Spieler können an dieser Liga teilnehmen und Matches eintragen."
                        : "Liga ist für neue Spiele deaktiviert, historische Matches bleiben erhalten."}
                    </span>
                  </div>
                </label>
              </div>

              <div>
                <label className="block text-xs font-black uppercase text-slate-700 mb-1.5 mt-2">
                  Berechtigte Geschlechter / Zielgruppe
                </label>
                <p className="text-[11px] text-slate-500 mb-2">
                  Bestimmt, welche Spieler beim automatischen Regelabgleich (Waterfall) in diese Liga fallen.
                </p>

                {/* Quick Presets */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setLeagueFormData({ ...leagueFormData, allowedGenders: ["m"] })}
                    className={`py-2 px-2 text-[11px] font-bold rounded-lg border text-center transition-all cursor-pointer ${
                      leagueFormData.allowedGenders?.length === 1 && leagueFormData.allowedGenders?.includes("m")
                        ? "bg-blue-50 border-blue-400 text-blue-800 shadow-2xs"
                        : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <i className="fa-solid fa-mars mr-1 text-blue-600"></i>
                    Nur Herren
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeagueFormData({ ...leagueFormData, allowedGenders: ["w"] })}
                    className={`py-2 px-2 text-[11px] font-bold rounded-lg border text-center transition-all cursor-pointer ${
                      leagueFormData.allowedGenders?.length === 1 && leagueFormData.allowedGenders?.includes("w")
                        ? "bg-pink-50 border-pink-400 text-pink-800 shadow-2xs"
                        : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <i className="fa-solid fa-venus mr-1 text-pink-600"></i>
                    Nur Damen
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeagueFormData({ ...leagueFormData, allowedGenders: ["m", "w", "u"] })}
                    className={`py-2 px-2 text-[11px] font-bold rounded-lg border text-center transition-all cursor-pointer ${
                      (leagueFormData.allowedGenders?.includes("u") || (leagueFormData.allowedGenders?.includes("m") && leagueFormData.allowedGenders?.includes("w")))
                        ? "bg-emerald-50 border-emerald-400 text-emerald-800 shadow-2xs"
                        : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <i className="fa-solid fa-venus-mars mr-1 text-emerald-600"></i>
                    Offen (Alle)
                  </button>
                </div>
              </div>

              {/* Altersbegrenzung / Alterskriterien */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-bold text-slate-700">
                    Altersbegrenzung & Kriterien
                  </label>
                  <span className="text-[10px] text-slate-400 font-semibold">
                    Optional (Berechnung via Geburtsdatum)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Mindestalter (Jahre)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="120"
                      value={leagueFormData.minAge !== undefined && leagueFormData.minAge !== null ? leagueFormData.minAge : ""}
                      onChange={(e) => {
                        const val = e.target.value === "" ? null : parseInt(e.target.value, 10);
                        setLeagueFormData({ ...leagueFormData, minAge: isNaN(val as number) ? null : val });
                      }}
                      placeholder="z.B. 18 (leer = egal)"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1b4332] font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Höchstalter (Jahre)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="120"
                      value={leagueFormData.maxAge !== undefined && leagueFormData.maxAge !== null ? leagueFormData.maxAge : ""}
                      onChange={(e) => {
                        const val = e.target.value === "" ? null : parseInt(e.target.value, 10);
                        setLeagueFormData({ ...leagueFormData, maxAge: isNaN(val as number) ? null : val });
                      }}
                      placeholder="z.B. 18 (leer = egal)"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-[#1b4332] font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 pt-2">
                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={savingLeague}
                    onClick={() => setIsLeagueModalOpen(false)}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-slate-200 cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={savingLeague || !leagueFormData.name.trim()}
                    className="flex-1 py-2.5 bg-[#1b4332] hover:bg-black disabled:opacity-50 text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    {savingLeague ? (
                      <>
                        <i className="fa-solid fa-circle-notch fa-spin"></i>
                        <span>Speichern...</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-floppy-disk"></i>
                        <span>{editingLeague ? "Änderungen speichern" : "Liga anlegen"}</span>
                      </>
                    )}
                  </button>
                </div>
                {editingLeague && (
                  <div className="pt-3 mt-1 border-t border-slate-200/80 flex items-center justify-between">
                    <button
                      type="button"
                      disabled={exportingLeagueId === editingLeague.id}
                      onClick={() => handleExportLeague(editingLeague)}
                      className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-800 rounded-lg text-xs font-bold transition-all border border-emerald-200 cursor-pointer inline-flex items-center gap-1.5 shadow-2xs group"
                      title="Alle Daten dieser Liga als Excel (.xlsx) exportieren"
                    >
                      {exportingLeagueId === editingLeague.id ? (
                        <i className="fa-solid fa-circle-notch fa-spin text-emerald-700"></i>
                      ) : (
                        <i className="fa-solid fa-file-excel text-emerald-600 group-hover:text-white"></i>
                      )}
                      <span>Excel-Export</span>
                    </button>
                  </div>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* League Reset Test Data Modal */}
      {leagueToResetTestData && (
        <div className="fixed inset-0 bg-[#1b4332]/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4 font-sans animate-in fade-in duration-200">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-md shadow-2xl p-6 -200 space-y-4">
            <div className="flex items-center gap-3 text-purple-600">
              <div className="w-10 h-10 rounded-xl bg-purple-100 flex items-center justify-center text-purple-700 font-bold text-lg shrink-0">
                <i className="fa-solid fa-eraser"></i>
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                  Testdaten zurücksetzen?
                </h3>
                <p className="text-xs text-purple-600 font-medium">
                  {leagueToResetTestData.active ? "Löschsperre aktiv (Aktive Liga)" : "Dynamische Spieldaten werden gelöscht"}
                </p>
              </div>
            </div>

            {leagueToResetTestData.active ? (
              <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 text-xs font-medium text-amber-950 space-y-3 leading-relaxed">
                <div className="flex items-center gap-2 font-black text-amber-900 text-sm">
                  <i className="fa-solid fa-shield-halved text-amber-600 text-base"></i>
                  <span>Löschsperre: Aktive Liveliga</span>
                </div>
                <p className="text-slate-700">
                  Die Liga &ldquo;<span className="font-bold text-slate-900">{leagueToResetTestData.name}</span>&rdquo; ist aktuell <span className="font-bold text-emerald-700">AKTIV</span> geschaltet. Um das versehentliche Löschen von Livedaten zu verhindern, ist das Zurücksetzen von Testdaten für aktive Ligen strikt gesperrt.
                </p>
                <p className="text-slate-600 text-[11px]">
                  <strong>Schritt 1:</strong> Setze die Liga auf <strong>INAKTIV</strong>. Anschließend kannst du die Testdaten mit manueller Textbestätigung und automatischem Sicherheitssnapshot bereinigen.
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => handleDeactivateAndKeepModal(leagueToResetTestData)}
                    className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <i className="fa-solid fa-power-off"></i>
                    <span>Liga jetzt auf Inaktiv setzen</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="bg-purple-50 border border-purple-200 rounded-xl p-4 text-xs font-medium text-purple-950 space-y-2 leading-relaxed">
                  <p className="font-bold text-slate-900 text-sm">
                    Möchtest du alle Testdaten der inaktiven Liga &ldquo;<span className="text-purple-700">{leagueToResetTestData.name}</span>&rdquo; zurücksetzen?
                  </p>
                  <ul className="text-slate-700 list-disc list-inside space-y-1">
                    <li>Alle eingetragenen <span className="font-bold text-slate-900">Matches &amp; Platzbuchungen</span> dieser Liga werden gelöscht.</li>
                    <li><span className="font-bold text-slate-900">Punktelogs und Korrekturen</span> werden bereinigt.</li>
                    <li>Die Punktestände der zugeordneten Spieler werden auf den <span className="font-bold text-slate-900">Startwert</span> zurückgesetzt.</li>
                  </ul>
                  <div className="mt-2 pt-2 border-t border-purple-200/80 text-[11px] text-purple-900 flex items-start gap-1.5">
                    <i className="fa-solid fa-shield text-purple-600 mt-0.5 shrink-0"></i>
                    <span><strong>Automatischer Snapshot:</strong> Direkt vor der Bereinigung wird ein Sicherheitssnapshot angelegt, der im Notfall über den Backupbereich wiederhergestellt werden kann.</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-black uppercase text-slate-700">
                    Tippe zur Freigabe das Wort <span className="text-purple-700 underline decoration-2">löschen</span> ein:
                  </label>
                  <input
                    type="text"
                    value={resetConfirmText}
                    onChange={(e) => setResetConfirmText(e.target.value)}
                    placeholder="löschen"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-purple-600 focus:bg-white transition-all font-sans font-medium placeholder:font-normal placeholder:text-slate-400"
                  />
                </div>
              </>
            )}

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                disabled={resetTestDataLoading}
                onClick={() => {
                  setLeagueToResetTestData(null);
                  setResetConfirmText("");
                }}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-slate-200 cursor-pointer"
              >
                Abbrechen
              </button>
              {!leagueToResetTestData.active && (
                <button
                  type="button"
                  disabled={resetTestDataLoading || resetConfirmText.trim().toLowerCase() !== "löschen"}
                  onClick={handleConfirmResetTestData}
                  className="flex-1 py-2.5 bg-purple-600 hover:bg-purple-700 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-md transition-all active:scale-95 border border-purple-600 cursor-pointer flex items-center justify-center gap-2"
                >
                  {resetTestDataLoading ? (
                    <>
                      <i className="fa-solid fa-circle-notch fa-spin"></i>
                      <span>Sichere &amp; Lösche...</span>
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-eraser"></i>
                      <span>Testdaten löschen</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* League Archive Confirmation Modal */}
      {leagueToArchive && (
        <div className="fixed inset-0 bg-[#1b4332]/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4 font-sans animate-in fade-in duration-200">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-md shadow-2xl p-6 -200 space-y-4">
            <div className="flex items-center gap-3 text-amber-600">
              <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700 font-bold text-lg shrink-0">
                <i className="fa-solid fa-box-archive"></i>
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                  Liga archivieren
                </h3>
                <p className="text-xs text-amber-700 font-medium">
                  {leagueToArchive.name}
                </p>
              </div>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-950 space-y-2.5 leading-relaxed">
              <p className="font-bold text-slate-900 text-sm">
                Möchtest du die Liga &ldquo;<span className="text-amber-800">{leagueToArchive.name}</span>&rdquo; wirklich archivieren?
              </p>
              <ul className="list-disc pl-4 space-y-1 text-slate-700 font-medium">
                <li>Die Liga wird als <strong>Inaktiv / Archiviert</strong> markiert.</li>
                <li>Zugeordnete Spielerprofile werden freigegeben (ihre Ligazuordnung wird zurückgesetzt), sodass sie über die Waterfallregeln neu zugeordnet werden können.</li>
                <li>Alle historischen Spiele, Ranglistenpunkte und Ergebnisse bleiben <strong>vollständig erhalten</strong>.</li>
                <li>Du kannst die Liga jederzeit mit einem Klick auf <strong>Wiederherstellen</strong> reaktivieren.</li>
              </ul>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                disabled={archiveLeagueLoading}
                onClick={() => setLeagueToArchive(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-slate-200 cursor-pointer text-center"
              >
                Abbrechen
              </button>
              <button
                type="button"
                disabled={archiveLeagueLoading}
                onClick={handleConfirmArchiveLeague}
                className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl font-bold text-xs uppercase tracking-wider shadow-sm transition-all active:scale-95 border border-amber-600 cursor-pointer flex items-center justify-center gap-1.5"
              >
                {archiveLeagueLoading ? (
                  <>
                    <i className="fa-solid fa-circle-notch fa-spin"></i>
                    <span>Archiviere...</span>
                  </>
                ) : (
                  <>
                    <i className="fa-solid fa-box-archive"></i>
                    <span>Jetzt archivieren</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog Modal */}
      {showConfigConfirmModal && (
        <div className="fixed inset-0 bg-[#1b4332]/40 backdrop-blur-sm z-[100] flex items-center justify-center p-4 font-sans">
          <div className="border-none outline-none bg-white rounded-2xl w-full max-w-md shadow-2xl p-6 -200 space-y-4">
            <div className="flex items-center gap-3 text-amber-600">
              <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700 font-bold text-lg shrink-0">
                <i className="fa-solid fa-triangle-exclamation"></i>
              </div>
              <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                Neuberechnung Bestätigen
              </h3>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs font-semibold text-amber-950 space-y-2 leading-relaxed">
              <p className="font-extrabold text-amber-900 text-sm">
                Achtung: Dies löst eine automatische Neuberechnung aller Spiele ab dem{" "}
                <span className="underline decoration-2">
                  {(() => {
                    const rawDate = showConfigConfirmModal === "save"
                      ? configFormData.effective_date
                      : configVersions.find((v) => v.id === deleteTargetConfigId)?.effective_date;
                    if (!rawDate) return "Stichtag";
                    const parts = rawDate.split("-");
                    return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : rawDate;
                  })()}
                </span>{" "}
                aus.
              </p>
              <p className="text-slate-600 font-normal">
                {showConfigConfirmModal === "save"
                  ? "Alle ab einschließlich diesem Stichtag ausgetragenen Matches werden in der Datenbank chronologisch mit den neuen Parametern neu ausgewertet. Die Punktestände der Spieler verändern sich entsprechend in Echtzeit."
                  : "Die ausgewählte Konfiguration wird entfernt. Alle betroffenen Matches werden mit dem davor gültigen Regelwerk neu berechnet."}
              </p>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                disabled={recalculatingConfig}
                onClick={() => setShowConfigConfirmModal(null)}
                className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs uppercase tracking-wider transition-colors border border-slate-200 cursor-pointer text-center flex items-center justify-center"
              >
                Abbrechen
              </button>
              <button
                type="button"
                disabled={recalculatingConfig}
                onClick={showConfigConfirmModal === "save" ? handleConfirmSaveConfig : handleConfirmDeleteConfig}
                className="bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl uppercase tracking-wider shadow-lg transition-all active:scale-95 border border-amber-600 py-3 px-4 text-xs font-black cursor-pointer"
                style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", width: "auto", minWidth: "max-content" }}
              >
                {recalculatingConfig ? (
                  <>
                    <i className="fa-solid fa-circle-notch fa-spin"></i>
                    <span>Berechne neu...</span>
                  </>
                ) : (
                  <>
                    <i className="fa-solid fa-check text-sm"></i>
                    <span>Bestätigen & Neuberechnen</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* League Rule Editor Modal */}
      {managingRulesLeague && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-[100] flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-2xl shadow-2xl">
            <LeagueRuleEditor
              leagueId={managingRulesLeague.id}
              leagueName={managingRulesLeague.name}
              onClose={() => setManagingRulesLeague(null)}
              onSaved={() => {
                loadConfigVersions();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
