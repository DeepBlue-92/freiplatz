import React, { useState } from "react";

interface ClubSplashScreenProps {
  logoUrl?: string | null;
  clubName?: string;
  primaryColor?: string;
  subtitle?: string;
  headerFontFamily?: "sans" | "serif" | "sporty";
}

export const ClubSplashScreen: React.FC<ClubSplashScreenProps> = ({
  logoUrl,
  clubName,
  primaryColor = "#1b4332",
  subtitle = "",
  headerFontFamily = "sans",
}) => {
  const [imageError, setImageError] = useState(false);
  const showLogo = Boolean(logoUrl && !imageError);

  return (
    <div className="fixed inset-0 bg-slate-50 flex items-center justify-center p-6 z-[9999] select-none overflow-hidden">
      <style
        dangerouslySetInnerHTML={{
          __html: `
            @keyframes clubSplashFadeIn {
              0% {
                opacity: 0;
                transform: scale(0.96) translateY(6px);
              }
              100% {
                opacity: 1;
                transform: scale(1) translateY(0);
              }
            }
            @keyframes clubSplashPulse {
              0%, 100% {
                transform: scale(1);
                opacity: 0.94;
              }
              50% {
                transform: scale(1.045);
                opacity: 1;
              }
            }
            .club-splash-container {
              animation: clubSplashFadeIn 0.35s ease-out forwards;
            }
            .club-splash-logo {
              animation: clubSplashPulse 2.2s ease-in-out infinite;
              filter: drop-shadow(0 12px 24px rgba(15, 23, 42, 0.12));
            }
          `,
        }}
      />

      {/* Subtiler radialer Lichtschein in der primären Vereinsfarbe */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
      >
        <div
          className="w-[340px] h-[340px] sm:w-[440px] sm:h-[440px] rounded-full opacity-[0.15] blur-3xl"
          style={{
            background: `radial-gradient(circle, ${primaryColor} 0%, transparent 70%)`,
          }}
        />
      </div>

      <div className="relative z-10 flex flex-col items-center justify-center gap-3 club-splash-container">
        {showLogo ? (
          <img
            src={logoUrl!}
            alt={clubName || "Vereinslogo"}
            onError={() => setImageError(true)}
            className="max-h-36 max-w-[240px] object-contain club-splash-logo p-2"
          />
        ) : (
          <div className="flex flex-col items-center justify-center p-2">
            <i
              className="fa-solid fa-baseball text-[88px] sm:text-[96px] club-splash-logo"
              style={{ color: primaryColor }}
            />
          </div>
        )}

        {clubName && (
          <div className="flex flex-col items-center gap-1 mt-3 text-center px-4">
            {subtitle && (
              <span className="text-sm md:text-base font-medium text-slate-500 font-sans">
                {subtitle}
              </span>
            )}
            <span
              className={`text-2xl md:text-3xl text-slate-800 ${
                headerFontFamily === "sporty"
                  ? "font-black tracking-wider uppercase"
                  : headerFontFamily === "serif"
                  ? "font-bold tracking-tight"
                  : "font-normal tracking-tight"
              }`}
              style={{
                fontFamily:
                  headerFontFamily === "serif"
                    ? "Georgia, Cambria, 'Times New Roman', Times, serif"
                    : "'Inter', sans-serif",
              }}
            >
              {clubName}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default ClubSplashScreen;
