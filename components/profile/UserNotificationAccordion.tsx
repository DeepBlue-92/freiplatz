import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Check,
} from "lucide-react";
import {
  UserNotificationSettings,
  SystemwideNotificationSettings,
  NotificationEventKey,
} from "../../types/notifications";
import {
  DEFAULT_USER_NOTIFICATION_SETTINGS,
  DEFAULT_SYSTEMWIDE_NOTIFICATION_SETTINGS,
} from "../../services/notificationTemplates";
import {
  loadClubEmailTemplatesData,
  isEventGloballyActiveSync,
  isGlobalEmailPausedSync,
} from "../../services/emailTemplateStorage";
import { ClubSettings } from "../../services/db";

interface UserNotificationAccordionProps {
  settings?: UserNotificationSettings;
  onChange: (updatedSettings: UserNotificationSettings) => void;
  clubId?: string;
  primaryColor?: string;
  clubSettings?: ClubSettings;
}

interface EventItemConfig {
  key: NotificationEventKey;
  labelKey: string;
  descKey: string;
  label: string;
  description: string;
}

// 5 Events in the exact order requested by user:
// 1. Buchungsbestätigung
// 2. Buchungsstornierung
// 3. Buchungsänderung
// 4. Neuer Hobbyligabeitrag
// 5. Matchergebnis eingetragen
const ORDERED_EVENT_ITEMS: EventItemConfig[] = [
  {
    key: "RESERVATION_CONFIRMED",
    labelKey: "notifications.events.reservationConfirmed.label",
    descKey: "notifications.events.reservationConfirmed.desc",
    label: "Buchungsbestätigung",
    description: "E-Mail unmittelbar nach erfolgreicher Platzreservierung erhalten.",
  },
  {
    key: "RESERVATION_CANCELLED",
    labelKey: "notifications.events.reservationCancelled.label",
    descKey: "notifications.events.reservationCancelled.desc",
    label: "Buchungsstornierung",
    description: "Benachrichtigung per E-Mail, wenn eine Buchung storniert wird.",
  },
  {
    key: "RESERVATION_MODIFIED",
    labelKey: "notifications.events.reservationModified.label",
    descKey: "notifications.events.reservationModified.desc",
    label: "Buchungsänderung",
    description: "E-Mail bei Änderungen an bestehenden Buchungen (Uhrzeit, Platz, Mitspieler).",
  },
  {
    key: "HOBBYLIGA_NEW_POST",
    labelKey: "notifications.events.hobbyligaNewPost.label",
    descKey: "notifications.events.hobbyligaNewPost.desc",
    label: "Neuer Hobbyligabeitrag",
    description: "Benachrichtigung bei neuen Beiträgen auf der Pinnwand der Hobbyliga.",
  },
  {
    key: "MATCH_RESULT_SUBMITTED",
    labelKey: "notifications.events.matchResultSubmitted.label",
    descKey: "notifications.events.matchResultSubmitted.desc",
    label: "Matchergebnis eingetragen",
    description: "Ergebnismitteilung, wenn dein Spielpartner ein Matchergebnis erfasst hat.",
  },
];

export const UserNotificationAccordion: React.FC<UserNotificationAccordionProps> = ({
  settings,
  onChange,
  clubId = "sv-neuhausen",
  clubSettings,
}) => {
  const { t } = useTranslation();
  // Collapsed by default as requested
  const [isOpen, setIsOpen] = useState(false);

  // Club systemwide master status & emergency stop status (live from clubSettings + async load)
  const [systemwideActive, setSystemwideActive] = useState<SystemwideNotificationSettings>(() => {
    const initial: SystemwideNotificationSettings = { ...DEFAULT_SYSTEMWIDE_NOTIFICATION_SETTINGS };
    for (const item of ORDERED_EVENT_ITEMS) {
      initial[item.key] = isEventGloballyActiveSync(clubId, item.key);
    }
    if (clubSettings?.systemwide_active_events && typeof clubSettings.systemwide_active_events === "object") {
      return {
        ...initial,
        ...clubSettings.systemwide_active_events,
      };
    }
    return initial;
  });

  const [isGlobalEmailPaused, setIsGlobalEmailPaused] = useState<boolean>(() => {
    if (typeof clubSettings?.is_global_email_paused === "boolean") {
      return clubSettings.is_global_email_paused;
    }
    return isGlobalEmailPausedSync(clubId);
  });

  useEffect(() => {
    if (clubSettings?.systemwide_active_events && typeof clubSettings.systemwide_active_events === "object") {
      setSystemwideActive({
        ...DEFAULT_SYSTEMWIDE_NOTIFICATION_SETTINGS,
        ...clubSettings.systemwide_active_events,
      });
    }
    if (typeof clubSettings?.is_global_email_paused === "boolean") {
      setIsGlobalEmailPaused(clubSettings.is_global_email_paused);
    }
  }, [clubSettings?.systemwide_active_events, clubSettings?.is_global_email_paused]);

  useEffect(() => {
    let isMounted = true;
    loadClubEmailTemplatesData(clubId).then((data) => {
      if (isMounted) {
        if (data.systemwideActive) {
          setSystemwideActive(data.systemwideActive);
        }
        setIsGlobalEmailPaused(data.isGlobalEmailPaused === true);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [clubId]);

  // Only show notification categories that are enabled in the Admin menu
  const visibleItems = isGlobalEmailPaused
    ? []
    : ORDERED_EVENT_ITEMS.filter((item) => systemwideActive[item.key] !== false);

  // If no notifications are active (all disabled or globally paused), hide section completely
  if (isGlobalEmailPaused || visibleItems.length === 0) {
    return null;
  }

  // Current user preferences (default is true for all unless explicitly false)
  const currentSettings: UserNotificationSettings = {
    ...DEFAULT_USER_NOTIFICATION_SETTINGS,
    ...(settings || {}),
  };

  const handleToggle = (key: NotificationEventKey) => {
    if (isGlobalEmailPaused || systemwideActive[key] === false) {
      return;
    }
    const currentVal = currentSettings[key] !== false;
    const updated = {
      ...currentSettings,
      [key]: !currentVal,
    };
    onChange(updated);
  };

  // Active count for indicator (only counting visible admin-enabled categories)
  const activeCount = visibleItems.filter((item) => currentSettings[item.key] !== false).length;

  return (
    <div className="pt-1">
      <div className="border border-slate-200 rounded-2xl bg-white overflow-hidden shadow-2xs transition-all">
        {/* Accordion Header Button */}
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors cursor-pointer select-none"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Bell className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-black uppercase tracking-wider text-slate-900 block truncate">
                {t("notifications.title", "Benachrichtigungen")}
              </span>
              <span className="text-[10px] text-slate-500 block truncate">
                {t("notifications.activeCount", "{{activeCount}} von {{total}} E-Mailkategorien aktiv", {
                  activeCount,
                  total: visibleItems.length,
                })}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
              {isOpen ? t("notifications.collapse", "Zuklappen") : t("notifications.expand", "Aufklappen")}
            </span>
            <div className="w-6 h-6 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
              {isOpen ? (
                <ChevronUp className="w-3.5 h-3.5 transition-transform" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 transition-transform" />
              )}
            </div>
          </div>
        </button>

        {/* Accordion Body Content */}
        {isOpen && (
          <div className="p-4 pt-1 border-t border-slate-100 space-y-3 animate-in fade-in slide-in-from-top-1 duration-150">
            <p className="text-[11px] text-slate-500 leading-snug">
              {t("notifications.description", "Wähle aus, für welche Ereignisse du E-Mails erhalten möchtest.")}
            </p>

            <div className="space-y-2">
              {visibleItems.map((item) => {
                const isUserEnabled = currentSettings[item.key] !== false;

                return (
                  <div
                    key={item.key}
                    onClick={() => handleToggle(item.key)}
                    className={`p-3 rounded-xl border transition-all select-none ${
                      isUserEnabled
                        ? "bg-emerald-50/40 border-emerald-200/80 hover:bg-emerald-50/70 cursor-pointer"
                        : "bg-white border-slate-200 hover:bg-slate-50 cursor-pointer"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      {/* Checkbox */}
                      <div className="pt-0.5">
                        <input
                          type="checkbox"
                          checked={isUserEnabled}
                          onChange={() => handleToggle(item.key)}
                          onClick={(e) => e.stopPropagation()}
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                      </div>

                      {/* Content */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold leading-tight text-slate-900">
                            {t(item.labelKey, item.label)}
                          </span>

                          {isUserEnabled && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-emerald-700 bg-emerald-100/70 px-1.5 py-0.2 rounded">
                              <Check className="w-2.5 h-2.5" />
                              {t("notifications.active", "Aktiv")}
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                          {t(item.descKey, item.description)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
