import React, { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { User, Person } from "../types";
import { resolveClubName } from "../services/clubHelper";
import { resolvePlayerDisplayName } from "../utils/playerHelper";
import { UserAvatar } from "./UserAvatar";

const canViewContactInfo = (target: any, viewer: any, _viewerClubIds?: string[]) => {
  if (!viewer) return false;
  return target?.showContactInfo !== false;
};

interface PlayerContactModalProps {
  targetUser: User | Person;
  currentUser: User | Person | null;
  onClose: () => void;
  viewerClubIds?: string[];
  rankPosition?: number | string;
  points?: number | string;
}

export const PlayerContactModal: React.FC<PlayerContactModalProps> = ({
  targetUser,
  currentUser,
  onClose,
  viewerClubIds = [],
  rankPosition,
  points,
}) => {
  const [isAnimatingIn, setIsAnimatingIn] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const handleClose = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    setIsAnimatingIn(false);
    setTimeout(() => {
      setIsClosing(false);
      onClose();
    }, 200); // Exakt 200ms Out-Animation wie beim Buchungs-Slider
  }, [isClosing, onClose]);

  useEffect(() => {
    setIsClosing(false);
    setIsAnimatingIn(false);
    const timer = setTimeout(() => setIsAnimatingIn(true), 10);
    return () => clearTimeout(timer);
  }, [targetUser?.id, targetUser?.name]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose]);

  if (!targetUser || typeof document === "undefined") return null;
  const isAllowed = canViewContactInfo(targetUser, currentUser, viewerClubIds);

  const fullName = resolvePlayerDisplayName(targetUser);
  const genderLabel = targetUser.gender === "w" ? "Damen" : "Herren";

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] flex justify-end bg-slate-900/60 backdrop-blur-[2px] transition-opacity"
      onClick={handleClose}
      onWheel={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
        }
      }}
      style={{
        opacity: !isAnimatingIn || isClosing ? 0 : 1,
        transitionDuration: isClosing ? "200ms" : "250ms",
        transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
        pointerEvents: isClosing ? "none" : "auto",
      }}
    >
      <div
        className="w-[450px] max-w-[100vw] h-[100dvh] sm:h-[100vh] bg-white shadow-2xl flex flex-col transform transition-transform pointer-events-auto overscroll-contain"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform:
            !isAnimatingIn || isClosing
              ? "translateX(100%)"
              : "translateX(0)",
          transitionDuration: isClosing ? "200ms" : "250ms",
          transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      >
        {/* Drawer Header (exakt wie Buchungs-Slider) */}
        <div className="bg-[var(--color-primary)] p-4 px-5 text-white flex justify-between items-start relative shrink-0 shadow-md overflow-hidden">
          {/* Background Relief Watermark */}
          <div className="absolute -bottom-10 -right-6 text-white opacity-[0.06] z-0 pointer-events-none transform -rotate-12">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-[140px] h-[140px]"
            >
              <circle cx="12" cy="12" r="10"></circle>
              <path d="M5.5 5.5A7.5 7.5 0 0 1 12 12A7.5 7.5 0 0 1 5.5 18.5"></path>
              <path d="M18.5 5.5A7.5 7.5 0 0 0 12 12A7.5 7.5 0 0 0 18.5 18.5"></path>
            </svg>
          </div>

          <div className="relative z-10 flex items-center gap-3.5 min-w-0 pr-3">
            <UserAvatar
              user={targetUser}
              name={fullName}
              size="lg"
              showBorder
              borderColor="border-white/40"
              loading="eager"
              fetchPriority="high"
              className="shadow-sm shrink-0"
            />
            <div className="min-w-0">
              <h3 className="text-lg font-bold tracking-tight leading-tight truncate">
                {fullName}
              </h3>
              <p className="text-[11px] font-bold text-white/90 uppercase tracking-wider truncate mt-0.5">
                {genderLabel}-Rangliste • {resolveClubName(targetUser.vereinsId)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Schließen"
            className="text-white/70 hover:text-white transition-colors bg-white/10 hover:bg-white/20 w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-sm shrink-0 relative z-10 text-sm font-medium cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-base"></i>
          </button>
        </div>

        {/* Scrollable Content Area (exakt wie Buchungs-Slider) */}
        <div
          className="p-5 overflow-y-auto flex-1 bg-slate-50 space-y-5"
          style={{ isolation: "isolate" }}
        >
          {/* Rangplatz & Punktestand */}
          {(rankPosition !== undefined || points !== undefined) && (
            <div
              className={`grid gap-3 ${
                rankPosition !== undefined && points !== undefined
                  ? "grid-cols-2"
                  : "grid-cols-1"
              }`}
            >
              {rankPosition !== undefined && (
                <div className="p-3.5 bg-white border border-slate-200 rounded-xl text-center shadow-2xs">
                  <span className="text-[10px] font-black uppercase text-slate-400 block tracking-wider">
                    Rangplatz
                  </span>
                  <span className="text-lg font-black text-slate-800 tabular-nums mt-0.5 block">
                    #{rankPosition}
                  </span>
                </div>
              )}

              {points !== undefined && (
                <div className="p-3.5 bg-white border border-slate-200 rounded-xl text-center shadow-2xs">
                  <span className="text-[10px] font-black uppercase text-slate-400 block tracking-wider">
                    Punktestand
                  </span>
                  <span className="text-lg font-black text-[var(--color-primary)] tabular-nums mt-0.5 block">
                    {typeof points === "number" ? points.toFixed(1) : points}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Contact Information Section */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs space-y-3">
            <h4 className="text-[10px] font-black uppercase text-slate-500 tracking-wider border-b border-slate-100 pb-2 flex items-center gap-1.5">
              <i className="fa-solid fa-address-book text-[11px] text-slate-400"></i>
              <span>Kontaktdaten</span>
            </h4>

            {isAllowed ? (
              <div className="space-y-2.5">
                {targetUser.phone ? (
                  <div className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200/80 rounded-xl">
                    <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-phone text-xs"></i>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">
                        Telefon
                      </span>
                      <a
                        href={`tel:${targetUser.phone}`}
                        className="text-xs font-bold text-slate-800 hover:underline break-all"
                      >
                        {targetUser.phone}
                      </a>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic py-1">
                    Keine Telefonnummer hinterlegt.
                  </p>
                )}

                {targetUser.email &&
                !targetUser.email.endsWith(".system.local") &&
                !targetUser.is_placeholder_email ? (
                  <div className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200/80 rounded-xl">
                    <div className="w-9 h-9 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-envelope text-xs"></i>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">
                        E-Mail
                      </span>
                      <a
                        href={`mailto:${targetUser.email}`}
                        className="text-xs font-bold text-slate-800 hover:underline break-all"
                      >
                        {targetUser.email}
                      </a>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic py-1">
                    Keine gültige E-Mail-Adresse hinterlegt.
                  </p>
                )}
              </div>
            ) : (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3 text-amber-900">
                <i className="fa-solid fa-lock text-amber-600 mt-0.5 text-sm shrink-0"></i>
                <div className="text-xs leading-relaxed font-medium">
                  <strong>Kontaktdaten geschützt</strong>
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    Dieser Spieler hat seine Kontaktinformationen nicht für die Rangliste freigegeben.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer (exakt wie Buchungs-Slider) */}
        <div className="px-5 py-4 border-t-2 border-slate-200 bg-slate-50 shrink-0 z-10 shadow-[0_-4px_15px_-5px_rgba(0,0,0,0.05)]">
          <button
            type="button"
            onClick={handleClose}
            className="w-full h-10 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold uppercase tracking-widest transition-all active:scale-95 cursor-pointer"
          >
            Schließen
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

