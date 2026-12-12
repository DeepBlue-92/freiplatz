import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Trophy, Settings, Download, Printer, FileSpreadsheet, ChevronDown, FileText, Archive, Edit2, Check } from 'lucide-react';
import { TournamentInstance } from '../../types/championship';
import { User } from '../../types';
import { exportChampionshipToExcel } from '../../utils/championshipExport';
import { exportChampionshipToPdf } from '../../utils/championshipPdfExport';

export type ChampionshipPhaseKey = string;

interface ChampionshipBentoHeaderProps {
  tournament: TournamentInstance;
  activeTournaments: TournamentInstance[];
  runningTournaments?: TournamentInstance[];
  archivedTournaments?: TournamentInstance[];
  selectedTournamentId: string;
  onSelectTournamentId: (id: string) => void;
  activePhase?: ChampionshipPhaseKey;
  onSelectPhase?: (phase: 'groups' | 'semis' | 'finals') => void;
  isAdmin?: boolean;
  onEditTournament?: () => void;
  onNavigateToAdmin?: () => void;
  onSelectAdmin?: () => void;
  users?: Record<string, User>;
  clubName?: string;
  onExportExcel?: () => void;
  onExportPdf?: () => void;
  onPrint?: () => void;
  onOpenPrintPreview?: () => void;
}

export const ChampionshipBentoHeader: React.FC<ChampionshipBentoHeaderProps> = ({
  tournament,
  activeTournaments,
  runningTournaments: runningProp,
  archivedTournaments: archivedProp,
  selectedTournamentId,
  onSelectTournamentId,
  activePhase,
  isAdmin = false,
  onEditTournament,
  onNavigateToAdmin,
  onSelectAdmin,
  users = {},
  clubName = 'Tennisclub',
  onExportExcel,
  onExportPdf,
  onPrint,
  onOpenPrintPreview,
}) => {
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [isArchiveMenuOpen, setIsArchiveMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const archiveMenuRef = useRef<HTMLDivElement>(null);

  const runningTournaments = useMemo(
    () =>
      runningProp ??
      activeTournaments.filter((t) => t.status !== 'archived' && t.status !== 'trash'),
    [runningProp, activeTournaments]
  );

  const archivedTournaments = useMemo(
    () =>
      archivedProp ??
      activeTournaments.filter((t) => t.status === 'archived'),
    [archivedProp, activeTournaments]
  );

  // Click outside listeners for dropdown menus
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setIsExportMenuOpen(false);
      }
      if (archiveMenuRef.current && !archiveMenuRef.current.contains(event.target as Node)) {
        setIsArchiveMenuOpen(false);
      }
    };
    if (isExportMenuOpen || isArchiveMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isExportMenuOpen, isArchiveMenuOpen]);

  const handleExportExcelClick = () => {
    setIsExportMenuOpen(false);
    if (onExportExcel) {
      onExportExcel();
    } else {
      exportChampionshipToExcel(tournament, users, clubName);
    }
  };

  const handleExportPdfClick = () => {
    setIsExportMenuOpen(false);
    if (onExportPdf) {
      onExportPdf();
    } else {
      exportChampionshipToPdf(tournament, users, clubName);
    }
  };

  const handlePrintClick = () => {
    setIsExportMenuOpen(false);
    if (onOpenPrintPreview) {
      onOpenPrintPreview();
    } else if (onPrint) {
      onPrint();
    } else {
      try {
        window.print();
      } catch (err) {
        console.warn('window.print() not available, falling back to PDF download', err);
        exportChampionshipToPdf(tournament, users, clubName);
      }
    }
  };

  return (
    <div className="bg-white rounded-2xl p-3 sm:p-3.5 lg:p-5 border border-slate-200 shadow-sm space-y-2.5 lg:space-y-4 print:hidden">
      {/* 1. Kopfzeile wie bei der Rangliste */}
      <div className="flex items-center justify-between gap-2.5 lg:gap-4">
        {/* Links: Quadratisch abgerundetes Iconbadge + Titel & Untertitel */}
        <div className="flex items-center gap-2.5 lg:gap-3 min-w-0">
          <div className="p-2 lg:p-3 bg-emerald-50 rounded-xl lg:rounded-2xl text-[var(--color-primary)] shrink-0">
            <Trophy className="w-4 h-4 lg:w-5 lg:h-5 text-[var(--color-primary)]" strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg lg:text-xl font-bold text-slate-900 uppercase tracking-wider truncate">
              Meisterschaft
            </h3>
            <p className="hidden lg:block text-xs text-slate-500 font-medium tracking-wide mt-1">
              Aktuelle Wettbewerbe und Ergebnisse
            </p>
          </div>
        </div>

        {/* Rechts: Aktionsleiste (Export & Verwaltung) */}
        <div className="flex items-center justify-end gap-2 shrink-0">
          {/* Exportaktionsbutton mit Dropdown */}
          <div className="relative" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setIsExportMenuOpen((prev) => !prev)}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shadow-2xs"
              title="Turnier exportieren oder drucken"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Exportieren</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isExportMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-64 bg-white rounded-xl shadow-xl border border-slate-200 p-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-2.5 py-1.5 border-b border-slate-100 mb-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Export & Druck
                  </span>
                  <span className="text-xs font-semibold text-slate-800 truncate block">
                    {tournament.title}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleExportPdfClick}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-rose-50 text-slate-700 hover:text-rose-950 transition-colors flex items-center gap-2.5 group cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 group-hover:bg-rose-200">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold block text-slate-800 group-hover:text-rose-950">
                      PDF-Bericht herunterladen (.pdf)
                    </span>
                    <span className="text-[10px] text-slate-400 block truncate">
                      DIN A4 Abschlussbericht mit K.-o.-Baum & Tabellen
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handleExportExcelClick}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-emerald-50 text-slate-700 hover:text-emerald-900 transition-colors flex items-center gap-2.5 group cursor-pointer mt-0.5"
                >
                  <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-200">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold block text-slate-800 group-hover:text-emerald-950">
                      Excel-Tabelle herunterladen (.xlsx)
                    </span>
                    <span className="text-[10px] text-slate-400 block truncate">
                      Endstand, Gruppen & Begegnungen
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={handlePrintClick}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 text-slate-700 transition-colors flex items-center gap-2.5 group cursor-pointer mt-0.5"
                >
                  <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 group-hover:bg-slate-200">
                    <Printer className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold block text-slate-800">
                      Druckvorschau & Drucken
                    </span>
                    <span className="text-[10px] text-slate-400 block truncate">
                      Bericht ansehen & im Browser drucken
                    </span>
                  </div>
                </button>
              </div>
            )}
          </div>

          {/* Button "Turnier bearbeiten" (für Admins direkt am Turnier) */}
          {isAdmin && onEditTournament && tournament.status !== 'trash' && activePhase !== 'admin' && (
            <button
              type="button"
              onClick={onEditTournament}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shadow-2xs"
              title="Namen, Phasen, Daten bearbeiten oder Spieler zurückziehen"
            >
              <Edit2 className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Turnier bearbeiten</span>
              <span className="inline sm:hidden">Bearbeiten</span>
            </button>
          )}

          {/* Button "Turnierverwaltung" (für Admins) */}
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                if (onNavigateToAdmin) {
                  onNavigateToAdmin();
                } else if (onSelectAdmin) {
                  onSelectAdmin();
                }
              }}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activePhase === 'admin'
                  ? 'bg-[var(--color-primary,#1b4332)] text-white border-[var(--color-primary,#1b4332)] shadow-xs'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
              title="Turniereinstellungen & Verwaltung"
            >
              <Settings className={`w-3.5 h-3.5 ${activePhase === 'admin' ? 'text-white' : 'text-slate-500'}`} />
              <span className="hidden sm:inline">Turnierverwaltung</span>
              <span className="inline sm:hidden">Verwaltung</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Laufende Turniere (Pills) + dezentes Archiv-Dropdown */}
      {(runningTournaments.length > 0 || archivedTournaments.length > 0) && (
        <div className="pt-2 border-t border-slate-100 space-y-2.5">
          <div className="flex items-center justify-between gap-2.5 flex-wrap sm:flex-nowrap">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1">
              {runningTournaments.length > 0 ? (
                runningTournaments.map((t) => {
                  const isActive = t.id === selectedTournamentId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSelectTournamentId(t.id)}
                      className={`shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                        isActive
                          ? 'bg-[var(--color-primary)] text-white shadow-sm'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{t.title}</span>
                    </button>
                  );
                })
              ) : (
                <span className="text-xs font-medium text-slate-500">
                  Aktuell keine laufende Meisterschaft
                </span>
              )}
            </div>

            {archivedTournaments.length > 0 && (
              <div className="relative shrink-0" ref={archiveMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsArchiveMenuOpen((prev) => !prev)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer whitespace-nowrap ${
                    tournament.status === 'archived'
                      ? 'bg-slate-100 border-slate-300 text-slate-800 font-semibold shadow-2xs'
                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                  title="Archivierte Meisterschaften anzeigen"
                >
                  <Archive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>
                    {tournament.status === 'archived'
                      ? `Archiv: ${tournament.title}`
                      : `Archiv (${archivedTournaments.length})`}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                      isArchiveMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {isArchiveMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-xl shadow-xl border border-slate-200 p-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                    <div className="px-2.5 py-1.5 border-b border-slate-100 mb-1 flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        Archivierte Meisterschaften
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400">
                        {archivedTournaments.length}
                      </span>
                    </div>

                    <div className="max-h-64 overflow-y-auto space-y-0.5">
                      {archivedTournaments.map((t) => {
                        const isSelected = t.id === selectedTournamentId;
                        const yearStr = t.startDate
                          ? t.startDate.slice(0, 4)
                          : t.createdAt
                          ? new Date(t.createdAt).getFullYear().toString()
                          : '';
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              onSelectTournamentId(t.id);
                              setIsArchiveMenuOpen(false);
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                              isSelected
                                ? 'bg-slate-100 text-slate-900 font-semibold'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate text-slate-800">
                                {t.title}
                              </div>
                              <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
                                <span>{t.discipline === 'doubles' ? 'Doppel' : 'Einzel'}</span>
                                {yearStr && <span>· {yearStr}</span>}
                              </div>
                            </div>
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[var(--color-primary)] shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {tournament.status === 'archived' && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/90 text-xs text-slate-600">
              <div className="flex items-center gap-2 min-w-0">
                <Archive className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="truncate">
                  Archivierte Meisterschaft:{' '}
                  <strong className="text-slate-800">{tournament.title}</strong>
                  <span className="hidden sm:inline text-slate-500">
                    {' '}
                    ·{' '}
                    {isAdmin
                      ? 'Für Mitglieder schreibgeschützt (Admin-Korrekturen möglich)'
                      : 'Schreibgeschützte Ansicht'}
                  </span>
                </span>
              </div>
              {runningTournaments.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectTournamentId(runningTournaments[0].id)}
                  className="text-[var(--color-primary)] font-semibold hover:underline cursor-pointer shrink-0"
                >
                  Zurück zur laufenden Meisterschaft
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};


