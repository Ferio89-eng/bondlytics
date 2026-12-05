import type { SavedPortfolio } from '../types/portfolio.ts';

export interface PortfolioIndex {
  userId: string;
  activePortfolioId: string | null;
  portfolios: SavedPortfolio[];
}

async function readError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data.error) return data.error;
  } catch {
    // Il corpo non è JSON.
  }
  return `Errore del server (${res.status}).`;
}

export async function fetchPortfolioIndex(): Promise<PortfolioIndex> {
  const res = await fetch('/api/portfolios');
  if (!res.ok) throw new Error(await readError(res));
  const data = (await res.json()) as PortfolioIndex;
  return {
    userId: typeof data.userId === 'string' ? data.userId : 'default',
    activePortfolioId:
      typeof data.activePortfolioId === 'string' ? data.activePortfolioId : null,
    portfolios: Array.isArray(data.portfolios) ? data.portfolios : [],
  };
}

export async function savePortfolio(
  portfolio: SavedPortfolio,
  options?: { activePortfolioId?: string; portfolioIds?: string[] }
): Promise<void> {
  const res = await fetch('/api/portfolios', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      portfolio,
      activePortfolioId: options?.activePortfolioId,
      portfolioIds: options?.portfolioIds,
    }),
  });
  if (!res.ok) throw new Error(await readError(res));
}

export async function savePortfolioMeta(options: {
  activePortfolioId?: string;
  portfolioIds?: string[];
}): Promise<void> {
  const res = await fetch('/api/portfolios', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  if (!res.ok) throw new Error(await readError(res));
}

export async function deletePortfolio(id: string): Promise<void> {
  const res = await fetch(`/api/portfolios/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok && res.status !== 404) throw new Error(await readError(res));
}
