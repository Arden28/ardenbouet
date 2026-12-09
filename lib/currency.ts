// lib/currency.ts — the one table of exchange rates the site uses, for display and for charges.
// Pure module, safe on server and client. NEXT_PUBLIC_* overrides are inlined at build time, so the
// browser shows exactly what the server charges.
export const CURRENCIES = [
  { code: 'USD', symbol: '$',    label: 'USD – US Dollar'       },
  { code: 'EUR', symbol: '€',    label: 'EUR – Euro'            },
  { code: 'GBP', symbol: '£',    label: 'GBP – British Pound'   },
  { code: 'KES', symbol: 'KSh',  label: 'KES – Kenyan Shilling' },
  { code: 'NGN', symbol: '₦',    label: 'NGN – Nigerian Naira'  },
  { code: 'XAF', symbol: 'FCFA', label: 'XAF – CFA Franc'      },
] as const;

export type CurrencyCode = typeof CURRENCIES[number]['code'];

const envRate = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** Units of each currency per 1 USD. */
export const FX: Record<CurrencyCode, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  KES: envRate(process.env.NEXT_PUBLIC_MPESA_USD_TO_KES, 130),
  NGN: envRate(process.env.NEXT_PUBLIC_PAYSTACK_USD_TO_NGN, 1600),
  XAF: 600,
};

export const LS_KEY = 'arden_currency';

/** Units of `code` per 1 USD, or null when the site has no rate for it. */
export function rateOf(code: string): number | null {
  return (FX as Record<string, number>)[code.trim().toUpperCase()] ?? null;
}

/** Converts between two currencies the site knows (an unknown currency is treated as USD). */
export function convert(amount: number, from: string, to: string): number {
  const f = from.trim().toUpperCase();
  const t = to.trim().toUpperCase();
  if (f === t) return amount;
  return (amount / (rateOf(f) ?? 1)) * (rateOf(t) ?? 1);
}

/** Currencies charged in whole units (Stripe, card networks): no cents. */
const ZERO_DECIMAL = new Set(['XAF', 'XOF', 'JPY', 'KRW', 'VND', 'CLP', 'PYG', 'RWF', 'UGX', 'GNF', 'KMF', 'MGA', 'BIF', 'DJF', 'VUV', 'XPF']);
export const isZeroDecimal = (code: string) => ZERO_DECIMAL.has(code.trim().toUpperCase());

/** Amount in the provider's smallest unit (cents, or whole units for zero-decimal currencies). */
export function toMinorUnits(amount: number, code: string): number {
  return isZeroDecimal(code) ? Math.round(amount) : Math.round(amount * 100);
}

/** PayPal does not settle KES, NGN or XAF: those products are charged in USD there. */
const PAYPAL_SUPPORTED = new Set(['USD', 'EUR', 'GBP', 'AUD', 'CAD', 'CHF', 'JPY', 'SEK', 'NOK', 'DKK', 'PLN', 'NZD', 'SGD', 'HKD', 'MXN', 'CZK', 'HUF', 'ILS', 'PHP', 'THB', 'TWD', 'BRL', 'MYR']);
export function paypalCurrency(code: string): string {
  const c = code.trim().toUpperCase();
  return PAYPAL_SUPPORTED.has(c) ? c : 'USD';
}

export function formatPrice(price: number, baseCurrency: string, display: CurrencyCode): string {
  const converted = convert(price, baseCurrency, display);
  const { symbol } = CURRENCIES.find(c => c.code === display)!;
  if (['KES', 'NGN', 'XAF'].includes(display)) {
    return `${symbol} ${Math.round(converted).toLocaleString()}`;
  }
  return `${symbol}${converted.toFixed(2)}`;
}

/** The product's own currency when the site can display it, else USD. */
export function homeCurrency(code: string): CurrencyCode {
  const c = code.trim().toUpperCase();
  return (CURRENCIES.find(x => x.code === c)?.code ?? 'USD') as CurrencyCode;
}
