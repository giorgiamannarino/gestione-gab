/**
 * Surplus del conto principale: tutto quello che c'è oltre il cuscinetto intoccabile.
 * È un contenitore unico (avanzi delle bollette, resti degli ETF a quote intere, eccedenze degli
 * stipendi) che si scompone in avanzo bollette, quota per il fondo pensione e netto investibile.
 */
import type { Cents } from './money';
import type { ISODate } from './types';

/** Cuscinetto liquido intoccabile predefinito. */
export const DEFAULT_CUSHION: Cents = 500_000;
/** Budget bollette predefinito a bimestre (100 €/mese). */
export const DEFAULT_BILL_BUDGET: Cents = 20_000;
/** Rimborso IRPEF stimato sui versamenti al fondo pensione. */
export const PENSION_REFUND_RATE = 0.33;

/** Bimestre di una data: "2026-B6" = novembre–dicembre 2026. */
export function bimesterOf(date: ISODate): string {
  return `${date.slice(0, 4)}-B${Math.ceil(Number(date.slice(5, 7)) / 2)}`;
}

/**
 * Avanzo bollette: per ogni bimestre con delle bollette, budget − speso (180 € su 200 → +20;
 * 215 € → −15), sommato su tutti i bimestri. Può essere negativo.
 */
export function billLeftover(bills: { date: ISODate; amount: Cents }[], budget: Cents) {
  const spent = new Map<string, Cents>();
  for (const b of bills) spent.set(bimesterOf(b.date), (spent.get(bimesterOf(b.date)) ?? 0) + b.amount);
  const rows = [...spent]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([bimester, amount]) => ({ bimester, spent: amount, diff: budget - amount }));
  return { rows, total: rows.reduce((a, r) => a + r.diff, 0) };
}

/**
 * Quota per il fondo pensione: 33% di quanto versato nell'anno solare precedente
 * (ordinari + versamento aggiuntivo), cioè il rimborso IRPEF stimato da reinvestire.
 * 1.200 → 396; 1.596 → 526,68; 1.726,68 → 569,80.
 */
export function pensionQuota(paidPrevYear: Cents): Cents {
  return Math.round(Math.max(0, paidPrevYear) * PENSION_REFUND_RATE);
}

export interface SurplusBreakdown {
  balance: Cents;
  cushion: Cents;
  /** Saldo − cuscinetto (mai negativo). */
  total: Cents;
  /** Avanzo bollette: resta sul conto principale come fondo bollette. */
  bills: Cents;
  /** Quota riservata al versamento aggiuntivo sul fondo pensione. */
  pension: Cents;
  /** Netto investibile in ETF: surplus − avanzo bollette − quota fondo pensione. */
  etf: Cents;
}

/**
 * Scomposizione del surplus: prima l'avanzo bollette, poi la quota per il fondo pensione
 * ancora da versare, il resto è investibile. Ogni parte è al massimo quello che resta.
 */
export function surplusBreakdown(i: { balance: Cents; cushion: Cents; billLeftover: Cents; pensionDue: Cents }): SurplusBreakdown {
  const total = Math.max(0, i.balance - i.cushion);
  const bills = Math.min(total, Math.max(0, i.billLeftover));
  const pension = Math.min(total - bills, Math.max(0, i.pensionDue));
  return { balance: i.balance, cushion: i.cushion, total, bills, pension, etf: total - bills - pension };
}

/** Quote intere comprabili: floor(importo / prezzo), con costo e resto che resta sul conto. */
export function wholeShares(amount: Cents, price: Cents) {
  if (price <= 0 || amount <= 0) return { shares: 0, cost: 0, rest: Math.max(0, amount) };
  const shares = Math.floor(amount / price);
  return { shares, cost: shares * price, rest: amount - shares * price };
}
