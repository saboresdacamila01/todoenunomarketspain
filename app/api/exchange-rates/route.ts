import { NextResponse } from 'next/server';
import { DEFAULT_EXCHANGE_RATES } from '@/lib/constants';
import type { ExchangeRatesRecord, SupportedCurrency } from '@/lib/types';

let cachedRates: { data: ExchangeRatesRecord; expiresAt: number } | null = null;

export async function GET() {
  const now = Date.now();
  if (cachedRates && cachedRates.expiresAt > now) {
    return NextResponse.json(cachedRates.data);
  }

  try {
    const apiKey = process.env.EXCHANGE_RATE_API_KEY?.trim();
    const url = apiKey
      ? `https://v6.exchangerate-api.com/v6/${encodeURIComponent(apiKey)}/latest/EUR`
      : 'https://open.er-api.com/v6/latest/EUR';

    const res = await fetch(url, { next: { revalidate: 3600 } });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const json = await res.json();
    const rawRates = json?.conversion_rates || json?.rates;
    if (!rawRates || typeof rawRates !== 'object') {
      throw new Error('Formato de tipo de cambio inesperado');
    }

    const rates: Record<SupportedCurrency, number> = {
      EUR: 1,
      USD: Number(rawRates.USD) || DEFAULT_EXCHANGE_RATES.USD,
      GBP: Number(rawRates.GBP) || DEFAULT_EXCHANGE_RATES.GBP,
      MZN: Number(rawRates.MZN) || DEFAULT_EXCHANGE_RATES.MZN,
    };

    const payload: ExchangeRatesRecord = {
      base: 'EUR',
      rates,
      source: apiKey ? 'ExchangeRate-API (en vivo)' : 'Open Exchange Rates API (en vivo)',
      updatedAt: new Date().toISOString(),
    };

    cachedRates = { data: payload, expiresAt: now + 60 * 60 * 1000 };
    return NextResponse.json(payload);
  } catch {
    const fallback: ExchangeRatesRecord = {
      base: 'EUR',
      rates: { ...DEFAULT_EXCHANGE_RATES },
      source: 'Tasas de respaldo en EUR (sin conexión al proveedor FX)',
      updatedAt: new Date().toISOString(),
    };
    return NextResponse.json(fallback);
  }
}
