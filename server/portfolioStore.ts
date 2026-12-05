import fs from 'node:fs/promises';
import path from 'node:path';
import type { SavedPortfolio } from '../src/types/portfolio.ts';

/** Utente unico finché non c’è login. Sostituire resolveUserId quando arriva l’autenticazione. */
export const DEFAULT_USER_ID = 'default';

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

export class PortfolioStoreError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'PortfolioStoreError';
    this.status = status;
  }
}

export interface StoredPortfolio extends SavedPortfolio {
  userId: string;
}

interface PortfolioMeta {
  userId: string;
  activePortfolioId: string | null;
  portfolioIds: string[];
}

function assertSafeId(value: string, label: string): string {
  if (!SAFE_ID.test(value)) {
    throw new PortfolioStoreError(400, `${label} non valido.`);
  }
  return value;
}

/**
 * Cartella dei portafogli. Sulla VPS è /opt/bondlytics/data/portfolios
 * se il server parte dalla root del progetto. PORTFOLIOS_DIR la sovrascrive.
 */
export function resolvePortfoliosDir(serverDir: string): string {
  if (process.env.PORTFOLIOS_DIR && process.env.PORTFOLIOS_DIR.trim()) {
    return path.resolve(process.env.PORTFOLIOS_DIR);
  }
  return path.resolve(serverDir, 'data', 'portfolios');
}

export class PortfolioStore {
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = rootDir;
  }

  /**
   * Identità della richiesta. Oggi è sempre l’utente locale.
   * Con il login questo metodo leggerà la sessione e ignorerà il client.
   */
  resolveUserId(): string {
    return DEFAULT_USER_ID;
  }

  private userDir(userId: string): string {
    return path.join(this.rootDir, assertSafeId(userId, 'Utente'));
  }

  private portfolioPath(userId: string, id: string): string {
    return path.join(this.userDir(userId), `${assertSafeId(id, 'Id portafoglio')}.json`);
  }

  private metaPath(userId: string): string {
    return path.join(this.userDir(userId), '_meta.json');
  }

  private async ensureUserDir(userId: string): Promise<void> {
    await fs.mkdir(this.userDir(userId), { recursive: true });
  }

  private async readMeta(userId: string): Promise<PortfolioMeta> {
    try {
      const raw = await fs.readFile(this.metaPath(userId), 'utf8');
      const parsed = JSON.parse(raw) as Partial<PortfolioMeta>;
      return {
        userId,
        activePortfolioId:
          typeof parsed.activePortfolioId === 'string' ? parsed.activePortfolioId : null,
        portfolioIds: Array.isArray(parsed.portfolioIds)
          ? parsed.portfolioIds.filter((id): id is string => typeof id === 'string')
          : [],
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { userId, activePortfolioId: null, portfolioIds: [] };
      }
      throw error;
    }
  }

  private async writeMeta(userId: string, meta: PortfolioMeta): Promise<void> {
    await this.ensureUserDir(userId);
    const file = this.metaPath(userId);
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(meta, null, 2), 'utf8');
    await fs.rename(tmp, file);
  }

  private async writePortfolio(userId: string, portfolio: StoredPortfolio): Promise<void> {
    await this.ensureUserDir(userId);
    const file = this.portfolioPath(userId, portfolio.id);
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(portfolio, null, 2), 'utf8');
    await fs.rename(tmp, file);
  }

  private normalizePortfolio(userId: string, raw: unknown): StoredPortfolio {
    if (!raw || typeof raw !== 'object') {
      throw new PortfolioStoreError(400, 'Portafoglio mancante.');
    }
    const body = raw as Partial<SavedPortfolio>;
    const id = assertSafeId(typeof body.id === 'string' ? body.id : '', 'Id portafoglio');
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 120) {
      throw new PortfolioStoreError(400, 'Nome portafoglio non valido.');
    }
    if (!Array.isArray(body.holdings)) {
      throw new PortfolioStoreError(400, 'Elenco titoli non valido.');
    }
    if (!body.settings || typeof body.settings !== 'object') {
      throw new PortfolioStoreError(400, 'Impostazioni portafoglio non valide.');
    }
    return {
      userId,
      id,
      name,
      updatedAt:
        typeof body.updatedAt === 'string' && body.updatedAt
          ? body.updatedAt
          : new Date().toISOString(),
      holdings: body.holdings,
      settings: body.settings,
      autoRebalance100: body.autoRebalance100 !== false,
    };
  }

  async list(userId: string): Promise<{ portfolios: StoredPortfolio[]; meta: PortfolioMeta }> {
    const safeUser = assertSafeId(userId, 'Utente');
    await this.ensureUserDir(safeUser);
    const meta = await this.readMeta(safeUser);
    const entries = await fs.readdir(this.userDir(safeUser));
    const portfolios: StoredPortfolio[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json') || entry.startsWith('_')) continue;
      try {
        const raw = await fs.readFile(path.join(this.userDir(safeUser), entry), 'utf8');
        const parsed = JSON.parse(raw) as StoredPortfolio;
        if (parsed.userId !== safeUser) continue;
        if (!SAFE_ID.test(parsed.id)) continue;
        portfolios.push(parsed);
      } catch {
        // Un file illeggibile non blocca l’elenco.
      }
    }
    const order = new Map(meta.portfolioIds.map((id, index) => [id, index]));
    portfolios.sort((a, b) => {
      const ai = order.has(a.id) ? order.get(a.id)! : Number.MAX_SAFE_INTEGER;
      const bi = order.has(b.id) ? order.get(b.id)! : Number.MAX_SAFE_INTEGER;
      if (ai !== bi) return ai - bi;
      return a.name.localeCompare(b.name, 'it');
    });
    return { portfolios, meta };
  }

  async get(userId: string, id: string): Promise<StoredPortfolio> {
    const file = this.portfolioPath(userId, id);
    try {
      const raw = await fs.readFile(file, 'utf8');
      const parsed = JSON.parse(raw) as StoredPortfolio;
      if (parsed.userId !== assertSafeId(userId, 'Utente')) {
        throw new PortfolioStoreError(404, 'Portafoglio non trovato.');
      }
      return parsed;
    } catch (error) {
      if (error instanceof PortfolioStoreError) throw error;
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new PortfolioStoreError(404, 'Portafoglio non trovato.');
      }
      throw error;
    }
  }

  async save(
    userId: string,
    portfolioRaw: unknown,
    options?: { activePortfolioId?: string | null; portfolioIds?: string[] }
  ): Promise<StoredPortfolio> {
    const safeUser = assertSafeId(userId, 'Utente');
    const portfolio = this.normalizePortfolio(safeUser, portfolioRaw);
    await this.writePortfolio(safeUser, portfolio);
    const meta = await this.readMeta(safeUser);
    if (!meta.portfolioIds.includes(portfolio.id)) {
      meta.portfolioIds.push(portfolio.id);
    }
    this.applyMetaOptions(meta, options);
    await this.writeMeta(safeUser, meta);
    return portfolio;
  }

  async updateMeta(
    userId: string,
    options: { activePortfolioId?: string | null; portfolioIds?: string[] }
  ): Promise<PortfolioMeta> {
    const safeUser = assertSafeId(userId, 'Utente');
    const meta = await this.readMeta(safeUser);
    this.applyMetaOptions(meta, options);
    await this.ensureUserDir(safeUser);
    await this.writeMeta(safeUser, meta);
    return meta;
  }

  private applyMetaOptions(
    meta: PortfolioMeta,
    options?: { activePortfolioId?: string | null; portfolioIds?: string[] }
  ): void {
    if (!options) return;
    if (Array.isArray(options.portfolioIds)) {
      meta.portfolioIds = options.portfolioIds.filter((id) => SAFE_ID.test(id));
    }
    if (options.activePortfolioId === null) {
      meta.activePortfolioId = null;
    } else if (typeof options.activePortfolioId === 'string') {
      meta.activePortfolioId = assertSafeId(options.activePortfolioId, 'Portafoglio attivo');
    }
  }

  async remove(userId: string, id: string): Promise<void> {
    const safeUser = assertSafeId(userId, 'Utente');
    const safeId = assertSafeId(id, 'Id portafoglio');
    try {
      await fs.unlink(this.portfolioPath(safeUser, safeId));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new PortfolioStoreError(404, 'Portafoglio non trovato.');
      }
      throw error;
    }
    const meta = await this.readMeta(safeUser);
    meta.portfolioIds = meta.portfolioIds.filter((item) => item !== safeId);
    if (meta.activePortfolioId === safeId) {
      meta.activePortfolioId = meta.portfolioIds[0] ?? null;
    }
    await this.writeMeta(safeUser, meta);
  }
}
