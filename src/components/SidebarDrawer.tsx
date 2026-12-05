import {
  BarChart3,
  Briefcase,
  Check,
  Pencil,
  SlidersHorizontal,
  TableProperties,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SavedPortfolio } from '../types/portfolio.ts';
import { formatEur } from '../utils/formatters.ts';

export type AppView =
  | 'panoramica'
  | 'distribuzione'
  | 'cedole'
  | 'portafogli';

export const APP_VIEW_META: Record<
  AppView,
  { label: string; title: string; subtitle: string }
> = {
  panoramica: {
    label: 'Panoramica',
    title: 'Panoramica Portafoglio',
    subtitle:
      'Capitale investito, inserimento titoli, rendimenti netti reali e ripartizione dell’esposizione',
  },
  distribuzione: {
    label: 'Distribuzione',
    title: 'Distribuzione Capitale e Strumenti',
    subtitle:
      'Regola le percentuali di allocazione, simula l’acquisto e gestisci i dettagli dei singoli strumenti in portafoglio',
  },
  cedole: {
    label: 'Piano Cedolare',
    title: 'Piano Cedolare Analitico',
    subtitle:
      'Stagionalità mensile, proiezione annuale e registro completo dei flussi cedolari e fiscali',
  },
  portafogli: {
    label: 'Portafogli di Investimento',
    title: 'Portafogli di Investimento e Scenari',
    subtitle:
      'Gestisci portafogli salvati, importa o esporta configurazioni CSV e avvia nuove simulazioni',
  },
};

interface SidebarDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  portfolios: SavedPortfolio[];
  activePortfolioId: string;
  onSelectPortfolio: (id: string) => void;
  onRenamePortfolio: (id: string, newName: string) => void;
  onDeletePortfolio: (id: string) => void;
}

const NAV_ITEMS: { id: AppView; label: string; icon: typeof BarChart3 }[] = [
  { id: 'panoramica', label: 'Panoramica', icon: BarChart3 },
  { id: 'distribuzione', label: 'Distribuzione', icon: SlidersHorizontal },
  { id: 'cedole', label: 'Piano Cedolare', icon: TableProperties },
  { id: 'portafogli', label: 'Portafogli', icon: Briefcase },
];

export function SidebarDrawer({
  isOpen,
  onClose,
  activeView,
  onSelectView,
  portfolios,
  activePortfolioId,
  onSelectPortfolio,
  onRenamePortfolio,
  onDeletePortfolio,
}: SidebarDrawerProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && window.innerWidth < 1024) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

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

  function handleViewClick(view: AppView) {
    onSelectView(view);
    if (window.innerWidth < 1024) {
      onClose();
    }
  }

  if (!isOpen) {
    return null;
  }

  return (
    <>
      {/* Mobile/Tablet Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-slate-900/50 dark:bg-black/60 backdrop-blur-[2px] lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label="Menù laterale di navigazione e gestione portafogli"
        className="fixed inset-y-0 left-0 z-50 w-64 bg-white dark:bg-[#0E131D] border-r border-slate-200 dark:border-slate-800/90 flex flex-col lg:sticky lg:top-0 lg:z-20 lg:h-screen shrink-0 shadow-xl lg:shadow-none"
      >
        {/* Brand Row matching LoanLytics */}
        <div className="h-16 px-5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleViewClick('panoramica')}
            className="text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap cursor-pointer"
          >
            BondLytics
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi menù laterale"
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors lg:hidden cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <div className="px-3 pt-4 pb-3 space-y-1">
          <nav aria-label="Viste principali" className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleViewClick(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-lg border transition-colors text-left cursor-pointer ${
                    isActive
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/60 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Portfolios List with Rename & Delete */}
        <div className="flex-1 overflow-y-auto px-3 py-4 border-t border-slate-100 dark:border-slate-800/80 space-y-2.5">
          <div className="px-2 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>Portafogli in Analisi</span>
            <span className="font-mono tabular-nums">{portfolios.length}</span>
          </div>

          <div className="space-y-1.5">
            {portfolios.map((p) => {
              const isActive = p.id === activePortfolioId;
              const isRenamingThis = renamingId === p.id;
              const isDeletingThis = confirmDeleteId === p.id;

              return (
                <div
                  key={p.id}
                  className={`rounded-lg border transition-colors ${
                    isActive
                      ? 'bg-slate-100/90 dark:bg-slate-800/75 border-slate-300/80 dark:border-slate-700/80'
                      : 'bg-transparent border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  {isRenamingThis ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitRename(p.id);
                      }}
                      className="p-2.5 space-y-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        maxLength={60}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        aria-label={`Nuovo nome per ${p.name}`}
                        className="w-full px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        >
                          Annulla
                        </button>
                        <button
                          type="submit"
                          disabled={!renameDraft.trim()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>Salva</span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="px-2.5 py-2 flex items-start justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectPortfolio(p.id);
                          setConfirmDeleteId(null);
                          if (window.innerWidth < 1024) {
                            onClose();
                          }
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div
                          className={`text-xs font-semibold truncate ${
                            isActive
                              ? 'text-slate-900 dark:text-white'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {p.name}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {formatEur(p.settings.totalCapital, 0)} ·{' '}
                          {p.holdings.length}{' '}
                          {p.holdings.length === 1 ? 'titolo' : 'titoli'}
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startRename(p)}
                          title="Rinomina portafoglio"
                          aria-label={`Rinomina ${p.name}`}
                          className="p-1 text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-white dark:hover:bg-slate-800 rounded transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>

                        {portfolios.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(isDeletingThis ? null : p.id);
                              setRenamingId(null);
                            }}
                            title="Elimina portafoglio"
                            aria-label={`Elimina ${p.name}`}
                            className="p-1 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {isDeletingThis && portfolios.length > 1 && (
                    <div className="px-2.5 pb-2 pt-1.5 border-t border-rose-200/70 dark:border-rose-900/60 flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-rose-700 dark:text-rose-300">
                        Eliminare?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        >
                          No
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeletePortfolio(p.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-0.5 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer"
                        >
                          Sì
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Sidebar Footer Disclaimer matching LoanLytics */}
        <div className="p-4 border-t border-slate-100 dark:border-slate-800/80 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
          Calcoli TIR XIRR su dati reali SimpleToolsForInvestors.eu. Dati salvati nel browser.
        </div>
      </aside>
    </>
  );
}
