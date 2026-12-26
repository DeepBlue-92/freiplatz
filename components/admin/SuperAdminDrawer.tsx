import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Module-level stack so pressing Escape only closes the topmost open drawer.
const openDrawerStack: symbol[] = [];

export const SA_DRAWER_LABEL_CLASS =
  "block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1";

export const SA_DRAWER_SECTION_TITLE_CLASS =
  "text-[10px] font-black text-slate-500 uppercase tracking-wider border-b border-slate-100 pb-1.5";

export const SA_DRAWER_INPUT_CLASS =
  "w-full h-8 px-3 py-1 border-2 border-slate-300 rounded-xl text-sm outline-none focus:border-[#e47726] bg-slate-50 focus:bg-white transition-colors placeholder:font-normal placeholder:text-slate-400 font-sans font-medium text-slate-800";

export const SA_DRAWER_SELECT_CLASS =
  "w-full h-8 px-3 py-1 border-2 border-slate-300 rounded-xl text-sm outline-none focus:border-[#e47726] bg-slate-50 focus:bg-white transition-colors font-sans font-medium text-slate-800 cursor-pointer";

export const SA_DRAWER_TEXTAREA_CLASS =
  "w-full px-3 py-2 border-2 border-slate-300 rounded-xl text-sm outline-none focus:border-[#e47726] bg-slate-50 focus:bg-white transition-colors placeholder:font-normal placeholder:text-slate-400 font-sans font-medium text-slate-800";

export const SA_DRAWER_BTN_PRIMARY_CLASS =
  "h-10 px-4 text-white bg-[#e47726] hover:bg-[#c8631b] disabled:opacity-50 disabled:cursor-not-allowed rounded-xl shadow-md transition-transform active:scale-95 uppercase tracking-widest flex items-center justify-center gap-2 text-sm font-black cursor-pointer";

export const SA_DRAWER_BTN_SECONDARY_CLASS =
  "h-10 px-4 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl font-black text-sm uppercase tracking-widest transition-colors border border-slate-200 flex items-center justify-center gap-2 cursor-pointer";

export const SA_DRAWER_BTN_DANGER_CLASS =
  "h-10 px-4 text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl shadow-md transition-transform active:scale-95 uppercase tracking-widest flex items-center justify-center gap-2 text-sm font-black cursor-pointer";

export const SA_DRAWER_BTN_WARNING_CLASS =
  "h-10 px-4 text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl shadow-md transition-transform active:scale-95 uppercase tracking-widest flex items-center justify-center gap-2 text-sm font-black cursor-pointer";

export const SA_DRAWER_BODY_CLASS =
  "flex-1 overflow-y-auto p-5 space-y-4 font-sans";

export const SA_DRAWER_FOOTER_CLASS =
  "p-4 px-5 bg-slate-50 border-t border-slate-100 shrink-0 flex items-center gap-3";

export interface SuperAdminDrawerProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  subtitleIcon?: string;
  onClose: () => void;
  headerBgClass?: string;
  widthClass?: string;
  zIndexClass?: string;
  footer?: React.ReactNode;
  bodyClassName?: string;
  noBodyScroll?: boolean;
  children: React.ReactNode;
  overlayChildren?: React.ReactNode;
}

export default function SuperAdminDrawer({
  title,
  subtitle,
  subtitleIcon,
  onClose,
  headerBgClass = "bg-[#e47726]",
  widthClass = "w-[450px]",
  zIndexClass = "z-[99999]",
  footer,
  bodyClassName,
  noBodyScroll = false,
  children,
  overlayChildren,
}: SuperAdminDrawerProps) {
  const [isAnimatingIn, setIsAnimatingIn] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const closeTimeoutRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  const drawerTokenRef = useRef<symbol>(Symbol("SuperAdminDrawer"));

  onCloseRef.current = onClose;

  useEffect(() => {
    const token = drawerTokenRef.current;
    openDrawerStack.push(token);
    const raf = window.requestAnimationFrame(() => setIsAnimatingIn(true));

    return () => {
      window.cancelAnimationFrame(raf);
      const idx = openDrawerStack.indexOf(token);
      if (idx !== -1) openDrawerStack.splice(idx, 1);
      if (closeTimeoutRef.current !== null) {
        window.clearTimeout(closeTimeoutRef.current);
      }
    };
  }, []);

  const triggerClose = () => {
    if (isClosing) return;
    setIsClosing(true);
    closeTimeoutRef.current = window.setTimeout(() => {
      closeTimeoutRef.current = null;
      onCloseRef.current();
    }, 200);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (openDrawerStack[openDrawerStack.length - 1] !== drawerTokenRef.current) return;
      triggerClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  if (typeof document === "undefined") return null;

  return createPortal(
    <>
      <div
        className={`fixed inset-0 ${zIndexClass} flex justify-end bg-slate-900/60 backdrop-blur-[2px] transition-opacity`}
        onClick={triggerClose}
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
          className={`${widthClass} max-w-[100vw] h-[100dvh] bg-white shadow-2xl flex flex-col transform transition-transform pointer-events-auto overscroll-contain font-sans`}
          onClick={(e) => e.stopPropagation()}
          style={{
            transform:
              !isAnimatingIn || isClosing ? "translateX(100%)" : "translateX(0)",
            transitionDuration: isClosing ? "200ms" : "250ms",
            transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          {/* Drawer Header (matches reservation drawer in Dashboard.tsx) */}
          <div
            className={`${headerBgClass} p-4 px-5 text-white flex justify-between items-start gap-3 relative shrink-0 shadow-md overflow-hidden`}
          >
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

            <div className="relative z-10 min-w-0">
              <h3 className="text-xl font-bold uppercase tracking-tight leading-none mb-1 break-words">
                {title}
              </h3>
              {subtitle && (
                <p className="text-[11px] font-bold text-white/90 flex items-center gap-1.5">
                  {subtitleIcon && (
                    <i className={`fa-solid ${subtitleIcon} opacity-75 shrink-0`}></i>
                  )}
                  <span className="truncate">{subtitle}</span>
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={triggerClose}
              aria-label="Schließen"
              className="text-white/70 hover:text-white transition-colors bg-white/10 hover:bg-white/20 w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-sm shrink-0 relative z-10 text-sm font-medium cursor-pointer"
            >
              <i className="fa-solid fa-xmark text-base"></i>
            </button>
          </div>

          {noBodyScroll ? (
            <div className={bodyClassName || "flex-1 flex flex-col min-h-0 overflow-hidden"}>
              {children}
            </div>
          ) : (
            <div className={bodyClassName || SA_DRAWER_BODY_CLASS}>{children}</div>
          )}

          {footer && <div className={SA_DRAWER_FOOTER_CLASS}>{footer}</div>}
        </div>
      </div>
      {overlayChildren}
    </>,
    document.body
  );
}
