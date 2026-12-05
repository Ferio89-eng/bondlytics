import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { PortfolioAnalytics, SavedPortfolio } from '../types/portfolio.ts';
import { exportPortfolioHoldingsCsv } from '../utils/csvPortfolioExport.ts';
import { formatEur, formatPercent } from '../utils/formatters.ts';
import { calculatePortfolioAnalytics } from '../utils/portfolioMath.ts';

interface InvestmentPortfoliosSectionProps {
  portfolios: SavedPortfolio[];
  activePortfolioId: string;
  activeAnalytics: PortfolioAnalytics;
  lastSavedLabel: string | null;
  isImporting: boolean;
  isResetting: boolean;
  importError: string | null;
  onDismissImportError: () => void;
  onSelectPortfolio: (id: string) => void;
  onOpenPortfolioOverview: (id: string) => void;
  onCreatePortfolio: (name: string, duplicateActive: boolean) => void;
  onRenamePortfolio: (id: string, newName: string) => void;
  onDuplicatePortfolio: (id: string) => void;
  onDeletePortfolio: (id: string) => void;
  onImportPortfolioCsv: (file: File) => void;
  onResetSample: () => void;
  onSaveActivePortfolio: () => void;
}

export function InvestmentPortfoliosSection({
  portfolios,
  activePortfolioId,
  activeAnalytics,
  lastSavedLabel,
  isImporting,
  isResetting,
  importError,
  onDismissImportError,
  onSelectPortfolio,
  onOpenPortfolioOverview,
  onCreatePortfolio,
  onRenamePortfolio,
  onDuplicatePortfolio,
  onDeletePortfolio,
  onImportPortfolioCsv,
  onResetSample,
  onSaveActivePortfolio,
}: InvestmentPortfoliosSectionProps) {
  const activePortfolio =
    portfolios.find((p) => p.id === activePortfolioId) ?? portfolios[0];

  const [isCreating, setIsCreating] = useState(false);
  const [newNameDraft, setNewNameDraft] = useState('');
  const [duplicateCurrent, setDuplicateCurrent] = useState(false);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  function startCreate() {
    setNewNameDraft(`Portafoglio ${portfolios.length + 1}`);
    setDuplicateCurrent(false);
    setIsCreating(true);
  }

  function submitCreate() {
    const trimmed = newNameDraft.trim();
    if (!trimmed) return;
    onCreatePortfolio(trimmed, duplicateCurrent);
    setIsCreating(false);
    setNewNameDraft('');
  }

  function startRename(p: SavedPortfolio) {
    setRenamingId(p.id);
    setRenameDraft(p.name);
    setConfirmDeleteId(null);
  }

  function submitRename(id: string) {
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onRenamePortfolio(id, trimmed);
    }
    setRenamingId(null);
  }

  const totalCapitalAcrossAll = portfolios.reduce(
    (s, p) => s + (p.settings.totalCapital || 0),
    0
  );

  return (
    <div className="space-y-6">
      {/* Page Header matching LoanLytics Portafoglio Mutui */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Portafogli di Investimento e Scenari
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Gestisci portafogli salvati, confronta scenari ed esporta o importa configurazioni in formato CSV
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {lastSavedLabel && (
            <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mr-1">
              {lastSavedLabel}
            </span>
          )}

          <button
            type="button"
            onClick={onSaveActivePortfolio}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Salva</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                onImportPortfolioCsv(file);
              }
            }}
          />

          <button
            type="button"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
            title="Importa un portafoglio da file CSV (piano cedolare o strumenti esportati)"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isImporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{isImporting ? 'Importazione...' : 'Importa CSV'}</span>
          </button>

          <button
            type="button"
            disabled={activeAnalytics.holdings.length === 0}
            onClick={() =>
              exportPortfolioHoldingsCsv(activeAnalytics, activePortfolio?.name)
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 disabled:cursor-default whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Esporta CSV</span>
          </button>

          <button
            type="button"
            disabled={isResetting}
            onClick={onResetSample}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw
              className={`w-3.5 h-3.5 ${isResetting ? 'animate-spin' : ''}`}
            />
            <span>Ripristina Esempi</span>
          </button>

          <button
            type="button"
            onClick={startCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 dark:bg-emerald-600 rounded-lg hover:bg-emerald-700 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nuovo Portafoglio</span>
          </button>
        </div>
      </div>

      {/* Inline Create New Portfolio Row */}
      {isCreating && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitCreate();
          }}
          className="p-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-wrap items-center gap-3"
        >
          <label
            htmlFor="new-portfolio-input"
            className="text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            Nome nuovo portafoglio:
          </label>
          <input
            id="new-portfolio-input"
            type="text"
            autoFocus
            maxLength={60}
            value={newNameDraft}
            onChange={(e) => setNewNameDraft(e.target.value)}
            placeholder="Es. Portafoglio Cedolare 2030"
            className="px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 w-64"
          />
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={duplicateCurrent}
              onChange={(e) => setDuplicateCurrent(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-600"
            />
            <Copy className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
            <span>Duplica strumenti attuali</span>
          </label>
          <button
            type="submit"
            disabled={!newNameDraft.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Crea Portafoglio</span>
          </button>
          <button
            type="button"
            onClick={() => setIsCreating(false)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Annulla</span>
          </button>
        </form>
      )}

      {importError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl px-4 py-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{importError}</span>
          </div>
          <button
            type="button"
            onClick={onDismissImportError}
            aria-label="Chiudi avviso importazione"
            className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 3-Column Aggregate KPI Strip matching LoanLytics Screenshot 1 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Capitale Complessivo Scenari ({portfolios.length})
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatEur(totalCapitalAcrossAll, 0)}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Flusso Cedolare Attivo
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatEur(activeAnalytics.annualNetCouponEur)}/anno
          </div>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Guadagno Netto Stimato Attivo
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            {formatEur(activeAnalytics.totalNetProfitAtMaturityEur, 0)}
          </div>
        </div>
      </div>

      {/* Scenario Cards Grid matching LoanLytics Screenshot 1 */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {portfolios.map((p) => {
          const isActive = p.id === activePortfolio?.id;
          const cardAnalytics = isActive
            ? activeAnalytics
            : calculatePortfolioAnalytics(p.holdings, p.settings);
          const isRenamingThis = renamingId === p.id;
          const isDeletingThis = confirmDeleteId === p.id;

          return (
            <div
              key={p.id}
              onClick={(e) => {
                if (isRenamingThis || isDeletingThis) return;
                const target = e.target as HTMLElement;
                if (target.closest('button, input, form, a')) return;
                if (!isActive) {
                  onSelectPortfolio(p.id);
                }
              }}
              title={
                isActive
                  ? undefined
                  : `Clicca per attivare il portafoglio ${p.name}`
              }
              className={`rounded-xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                isActive
                  ? 'bg-white dark:bg-[#111827] border-emerald-600 dark:border-emerald-500'
                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800/90 hover:border-emerald-500/50 dark:hover:border-emerald-500/40 cursor-pointer'
              }`}
            >
              <div className="space-y-4">
                {/* Card Kicker + Title */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {p.holdings.length}{' '}
                      {p.holdings.length === 1 ? 'strumento' : 'strumenti'} ·{' '}
                      {p.settings.roundToMinLot ? 'lotto min.' : 'frazionato'}
                    </span>
                    {isActive && (
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        Attivo
                      </span>
                    )}
                  </div>

                  {isRenamingThis ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitRename(p.id);
                      }}
                      className="flex items-center gap-1.5 pt-1"
                    >
                      <input
                        type="text"
                        autoFocus
                        maxLength={60}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        className="flex-1 min-w-0 px-2.5 py-1 text-sm font-semibold text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:border-emerald-600"
                      />
                      <button
                        type="submit"
                        disabled={!renameDraft.trim()}
                        className="p-1.5 text-white bg-emerald-600 hover:bg-emerald-700 rounded-md disabled:opacity-50 cursor-pointer"
                        title="Conferma"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        title="Annulla"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                        {p.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => startRename(p)}
                        title="Rinomina portafoglio"
                        aria-label={`Rinomina ${p.name}`}
                        className="p-1 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 rounded transition-colors shrink-0 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* 2x2 Key Metrics Grid matching LoanLytics */}
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs pt-2 border-t border-slate-100 dark:border-slate-800/80">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">
                      Capitale Target
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                      {formatEur(p.settings.totalCapital, 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">
                      Cedole Nette / Anno
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {formatEur(cardAnalytics.annualNetCouponEur)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">
                      TIR Lordo / Netto Reale
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                      {formatPercent(cardAnalytics.portfolioGrossIrrPercent)} /{' '}
                      {formatPercent(cardAnalytics.portfolioRealNetIrrPercent)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">
                      Investito Effettivo
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white mt-0.5">
                      {formatEur(cardAnalytics.totalInitialOutlayEur, 0)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Card Bottom Footer Actions */}
              {isDeletingThis && portfolios.length > 1 ? (
                <div className="pt-3 border-t border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-rose-700 dark:text-rose-300">
                    Eliminare questo portafoglio?
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2.5 py-1 font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Annulla
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeletePortfolio(p.id);
                        setConfirmDeleteId(null);
                      }}
                      className="px-2.5 py-1 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
                    >
                      Elimina
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPortfolio(p.id);
                      onOpenPortfolioOverview(p.id);
                    }}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      isActive
                        ? 'text-white bg-emerald-600 hover:bg-emerald-700'
                        : 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isActive ? 'Apri Panoramica' : 'Analizza Portafoglio'}
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={cardAnalytics.holdings.length === 0}
                      onClick={() =>
                        exportPortfolioHoldingsCsv(cardAnalytics, p.name)
                      }
                      title="Esporta portafoglio CSV"
                      aria-label={`Esporta ${p.name}`}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors disabled:opacity-40 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => startRename(p)}
                      title="Rinomina portafoglio"
                      aria-label={`Rinomina ${p.name}`}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDuplicatePortfolio(p.id)}
                      title="Duplica portafoglio"
                      aria-label={`Duplica ${p.name}`}
                      className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>

                    {portfolios.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(p.id);
                          setRenamingId(null);
                        }}
                        title="Elimina portafoglio"
                        aria-label={`Elimina ${p.name}`}
                        className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-md transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
