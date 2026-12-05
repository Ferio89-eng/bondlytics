import type {
  BondData,
  PortfolioHolding,
  PortfolioSettings,
  SavedPortfolio,
} from '../types/portfolio.ts';
import { PORTFOLIO_PALETTE } from './formatters.ts';
import { calculateNominalPurchaseCost } from './portfolioMath.ts';

const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

export type CsvImportFormat = 'cashflow_ledger' | 'holdings_export';

export interface ParsedCsvBondEntry {
  isin: string;
  url?: string;
  description: string;
  couponRateHint: number | null;
  maturityIsoHint: string | null;
  purchaseIsoDate?: string;
  explicitWeightPercent?: number | null;
  explicitNominalCcy?: number | null;
  explicitCostEur?: number | null;
  grossCoupons: { isoDate: string; amountEur: number }[];
  principalRepayments: { isoDate: string; amountEur: number }[];
  principalOutlays: { isoDate: string; amountEur: number }[];
}

export interface ParsedCsvPortfolio {
  format: CsvImportFormat;
  items: ParsedCsvBondEntry[];
}

function unescapeCsvLeadingQuote(val: string): string {
  if (val.startsWith("'") && val.length > 1 && /^[=+\-@\t\r]/.test(val.slice(1))) {
    return val.slice(1);
  }
  return val;
}

function parseFlexibleNumber(raw: string | undefined | null): number | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/[€%\s]/g, '');
  if (!cleaned || cleaned === '-' || cleaned.toLowerCase() === 'n/a') {
    return null;
  }

  if (cleaned.includes(',')) {
    // Italian format: thousands separator '.' and decimal ','
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if ((cleaned.match(/\./g) ?? []).length > 1) {
    cleaned = cleaned.replace(/\./g, '');
  }

  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

function italianDateToIso(raw: string | undefined | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const m = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  const day = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const year = Number.parseInt(m[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function inferHintsFromDescription(description: string): {
  couponRateHint: number | null;
  maturityIsoHint: string | null;
} {
  const couponMatch = description.match(/(\d+(?:[.,]\d+)?)\s*%/);
  const couponRateHint = couponMatch ? parseFlexibleNumber(couponMatch[1]) : null;

  const dateMatch = description.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
  const maturityIsoHint = dateMatch ? italianDateToIso(dateMatch[1]) : null;

  return { couponRateHint, maturityIsoHint };
}

function detectDelimiter(headerLine: string): ';' | ',' {
  let semis = 0;
  let commas = 0;
  let inQuotes = false;

  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      if (inQuotes && headerLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ';') semis++;
      else if (ch === ',') commas++;
    }
  }

  return semis >= commas ? ';' : ',';
}

function parseCsvRows(text: string, delimiter: ';' | ','): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(unescapeCsvLeadingQuote(currentField.trim()));
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(unescapeCsvLeadingQuote(currentField.trim()));
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(unescapeCsvLeadingQuote(currentField.trim()));
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

export function parsePortfolioCsv(rawText: string): ParsedCsvPortfolio {
  const normalizedText = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalizedText) {
    throw new Error('Il file CSV selezionato è vuoto.');
  }

  const firstNewline = normalizedText.indexOf('\n');
  const firstLine =
    firstNewline >= 0 ? normalizedText.slice(0, firstNewline) : normalizedText;
  const delimiter = detectDelimiter(firstLine);
  const rows = parseCsvRows(normalizedText, delimiter);

  if (rows.length < 2) {
    throw new Error(
      'Il file CSV non contiene righe di dati valide oltre all’intestazione.'
    );
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const isinIdx = headers.findIndex((h) => h === 'isin' || h.includes('isin'));

  if (isinIdx < 0) {
    throw new Error(
      'Formato CSV non riconosciuto: colonna "ISIN" mancante.'
    );
  }

  const eventIdx = headers.findIndex(
    (h) => h.includes('descrizione evento') || h === 'evento'
  );
  const amountIdx = headers.findIndex((h) => h.includes('importo'));
  const dateIdx = headers.findIndex((h) => h === 'data');
  const instrumentIdx = headers.findIndex(
    (h) => h === 'strumento' || h === 'titolo'
  );
  const linkIdx = headers.findIndex((h) => h.includes('link'));
  const nominalIdx = headers.findIndex((h) => h === 'nominale');
  const weightIdx = headers.findIndex((h) => h.includes('peso target'));
  const purchaseDateIdx = headers.findIndex((h) => h.includes('data acquisto'));
  const maturityIdx = headers.findIndex((h) => h.includes('scadenza'));
  const totalCostIdx = headers.findIndex((h) => h.includes('costo totale'));
  const countervalueIdx = headers.findIndex((h) => h.includes('controvalore'));

  const isHoldingsFormat =
    linkIdx >= 0 || nominalIdx >= 0 || weightIdx >= 0;

  if (isHoldingsFormat) {
    const byIsin = new Map<string, ParsedCsvBondEntry>();

    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      const rawIsin = (row[isinIdx] ?? '').trim().toUpperCase();
      if (!ISIN_REGEX.test(rawIsin)) continue;

      const description =
        instrumentIdx >= 0 ? (row[instrumentIdx] ?? '').trim() : rawIsin;
      const hints = inferHintsFromDescription(description);
      const maturityFromCol =
        maturityIdx >= 0 ? italianDateToIso(row[maturityIdx]) : '';
      const rawUrl = linkIdx >= 0 ? (row[linkIdx] ?? '').trim() : '';
      const purchaseIsoDate =
        purchaseDateIdx >= 0 ? italianDateToIso(row[purchaseDateIdx]) : '';

      byIsin.set(rawIsin, {
        isin: rawIsin,
        url: rawUrl || undefined,
        description,
        couponRateHint: hints.couponRateHint,
        maturityIsoHint: maturityFromCol || hints.maturityIsoHint,
        purchaseIsoDate: purchaseIsoDate || undefined,
        explicitWeightPercent:
          weightIdx >= 0 ? parseFlexibleNumber(row[weightIdx]) : null,
        explicitNominalCcy:
          nominalIdx >= 0 ? parseFlexibleNumber(row[nominalIdx]) : null,
        explicitCostEur:
          totalCostIdx >= 0
            ? parseFlexibleNumber(row[totalCostIdx])
            : countervalueIdx >= 0
              ? parseFlexibleNumber(row[countervalueIdx])
              : null,
        grossCoupons: [],
        principalRepayments: [],
        principalOutlays: [],
      });
    }

    if (byIsin.size === 0) {
      throw new Error(
        'Nessuno strumento con codice ISIN valido trovato nel file CSV.'
      );
    }

    return {
      format: 'holdings_export',
      items: Array.from(byIsin.values()),
    };
  }

  // Format A: Cashflow ledger CSV (Data;ISIN;Strumento;Descrizione Evento;Importo EUR)
  if (amountIdx < 0) {
    throw new Error(
      'Formato CSV non riconosciuto: usa il formato piano cedolare (Data;ISIN;Strumento;Descrizione Evento;Importo EUR) o strumenti esportati.'
    );
  }

  const byIsin = new Map<string, ParsedCsvBondEntry>();

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const rawIsin = (row[isinIdx] ?? '').trim().toUpperCase();
    if (!ISIN_REGEX.test(rawIsin)) continue;

    const description =
      instrumentIdx >= 0 ? (row[instrumentIdx] ?? '').trim() : rawIsin;
    const eventDesc =
      eventIdx >= 0 ? (row[eventIdx] ?? '').trim().toLowerCase() : '';
    const amountEur = parseFlexibleNumber(row[amountIdx]);
    const isoDate = dateIdx >= 0 ? italianDateToIso(row[dateIdx]) : '';

    let entry = byIsin.get(rawIsin);
    if (!entry) {
      const hints = inferHintsFromDescription(description);
      entry = {
        isin: rawIsin,
        description,
        couponRateHint: hints.couponRateHint,
        maturityIsoHint: hints.maturityIsoHint,
        grossCoupons: [],
        principalRepayments: [],
        principalOutlays: [],
      };
      byIsin.set(rawIsin, entry);
    }

    if (isoDate && amountEur !== null) {
      if (eventDesc.includes('incasso cedola') && amountEur > 0) {
        entry.grossCoupons.push({ isoDate, amountEur });
      } else if (eventDesc.includes('rimborso nominale') && amountEur > 0) {
        entry.principalRepayments.push({ isoDate, amountEur });
        if (!entry.maturityIsoHint) {
          entry.maturityIsoHint = isoDate;
        }
      } else if (eventDesc.includes('pagamento nominale') && amountEur < 0) {
        entry.principalOutlays.push({ isoDate, amountEur });
      }
    }
  }

  if (byIsin.size === 0) {
    throw new Error(
      'Nessuno strumento con codice ISIN valido trovato nel file CSV.'
    );
  }

  // Fallback maturity hint: if description didn't include DD/MM/YYYY, use the latest coupon date for that ISIN
  for (const entry of byIsin.values()) {
    if (!entry.maturityIsoHint && entry.grossCoupons.length > 0) {
      const latest = entry.grossCoupons
        .map((c) => c.isoDate)
        .sort()
        .at(-1);
      if (latest) {
        entry.maturityIsoHint = latest;
      }
    }
  }

  return {
    format: 'cashflow_ledger',
    items: Array.from(byIsin.values()),
  };
}

function inferNominalFromCashflows(
  entry: ParsedCsvBondEntry,
  bond: BondData,
  fxUnitsPerEur: number
): number | null {
  const snapNominal = (rawNominal: number): number => {
    if (!Number.isFinite(rawNominal) || rawNominal <= 0) return 0;
    const minLot = bond.minLot > 0 ? bond.minLot : 1000;
    const nearestLot = Math.round(rawNominal / minLot) * minLot;
    if (
      nearestLot > 0 &&
      Math.abs(nearestLot - rawNominal) / rawNominal <= 0.015
    ) {
      return nearestLot;
    }
    return Math.round(rawNominal);
  };

  // 1. Exact/date-matched gross coupon comparison
  if (entry.grossCoupons.length > 0) {
    const sample = entry.grossCoupons[0];
    const baseCoupons = bond.cashflows.filter(
      (cf) => cf.category === 'coupon_gross' && cf.amount > 0
    );

    const exactDateMatch = baseCoupons.find((cf) => cf.isoDate === sample.isoDate);
    const scheduleMatch = bond.couponSchedule.find(
      (s) => s.isoDate === sample.isoDate && s.ratePercent > 0
    );

    let baseGrossCcy = 0;
    if (exactDateMatch) {
      baseGrossCcy = exactDateMatch.amount;
    } else if (scheduleMatch) {
      baseGrossCcy = (scheduleMatch.ratePercent / 100) * bond.baseQuantity;
    } else if (baseCoupons.length > 0) {
      baseGrossCcy = baseCoupons[0].amount;
    } else if (bond.couponRate && bond.couponRate > 0) {
      const freqLower = (bond.couponFrequency || '').toLowerCase();
      const couponsPerYear = freqLower.includes('trimestr')
        ? 4
        : freqLower.includes('semestr')
          ? 2
          : 1;
      baseGrossCcy =
        (bond.couponRate / 100 / couponsPerYear) * bond.baseQuantity;
    }

    if (baseGrossCcy > 0) {
      const scaleFactor = (sample.amountEur * fxUnitsPerEur) / baseGrossCcy;
      const inferred = snapNominal(scaleFactor * bond.baseQuantity);
      if (inferred > 0) return inferred;
    }
  }

  // 2. Principal repayment comparison (e.g. Zero Coupon CSV)
  if (entry.principalRepayments.length > 0) {
    const sample = entry.principalRepayments[0];
    const baseRedemption = bond.cashflows.find(
      (cf) => cf.category === 'principal_in' && cf.amount > 0
    );
    const baseRedemptionCcy =
      baseRedemption?.amount ??
      ((bond.redemptionPrice || 100) / 100) * bond.baseQuantity;
    if (baseRedemptionCcy > 0) {
      const scaleFactor = (sample.amountEur * fxUnitsPerEur) / baseRedemptionCcy;
      const inferred = snapNominal(scaleFactor * bond.baseQuantity);
      if (inferred > 0) return inferred;
    }
  }

  // 3. Principal outlay comparison (from "Tutti i Flussi" CSV)
  if (entry.principalOutlays.length > 0) {
    const sampleAbsEur = Math.abs(entry.principalOutlays[0].amountEur);
    const basePrincipalOutCcy =
      (bond.settlementPrice / 100) * bond.baseQuantity;
    if (basePrincipalOutCcy > 0) {
      const scaleFactor = (sampleAbsEur * fxUnitsPerEur) / basePrincipalOutCcy;
      const inferred = snapNominal(scaleFactor * bond.baseQuantity);
      if (inferred > 0) return inferred;
    }
  }

  return null;
}

export function derivePortfolioNameFromFilename(
  fileName: string,
  existingNames: string[]
): string {
  const withoutExt = fileName.replace(/\.csv$/i, '').trim();
  const withoutHash = withoutExt.replace(/_[a-f0-9]{6,10}$/i, '');

  let base = 'Portafoglio Importato';
  if (
    withoutHash &&
    !/^piano_cedolare_portafoglio$/i.test(withoutHash)
  ) {
    const cleaned = withoutHash
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned) {
      base = cleaned
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ')
        .slice(0, 50);
    }
  }

  const lowerSet = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  if (!lowerSet.has(base.toLowerCase())) {
    return base;
  }

  let counter = 2;
  while (lowerSet.has(`${base} (${counter})`.toLowerCase())) {
    counter++;
  }
  return `${base} (${counter})`;
}

export function reconstructImportedPortfolio(params: {
  parsed: ParsedCsvPortfolio;
  resolvedItems: { entry: ParsedCsvBondEntry; bond: BondData }[];
  portfolioName: string;
  baseSettings: PortfolioSettings;
}): SavedPortfolio {
  const { parsed, resolvedItems, portfolioName, baseSettings } = params;

  const settings: PortfolioSettings = {
    ...baseSettings,
    fxRates: { ...baseSettings.fxRates },
  };

  const tempHoldings = resolvedItems.map(({ entry, bond }, idx) => {
    let purchaseIsoDate: string | undefined = entry.purchaseIsoDate;
    if (!purchaseIsoDate && entry.principalOutlays.length > 0) {
      purchaseIsoDate = entry.principalOutlays[0].isoDate;
    } else if (!purchaseIsoDate && entry.grossCoupons.length > 0) {
      const earliestCsvCoupon = entry.grossCoupons
        .map((c) => c.isoDate)
        .sort()[0];
      const defaultCoupons = bond.cashflows
        .filter((cf) => cf.category === 'coupon_gross' && cf.isoDate)
        .map((cf) => cf.isoDate)
        .sort();
      if (
        earliestCsvCoupon &&
        defaultCoupons.length > 0 &&
        earliestCsvCoupon > defaultCoupons[0]
      ) {
        const skippedCoupons = defaultCoupons.filter(
          (d) => d < earliestCsvCoupon
        );
        if (skippedCoupons.length > 0) {
          purchaseIsoDate = skippedCoupons[skippedCoupons.length - 1];
        }
      }
    }

    const fxUnitsPerEur =
      bond.currency === 'EUR' ? 1 : settings.fxRates[bond.currency] || 1.08;

    const inferredNominal =
      parsed.format === 'holdings_export'
        ? entry.explicitNominalCcy && entry.explicitNominalCcy > 0
          ? entry.explicitNominalCcy
          : null
        : inferNominalFromCashflows(entry, bond, fxUnitsPerEur);

    const holding: PortfolioHolding = {
      id: `${bond.bondId}-${bond.marketCode}`,
      bond,
      weightPercent: entry.explicitWeightPercent ?? 0,
      color: PORTFOLIO_PALETTE[idx % PORTFOLIO_PALETTE.length],
      purchaseIsoDate:
        purchaseIsoDate && purchaseIsoDate !== bond.settlementIsoDate
          ? purchaseIsoDate
          : undefined,
      manualNominalCcy: inferredNominal,
    };

    const cost =
      inferredNominal !== null && inferredNominal > 0
        ? calculateNominalPurchaseCost(holding, inferredNominal, settings)
        : null;

    return {
      entry,
      holding,
      settlementOutlayEur: cost?.settlementOutlayEur ?? 0,
      totalCostEur: cost?.totalCostEur ?? entry.explicitCostEur ?? 0,
    };
  });

  const totalOutlayEur = tempHoldings.reduce(
    (sum, item) => sum + item.settlementOutlayEur,
    0
  );
  const totalCostEur = tempHoldings.reduce(
    (sum, item) => sum + item.totalCostEur,
    0
  );

  // Calibrate totalCapital if we inferred outlays from CSV nominals
  if (totalCostEur > 0) {
    settings.totalCapital = Math.round(totalCostEur);
  }

  // Calibrate weights so they sum to 100.0%
  const hasExplicitWeights =
    parsed.format === 'holdings_export' &&
    tempHoldings.every(
      (item) =>
        typeof item.entry.explicitWeightPercent === 'number' &&
        item.entry.explicitWeightPercent > 0
    );

  if (!hasExplicitWeights) {
    if (totalOutlayEur > 0) {
      let runningSum = 0;
      let maxIdx = 0;
      let maxOutlay = -1;

      tempHoldings.forEach((item, idx) => {
        if (item.settlementOutlayEur > maxOutlay) {
          maxOutlay = item.settlementOutlayEur;
          maxIdx = idx;
        }
        const pct = Number(
          ((item.settlementOutlayEur / totalOutlayEur) * 100).toFixed(1)
        );
        item.holding.weightPercent = pct;
        runningSum += pct;
      });

      const delta = Number((100 - runningSum).toFixed(1));
      if (Math.abs(delta) > 0 && tempHoldings[maxIdx]) {
        tempHoldings[maxIdx].holding.weightPercent = Number(
          Math.max(0, tempHoldings[maxIdx].holding.weightPercent + delta).toFixed(
            1
          )
        );
      }
    } else if (tempHoldings.length > 0) {
      const base = Math.floor((100 / tempHoldings.length) * 10) / 10;
      tempHoldings.forEach((item, idx) => {
        item.holding.weightPercent =
          idx === 0
            ? Number((100 - base * (tempHoldings.length - 1)).toFixed(1))
            : base;
      });
    }
  }

  return {
    id: `pf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: portfolioName,
    updatedAt: new Date().toISOString(),
    holdings: tempHoldings.map((item) => item.holding),
    settings,
    autoRebalance100: true,
  };
}
