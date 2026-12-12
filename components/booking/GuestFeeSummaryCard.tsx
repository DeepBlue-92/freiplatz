import React from "react";
import { motion, AnimatePresence } from "motion/react";
import type { BookingFeeCalculationResult } from "../../types";
import { formatAppliedRate } from "../../utils/guestFeeCalculator";

export interface GuestFeeSummaryCardProps {
  visible: boolean;
  guestCount: number;
  durationHours: number;
  feeResult: BookingFeeCalculationResult | null | undefined;
  paymentNote?: string;
  showPriceRules: boolean;
  onTogglePriceRules: () => void;
  motionKey?: string;
}

export const GuestFeeSummaryCard: React.FC<GuestFeeSummaryCardProps> = ({
  visible,
  guestCount,
  durationHours,
  feeResult,
  paymentNote,
  showPriceRules,
  onTogglePriceRules,
  motionKey = "guest-fee-summary-card",
}) => {
  const safeDuration = Number.isFinite(durationHours) && durationHours > 0 ? durationHours : 1;
  const durationStr =
    safeDuration % 1 === 0
      ? `${safeDuration} Std.`
      : `${safeDuration.toFixed(1).replace(".", ",")} Std.`;
  const guestStr = guestCount === 1 ? "1 Gast" : `${guestCount} Gäste`;
  const trimmedNote = (paymentNote || "").trim();

  return (
    <AnimatePresence initial={false}>
      {visible && feeResult && (
        <motion.div
          key={motionKey}
          initial={{ opacity: 0, height: 0, y: -6 }}
          animate={{ opacity: 1, height: "auto", y: 0 }}
          exit={{ opacity: 0, height: 0, y: -6 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="overflow-hidden"
        >
          <div className="mt-2.5 bg-white border border-slate-200 rounded-xl shadow-xs divide-y divide-slate-100 font-sans">
            {/* Gebührenzeile */}
            <div className="px-3 py-2.5 flex items-baseline justify-between gap-3">
              <span className="text-xs font-medium text-slate-600">
                Gastgebühr ({guestStr} x {durationStr})
              </span>
              <span className="text-sm font-bold text-slate-900 tabular-nums shrink-0">
                {feeResult.totalEuro.toFixed(2).replace(".", ",")} €
              </span>
            </div>

            {/* Zahlungshinweis */}
            {trimmedNote.length > 0 && feeResult.totalEuro > 0 && (
              <div className="px-3 py-2 flex items-start gap-2 text-xs text-slate-600 leading-relaxed">
                <i className="fa-solid fa-circle-info text-xs text-slate-400 mt-0.5 shrink-0" />
                <span className="whitespace-pre-line">{trimmedNote}</span>
              </div>
            )}

            {/* Akkordeon für Preisregeln */}
            <div className="px-3 py-2">
              <button
                type="button"
                onClick={onTogglePriceRules}
                aria-expanded={showPriceRules}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer select-none"
              >
                <span>Preisregeln anzeigen</span>
                <i
                  className={`fa-solid fa-chevron-${
                    showPriceRules ? "up" : "down"
                  } text-[10px] text-slate-400 transition-transform`}
                />
              </button>

              <AnimatePresence initial={false}>
                {showPriceRules && (
                  <motion.div
                    initial={{ opacity: 0, height: 0, y: -4 }}
                    animate={{ opacity: 1, height: "auto", y: 0 }}
                    exit={{ opacity: 0, height: 0, y: -4 }}
                    transition={{ duration: 0.2, ease: "easeOut" }}
                    className="overflow-hidden"
                  >
                    <div className="pt-2 mt-2 border-t border-slate-100 text-xs text-slate-600 leading-relaxed">
                      Angewandte Regel:{" "}
                      <span className="font-semibold text-slate-900">
                        {feeResult.matchedRuleName ||
                          (feeResult.mode === "ADVANCED" ? "Standardregel" : "Standardtarif")}
                      </span>
                      . {feeResult.appliedRateText || formatAppliedRate(feeResult.action)}.
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
