import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  type CanonicalBondTarget,
  parseSimpleToolsHtml,
  parseYieldTableIsinMatches,
  validateAndCanonicalizeBondUrl,
  validateIsin,
} from './server/bondParser.ts';
import type { BondData } from './src/types/portfolio.ts';
import { registerPortfolioRoutes } from './server/portfolioRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Simple in-memory cache (15 minutes TTL for bond details, 6 hours TTL for ISIN -> bondId)
const CACHE_TTL_MS = 15 * 60 * 1000;
const ISIN_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const bondCache = new Map<string, { data: BondData; expiresAt: number }>();
const isinTargetCache = new Map<
  string,
  { target: CanonicalBondTarget; expiresAt: number }
>();
let fullDirectoryPromise: Promise<Map<string, CanonicalBondTarget>> | null = null;

function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const dt = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays)
  );
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toISOString().slice(0, 10);
}

async function fetchYieldTableMatches(
  params: URLSearchParams,
  timeoutMs = 15000
): Promise<Map<string, CanonicalBondTarget>> {
  const url = `https://www.simpletoolsforinvestors.eu/yieldtable.php?${params.toString()}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; BondLytics/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!response.ok) {
      return new Map();
    }
    const html = await response.text();
    const found = parseYieldTableIsinMatches(html);
    const expiresAt = Date.now() + ISIN_CACHE_TTL_MS;
    for (const [isin, target] of found.entries()) {
      isinTargetCache.set(isin, { target, expiresAt });
    }
    return found;
  } catch {
    return new Map();
  } finally {
    clearTimeout(timeout);
  }
}

function getFullYieldTableDirectory(): Promise<Map<string, CanonicalBondTarget>> {
  if (!fullDirectoryPromise) {
    const params = new URLSearchParams({
      datatype: 'EOD',
      volumeRating: '0',
    });
    fullDirectoryPromise = fetchYieldTableMatches(params, 65000).finally(() => {
      fullDirectoryPromise = null;
    });
  }
  return fullDirectoryPromise;
}

async function resolveBondTargetByIsin(input: {
  isin: string;
  couponRateHint?: number | null;
  maturityIsoHint?: string | null;
}): Promise<CanonicalBondTarget> {
  const isin = validateIsin(input.isin);

  const cachedTarget = isinTargetCache.get(isin);
  if (cachedTarget && cachedTarget.expiresAt > Date.now()) {
    return cachedTarget.target;
  }

  for (const cachedBond of bondCache.values()) {
    if (
      cachedBond.expiresAt > Date.now() &&
      cachedBond.data.isin.toUpperCase() === isin
    ) {
      const target: CanonicalBondTarget = {
        bondId: cachedBond.data.bondId,
        marketCode: cachedBond.data.marketCode,
        canonicalUrl: cachedBond.data.sourceUrl,
      };
      isinTargetCache.set(isin, {
        target,
        expiresAt: Date.now() + ISIN_CACHE_TTL_MS,
      });
      return target;
    }
  }

  const couponVal =
    typeof input.couponRateHint === 'number' &&
    Number.isFinite(input.couponRateHint) &&
    input.couponRateHint >= 0 &&
    input.couponRateHint <= 100
      ? Number(input.couponRateHint.toFixed(4)).toString()
      : '';

  const hasMaturity =
    typeof input.maturityIsoHint === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(input.maturityIsoHint);
  const maturityFrom = hasMaturity
    ? shiftIsoDateDays(input.maturityIsoHint!, -7)
    : '';
  const maturityTo = hasMaturity
    ? shiftIsoDateDays(input.maturityIsoHint!, 7)
    : '';

  // Tier 1: coupon + narrow maturity window (<1s)
  if (couponVal && maturityFrom && maturityTo) {
    const found = await fetchYieldTableMatches(
      new URLSearchParams({
        datatype: 'EOD',
        volumeRating: '0',
        couponRateOperator: 'EQ',
        couponRateValue: couponVal,
        redemptionDateFrom: maturityFrom,
        redemptionDateTo: maturityTo,
      })
    );
    const hit = found.get(isin);
    if (hit) return hit;
  }

  // Tier 2: narrow maturity window only (<1s, useful for variable/step-up bonds)
  if (maturityFrom && maturityTo) {
    const found = await fetchYieldTableMatches(
      new URLSearchParams({
        datatype: 'EOD',
        volumeRating: '0',
        redemptionDateFrom: maturityFrom,
        redemptionDateTo: maturityTo,
      })
    );
    const hit = found.get(isin);
    if (hit) return hit;
  }

  // Tier 3: coupon only (~1-2s)
  if (couponVal) {
    const found = await fetchYieldTableMatches(
      new URLSearchParams({
        datatype: 'EOD',
        volumeRating: '0',
        couponRateOperator: 'EQ',
        couponRateValue: couponVal,
      })
    );
    const hit = found.get(isin);
    if (hit) return hit;
  }

  // Tier 4: full directory fallback (single-flight)
  const allFound = await getFullYieldTableDirectory();
  const hit = allFound.get(isin) ?? isinTargetCache.get(isin)?.target;
  if (hit) return hit;

  throw new Error(
    `Impossibile trovare lo strumento ${isin} su simpletoolsforinvestors.eu.`
  );
}

async function fetchBondFromSource(rawUrl: string): Promise<BondData> {
  const target = validateAndCanonicalizeBondUrl(rawUrl);

  const cached = bondCache.get(target.canonicalUrl);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(target.canonicalUrl, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; BondLytics/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (!response.ok) {
      throw new Error(
        `Risposta HTTP ${response.status} da simpletoolsforinvestors.eu.`
      );
    }

    const html = await response.text();
    const bondData = parseSimpleToolsHtml(html, target);

    bondCache.set(target.canonicalUrl, {
      data: bondData,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    if (bondData.isin) {
      isinTargetCache.set(bondData.isin.toUpperCase(), {
        target,
        expiresAt: Date.now() + ISIN_CACHE_TTL_MS,
      });
    }

    return bondData;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Timeout durante il recupero dei dati da simpletoolsforinvestors.eu.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  registerPortfolioRoutes(app, __dirname);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/bond', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    try {
      const bond = await fetchBondFromSource(rawUrl);
      res.json({ bond });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Errore imprevisto nel recupero del titolo.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/bonds/batch', async (req, res) => {
    const rawUrls: unknown[] = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const safeUrls: string[] = rawUrls
      .filter((u: unknown): u is string => typeof u === 'string')
      .slice(0, 15);

    if (safeUrls.length === 0) {
      res.status(400).json({ error: 'Nessun URL valido fornito.' });
      return;
    }

    const results = await Promise.allSettled(
      safeUrls.map((u: string) => fetchBondFromSource(u))
    );

    const bonds: BondData[] = [];
    const errors: { url: string; error: string }[] = [];

    results.forEach((result, idx) => {
      if (result.status === 'fulfilled') {
        bonds.push(result.value);
      } else {
        errors.push({
          url: safeUrls[idx],
          error:
            result.reason instanceof Error
              ? result.reason.message
              : 'Errore nel caricamento',
        });
      }
    });

    res.json({ bonds, errors });
  });

  app.post('/api/bonds/resolve-import', async (req, res) => {
    const rawItems: unknown[] = Array.isArray(req.body?.items)
      ? req.body.items
      : [];
    const items = rawItems
      .filter(
        (item): item is Record<string, unknown> =>
          typeof item === 'object' && item !== null
      )
      .slice(0, 25);

    if (items.length === 0) {
      res.status(400).json({ error: 'Nessuno strumento da importare.' });
      return;
    }

    const settled = await Promise.allSettled(
      items.map(async (item) => {
        const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
        if (rawUrl) {
          return fetchBondFromSource(rawUrl);
        }
        const rawIsin = typeof item.isin === 'string' ? item.isin : '';
        const couponRateHint =
          typeof item.couponRateHint === 'number' ? item.couponRateHint : null;
        const maturityIsoHint =
          typeof item.maturityIsoHint === 'string' ? item.maturityIsoHint : null;

        const target = await resolveBondTargetByIsin({
          isin: rawIsin,
          couponRateHint,
          maturityIsoHint,
        });
        return fetchBondFromSource(target.canonicalUrl);
      })
    );

    const resolved: { index: number; bond: BondData }[] = [];
    const errors: { index: number; identifier: string; error: string }[] = [];

    settled.forEach((result, index) => {
      const item = items[index];
      const identifier =
        (typeof item.isin === 'string' && item.isin) ||
        (typeof item.url === 'string' && item.url) ||
        `#${index + 1}`;
      if (result.status === 'fulfilled') {
        resolved.push({ index, bond: result.value });
      } else {
        errors.push({
          index,
          identifier,
          error:
            result.reason instanceof Error
              ? result.reason.message
              : 'Errore nella risoluzione dello strumento',
        });
      }
    });

    res.json({ resolved, errors });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server BondLytics attivo su http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Errore avvio server:', err);
  process.exit(1);
});
