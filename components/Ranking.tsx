import React, { useState, useMemo, useEffect, useRef } from "react";
import { Medal } from "lucide-react";
import { RankingState, User, RankingEntry, Role, Person } from "../types";
import { ClubSettings } from "../services/db";
import { motion, AnimatePresence } from "motion/react";
import { PlayerContactModal } from "./PlayerContactModal";
import { UserAvatar, preloadAvatarUrls } from "./UserAvatar";

interface RankingProps {
  data: RankingState;
  users: Record<string, User>;
  currentUser: User;
  settings?: ClubSettings;
  onUpdate?: (newData: RankingState) => void;
}

const defaultRules = `* Forderungsrecht innerhalb der gesamten Kategorie.
* Gewinnt der Forderer, übernimmt er den Platz des Geforderten.
* Alle nachfolgenden Spieler rutschen einen Platz nach unten.
* Die Rangliste wird regelmäßig vom Administrator aktualisiert.`;

const getUserObject = (
  rawName: string,
  users: Record<string, User> = {}
): User | null => {
  if (!rawName) return null;
  const trimmed = rawName.trim();
  const lower = trimmed.toLowerCase();

  if (users[trimmed]) {
    return users[trimmed];
  }
  if (users[lower]) {
    return users[lower];
  }

  return (
    Object.values(users).find((u) => {
      if (!u) return false;
      const full = `${u.firstName || ""} ${u.lastName || ""}`.trim();
      const reverseFull = `${u.lastName || ""}, ${u.firstName || ""}`
        .trim()
        .replace(/^, |,$/, "");
      const uName = (u.name || "").toLowerCase();
      const uUsername = ((u as any).username || "").toLowerCase();
      const uKlarname = (u.klarname || "").toLowerCase();
      const uId = (u.id || "").toLowerCase();

      return (
        uId === lower ||
        uName === lower ||
        uUsername === lower ||
        uKlarname === lower ||
        (full && full.toLowerCase() === lower) ||
        (reverseFull && reverseFull.toLowerCase() === lower)
      );
    }) || null
  );
};

const formatResolvedDisplayName = (
  rawName: string,
  u: User | null
): string => {
  if (u) {
    const fullName = `${u.firstName || ""} ${u.lastName || ""}`.trim();
    if (fullName) return fullName;
    if (
      u.klarname &&
      u.klarname.trim().toLowerCase() !== (u.name || "").toLowerCase() &&
      u.klarname.trim().toLowerCase() !== ((u as any).username || "").toLowerCase()
    ) {
      return u.klarname;
    }
    return u.klarname || u.name;
  }
  return rawName;
};

const RankingView: React.FC<RankingProps> = ({
  data,
  users,
  currentUser,
  settings,
}) => {
  const categories = data.categories || [];
  const defaultCategory = categories.length > 0 ? categories[0].id : "";
  const [activeCategory, setActiveCategory] = useState<string>(defaultCategory);

  const [selectedContactUser, setSelectedContactUser] = useState<User | Person | null>(null);
  const [selectedContactRank, setSelectedContactRank] = useState<number | undefined>(undefined);

  const [isMobile, setIsMobile] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (
      categories.length > 0 &&
      !categories.find((c) => c.id === activeCategory)
    ) {
      setActiveCategory(categories[0].id);
    }
  }, [categories, activeCategory]);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  const currentCategory =
    categories.find((c) => c.id === activeCategory) || categories[0];

  // View layout is determined globally by Vereinsadmin configuration (no player toggle)
  const viewLayout: "pyramid" | "list" = useMemo(() => {
    // 1. Club-wide setting in ClubSettings
    const globalMode =
      settings?.rankingViewMode || (settings as any)?.rankingDisplay;
    if (
      globalMode === "list" ||
      globalMode === "linear" ||
      globalMode === "table"
    ) {
      return "list";
    }
    if (globalMode === "pyramid") {
      return "pyramid";
    }

    // 2. RankingState global viewMode
    if (
      data.viewMode === "list" ||
      (data.viewMode as string) === "linear" ||
      (data.viewMode as string) === "table"
    ) {
      return "list";
    }
    if (data.viewMode === "pyramid") {
      return "pyramid";
    }

    // 3. Category-specific layout set by admin
    if (
      currentCategory?.layout === "linear" ||
      (currentCategory?.layout as string) === "list" ||
      (currentCategory?.layout as string) === "table"
    ) {
      return "list";
    }

    return "pyramid";
  }, [
    settings?.rankingViewMode,
    (settings as any)?.rankingDisplay,
    data.viewMode,
    currentCategory?.layout,
  ]);

  const rawEntries = useMemo(() => {
    if (!currentCategory) return [];
    return currentCategory.entries || [];
  }, [currentCategory]);

  // O(1) Lookup-Index für alle Vereinsmitglieder (verhindert wiederholte Linearsuchen je Zeile)
  const userLookupMap = useMemo(() => {
    const map = new Map<string, User>();
    if (!users) return map;

    for (const [key, u] of Object.entries(users) as Array<[string, User]>) {
      if (!u) continue;
      const cleanKey = key.trim().toLowerCase();
      if (cleanKey && !map.has(cleanKey)) map.set(cleanKey, u);
    }

    for (const u of Object.values(users) as User[]) {
      if (!u) continue;
      const full = `${u.firstName || ""} ${u.lastName || ""}`.trim().toLowerCase();
      const reverseFull = `${u.lastName || ""}, ${u.firstName || ""}`
        .trim()
        .replace(/^, |,$/, "")
        .toLowerCase();
      const candidates = [
        (u.id || "").trim().toLowerCase(),
        (u.name || "").trim().toLowerCase(),
        ((u as any).username || "").trim().toLowerCase(),
        (u.klarname || "").trim().toLowerCase(),
        full,
        reverseFull,
      ];
      for (const candidate of candidates) {
        if (candidate && !map.has(candidate)) {
          map.set(candidate, u);
        }
      }
    }
    return map;
  }, [users]);

  const resolveRankingUser = (rawName: string): User | null => {
    if (!rawName || !users) return null;
    const trimmed = rawName.trim();
    const lower = trimmed.toLowerCase();
    return users[trimmed] || users[lower] || userLookupMap.get(lower) || null;
  };

  // Profilbilder der aktiven Kategorie priorisiert vorwärmen (Top-Ränge zuerst)
  useEffect(() => {
    if (!rawEntries.length) return;
    const urls = rawEntries
      .map((entry) => resolveRankingUser(entry.userName)?.avatarUrl)
      .filter((url): url is string => Boolean(url));
    if (urls.length > 0) {
      preloadAvatarUrls(urls, 60);
    }
  }, [rawEntries, userLookupMap]);

  const filteredEntries = rawEntries;

  // Pyramid data structure (based on all raw entries)
  const pyramidData = useMemo(() => {
    const entriesToUse = rawEntries;
    if (!entriesToUse || entriesToUse.length === 0) return [];
    const rows: (RankingEntry | null)[][] = [];
    let currentIdx = 0;
    let rowSize = 1;

    while (currentIdx < entriesToUse.length) {
      const row: (RankingEntry | null)[] = [];
      for (let i = 0; i < rowSize; i++) {
        if (currentIdx < entriesToUse.length) {
          row.push(entriesToUse[currentIdx]);
          currentIdx++;
        } else {
          row.push(null);
        }
      }
      rows.push(row);
      rowSize++;
    }
    return rows;
  }, [rawEntries]);

  const scalingFactor = useMemo(() => {
    if (!pyramidData || pyramidData.length === 0) return 1;
    let base = 1;
    if (isMobile) base = 0.85;
    return base;
  }, [pyramidData, isMobile]);

  if (!currentCategory) {
    return (
      <div className="w-full text-center p-12 text-slate-500 font-bold bg-white rounded-2xl border border-slate-200 shadow-sm">
        Derzeit sind keine Ranglisten verfügbar.
      </div>
    );
  }

  const renderRulesContent = (markdownText: string) => {
    if (!markdownText) return null;
    const lines = markdownText.split("\n");
    return (
      <ul className="list-disc pl-5 space-y-2 pb-2">
        {lines.map((line, idx) => {
          let trimmed = line.trim();
          if (!trimmed) return null;

          let isBullet = false;
          if (trimmed.startsWith("* ") || trimmed.startsWith("- ")) {
            trimmed = trimmed.substring(2);
            isBullet = true;
          } else if (trimmed.startsWith("•")) {
            trimmed = trimmed.substring(1).trim();
            isBullet = true;
          }

          const parts = trimmed.split("**");
          const formattedText = parts.map((part, partIdx) => {
            if (partIdx % 2 === 1) {
              return (
                <strong key={partIdx} className="font-black text-slate-800">
                  {part}
                </strong>
              );
            }
            return part;
          });

          if (isBullet) {
            return (
              <li
                key={idx}
                className="text-xs font-medium text-slate-600 leading-relaxed marker:text-slate-400"
              >
                {formattedText}
              </li>
            );
          } else {
            return (
              <div
                key={idx}
                className="text-xs font-medium text-slate-600 leading-relaxed -ml-5"
              >
                {formattedText}
              </div>
            );
          }
        })}
      </ul>
    );
  };

  const handleOpenContact = (entry: RankingEntry, rank: number, preResolved?: User | null) => {
    const u = preResolved !== undefined ? preResolved : resolveRankingUser(entry.userName);
    if (u) {
      setSelectedContactUser(u);
      setSelectedContactRank(rank);
    } else {
      setSelectedContactUser({
        id: entry.id,
        name: entry.userName,
        firstName: entry.userName,
        lastName: "",
        gender: "m",
        showContactInfo: false,
        role: Role.MITGLIED,
        vereinsId: settings?.vereinsId || settings?.id || currentUser?.vereinsId || "sv-neuhausen",
      });
      setSelectedContactRank(rank);
    }
  };

  const isEntryCurrentUser = (entry: RankingEntry, preResolved?: User | null): boolean => {
    if (!currentUser) return false;
    const u = preResolved !== undefined ? preResolved : resolveRankingUser(entry.userName);
    if (u && u.id === currentUser.id) return true;
    const eLower = (entry.userName || "").toLowerCase().trim();
    return (
      eLower === (currentUser.name || "").toLowerCase().trim() ||
      eLower === (currentUser.klarname || "").toLowerCase().trim() ||
      eLower === `${currentUser.firstName || ""} ${currentUser.lastName || ""}`.toLowerCase().trim()
    );
  };

  return (
    <div className="max-w-[1600px] mx-auto lg:px-4 lg:py-4 flex flex-col gap-3.5 sm:gap-4 w-full flex-grow lg:animate-in lg:fade-in lg:duration-500 min-h-0 overflow-hidden">
      
      {/* 1. TOP HEADER & CATEGORY TABS (LIGHT MODE) */}
      <div className={`bg-white rounded-2xl border border-slate-200 shadow-sm ${categories.length <= 1 ? "hidden lg:block lg:p-5 lg:space-y-4" : "p-2.5 sm:p-3 lg:p-5 lg:space-y-4"}`}>
        <div className="hidden lg:flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-emerald-50 rounded-2xl text-[var(--color-primary)] shrink-0">
              <Medal className="w-5 h-5 text-[var(--color-primary)]" strokeWidth={1.8} />
            </div>
            <div>
              <div className="flex items-baseline gap-2">
                <h3 className="text-xl font-bold text-slate-900 uppercase tracking-wider">
                  Rangliste
                </h3>
              </div>
              <p className="text-xs text-slate-500 font-medium tracking-wide mt-1">
                Aktuelle Platzierungen im Überblick
              </p>
            </div>
          </div>


        </div>

        {/* Category Tabs */}
        {categories.length > 1 && (
          <div className="lg:pt-2 lg:border-t lg:border-slate-100">
            <div
              ref={tabsRef}
              className="flex relative bg-slate-100 p-1 rounded-xl border border-slate-200/80 w-full overflow-x-auto md:overflow-hidden no-scrollbar scrollbar-none gap-1"
            >
              {categories.map((cat) => {
                const isActive = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setActiveCategory(cat.id)}
                    className={`relative z-10 flex-1 py-2 px-4 rounded-lg text-xs font-bold uppercase tracking-wider transition-all duration-200 whitespace-nowrap cursor-pointer select-none ${
                      isActive
                        ? "text-slate-900 font-black"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="rankingCategoryActiveTab"
                        className="absolute inset-0 bg-white rounded-lg shadow-sm border border-slate-200 pointer-events-none"
                        transition={{ type: "spring", stiffness: 450, damping: 35 }}
                      />
                    )}
                    <span className="relative z-10">{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 2. MAIN CONTENT CARD (Pyramid or List - strictly Light Mode) */}
      <div className="bg-white pt-4 pb-4 sm:pt-6 sm:pb-6 px-4 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden flex flex-col items-center w-full">
        {/* Active Ranking Name Badge (links oben: grüne Feldfarbe, weiße Schriftfarbe) */}
        {currentCategory?.name && (
          <div className="self-start mb-3 sm:mb-0 sm:absolute sm:top-6 sm:left-6 z-20">
            <span
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-black text-xs uppercase tracking-wider text-white shadow-xs select-none"
              style={{ backgroundColor: settings?.primaryColor || "var(--color-primary, #1b4332)" }}
            >
              <i className="fa-solid fa-trophy text-[11px] text-white/90" />
              <span>{currentCategory.name}</span>
            </span>
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeCategory}-${viewLayout}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15, ease: "easeInOut" }}
            className="relative z-10 w-full flex flex-col items-center gap-4"
          >
            {viewLayout === "pyramid" ? (
              /* PYRAMID LAYOUT */
              <div className="w-full flex-1 px-2 pb-0">
                {/* Desktop View */}
                <div className="hidden md:block w-full overflow-x-auto no-scrollbar scrollbar-none">
                  <div
                    className="flex flex-col items-center gap-2 md:gap-2.5 w-full transition-transform duration-300 origin-top min-w-max mx-auto pt-3 pb-1 px-3"
                    style={{ transform: `scale(${scalingFactor})` }}
                  >
                    {pyramidData.map((row, rowIndex) => (
                      <div
                        key={rowIndex}
                        className="flex justify-center gap-2 md:gap-2.5 w-full shrink-0"
                      >
                        {row.map((entry, colIndex) => {
                          if (!entry)
                            return (
                              <div
                                key={`empty-${rowIndex}-${colIndex}`}
                                className="w-[156px] md:w-[196px] invisible h-px shrink-0"
                              ></div>
                            );
                          const absoluteIdx =
                            pyramidData
                              .slice(0, rowIndex)
                              .reduce(
                                (acc, r) =>
                                  acc + r.filter((x) => x !== null).length,
                                0
                              ) +
                            row.slice(0, colIndex).filter((x) => x !== null).length;
                          const rankNum = absoluteIdx + 1;
                          const isFirst = absoluteIdx === 0;
                          const isSecond = absoluteIdx === 1;
                          const isThird = absoluteIdx === 2;
                          const resolvedUser = resolveRankingUser(entry.userName);
                          const isCurrent = isEntryCurrentUser(entry, resolvedUser);
                          const displayName = formatResolvedDisplayName(entry.userName, resolvedUser);

                          return (
                            <div
                              key={entry.id}
                              className="w-[156px] md:w-[196px] relative group flex flex-col items-center transition-all duration-200 shrink-0"
                            >
                              {/* Rank Badge */}
                              <div
                                className={`absolute -top-2 -left-2 w-5.5 h-5.5 md:w-6 md:h-6 text-[8.5px] md:text-[10px] rounded-lg flex items-center justify-center font-black tabular-nums z-20 shadow-xs border ${
                                  isFirst
                                    ? "bg-amber-400 text-amber-950 border-amber-300 ring-2 ring-amber-400/30"
                                    : isSecond
                                    ? "bg-gradient-to-br from-slate-200 via-slate-300 to-slate-400 text-slate-900 border-slate-400 ring-2 ring-slate-300/70"
                                    : isThird
                                    ? "bg-amber-600 text-white border-amber-500"
                                    : "bg-slate-100 text-slate-600 border-slate-300"
                                }`}
                              >
                                {rankNum}
                              </div>

                              <div
                                role="button"
                                tabIndex={0}
                                onClick={() => handleOpenContact(entry, rankNum, resolvedUser)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    handleOpenContact(entry, rankNum, resolvedUser);
                                  }
                                }}
                                className={`
                                  w-full pl-3.5 pr-2.5 py-2 rounded-xl border transition-all relative overflow-visible cursor-pointer hover:shadow-md active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/50
                                  ${
                                    isCurrent
                                      ? "bg-emerald-50/80 border-emerald-400 text-emerald-950 ring-2 ring-emerald-500/30 shadow-xs"
                                      : isFirst
                                      ? "bg-amber-50/80 border-amber-300 text-amber-950 shadow-xs"
                                      : isSecond
                                      ? "bg-gradient-to-br from-slate-200 via-slate-100 to-slate-300/90 border-slate-400 ring-1 ring-slate-300/60 text-slate-900 shadow-xs"
                                      : isThird
                                      ? "bg-orange-50/70 border-orange-200 text-orange-950 shadow-xs"
                                      : "bg-white border-slate-400/80 text-slate-800 hover:border-slate-500 hover:bg-slate-50 shadow-xs"
                                  }
                                `}
                              >
                                <div className="flex items-center gap-2 min-h-[30px] md:min-h-[32px] min-w-0">
                                  <UserAvatar
                                    user={resolvedUser}
                                    name={displayName}
                                    size={28}
                                    loading={absoluteIdx < 15 ? "eager" : "lazy"}
                                    fetchPriority={absoluteIdx < 8 ? "high" : "auto"}
                                    className="ring-1 ring-slate-900/15"
                                  />
                                  <div className="flex items-center gap-1 min-w-0 flex-1">
                                    <span className="font-bold text-xs md:text-[13px] text-slate-800 truncate leading-snug">
                                      {displayName}
                                    </span>
                                    {isFirst && (
                                      <i className="fa-solid fa-crown text-amber-500 text-[9px] shrink-0" aria-hidden="true"></i>
                                    )}
                                    {isCurrent && (
                                      <span className="text-[7.5px] bg-emerald-600 text-white px-1 py-0.2 rounded font-black tracking-wider uppercase shrink-0">
                                        DU
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Mobile View */}
                <div className="block md:hidden w-full space-y-4">
                  {pyramidData.map((row, rowIndex) => {
                    const activeEntries = row.filter((x): x is RankingEntry => x !== null);
                    if (activeEntries.length === 0) return null;

                    return (
                      <div key={rowIndex} className="space-y-1.5">
                        <div className="flex items-center gap-2 px-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                            {rowIndex + 1}. Ebene
                          </span>
                          <div className="h-px flex-1 bg-slate-100"></div>
                        </div>

                        <div className="grid grid-cols-1 gap-1.5">
                          {row.map((entry, colIndex) => {
                            if (!entry) return null;
                            const absoluteIdx =
                              pyramidData
                                .slice(0, rowIndex)
                                .reduce(
                                  (acc, r) =>
                                    acc + r.filter((x) => x !== null).length,
                                  0
                                ) +
                              row.slice(0, colIndex).filter((x) => x !== null).length;
                            const rankNum = absoluteIdx + 1;
                            const isFirst = absoluteIdx === 0;
                            const isSecond = absoluteIdx === 1;
                            const isThird = absoluteIdx === 2;
                            const resolvedUser = resolveRankingUser(entry.userName);
                            const isCurrent = isEntryCurrentUser(entry, resolvedUser);
                            const displayName = formatResolvedDisplayName(entry.userName, resolvedUser);

                            return (
                              <div
                                key={entry.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleOpenContact(entry, rankNum, resolvedUser)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" || e.key === " ") {
                                    e.preventDefault();
                                    handleOpenContact(entry, rankNum, resolvedUser);
                                  }
                                }}
                                className={`
                                  flex items-center justify-between px-3 py-2 min-h-[46px] rounded-xl border transition-all duration-200 relative overflow-visible cursor-pointer active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/50
                                  ${
                                    isCurrent
                                      ? "bg-emerald-50/80 border-emerald-400 text-emerald-950 ring-1 ring-emerald-500 shadow-xs"
                                      : isFirst
                                      ? "bg-amber-50/80 border-amber-300 text-amber-950 shadow-xs"
                                      : isSecond
                                      ? "bg-gradient-to-br from-slate-200 via-slate-100 to-slate-300/90 border-slate-400 ring-1 ring-slate-300/60 text-slate-900 shadow-xs"
                                      : isThird
                                      ? "bg-orange-50/70 border-orange-200 text-orange-950 shadow-xs"
                                      : "bg-white border-slate-400/80 text-slate-800 hover:border-slate-500 hover:bg-slate-50 shadow-xs"
                                  }
                                `}
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <div
                                    className={`
                                      w-6 h-6 rounded-lg flex items-center justify-center text-[10px] font-black tabular-nums border shrink-0
                                      ${
                                        isFirst
                                          ? "bg-amber-400 text-amber-950 border-amber-300"
                                          : isSecond
                                          ? "bg-gradient-to-br from-slate-200 via-slate-300 to-slate-400 text-slate-900 border-slate-400 ring-1 ring-slate-300/70"
                                          : isThird
                                          ? "bg-orange-500 text-white border-orange-400"
                                          : "bg-slate-100 text-slate-600 border-slate-300"
                                      }
                                    `}
                                  >
                                    {rankNum}
                                  </div>
                                  <UserAvatar
                                    user={resolvedUser}
                                    name={displayName}
                                    size={30}
                                    loading={absoluteIdx < 15 ? "eager" : "lazy"}
                                    fetchPriority={absoluteIdx < 8 ? "high" : "auto"}
                                    className="ring-1 ring-slate-900/15"
                                  />
                                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                    <span className="font-bold text-xs text-slate-800 truncate">
                                      {displayName}
                                    </span>
                                    {isFirst && (
                                      <i className="fa-solid fa-crown text-amber-500 text-[10px] shrink-0" aria-hidden="true"></i>
                                    )}
                                    {isCurrent && (
                                      <span className="text-[7.5px] bg-emerald-600 text-white px-1.5 py-0.2 rounded font-black tracking-wider uppercase shrink-0">
                                        DU
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* MODERN TABLE / LIST LAYOUT (strictly Light Mode) */
              <div className="w-full grid grid-cols-1 lg:grid-cols-5 gap-4 lg:gap-5 text-left">
                <div className="lg:col-span-3 space-y-2">
                  {filteredEntries.map((entry, index) => {
                    const isFirst = index === 0;
                    const isSecond = index === 1;
                    const isThird = index === 2;
                    const resolvedUser = resolveRankingUser(entry.userName);
                    const isCurrent = isEntryCurrentUser(entry, resolvedUser);
                    const displayName = formatResolvedDisplayName(entry.userName, resolvedUser);

                    return (
                      <div
                        key={entry.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleOpenContact(entry, index + 1, resolvedUser)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleOpenContact(entry, index + 1, resolvedUser);
                          }
                        }}
                        className={`
                          w-full flex items-center justify-between px-3.5 py-2.5 min-h-[50px] rounded-xl border transition-all duration-200 relative overflow-visible cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/50
                          ${
                            isCurrent
                              ? "bg-emerald-50/70 border-emerald-400 text-emerald-950 ring-1 ring-emerald-500/40 shadow-sm"
                              : isFirst
                              ? "bg-amber-50/70 border-amber-300 text-amber-950 shadow-2xs"
                              : isSecond
                              ? "bg-gradient-to-br from-slate-200 via-slate-100 to-slate-300/90 border-slate-400 ring-1 ring-slate-300/60 text-slate-900 shadow-2xs"
                              : isThird
                              ? "bg-orange-50/60 border-orange-200 text-orange-950 shadow-2xs"
                              : "bg-white border-slate-400/80 text-slate-800 hover:border-slate-500 hover:bg-slate-50 shadow-2xs"
                          }
                        `}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div
                            className={`
                              w-7 h-7 md:w-8 md:h-8 rounded-xl flex items-center justify-center text-xs font-black tabular-nums border shrink-0
                              ${
                                isFirst
                                  ? "bg-amber-400 text-amber-950 border-amber-300 shadow-2xs"
                                  : isSecond
                                  ? "bg-gradient-to-br from-slate-200 via-slate-300 to-slate-400 text-slate-900 border-slate-400 ring-1 ring-slate-300/70 shadow-2xs"
                                  : isThird
                                  ? "bg-orange-500 text-white border-orange-400 shadow-2xs"
                                  : "bg-slate-100 text-slate-600 border-slate-300"
                              }
                            `}
                          >
                            {index + 1}
                          </div>
                          <UserAvatar
                            user={resolvedUser}
                            name={displayName}
                            size="sm"
                            loading={index < 15 ? "eager" : "lazy"}
                            fetchPriority={index < 8 ? "high" : "auto"}
                            className="ring-1 ring-slate-900/15"
                          />
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="font-bold text-xs md:text-sm text-slate-800 truncate">
                              {displayName}
                            </span>
                            {isFirst && (
                              <i className="fa-solid fa-crown text-amber-500 text-[11px] shrink-0" aria-hidden="true"></i>
                            )}
                            {isCurrent && (
                              <span className="text-[9px] bg-emerald-600 text-white px-1.5 py-0.2 rounded font-black tracking-wider uppercase shrink-0">
                                DU
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {filteredEntries.length === 0 && (
                    <div className="text-center text-slate-400 text-xs font-bold py-10 w-full">
                      In dieser Kategorie befinden sich aktuell keine Spieler.
                    </div>
                  )}
                </div>

                <div className="lg:col-span-2 lg:border-l lg:border-slate-100 lg:pl-5 px-2 mt-4 lg:mt-0">
                  <h4 className="text-sm font-black text-[var(--color-primary)] flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
                    <i className="fa-solid fa-circle-info"></i> Regeln der Rangliste
                  </h4>
                  {renderRulesContent(data.rules || defaultRules)}
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* 3. RULES CARD (for Pyramid view - strictly Light Mode) */}
      {viewLayout === "pyramid" && (
        <motion.div
          layout
          transition={{ duration: 0.3, ease: "easeInOut" }}
          className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-sm relative"
        >
          <div className="flex justify-between items-center mb-4 border-b border-slate-100 pb-3">
            <h4 className="text-sm font-black text-[var(--color-primary)] flex items-center gap-2">
              <i className="fa-solid fa-circle-info"></i> Regeln der Rangliste
            </h4>
          </div>

          {renderRulesContent(data.rules || defaultRules)}
        </motion.div>
      )}

      {/* Modals */}
      {selectedContactUser && (
        <PlayerContactModal
          targetUser={selectedContactUser}
          currentUser={currentUser}
          onClose={() => {
            setSelectedContactUser(null);
            setSelectedContactRank(undefined);
          }}
          rankPosition={selectedContactRank}
        />
      )}
    </div>
  );
};

export default RankingView;
