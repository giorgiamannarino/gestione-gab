import type { Cents } from './money';

export type Id = string;
/** Data di calendario "YYYY-MM-DD" (niente orari né fusi). */
export type ISODate = string;

export type PaletteColor =
  | 'indaco' | 'arancio' | 'acqua' | 'ocra' | 'cielo' | 'verde' | 'viola' | 'magenta' | 'ardesia';

export interface Group {
  id: Id;
  name: string;
  order: number;
}

export type PocketRole = 'main' | 'savings' | 'bills' | 'reserve' | 'investment';

export interface Pocket {
  id: Id;
  name: string;
  /** Nome della colonna nel file Excel (es. "ISP"), usato dall'importer. */
  code?: string;
  groupId: Id;
  color: PaletteColor;
  icon: string;
  isRevolut: boolean;
  role?: PocketRole;
  /** Saldo all'inizio di openingDate, prima dei movimenti di quel giorno. */
  openingBalance: Cents;
  openingDate: ISODate;
  archived: boolean;
  order: number;
}

export type TxKind = 'expense' | 'income' | 'transfer' | 'adjustment' | 'roundup';
export type TxSource = 'manual' | 'import' | 'recurring' | 'plan';

export interface Leg {
  pocketId: Id;
  amount: Cents;
}

export interface Transaction {
  id: Id;
  date: ISODate;
  kind: TxKind;
  legs: Leg[];
  description: string;
  categoryId?: Id;
  note?: string;
  /** Etichetta di evento o viaggio (es. "Weekend Roma"). */
  tag?: string;
  /** Solo uscite da pocket Revolut: se false l'arrotondamento è disattivato. */
  roundup?: boolean;
  /** Spostamenti del Piano: quanto va a ciascuna scadenza accantonata nel pocket (id voce → centesimi). */
  deadlines?: Record<Id, Cents>;
  /** Per gli arrotondamenti: l'uscita che li ha generati. */
  parentId?: Id;
  source: TxSource;
  /** Chiave di deduplica per voci automatiche (es. "rec:das:2026-09"). */
  autoKey?: string;
  createdAt: number;
  updatedAt: number;
}

export type CategorySystem = 'adjustment' | 'transfer' | 'roundup' | 'salary';

export interface Category {
  id: Id;
  name: string;
  icon: string;
  color: PaletteColor;
  system?: CategorySystem;
  /** Esclusa dalle statistiche di spesa (rettifiche, giroconti). */
  excludedFromStats?: boolean;
  archived: boolean;
  order: number;
}

/**
 * Voce fissa mensile.
 * - debit: addebito in un giorno (DAS, abbonamenti), proposto da confermare.
 *   Con `toPocketId` è un giroconto programmato (es. Generali → Fondo Pensione dall'8 del mese).
 * - allocation: spostamento a inizio periodo (Revolut, bollette, FP/PAC).
 * - budget: somma che resta su un pocket (benzina), spese inserite a mano.
 */
export type RecurringKind = 'debit' | 'allocation' | 'budget';

export interface Recurring {
  id: Id;
  name: string;
  kind: RecurringKind;
  /** Per le allocazioni "abbonamenti" l'importo si calcola dagli addebiti del pocket di destinazione. */
  amount: Cents;
  amountFromDebits?: boolean;
  fromPocketId: Id;
  toPocketId?: Id;
  /** Giorno del mese per gli addebiti. */
  day?: number;
  categoryId?: Id;
  /** Allocazioni registrate da sole all'arrivo dello stipendio. */
  auto?: boolean;
  /**
   * Come si calcola lo spostamento a inizio periodo (default: importo pieno).
   * - topUp: solo quanto manca per arrivare all'importo (es. Abbonamenti, Casa, Svago).
   * - reserve: nulla preso nel periodo prima → metà; preso meno dell'importo → preso + extra;
   *   preso almeno l'importo → quanto preso (es. Auto).
   */
  mode?: 'topUp' | 'reserve';
  /** Riserve: extra da aggiungere quando è stato preso meno dell'importo (default 100 €). */
  reserveExtra?: Cents;
  /**
   * Spostamenti: tetto massimo del pocket di destinazione. Si sposta al massimo quanto manca
   * per arrivarci (tetto − saldo prima dello stipendio); a tetto raggiunto il versamento è sospeso.
   */
  cap?: Cents;
  /**
   * Spostamenti a quote intere (es. PAC): giorno del mese dell'acquisto. L'importo è il budget
   * massimo: si sposta quanto sono costate davvero le quote e la differenza resta sul conto
   * principale, nel Surplus. Mai automatico.
   */
  buyDay?: number;
  active: boolean;
  order: number;
}

export interface Valuation {
  id: Id;
  pocketId: Id;
  date: ISODate;
  value: Cents;
}

export interface Settings {
  salaryDay: number;
  salaryCategoryId?: Id;
  /** Margine rata bollette: resta sempre sul conto principale per gli addebiti diretti (SDD). */
  safetyMargin: Cents;
  /**
   * Prossima bolletta stimata. `month` è il mese di calendario atteso; se a fine periodo
   * non è ancora uscita, `period` indica il periodo di stipendio a cui è stata rimandata.
   */
  nextBill?: { month: string; amount: Cents; period?: string };
  weeklyBackupReminder: boolean;
  /** Promemoria serale per inserire i movimenti del giorno. */
  eveningReminder?: boolean;
  /** Pocket per "Oggi puoi spendere" (default: quello chiamato "Personale"). "none" = spento. */
  dailyPocketId?: Id | 'none';
  /**
   * Voci del Piano tolte a mano anche se c'è un giroconto dai Movimenti ("idVoce:periodo"):
   * quel giroconto non conta per la voce. Si tengono solo quelle del periodo in corso.
   */
  planIgnored?: string[];
  /** Scadenze annuali o una tantum (bollo, assicurazione, università…). */
  deadlines?: Deadline[];
  /** Cuscinetto liquido intoccabile sul conto principale (default 5.000 €): non entra nel surplus. */
  cushion?: Cents;
  /** Budget bollette a bimestre (default 200 €): il confronto con le bollette reali fa l'avanzo bollette. */
  billBudget?: Cents;
  /** Pocket ETF dove si comprano le quote con il surplus netto alla chiusura del 23 dicembre (es. SWDA). */
  surplusEtfPocketId?: Id;
  /** Pocket del fondo pensione (es. Allianz Insieme): versamenti ordinari e aggiuntivi. */
  pensionPocketId?: Id;
  /** Versato sul fondo pensione per anno ("2025" → centesimi), scritto a mano quando i movimenti mancano. */
  pensionPaidByYear?: Record<string, Cents>;
  /** Ultimo prezzo di una quota ETF scritto alla chiusura annuale. */
  etfPrice?: Cents;
  /**
   * Giorno del bonifico verso Revolut (es. 23): prima di quel giorno la checklist Revolut è
   * bloccata e gli importi si calcolano con i saldi dei pocket del giorno del bonifico.
   */
  revolutDay?: number;
}

export interface Deadline {
  id: Id;
  name: string;
  amount: Cents;
  /** Prossima scadenza. */
  dueDate: ISODate;
  /** Pocket dove si accantona e da cui si paga. */
  pocketId: Id;
  /** Pocket da cui si prelevano gli accantonamenti (default: il conto principale). */
  fromPocketId?: Id;
  /** Si ripete ogni anno. */
  annual: boolean;
  /** Dai 7 giorni prima compare in "Da confermare". */
  remind: boolean;
  /** Solo dati vecchi: spostamento mensile nei costi fissi, tolto all'avvio (ora c'è la voce Scadenze). */
  recurringId?: Id;
}

export const DEFAULT_SETTINGS: Settings = {
  salaryDay: 23,
  safetyMargin: 0,
  weeklyBackupReminder: false,
};

/** Tutti i dati dell'app: esattamente ciò che finisce in un backup. */
export interface AppData {
  groups: Group[];
  pockets: Pocket[];
  categories: Category[];
  transactions: Transaction[];
  recurring: Recurring[];
  valuations: Valuation[];
  settings: Settings;
}
