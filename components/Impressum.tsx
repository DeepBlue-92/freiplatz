import React from "react";
import { Scale } from "lucide-react";
import { RichTextRenderer } from "./RichText";

interface ImpressumProps {
  onBack?: () => void;
  impressumText?: string;
}

const Impressum: React.FC<ImpressumProps> = ({ impressumText }) => {
  return (
    <div className="max-w-[1600px] mx-auto lg:px-4 lg:py-4 flex flex-col gap-3.5 sm:gap-4 w-full flex-grow lg:animate-in lg:fade-in lg:duration-500 min-h-0">
      {/* Desktop-only Header Bento (matching Ranking / Gastspiele) */}
      <div className="hidden lg:block bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-emerald-50 rounded-2xl text-[var(--color-primary)] flex items-center justify-center shrink-0">
            <Scale className="w-5 h-5 text-[var(--color-primary)]" strokeWidth={1.8} />
          </div>
          <div>
            <h3 className="text-xl font-bold text-slate-900 uppercase tracking-wider">
              Impressum
            </h3>
            <p className="text-xs text-slate-500 font-medium tracking-wide mt-1">
              Rechtliche Informationen
            </p>
          </div>
        </div>
      </div>

      {/* Content Bento */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm px-4 pt-3.5 pb-5 sm:px-6 sm:pt-4 sm:pb-6 lg:p-8 w-full">
        <div className="prose max-w-4xl text-slate-700 font-medium [&_.rich-text-content>*:first-child]:max-lg:!mt-0">
          <RichTextRenderer
            text={
              (
                impressumText ||
                `Angaben gemäß § 5 TMG\nTennis-Club e.V.\nMusterstraße 1, 12345 Musterstadt\n\nVertreten durch\nVorstand\n\nKontakt\nE-Mail: info@tennis-club.local`
              ).trimStart()
            }
          />
        </div>
      </div>
    </div>
  );
};

export default Impressum;
