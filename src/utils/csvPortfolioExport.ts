import type { PortfolioAnalytics } from '../types/portfolio.ts';
import { extractIssuerName } from './formatters.ts';

function escapeCsvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatIsoToItalian(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function exportPortfolioHoldingsCsv(
  analytics: PortfolioAnalytics,
  portfolioName?: string
): boolean {
  const { holdings, totalAllocatedWeightPercent } = analytics;
  if (holdings.length === 0) return false;

  const header = [
    'Titolo',
    'ISIN',
    'Emittente',
    'Mercato',
    'Data Acquisto',
    'Scadenza',
    'Tassazione %',
    'Valuta',
    'Prezzo',
    'Peso Target %',
    'Peso Effettivo %',
    'Nominale',
    'Controvalore (EUR)',
    'Commissioni (EUR)',
    'Costo Totale (EUR)',
    'Rendimento Lordo %',
    'Rendimento Netto %',
    'Cedola Annua Netta (EUR)',
    'Link Scheda',
  ];

  const rows = holdings.map((hc) => {
    const { holding, effectivePurchaseIsoDate } = hc;
    const { bond } = holding;
    return [
      escapeCsvField(bond.description),
      escapeCsvField(bond.isin),
      escapeCsvField(extractIssuerName(bond.description, bond.isin)),
      escapeCsvField(bond.marketCode),
      formatIsoToItalian(effectivePurchaseIsoDate),
      bond.maturityDate,
      bond.taxRate.toFixed(1).replace('.', ','),
      escapeCsvField(bond.currency),
      bond.settlementPrice.toFixed(3).replace('.', ','),
      holding.weightPercent.toFixed(1).replace('.', ','),
      hc.effectiveWeightPercent.toFixed(1).replace('.', ','),
      Math.round(hc.nominalAmountCcy).toString(),
      hc.settlementOutlayEur.toFixed(2).replace('.', ','),
      hc.commissionEur.toFixed(2).replace('.', ','),
      hc.totalInitialCostEur.toFixed(2).replace('.', ','),
      bond.grossYield.toFixed(2).replace('.', ','),
      bond.netYield.toFixed(2).replace('.', ','),
      hc.annualNetCouponEur.toFixed(2).replace('.', ','),
      escapeCsvField(bond.sourceUrl),
    ].join(';');
  });

  const totalRow = [
    escapeCsvField(`Totale Portafoglio (${holdings.length} titoli)`),
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    totalAllocatedWeightPercent.toFixed(1).replace('.', ','),
    '100,0',
    '',
    analytics.totalInvestedExclCommEur.toFixed(2).replace('.', ','),
    analytics.totalCommissionsEur.toFixed(2).replace('.', ','),
    analytics.totalInitialOutlayEur.toFixed(2).replace('.', ','),
    analytics.portfolioGrossIrrPercent.toFixed(2).replace('.', ','),
    analytics.portfolioRealNetIrrPercent.toFixed(2).replace('.', ','),
    analytics.annualNetCouponEur.toFixed(2).replace('.', ','),
    '',
  ].join(';');

  const csvContent = '\uFEFF' + [header.join(';'), ...rows, totalRow].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const slug = (portfolioName || 'portafoglio')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const todayIso = new Date().toISOString().slice(0, 10);

  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug || 'portafoglio'}_strumenti_${todayIso}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}
