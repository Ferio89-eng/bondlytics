import {
  AlertCircle,
  ArrowLeft,
  Check,
  Link2,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CapitalDistributor } from './components/CapitalDistributor.tsx';
import { CashflowLedger } from './components/CashflowLedger.tsx';
import { CompositionCharts } from './components/CompositionCharts.tsx';
import { CouponCharts } from './components/CouponCharts.tsx';
import { HoldingsTable } from './components/HoldingsTable.tsx';
import { InvestmentPortfoliosSection } from './components/InvestmentPortfoliosSection.tsx';
import { PerformanceCostsPanel } from './components/PerformanceCostsPanel.tsx';
import {
  APP_VIEW_META,
  type AppView,
  SidebarDrawer,
} from './components/SidebarDrawer.tsx';
import type {
  BondData,
  PortfolioHolding,
  PortfolioSettings,
  SavedPortfolio,
} from './types/portfolio.ts';
import {
  formatEur,
  formatNumber,
  formatPercent,
  PORTFOLIO_PALETTE,
} from './utils/formatters.ts';
import {
  calculateNominalPurchaseCost,
  calculatePortfolioAnalytics,
} from './utils/portfolioMath.ts';
import {
  derivePortfolioNameFromFilename,
  parsePortfolioCsv,
  reconstructImportedPortfolio,
} from './utils/csvPortfolioImport.ts';
import {
  deletePortfolio,
  fetchPortfolioIndex,
  savePortfolio,
  savePortfolioMeta,
} from './utils/portfolioApi.ts';

const PORTFOLIOS_STORAGE_KEY = 'bondlytics_portfolios_v2';
const LEGACY_STORAGE_KEY = 'cedolapro_portfolio_state_v1';
const THEME_STORAGE_KEY = 'bondlytics_theme';

const DEFAULT_SAMPLE_LINKS = [
  'https://www.simpletoolsforinvestors.eu/details.php?bondid=1843984&marketcode=MOT', // Romania 2039 6,75%
  'https://www.simpletoolsforinvestors.eu/details.php?bondid=8851&marketcode=MOT', // BTP 2054 4,30%
  'https://www.simpletoolsforinvestors.eu/details.php?bondid=7926&marketcode=MOT', // BTP 2052 2,15%
];

const DEFAULT_SETTINGS: PortfolioSettings = {
  totalCapital: 50000,
  commissionPercent: 0.7,
  includeBollo: true,
  bolloRatePercent: 0.2,
  roundToMinLot: true,
  fxRates: {
    USD: 1.08,
    GBP: 0.85,
    CHF: 0.94,
  },
};

function sanitizeSettings(raw?: Partial<PortfolioSettings>): PortfolioSettings {
  if (!raw) return { ...DEFAULT_SETTINGS, fxRates: { ...DEFAULT_SETTINGS.fxRates } };
  return {
    totalCapital:
      typeof raw.totalCapital === 'number'
        ? raw.totalCapital
        : DEFAULT_SETTINGS.totalCapital,
    commissionPercent:
      typeof raw.commissionPercent === 'number'
        ? raw.commissionPercent
        : DEFAULT_SETTINGS.commissionPercent,
    includeBollo:
      typeof raw.includeBollo === 'boolean'
        ? raw.includeBollo
        : DEFAULT_SETTINGS.includeBollo,
    bolloRatePercent:
      typeof raw.bolloRatePercent === 'number'
        ? raw.bolloRatePercent
        : DEFAULT_SETTINGS.bolloRatePercent,
    roundToMinLot:
      typeof raw.roundToMinLot === 'boolean'
        ? raw.roundToMinLot
        : DEFAULT_SETTINGS.roundToMinLot,
    fxRates: {
      ...DEFAULT_SETTINGS.fxRates,
      ...(raw.fxRates ?? {}),
    },
  };
}

function generatePortfolioId(): string {
  return `pf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizePortfolioList(raw: SavedPortfolio[]): SavedPortfolio[] {
  return raw.map((p, idx) => ({
    id: p.id || `pf_${idx}`,
    name: p.name || `Portafoglio ${idx + 1}`,
    updatedAt: p.updatedAt || new Date().toISOString(),
    holdings: Array.isArray(p.holdings) ? p.holdings : [],
    settings: sanitizeSettings(p.settings),
    autoRebalance100:
      typeof p.autoRebalance100 === 'boolean' ? p.autoRebalance100 : true,
  }));
}

function readLegacyBrowserPortfolios(): {
  portfolios: SavedPortfolio[];
  activePortfolioId: string;
} | null {
  try {
    const rawV2 = localStorage.getItem(PORTFOLIOS_STORAGE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as {
        activePortfolioId?: string;
        portfolios?: SavedPortfolio[];
      };
      if (Array.isArray(parsed.portfolios) && parsed.portfolios.length > 0) {
        const portfolios = sanitizePortfolioList(parsed.portfolios);
        const activePortfolioId =
          parsed.activePortfolioId &&
          portfolios.some((p) => p.id === parsed.activePortfolioId)
            ? parsed.activePortfolioId
            : portfolios[0].id;
        return { portfolios, activePortfolioId };
      }
    }

    const rawLegacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawLegacy) {
      const parsedLegacy = JSON.parse(rawLegacy) as {
        holdings?: PortfolioHolding[];
        settings?: Partial<PortfolioSettings>;
      };
      if (Array.isArray(parsedLegacy.holdings) && parsedLegacy.holdings.length > 0) {
        const migrated: SavedPortfolio = {
          id: 'pf_default',
          name: 'Portafoglio Principale',
          updatedAt: new Date().toISOString(),
          holdings: parsedLegacy.holdings,
          settings: sanitizeSettings(parsedLegacy.settings),
          autoRebalance100: true,
        };
        return { portfolios: [migrated], activePortfolioId: migrated.id };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function clearLegacyBrowserPortfolios(): void {
  try {
    localStorage.removeItem(PORTFOLIOS_STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Il browser può bloccare lo storage.
  }
}

function distributeWeightsEvenly(items: PortfolioHolding[]): PortfolioHolding[] {
  if (items.length === 0) return [];
  const base = Math.floor((100 / items.length) * 10) / 10;
  return items.map((item, idx) => ({
    ...item,
    manualNominalCcy: null,
    weightPercent:
      idx === 0
        ? Number((100 - base * (items.length - 1)).toFixed(1))
        : base,
  }));
}

export default function App() {
  const [portfolios, setPortfolios] = useState<SavedPortfolio[]>([
    {
      id: 'pf_default',
      name: 'Portafoglio Principale',
      updatedAt: new Date().toISOString(),
      holdings: [],
      settings: sanitizeSettings(),
      autoRebalance100: true,
    },
  ]);
  const [activePortfolioId, setActivePortfolioId] = useState<string>('pf_default');
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);

  const [linkInput, setLinkInput] = useState<string>('');
  const [isAdding, setIsAdding] = useState<boolean>(false);
  const [isLoadingInitial, setIsLoadingInitial] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isImportingCsv, setIsImportingCsv] = useState<boolean>(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 1024;
    }
    return true;
  });
  const [activeView, setActiveView] = useState<AppView>('panoramica');
  const [isRenamingOverview, setIsRenamingOverview] = useState<boolean>(false);
  const [overviewRenameDraft, setOverviewRenameDraft] = useState<string>('');
  const [previousWeightsBeforeEqualize, setPreviousWeightsBeforeEqualize] =
    useState<Record<string, number> | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const linkInputRef = useRef<HTMLInputElement>(null);
  const persistedPortfoliosRef = useRef<Map<string, string>>(new Map());
  const persistedActiveRef = useRef<string | null>(null);
  const persistedOrderRef = useRef<string>('');
  const serverReadyRef = useRef(false);
  const saveQueueRef = useRef(Promise.resolve());

  const activePortfolio = useMemo(
    () => portfolios.find((p) => p.id === activePortfolioId) ?? portfolios[0],
    [portfolios, activePortfolioId]
  );

  const holdings = activePortfolio?.holdings ?? [];
  const settings = activePortfolio?.settings ?? DEFAULT_SETTINGS;
  const autoRebalance100 = activePortfolio?.autoRebalance100 ?? true;

  function rememberPersisted(list: SavedPortfolio[], activeId: string) {
    persistedPortfoliosRef.current = new Map(
      list.map((portfolio) => [portfolio.id, JSON.stringify(portfolio)])
    );
    persistedActiveRef.current = activeId;
    persistedOrderRef.current = list.map((portfolio) => portfolio.id).join('\n');
    serverReadyRef.current = true;
  }

  // Carica i portafogli dal server. Se il server è vuoto, migra una sola volta il localStorage.
  useEffect(() => {
    let cancelled = false;

    async function publishLoaded(list: SavedPortfolio[], activeId: string) {
      if (cancelled) return;
      rememberPersisted(list, activeId);
      setPortfolios(list);
      setActivePortfolioId(activeId);
      setIsLoadingInitial(false);
    }

    async function init() {
      try {
        const remote = await fetchPortfolioIndex();
        if (cancelled) return;
        if (remote.portfolios.length > 0) {
          const sanitizedList = sanitizePortfolioList(remote.portfolios);
          const targetId =
            remote.activePortfolioId &&
            sanitizedList.some((p) => p.id === remote.activePortfolioId)
              ? remote.activePortfolioId
              : sanitizedList[0].id;
          clearLegacyBrowserPortfolios();
          await publishLoaded(sanitizedList, targetId);
          return;
        }

        const legacy = readLegacyBrowserPortfolios();
        if (legacy) {
          for (const portfolio of legacy.portfolios) {
            await savePortfolio(portfolio);
          }
          await savePortfolioMeta({
            activePortfolioId: legacy.activePortfolioId,
            portfolioIds: legacy.portfolios.map((portfolio) => portfolio.id),
          });
          clearLegacyBrowserPortfolios();
          await publishLoaded(legacy.portfolios, legacy.activePortfolioId);
          return;
        }
      } catch (err) {
        if (!cancelled) {
          serverReadyRef.current = false;
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Impossibile leggere i portafogli dal server.'
          );
          setIsLoadingInitial(false);
        }
        return;
      }

      try {
        const res = await fetch('/api/bonds/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urls: DEFAULT_SAMPLE_LINKS }),
        });
        if (!res.ok) {
          throw new Error('Impossibile caricare gli strumenti iniziali.');
        }
        const data = (await res.json()) as { bonds: BondData[] };
        if (!cancelled && Array.isArray(data.bonds) && data.bonds.length > 0) {
          const initialHoldings: PortfolioHolding[] = data.bonds.map(
            (bond, idx) => ({
              id: `${bond.bondId}-${bond.marketCode}`,
              bond,
              weightPercent: idx === 0 ? 40 : 30,
              color: PORTFOLIO_PALETTE[idx % PORTFOLIO_PALETTE.length],
            })
          );
          const starter: SavedPortfolio = {
            id: 'pf_default',
            name: 'Portafoglio Principale',
            updatedAt: new Date().toISOString(),
            holdings: initialHoldings,
            settings: sanitizeSettings(),
            autoRebalance100: true,
          };
          serverReadyRef.current = true;
          setPortfolios([starter]);
          setActivePortfolioId(starter.id);
        } else if (!cancelled) {
          serverReadyRef.current = true;
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Errore nel caricamento iniziale dei titoli.'
          );
          serverReadyRef.current = true;
        }
      } finally {
        if (!cancelled) {
          setIsLoadingInitial(false);
        }
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // Ogni modifica viene scritta sui file JSON del server.
  useEffect(() => {
    if (isLoadingInitial || !serverReadyRef.current) return;
    const snapshot = portfolios;
    const activeId = activePortfolioId;
    const timer = window.setTimeout(() => {
      saveQueueRef.current = saveQueueRef.current
        .then(async () => {
          const previous = persistedPortfoliosRef.current;
          const next = new Map(
            snapshot.map((portfolio) => [portfolio.id, JSON.stringify(portfolio)])
          );
          for (const portfolio of snapshot) {
            if (previous.get(portfolio.id) !== next.get(portfolio.id)) {
              await savePortfolio(portfolio);
            }
          }
          for (const id of previous.keys()) {
            if (!next.has(id)) {
              await deletePortfolio(id);
            }
          }
          const order = snapshot.map((portfolio) => portfolio.id).join('\n');
          if (
            persistedActiveRef.current !== activeId ||
            persistedOrderRef.current !== order
          ) {
            await savePortfolioMeta({
              activePortfolioId: activeId,
              portfolioIds: snapshot.map((portfolio) => portfolio.id),
            });
          }
          persistedPortfoliosRef.current = next;
          persistedActiveRef.current = activeId;
          persistedOrderRef.current = order;
        })
        .catch(() => {
          setLastSavedLabel('Errore salvataggio sul server');
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [portfolios, activePortfolioId, isLoadingInitial]);

  function updateActivePortfolio(
    updater: (prev: SavedPortfolio) => SavedPortfolio
  ) {
    setPortfolios((prevList) =>
      prevList.map((p) => {
        if (p.id !== activePortfolio?.id) return p;
        const next = updater(p);
        return { ...next, updatedAt: new Date().toISOString() };
      })
    );
  }

  function updateActiveHoldings(
    updater: (prev: PortfolioHolding[]) => PortfolioHolding[]
  ) {
    updateActivePortfolio((p) => ({
      ...p,
      holdings: updater(p.holdings),
    }));
  }

  function updateActiveSettings(
    updater: (prev: PortfolioSettings) => PortfolioSettings
  ) {
    updateActivePortfolio((p) => ({
      ...p,
      settings: updater(p.settings),
    }));
  }

  const analytics = useMemo(
    () => calculatePortfolioAnalytics(holdings, settings),
    [holdings, settings]
  );

  const foreignCurrencies = useMemo(() => {
    const set = new Set<string>();
    for (const h of holdings) {
      if (h.bond.currency && h.bond.currency !== 'EUR') {
        set.add(h.bond.currency);
      }
    }
    return Array.from(set);
  }, [holdings]);

  // Multi-portfolio actions
  function handleSelectPortfolio(id: string) {
    setActivePortfolioId(id);
    setIsRenamingOverview(false);
    setPreviousWeightsBeforeEqualize(null);
    setErrorMessage(null);
    setLastSavedLabel(null);
  }

  function handleRenamePortfolio(id: string, newName: string) {
    setPortfolios((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, name: newName, updatedAt: new Date().toISOString() }
          : p
      )
    );
  }

  function startOverviewRename() {
    if (!activePortfolio) return;
    setOverviewRenameDraft(activePortfolio.name);
    setIsRenamingOverview(true);
  }

  function submitOverviewRename() {
    const trimmed = overviewRenameDraft.trim();
    if (trimmed && activePortfolio) {
      handleRenamePortfolio(activePortfolio.id, trimmed);
    }
    setIsRenamingOverview(false);
  }

  function handleCreatePortfolio(name: string, duplicateActive: boolean) {
    const newId = generatePortfolioId();
    const clonedHoldings =
      duplicateActive && activePortfolio
        ? activePortfolio.holdings.map((h) => ({ ...h }))
        : [];
    const clonedSettings =
      duplicateActive && activePortfolio
        ? sanitizeSettings(activePortfolio.settings)
        : sanitizeSettings();

    const newPortfolio: SavedPortfolio = {
      id: newId,
      name,
      updatedAt: new Date().toISOString(),
      holdings: clonedHoldings,
      settings: clonedSettings,
      autoRebalance100: duplicateActive && activePortfolio ? activePortfolio.autoRebalance100 : true,
    };

    setPortfolios((prev) => [...prev, newPortfolio]);
    setActivePortfolioId(newId);
    setIsRenamingOverview(false);
    setPreviousWeightsBeforeEqualize(null);
    setErrorMessage(null);
    setLastSavedLabel('Nuovo portafoglio creato');
  }

  function handleNavigateView(view: AppView) {
    setActiveView(view);
    setIsRenamingOverview(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  function handleDuplicatePortfolio(id: string) {
    const source = portfolios.find((p) => p.id === id);
    if (!source) return;
    const newId = generatePortfolioId();
    const existingNames = new Set(portfolios.map((p) => p.name.toLowerCase()));
    let copyName = `${source.name} (Copia)`;
    let counter = 2;
    while (existingNames.has(copyName.toLowerCase())) {
      copyName = `${source.name} (Copia ${counter})`;
      counter += 1;
    }

    const duplicated: SavedPortfolio = {
      id: newId,
      name: copyName,
      updatedAt: new Date().toISOString(),
      holdings: source.holdings.map((h) => ({ ...h })),
      settings: sanitizeSettings(source.settings),
      autoRebalance100: source.autoRebalance100,
    };

    setPortfolios((prev) => [...prev, duplicated]);
    setActivePortfolioId(newId);
    setPreviousWeightsBeforeEqualize(null);
    setErrorMessage(null);
    setLastSavedLabel('Portafoglio duplicato');
  }

  function handleDeletePortfolio(id: string) {
    setPortfolios((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((p) => p.id !== id);
      if (activePortfolioId === id && filtered.length > 0) {
        setActivePortfolioId(filtered[0].id);
      }
      return filtered;
    });
    setPreviousWeightsBeforeEqualize(null);
    setErrorMessage(null);
  }

  function handleSaveActivePortfolio() {
    const now = new Date();
    const timeLabel = now.toLocaleTimeString('it-IT', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    updateActivePortfolio((p) => ({ ...p, updatedAt: now.toISOString() }));
    setLastSavedLabel(`Salvato alle ${timeLabel}`);
  }

  async function handleImportPortfolioCsv(file: File) {
    if (file.size > 5 * 1024 * 1024) {
      setImportError('Il file CSV supera il limite massimo di 5 MB.');
      return;
    }

    setImportError(null);
    setErrorMessage(null);
    setIsImportingCsv(true);

    try {
      const rawText = await file.text();
      const parsed = parsePortfolioCsv(rawText);

      const res = await fetch('/api/bonds/resolve-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: parsed.items.map((item) => ({
            url: item.url,
            isin: item.isin,
            couponRateHint: item.couponRateHint,
            maturityIsoHint: item.maturityIsoHint,
          })),
        }),
      });

      const data = (await res.json()) as {
        resolved?: { index: number; bond: BondData }[];
        errors?: { index: number; identifier: string; error: string }[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(
          data.error || 'Errore durante l’importazione del file CSV.'
        );
      }

      const resolvedList = data.resolved ?? [];
      if (resolvedList.length === 0) {
        const firstErr = data.errors?.[0]?.error;
        throw new Error(
          firstErr ||
            'Nessuno strumento del file CSV è stato trovato su simpletoolsforinvestors.eu.'
        );
      }

      const resolvedItems = resolvedList
        .map((r) => ({
          entry: parsed.items[r.index],
          bond: r.bond,
        }))
        .filter((pair) => Boolean(pair.entry && pair.bond));

      const portfolioName = derivePortfolioNameFromFilename(
        file.name,
        portfolios.map((p) => p.name)
      );

      const newPortfolio = reconstructImportedPortfolio({
        parsed,
        resolvedItems,
        portfolioName,
        baseSettings: sanitizeSettings(activePortfolio?.settings),
      });

      setPortfolios((prev) => [...prev, newPortfolio]);
      setActivePortfolioId(newPortfolio.id);
      setPreviousWeightsBeforeEqualize(null);

      if (data.errors && data.errors.length > 0) {
        const missingList = data.errors.map((e) => e.identifier).join(', ');
        setImportError(
          `Importati ${resolvedItems.length} titoli. Non trovati: ${missingList}.`
        );
      }
      setLastSavedLabel(`Importato (${resolvedItems.length} titoli)`);
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : 'Impossibile leggere o importare il file CSV.'
      );
    } finally {
      setIsImportingCsv(false);
    }
  }

  async function addBondUrls(rawInput: string) {
    const urls = rawInput
      .split(/[\s,\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (urls.length === 0) {
      setErrorMessage('Inserisci almeno un link valido di simpletoolsforinvestors.eu.');
      return;
    }

    setErrorMessage(null);
    setIsAdding(true);

    try {
      const res = await fetch('/api/bonds/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      });
      const data = (await res.json()) as {
        bonds?: BondData[];
        errors?: { url: string; error: string }[];
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || 'Errore nella richiesta.');
      }

      const loadedBonds = data.bonds ?? [];
      if (loadedBonds.length > 0) {
        updateActiveHoldings((prev) => {
          const next = [...prev];
          for (const bond of loadedBonds) {
            const id = `${bond.bondId}-${bond.marketCode}`;
            const existingIdx = next.findIndex((item) => item.id === id);
            if (existingIdx >= 0) {
              next[existingIdx] = { ...next[existingIdx], bond };
            } else {
              const color =
                PORTFOLIO_PALETTE[next.length % PORTFOLIO_PALETTE.length];
              next.push({
                id,
                bond,
                weightPercent: 0,
                color,
              });
            }
          }
          const hasZeroWeights = next.some((h) => h.weightPercent === 0);
          if (hasZeroWeights) {
            return distributeWeightsEvenly(next);
          }
          return next;
        });
        setLinkInput('');
      }

      if (data.errors && data.errors.length > 0) {
        setErrorMessage(data.errors[0].error);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Impossibile recuperare lo strumento richiesto.'
      );
    } finally {
      setIsAdding(false);
    }
  }

  async function handleRefreshAll() {
    if (holdings.length === 0) return;
    setIsRefreshing(true);
    setErrorMessage(null);
    try {
      const urls = holdings.map((h) => h.bond.sourceUrl);
      const res = await fetch('/api/bonds/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      });
      const data = (await res.json()) as { bonds?: BondData[] };
      if (res.ok && Array.isArray(data.bonds)) {
        const byId = new Map(
          data.bonds.map((b) => [`${b.bondId}-${b.marketCode}`, b])
        );
        updateActiveHoldings((prev) =>
          prev.map((h) => {
            const updated = byId.get(h.id);
            return updated ? { ...h, bond: updated } : h;
          })
        );
      }
    } catch {
      setErrorMessage('Errore durante l’aggiornamento delle quotazioni.');
    } finally {
      setIsRefreshing(false);
    }
  }

  function handleResetActiveSample() {
    setIsRefreshing(true);
    setErrorMessage(null);
    fetch('/api/bonds/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: DEFAULT_SAMPLE_LINKS }),
    })
      .then((r) => r.json())
      .then((data: { bonds?: BondData[] }) => {
        if (Array.isArray(data.bonds)) {
          updateActivePortfolio((p) => ({
            ...p,
            settings: sanitizeSettings(),
            autoRebalance100: true,
            holdings: data.bonds!.map((bond, idx) => ({
              id: `${bond.bondId}-${bond.marketCode}`,
              bond,
              weightPercent: idx === 0 ? 40 : 30,
              color: PORTFOLIO_PALETTE[idx % PORTFOLIO_PALETTE.length],
            })),
          }));
          setPreviousWeightsBeforeEqualize(null);
        }
      })
      .finally(() => setIsRefreshing(false));
  }

  function handleTotalCapitalChange(nextCapital: number) {
    updateActivePortfolio((p) => ({
      ...p,
      settings: {
        ...p.settings,
        totalCapital: Math.max(0, nextCapital),
      },
      holdings: p.holdings.some((h) => typeof h.manualNominalCcy === 'number')
        ? p.holdings.map((h) => ({ ...h, manualNominalCcy: null }))
        : p.holdings,
    }));
  }

  function handleToggleAutoRebalance(enabled: boolean) {
    updateActivePortfolio((p) => ({ ...p, autoRebalance100: enabled }));
  }

  function handleUpdateWeight(id: string, weightPercent: number) {
    const clamped = Math.max(0, Math.min(100, weightPercent));
    updateActiveHoldings((prev) => {
      if (!autoRebalance100 || prev.length <= 1) {
        return prev.map((h) =>
          h.id === id
            ? { ...h, weightPercent: clamped, manualNominalCcy: null }
            : h
        );
      }

      const remainingTarget = Math.max(0, 100 - clamped);
      const others = prev.filter((h) => h.id !== id);
      const othersSum = others.reduce(
        (s, h) => s + Math.max(0, h.weightPercent),
        0
      );

      return prev.map((h) => {
        if (h.id === id) {
          return { ...h, weightPercent: clamped, manualNominalCcy: null };
        }
        const nextOtherWeight =
          othersSum > 0
            ? (Math.max(0, h.weightPercent) / othersSum) * remainingTarget
            : remainingTarget / others.length;
        return {
          ...h,
          weightPercent: Number(nextOtherWeight.toFixed(1)),
          manualNominalCcy: null,
        };
      });
    });
  }

  function handleUpdateNominal(id: string, nominalCcy: number) {
    const safeNominal = Math.max(0, nominalCcy);
    updateActiveHoldings((prev) =>
      prev.map((h) => {
        if (h.id !== id) return h;
        const { settlementOutlayEur } = calculateNominalPurchaseCost(
          h,
          safeNominal,
          settings
        );
        const derivedWeight =
          settings.totalCapital > 0
            ? (settlementOutlayEur / settings.totalCapital) * 100
            : h.weightPercent;
        return {
          ...h,
          manualNominalCcy: safeNominal,
          weightPercent: Number(derivedWeight.toFixed(1)),
        };
      })
    );
  }

  function handleClearManualNominals() {
    updateActiveHoldings((prev) =>
      prev.map((h) => ({ ...h, manualNominalCcy: null }))
    );
  }

  function handleUpdatePurchaseDate(id: string, purchaseIsoDate: string) {
    updateActiveHoldings((prev) =>
      prev.map((h) => (h.id === id ? { ...h, purchaseIsoDate } : h))
    );
  }

  function handleEqualizeWeights() {
    if (holdings.length <= 1) return;
    const snapshot: Record<string, number> = {};
    for (const h of holdings) {
      snapshot[h.id] = h.weightPercent;
    }
    setPreviousWeightsBeforeEqualize(snapshot);
    updateActiveHoldings((prev) => distributeWeightsEvenly(prev));
  }

  function handleUndoEqualize() {
    if (!previousWeightsBeforeEqualize) return;
    updateActiveHoldings((prev) =>
      prev.map((h) =>
        Object.prototype.hasOwnProperty.call(previousWeightsBeforeEqualize, h.id)
          ? {
              ...h,
              weightPercent: previousWeightsBeforeEqualize[h.id],
              manualNominalCcy: null,
            }
          : h
      )
    );
    setPreviousWeightsBeforeEqualize(null);
  }

  function handleRemoveHolding(id: string) {
    updateActiveHoldings((prev) => prev.filter((h) => h.id !== id));
  }

  const currentViewMeta = APP_VIEW_META[activeView];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100 transition-colors duration-150 flex">
      {/* Full-Height Lateral Sidebar matching LoanLytics */}
      <SidebarDrawer
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeView={activeView}
        onSelectView={handleNavigateView}
        portfolios={portfolios}
        activePortfolioId={activePortfolio?.id ?? ''}
        onSelectPortfolio={handleSelectPortfolio}
        onRenamePortfolio={handleRenamePortfolio}
        onDeletePortfolio={handleDeletePortfolio}
      />

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Top Sticky Header with Breadcrumb, Theme Toggle & Primary CTA */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#0E131D]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800/90 shrink-0">
          <div className="w-full h-full px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setIsSidebarOpen((prev) => !prev)}
                aria-label={
                  isSidebarOpen
                    ? 'Nascondi menù laterale'
                    : 'Mostra menù laterale'
                }
                title={
                  isSidebarOpen
                    ? 'Nascondi menù laterale'
                    : 'Mostra menù laterale'
                }
                className="inline-flex items-center justify-center p-2 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              >
                {isSidebarOpen ? (
                  <PanelLeftClose className="w-4 h-4" />
                ) : (
                  <PanelLeftOpen className="w-4 h-4" />
                )}
              </button>

              {!isSidebarOpen && (
                <button
                  type="button"
                  onClick={() => handleNavigateView('panoramica')}
                  className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
                >
                  BondLytics
                </button>
              )}

              <nav
                aria-label="Percorso vista corrente"
                className="flex items-center gap-2 min-w-0 text-sm"
              >
                <span className="text-slate-500 dark:text-slate-400 font-medium truncate">
                  {currentViewMeta.label}
                </span>

                {activeView !== 'portafogli' && activePortfolio?.name && (
                  <>
                    <span
                      aria-hidden="true"
                      className="text-slate-300 dark:text-slate-600 shrink-0"
                    >
                      /
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[180px] sm:max-w-[320px]">
                      {activePortfolio.name}
                    </span>
                  </>
                )}
              </nav>
            </div>

            <div className="shrink-0 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
                }
                aria-label={
                  theme === 'dark'
                    ? 'Passa al tema chiaro'
                    : 'Passa al tema scuro'
                }
                title={
                  theme === 'dark'
                    ? 'Passa al tema chiaro'
                    : 'Passa al tema scuro'
                }
                className="inline-flex items-center justify-center p-2 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-600" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  handleNavigateView('panoramica');
                  window.setTimeout(() => {
                    linkInputRef.current?.focus();
                    linkInputRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'center',
                    });
                  }, 60);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 dark:bg-emerald-600 rounded-lg hover:bg-emerald-700 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Aggiungi Titolo</span>
              </button>
            </div>
          </div>
        </header>

        <main className="w-full max-w-[1380px] mx-auto px-4 sm:px-8 py-8 space-y-6 flex-1">
          {/* VIEW 1: PANORAMICA */}
          {activeView === 'panoramica' && (
            <div className="space-y-6">
              {/* Page Title & Actions */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="min-w-0">
                  {isRenamingOverview ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitOverviewRename();
                      }}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        maxLength={60}
                        value={overviewRenameDraft}
                        onChange={(e) => setOverviewRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setIsRenamingOverview(false);
                          }
                        }}
                        aria-label="Nuovo nome portafoglio"
                        className="px-3 py-1.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white bg-white dark:bg-slate-950 border border-emerald-500 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/25 w-full sm:w-80"
                      />
                      <button
                        type="submit"
                        disabled={!overviewRenameDraft.trim()}
                        title="Salva nome portafoglio"
                        aria-label="Salva nome portafoglio"
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Salva</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsRenamingOverview(false)}
                        title="Annulla modifica"
                        aria-label="Annulla modifica"
                        className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Annulla</span>
                      </button>
                    </form>
                  ) : (
                    <div className="flex items-center gap-2.5">
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                        {activePortfolio?.name || 'Portafoglio'}
                      </h1>
                      <button
                        type="button"
                        onClick={startOverviewRename}
                        title="Modifica nome portafoglio"
                        aria-label="Modifica nome portafoglio"
                        className="inline-flex items-center justify-center p-1.5 text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 bg-white/80 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-emerald-500/40 rounded-lg transition-colors shrink-0 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {currentViewMeta.subtitle}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleRefreshAll}
                    disabled={isRefreshing || holdings.length === 0}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                    />
                    <span>Aggiorna Dati</span>
                  </button>
                </div>
              </div>

              {/* Capital Control + Link Inserter Card */}
              <section
                id="configurazione"
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 space-y-6"
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Capital Variable Control */}
                  <div className="lg:col-span-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="capital-input"
                        className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Capitale da investire (€)
                      </label>
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Effettivo: {formatEur(analytics.totalInitialOutlayEur, 0)}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="relative flex-1">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono font-semibold text-slate-500 dark:text-slate-400">
                          €
                        </span>
                        <input
                          id="capital-input"
                          type="number"
                          min={1000}
                          max={50000000}
                          step={1000}
                          value={settings.totalCapital}
                          onChange={(e) => {
                            const val = Number.parseFloat(e.target.value);
                            handleTotalCapitalChange(
                              Number.isFinite(val) ? val : 0
                            );
                          }}
                          className="w-full pl-8 pr-4 py-2.5 text-base font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                        />
                      </div>
                    </div>

                    <input
                      type="range"
                      min={5000}
                      max={500000}
                      step={5000}
                      value={Math.min(500000, settings.totalCapital)}
                      onChange={(e) =>
                        handleTotalCapitalChange(Number(e.target.value))
                      }
                      aria-label="Selettore capitale da investire"
                      className="w-full workstation-slider"
                    />

                    <div className="flex flex-wrap items-center gap-1.5">
                      {[25000, 50000, 100000, 250000].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleTotalCapitalChange(preset)}
                          className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                            settings.totalCapital === preset
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                          }`}
                        >
                          {formatEur(preset, 0)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Link Input Form */}
                  <div className="lg:col-span-7 space-y-3">
                    <label
                      htmlFor="bond-url-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Inserisci link strumento (SimpleToolsForInvestors)
                    </label>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        addBondUrls(linkInput);
                      }}
                      className="flex flex-col sm:flex-row gap-2.5"
                    >
                      <div className="relative flex-1">
                        <Link2 className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          ref={linkInputRef}
                          id="bond-url-input"
                          type="text"
                          value={linkInput}
                          onChange={(e) => setLinkInput(e.target.value)}
                          placeholder="https://www.simpletoolsforinvestors.eu/details.php?bondid=1843984&marketcode=MOT"
                          className="w-full pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isAdding || !linkInput.trim()}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 dark:hover:bg-emerald-500 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>
                          {isAdding ? 'Caricamento...' : 'Aggiungi al Portafoglio'}
                        </span>
                      </button>
                    </form>

                    {errorMessage && (
                      <div
                        role="alert"
                        className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{errorMessage}</span>
                      </div>
                    )}

                    {/* Always-visible Cost & Tax Configuration under URL bar */}
                    <div className="pt-4 mt-1 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="commission-percent-input"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Commissione Broker (% in millesimi)
                        </label>
                        <div className="relative">
                          <input
                            id="commission-percent-input"
                            type="number"
                            step="0.001"
                            min="0"
                            max="100"
                            value={settings.commissionPercent}
                            onChange={(e) => {
                              const val = Number.parseFloat(e.target.value);
                              updateActiveSettings((p) => ({
                                ...p,
                                commissionPercent:
                                  Number.isFinite(val) && val >= 0 ? val : 0,
                              }));
                            }}
                            className="w-full pl-3 pr-8 py-2 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400 dark:text-slate-500">
                            %
                          </span>
                        </div>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          Su € 10.000 ={' '}
                          {formatEur((10000 * settings.commissionPercent) / 100)}
                        </p>
                      </div>

                      <div className="space-y-2.5 sm:pt-6">
                        <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.includeBollo}
                            onChange={(e) =>
                              updateActiveSettings((p) => ({
                                ...p,
                                includeBollo: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-600"
                          />
                          <span>Includi Imposta di Bollo (0,20% / anno)</span>
                        </label>

                        <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.roundToMinLot}
                            onChange={(e) =>
                              updateActiveSettings((p) => ({
                                ...p,
                                roundToMinLot: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-600"
                          />
                          <span>Arrotonda al Taglio Minimo negoziabile</span>
                        </label>
                      </div>

                      {foreignCurrencies.length > 0 && (
                        <div className="sm:col-span-2 space-y-2 pt-1">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Tasso di cambio (Unità per 1 EUR)
                          </label>
                          <div className="flex flex-wrap gap-3">
                            {foreignCurrencies.map((ccy) => (
                              <div key={ccy} className="flex items-center gap-1.5">
                                <span className="text-xs font-mono text-slate-600 dark:text-slate-300">
                                  EUR/{ccy}
                                </span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.1"
                                  value={settings.fxRates[ccy] ?? 1.08}
                                  onChange={(e) => {
                                    const val = Number.parseFloat(e.target.value);
                                    if (Number.isFinite(val) && val > 0) {
                                      updateActiveSettings((p) => ({
                                        ...p,
                                        fxRates: { ...p.fxRates, [ccy]: val },
                                      }));
                                    }
                                  }}
                                  className="w-20 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {/* 4-Column KPI Summary Strip */}
              <section
                aria-label="Indicatori chiave di portafoglio"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
              >
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Rendimento Annuo Netto Reale
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatPercent(analytics.portfolioRealNetIrrPercent)}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Lordo {formatPercent(analytics.portfolioGrossIrrPercent)} ·
                    Netto fisc. {formatPercent(analytics.portfolioNetIrrPercent)}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Flusso Cedolare Annuo Netto
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatEur(analytics.annualNetCouponEur)}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Media {formatEur(analytics.monthlyAvgNetCouponEur)} / mese ·
                    Lordo {formatEur(analytics.annualGrossCouponEur, 0)}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Capitale Investito & Liquidità Residua
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatEur(analytics.totalInitialOutlayEur, 0)}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Residuo non investito:{' '}
                    {formatEur(analytics.uninvestedCashEur, 0)}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Costi Totali & Fiscalità a Scadenza
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                    -{formatEur(analytics.totalAllCostsAndTaxesEur, 0)}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Comm. {formatEur(analytics.totalCommissionsEur, 0)} ·
                    Incidenza {formatNumber(analytics.annualCostDragPercent, 2)}
                    %/anno
                  </div>
                </div>
              </section>

              {/* Composition & Yields Overview */}
              <CompositionCharts analytics={analytics} />
              <PerformanceCostsPanel analytics={analytics} settings={settings} />
            </div>
          )}

          {/* VIEW 2: DISTRIBUZIONE CAPITALE */}
          {activeView === 'distribuzione' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                    {currentViewMeta.title}
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {currentViewMeta.subtitle}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleRefreshAll}
                    disabled={isRefreshing || holdings.length === 0}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                    />
                    <span>Aggiorna Quotazioni</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNavigateView('panoramica')}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Torna alla Panoramica</span>
                  </button>
                </div>
              </div>

              {/* Compact Capital Bar so user can adjust total capital directly inside Distribuzione */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <label
                    htmlFor="distrib-capital-input"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    Capitale Target:
                  </label>
                  <div className="relative w-40">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-slate-500">
                      €
                    </span>
                    <input
                      id="distrib-capital-input"
                      type="number"
                      min={1000}
                      max={50000000}
                      step={1000}
                      value={settings.totalCapital}
                      onChange={(e) => {
                        const val = Number.parseFloat(e.target.value);
                        handleTotalCapitalChange(
                          Number.isFinite(val) ? val : 0
                        );
                      }}
                      className="w-full pl-7 pr-3 py-1.5 text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[25000, 50000, 100000, 250000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleTotalCapitalChange(preset)}
                        className={`px-2.5 py-1 text-[11px] font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                          settings.totalCapital === preset
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        {formatEur(preset, 0)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Investito effettivo:{' '}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {formatEur(analytics.totalInitialOutlayEur, 0)}
                  </span>{' '}
                  · Liquidità:{' '}
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatEur(analytics.uninvestedCashEur, 0)}
                  </span>
                </div>
              </div>

              <CapitalDistributor
                analytics={analytics}
                autoRebalance100={autoRebalance100}
                onToggleAutoRebalance={handleToggleAutoRebalance}
                onUpdateWeight={handleUpdateWeight}
                onUpdateNominal={handleUpdateNominal}
                onUpdatePurchaseDate={handleUpdatePurchaseDate}
                onClearManualNominals={handleClearManualNominals}
                onEqualizeWeights={handleEqualizeWeights}
                onUndoEqualize={handleUndoEqualize}
                canUndoEqualize={previousWeightsBeforeEqualize !== null}
              />

              <HoldingsTable
                analytics={analytics}
                portfolioName={activePortfolio?.name}
                onRemoveHolding={handleRemoveHolding}
                isLoadingInitial={isLoadingInitial}
              />
            </div>
          )}

          {/* VIEW 4: PIANO CEDOLARE ANALITICO */}
          {activeView === 'cedole' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                    {currentViewMeta.title}
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {activePortfolio?.name} · {analytics.cashflowLedger.length}{' '}
                    movimenti totali · Cedole nette totali{' '}
                    {formatEur(analytics.totalNetCouponsEur)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleNavigateView('panoramica')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Torna alla Panoramica</span>
                </button>
              </div>

              <CouponCharts analytics={analytics} />
              <CashflowLedger analytics={analytics} />
            </div>
          )}

          {/* VIEW 5: PORTAFOGLI DI INVESTIMENTO E SCENARI */}
          {activeView === 'portafogli' && (
            <InvestmentPortfoliosSection
              portfolios={portfolios}
              activePortfolioId={activePortfolio?.id ?? ''}
              activeAnalytics={analytics}
              lastSavedLabel={lastSavedLabel}
              isImporting={isImportingCsv}
              isResetting={isRefreshing}
              importError={importError}
              onDismissImportError={() => setImportError(null)}
              onSelectPortfolio={handleSelectPortfolio}
              onOpenPortfolioOverview={(id) => {
                handleSelectPortfolio(id);
                handleNavigateView('panoramica');
              }}
              onCreatePortfolio={handleCreatePortfolio}
              onRenamePortfolio={handleRenamePortfolio}
              onDuplicatePortfolio={handleDuplicatePortfolio}
              onDeletePortfolio={handleDeletePortfolio}
              onImportPortfolioCsv={handleImportPortfolioCsv}
              onResetSample={handleResetActiveSample}
              onSaveActivePortfolio={handleSaveActivePortfolio}
            />
          )}
        </main>

        <footer className="border-t border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#111827] mt-8">
          <div className="max-w-[1380px] mx-auto px-4 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span>
              BondLytics — Analisi quantitativa di portafogli obbligazionari
            </span>
            <span>
              Dati titoli estratti in tempo reale dalle schede tecniche di{' '}
              <a
                href="https://www.simpletoolsforinvestors.eu/index.shtml"
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-600 dark:text-emerald-400 underline decoration-emerald-600/50 hover:decoration-emerald-600 font-medium transition-colors"
              >
                SimpleToolsForInvestors.eu
              </a>
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
