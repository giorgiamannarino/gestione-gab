/**
 * Piano di inizio periodo: cosa spostare dove quando arriva lo stipendio,
 * cosa resta sul conto principale e quanto si può mettere da parte.
 */
import type { Cents } from './money';
import { roundupFor } from './roundup';
import type { ISODate, Id, Pocket, Recurring } from './types';

export interface PlanLine {
  recurringId: Id;
  name: string;
  fromPocketId: Id;
  toPocketId?: Id;
  /** Quanto spostare davvero. */
  amount: Cents;
  /** Importo pieno della voce (per le ricariche: il livello da raggiungere). */
  target: Cents;
  mode: AllocationMode;
  /** Ricarica: quanto era rimasto sul pocket prima dello stipendio. */
  remaining?: Cents;
  /** Riserva: quanto è uscito dal pocket nel periodo precedente. */
  taken?: Cents;
  /** Scadenza: data del pagamento e stipendi che restano per accantonare (questo compreso). */
  dueDate?: ISODate;
  paydays?: number;
  /**
   * Spostamento verso un pocket in cui si accantonano anche delle scadenze: le loro quote
   * e l'importo che avrebbe avuto senza (il budget del pocket).
   */
  covers?: PlanLine[];
  base?: Cents;
  /** Tetto massimo del pocket e suo saldo prima dello stipendio: si sposta al massimo tetto − saldo. */
  cap?: Cents;
  capBalance?: Cents;
  /** Quanto si sposterebbe senza contare i soldi già sul pocket (ricarica, tetto). */
  full?: Cents;
  /** Acquisto a quote intere: giorno del mese. `amount` è il budget massimo. */
  buyDay?: number;
}

/** Quanto di uno spostamento va a ciascuna scadenza che contiene (da salvare nel giroconto). */
export function coveredDeadlines(l: Pick<PlanLine, 'covers'>): Record<Id, Cents> | undefined {
  return l.covers?.length ? Object.fromEntries(l.covers.map((c) => [c.recurringId, c.amount])) : undefined;
}

export type AllocationMode = NonNullable<Recurring['mode']> | 'full';

/** Extra predefinito per le riserve quando è stato preso meno del budget. */
export const DEFAULT_RESERVE_EXTRA: Cents = 10_000;

/**
 * Importo da spostare secondo la modalità della voce.
 * - full: sempre l'importo pieno.
 * - topUp: solo quanto manca per arrivare all'importo.
 * - reserve: nulla preso → metà del budget; preso meno del budget → preso + extra; altrimenti → preso.
 */
export function allocationAmount(mode: AllocationMode, target: Cents, info: { remaining?: Cents; taken?: Cents; extra?: Cents }): Cents {
  switch (mode) {
    case 'topUp':
      return Math.max(0, target - (info.remaining ?? 0));
    case 'reserve': {
      const taken = Math.max(0, info.taken ?? 0);
      if (taken === 0) return Math.round(target / 2);
      return taken < target ? taken + (info.extra ?? DEFAULT_RESERVE_EXTRA) : taken;
    }
    default:
      return target;
  }
}

/**
 * Regola del tetto massimo: Δ = tetto − saldo attuale, diviso nel numero minimo di rate
 * uguali che non superano la rata massima: N = ⌈Δ / rata⌉, rata del mese = Δ / N.
 * Tetto raggiunto (Δ ≤ 0) → versamento sospeso. Rata massima 100 €: mancano 80 → 80;
 * mancano 180 → 2 rate da 90; mancano 250 → 3 rate da 83,33.
 * Si ricalcola ogni mese sul saldo reale, quindi i centesimi di arrotondamento si recuperano.
 */
export function capAmount(instalment: Cents, cap: Cents, balance: Cents): Cents {
  const room = cap - balance;
  if (room <= 0 || instalment <= 0) return 0;
  const months = Math.ceil(room / instalment);
  return Math.round(room / months);
}

export interface Plan {
  /** Spostamenti registrati da soli con lo stipendio (FP, PAC). */
  auto: PlanLine[];
  /** Checklist: spostamenti verso pocket Revolut. */
  revolut: PlanLine[];
  revolutTotal: Cents;
  /** Bonifico verso Revolut se i pocket fossero vuoti (senza togliere i residui di ricariche e tetti). */
  revolutFull: Cents;
  /** Residui già presenti sui pocket Revolut con ricarica o tetto, prima dello stipendio. */
  revolutResidual: Cents;
  /** Checklist: altri spostamenti (es. bollette). */
  others: PlanLine[];
  /** Checklist: accantonamenti per le scadenze (bollo, assicurazione…). */
  deadlines: PlanLine[];
  /** Cosa deve restare sul conto principale (addebiti e budget). */
  keep: PlanLine[];
  /** Totale di fissi e spostamenti. */
  fixedTotal: Cents;
  /** Margine di sicurezza da avere sul conto principale. */
  safetyMargin: Cents;
  /** Parte del margine già coperta da quanto era rimasto prima dello stipendio. */
  marginFromLeftover: Cents;
  /** Parte del margine da tenere dallo stipendio (margine − rimasto, mai negativo). */
  marginFromSalary: Cents;
  /**
   * Eccedenza (surplus): stipendio − (versamenti nei pocket + uscite fisse + margine rata bollette
   * da tenere dallo stipendio), mai negativa.
   */
  saveable: Cents;
  /** Quanto era rimasto sul conto principale prima dello stipendio. */
  leftover: Cents;
  /** Rimasto oltre il margine: spostabile sui risparmi. */
  leftoverExcess: Cents;
}

/**
 * Margine di sicurezza e avanzo: quello che è rimasto sul conto principale conta per il margine.
 * Margine 50, rimasti 20 → dallo stipendio se ne tengono 30. Margine 50, rimasti 60 → nulla
 * dallo stipendio, 50 restano come margine e 10 sono spostabili sui risparmi.
 */
export function splitMargin(margin: Cents, leftover: Cents) {
  const left = Math.max(0, leftover);
  const fromLeftover = Math.min(margin, left);
  return { fromLeftover, fromSalary: margin - fromLeftover, excess: left - fromLeftover };
}

/** Importo di una voce fissa. Per "abbonamenti" = addebiti del pocket + i loro arrotondamenti. */
export function recurringAmount(r: Recurring, all: Recurring[], pockets: Pocket[]): Cents {
  if (!r.amountFromDebits || !r.toPocketId) return r.amount;
  const target = pockets.find((p) => p.id === r.toPocketId);
  return all
    .filter((d) => d.active && d.kind === 'debit' && d.fromPocketId === r.toPocketId)
    .reduce((sum, d) => sum + d.amount + (target?.isRevolut ? roundupFor(d.amount) : 0), 0);
}

/**
 * Previsione per il prossimo inizio mese di una voce, con i dati di oggi:
 * saldo attuale (ricarica) e uscite del periodo finora (riserva).
 */
export function forecastAllocation(r: Recurring, all: Recurring[], pockets: Pocket[], balance: Cents, takenSoFar: Cents) {
  const target = recurringAmount(r, all, pockets);
  const mode: AllocationMode = r.mode ?? 'full';
  const extra = r.reserveExtra ?? DEFAULT_RESERVE_EXTRA;
  const amount = allocationAmount(mode, target, { remaining: balance, taken: takenSoFar, extra });
  return { mode, target, extra, balance, taken: takenSoFar, cap: r.cap, amount: r.cap === undefined ? amount : capAmount(amount, r.cap, balance) };
}

export function buildPlan(input: {
  salary: Cents;
  recurring: Recurring[];
  pockets: Pocket[];
  mainPocketId: Id;
  safetyMargin: Cents;
  leftover: Cents;
  /** Saldi dei pocket prima dello stipendio: servono per le ricariche. */
  balancesBefore?: Map<Id, Cents>;
  /** Uscite di ogni pocket nel periodo precedente: servono per le riserve. */
  takenPrev?: Map<Id, Cents>;
  /** Accantonamenti delle scadenze per questo periodo. */
  deadlines?: PlanLine[];
}): Plan {
  const { recurring, pockets, mainPocketId } = input;
  const active = recurring.filter((r) => r.active).sort((a, b) => a.order - b.order);
  const byMode = (r: Recurring): PlanLine => {
    const target = recurringAmount(r, recurring, pockets);
    const base = { recurringId: r.id, name: r.name, fromPocketId: r.fromPocketId, toPocketId: r.toPocketId, target };
    const mode: AllocationMode = r.kind === 'allocation' && r.toPocketId ? (r.mode ?? 'full') : 'full';
    if (mode === 'topUp' && input.balancesBefore) {
      const remaining = input.balancesBefore.get(r.toPocketId!) ?? 0;
      return { ...base, mode, remaining, full: target, amount: allocationAmount(mode, target, { remaining }) };
    }
    if (mode === 'reserve' && input.takenPrev) {
      const taken = input.takenPrev.get(r.toPocketId!) ?? 0;
      return { ...base, mode, taken, amount: allocationAmount(mode, target, { taken, extra: r.reserveExtra }) };
    }
    return { ...base, mode: 'full', amount: target };
  };
  // Tetto massimo: dopo la regola della voce, mai oltre quanto manca al tetto del pocket.
  const line = (r: Recurring): PlanLine => {
    const l = r.buyDay ? { ...byMode(r), buyDay: r.buyDay } : byMode(r);
    if (r.kind !== 'allocation' || r.cap === undefined || !r.toPocketId || !input.balancesBefore) return l;
    const capBalance = input.balancesBefore.get(r.toPocketId) ?? 0;
    return { ...l, cap: r.cap, capBalance, full: l.full ?? l.amount, amount: capAmount(l.amount, r.cap, capBalance) };
  };
  const isRevolut = (id?: Id) => pockets.find((p) => p.id === id)?.isRevolut ?? false;

  const allocations = active.filter((r) => r.kind === 'allocation' && r.fromPocketId === mainPocketId);
  // Gli acquisti a quote intere non sono mai automatici: il costo si sa solo il giorno dell'acquisto.
  const isAuto = (r: Recurring) => !!r.auto && !r.buyDay;
  const auto = allocations.filter(isAuto).map(line);
  const revolut = allocations.filter((r) => !isAuto(r) && isRevolut(r.toPocketId)).map(line);
  const others = allocations.filter((r) => !isAuto(r) && !isRevolut(r.toPocketId)).map(line);
  // Restano sul conto solo spese vere e budget. I giroconti programmati (es. versamenti verso
  // FP e PAC) sono già coperti dagli spostamenti di inizio mese: contarli qui li raddoppierebbe.
  const keep = active
    .filter((r) => (r.kind === 'budget' || (r.kind === 'debit' && !r.toPocketId)) && r.fromPocketId === mainPocketId)
    .map(line);

  // Scadenze accantonate in un pocket che ha già il suo spostamento (es. Auto 150): si sposta
  // il più alto tra il budget del pocket e la somma delle scadenze, senza sommarli. Finite le
  // scadenze si torna al budget.
  const deadlines: PlanLine[] = [];
  const moves = [...auto, ...revolut, ...others];
  for (const d of input.deadlines ?? []) {
    if (d.amount <= 0) continue;
    const host = moves.find((l) => l.fromPocketId === d.fromPocketId && l.toPocketId === d.toPocketId);
    if (host) (host.covers ??= []).push(d);
    else deadlines.push(d);
  }
  for (const l of moves) {
    if (!l.covers) continue;
    l.base = l.amount;
    l.amount = Math.max(l.amount, l.covers.reduce((a, c) => a + c.amount, 0));
  }
  // Dallo stipendio si tolgono solo le scadenze accantonate dal conto principale.
  const fromSalary = deadlines.filter((l) => l.fromPocketId === mainPocketId);

  const sum = (ls: PlanLine[]) => ls.reduce((a, l) => a + l.amount, 0);
  const fixedTotal = sum(auto) + sum(revolut) + sum(others) + sum(fromSalary) + sum(keep);
  const margin = splitMargin(input.safetyMargin, input.leftover);
  // Residui sui pocket Revolut che riducono il bonifico (ricariche e tetti), un pocket una volta sola.
  const residual = new Map<Id, Cents>();
  for (const l of revolut) {
    if (l.full === undefined || !l.toPocketId) continue;
    residual.set(l.toPocketId, Math.max(0, l.remaining ?? l.capBalance ?? 0));
  }
  return {
    auto,
    revolut,
    revolutTotal: sum(revolut),
    revolutFull: sum(revolut) + revolut.reduce((a, l) => a + Math.max(0, (l.full ?? l.amount) - l.amount), 0),
    revolutResidual: [...residual.values()].reduce((a, v) => a + v, 0),
    others,
    deadlines,
    keep,
    fixedTotal,
    safetyMargin: input.safetyMargin,
    marginFromLeftover: margin.fromLeftover,
    marginFromSalary: margin.fromSalary,
    saveable: Math.max(0, input.salary - fixedTotal - margin.fromSalary),
    leftover: input.leftover,
    leftoverExcess: margin.excess,
  };
}
