import { DEFAULT_EXCHANGE_RATES } from './constants';
import type { ExchangeRatesRecord, SupportedCurrency } from './types';

export function convertFromEur(
  amountEur: number,
  currency: SupportedCurrency,
  rates: Record<SupportedCurrency, number> = DEFAULT_EXCHANGE_RATES,
): number {
  const rate = rates[currency] ?? 1;
  return Number((amountEur * rate).toFixed(2));
}

export function formatPrice(
  amountEur: number,
  currency: SupportedCurrency = 'EUR',
  rates: Record<SupportedCurrency, number> = DEFAULT_EXCHANGE_RATES,
): string {
  const converted = convertFromEur(amountEur, currency, rates);
  if (currency === 'EUR') {
    return formatEurDirect(converted);
  }
  if (currency === 'MZN') {
    const formattedNumber = new Intl.NumberFormat('es-ES', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(converted);
    return `${formattedNumber} MT`;
  }
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(converted);
}

export function formatEurDirect(amountEur: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountEur);
}

export function getDefaultRatesRecord(): ExchangeRatesRecord {
  return {
    base: 'EUR',
    rates: { ...DEFAULT_EXCHANGE_RATES },
    source: 'Referencia base en EUR (actualizable en vivo)',
    updatedAt: new Date().toISOString(),
  };
}
