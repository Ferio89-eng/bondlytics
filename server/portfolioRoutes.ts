import type express from 'express';
import {
  PortfolioStore,
  PortfolioStoreError,
  resolvePortfoliosDir,
} from './portfolioStore.ts';

function sendStoreError(res: express.Response, error: unknown): void {
  if (error instanceof PortfolioStoreError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  const message =
    error instanceof Error ? error.message : 'Errore sul salvataggio dei portafogli.';
  res.status(500).json({ error: message });
}

export function registerPortfolioRoutes(app: express.Express, serverDir: string): void {
  const store = new PortfolioStore(resolvePortfoliosDir(serverDir));

  app.get('/api/portfolios', async (_req, res) => {
    try {
      const userId = store.resolveUserId();
      const { portfolios, meta } = await store.list(userId);
      res.json({
        userId,
        activePortfolioId: meta.activePortfolioId,
        portfolios,
      });
    } catch (error) {
      sendStoreError(res, error);
    }
  });

  app.get('/api/portfolios/:id', async (req, res) => {
    try {
      const userId = store.resolveUserId();
      const portfolio = await store.get(userId, req.params.id);
      res.json({ portfolio, userId });
    } catch (error) {
      sendStoreError(res, error);
    }
  });

  app.post('/api/portfolios', async (req, res) => {
    try {
      const userId = store.resolveUserId();
      const body = (req.body ?? {}) as {
        portfolio?: unknown;
        activePortfolioId?: string | null;
        portfolioIds?: string[];
      };
      const hasPortfolio = body.portfolio !== undefined;
      const hasActive = body.activePortfolioId !== undefined;
      const hasOrder = Array.isArray(body.portfolioIds);
      if (!hasPortfolio && !hasActive && !hasOrder) {
        res.status(400).json({ error: 'Nessun portafoglio da salvare.' });
        return;
      }

      const options = {
        activePortfolioId: hasActive ? body.activePortfolioId : undefined,
        portfolioIds: hasOrder ? body.portfolioIds : undefined,
      };

      if (hasPortfolio) {
        const portfolio = await store.save(userId, body.portfolio, options);
        res.json({ portfolio, userId });
        return;
      }

      const meta = await store.updateMeta(userId, options);
      res.json({
        userId,
        activePortfolioId: meta.activePortfolioId,
        portfolioIds: meta.portfolioIds,
      });
    } catch (error) {
      sendStoreError(res, error);
    }
  });

  app.delete('/api/portfolios/:id', async (req, res) => {
    try {
      const userId = store.resolveUserId();
      await store.remove(userId, req.params.id);
      res.json({ ok: true, userId });
    } catch (error) {
      sendStoreError(res, error);
    }
  });
}
