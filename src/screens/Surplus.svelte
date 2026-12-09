<!-- Surplus del conto principale: cuscinetto, scomposizione, storico del fondo pensione e chiusura del 23 dicembre. -->
<script lang="ts">
  import { Check, ChevronLeft, TriangleAlert } from '@lucide/svelte';
  import { app } from '../lib/app/store.svelte';
  import { router } from '../lib/app/router.svelte';
  import { monthName } from '../lib/domain/dates';
  import { euroInputError, formatCents, parseEuroInput } from '../lib/domain/money';
  import { DEFAULT_BILL_BUDGET, PENSION_REFUND_RATE, pensionQuota, wholeShares } from '../lib/domain/surplus';
  import { privacy } from '../lib/ui/privacy.svelte';
  import { showToast } from '../lib/ui/toast.svelte';
  import Amount from '../ui/Amount.svelte';
  import Button from '../ui/Button.svelte';
  import Card from '../ui/Card.svelte';
  import InlineMessage from '../ui/InlineMessage.svelte';
  import TextField from '../ui/TextField.svelte';

  const s = $derived(app.surplus);
  const main = $derived(app.mainPocket);
  const pensionPocket = $derived(app.pensionPocket);
  const etfPocket = $derived(app.etfPocket);
  const budget = $derived(app.data.settings.billBudget ?? DEFAULT_BILL_BUDGET);
  const pct = `${Math.round(PENSION_REFUND_RATE * 100)}%`;
  const eur = (c: number) => (privacy.hidden ? '•••' : formatCents(c));
  const signed = (c: number) => (privacy.hidden ? '•••' : formatCents(c, { signed: true }));
  const bimesterLabel = (k: string) => {
    const b = Number(k.slice(6));
    return `${monthName(2 * b - 1).slice(0, 3)}–${monthName(2 * b).slice(0, 3)} ${k.slice(0, 4)}`;
  };
  const dayLabel = (d: string) => `${Number(d.slice(8))} ${monthName(Number(d.slice(5, 7)))}`;

  // ── Storico del fondo pensione ──
  const history = $derived([s.year - 2, s.year - 1, s.year].map((y) => app.pensionYear(y)).filter((h) => h.paid > 0 || h.year >= s.year - 1));
  let prevText = $state(app.data.settings.pensionPaidByYear?.[String(Number(app.today.slice(0, 4)) - 1)] !== undefined ? formatCents(app.data.settings.pensionPaidByYear[String(Number(app.today.slice(0, 4)) - 1)]!, { symbol: false }) : '');
  const prevError = $derived(euroInputError(prevText, { optional: true, allowZero: true }));
  async function savePrev() {
    if (prevError) return;
    const key = String(s.year - 1);
    const { [key]: _old, ...rest } = app.data.settings.pensionPaidByYear ?? {};
    const value = parseEuroInput(prevText);
    await app.updateSettings({ pensionPaidByYear: value === null ? rest : { ...rest, [key]: value } });
    showToast(value === null ? `Uso i movimenti del ${key}` : `Versato nel ${key}: ${formatCents(value)}`, { tone: 'success' });
  }

  // ── Chiusura del 23 dicembre ──
  const closingDay = $derived(`${s.year}-12-23`);
  const beforeClosing = $derived(app.today < closingDay);
  const keepOnMain = $derived(s.cushion + s.bills);
  const step1ok = $derived(s.balance >= keepOnMain);
  const pensionPayments = $derived(app.data.transactions.filter((t) => t.autoKey?.startsWith('pension-pay:') && t.date.startsWith(`${s.year}-`)));
  let priceText = $state(app.data.settings.etfPrice ? formatCents(app.data.settings.etfPrice, { symbol: false }) : '');
  const priceError = $derived(euroInputError(priceText, { optional: true }));
  const price = $derived(priceError ? 0 : (parseEuroInput(priceText) ?? 0));
  const buy = $derived(wholeShares(s.etf, price));
</script>

<div class="page">
  <header class="sub-head">
    <button class="back" onclick={() => router.back('/')} aria-label="Indietro"><ChevronLeft size={22} /></button>
    <h1 class="t-title-2">Surplus su {main?.name ?? 'conto principale'}</h1>
  </header>

  {#if !main}
    <InlineMessage tone="warning">Manca il conto principale: impostalo nei pocket.</InlineMessage>
  {:else}
    <section class="hero" aria-label="Saldo">
      <div class="row"><span class="c-2">Saldo totale {main.name}</span><Amount cents={s.balance} /></div>
      <div class="row"><span class="c-2"><span class="op">−</span>Cuscinetto liquido intoccabile</span><Amount cents={s.cushion} /></div>
      <div class="row total"><span><span class="op">=</span>Surplus disponibile</span><Amount cents={s.total} size="lg" /></div>
      <div class="row bills"><span>di cui Fondo bollette</span><Amount cents={s.bills} /></div>
      <p class="c-3 small">Un contenitore unico: avanzi delle bollette, resti degli acquisti ETF a quote intere ed eccedenze degli stipendi.</p>
    </section>

    <Card title="Scomposizione del surplus">
      <div class="part">
        <div class="row"><span class="lname">1. Fondo bollette</span><Amount cents={s.bills} /></div>
        <p class="c-3 small">
          Budget di {eur(budget)} a bimestre confrontato con le bollette pagate da {main.name}. Il resto delle bollette resta su {main.name}, insieme al saldo, come fondo per i bimestri futuri.
        </p>
        {#if s.billRows.length}
          <ul class="mini">
            {#each s.billRows.slice(-6) as r (r.bimester)}
              <li><span>{bimesterLabel(r.bimester)} · pagate {eur(r.spent)}</span><span class:neg={r.diff < 0}>{signed(r.diff)}</span></li>
            {/each}
          </ul>
          {#if s.billTotal < 0}<p class="c-3 small">In totale le bollette sono costate più del budget: l'avanzo è zero.</p>{/if}
        {:else}
          <p class="c-3 small">Nessuna bolletta pagata da {main.name} con la categoria Bollette.</p>
        {/if}
      </div>

      <div class="part">
        <div class="row"><span class="lname">2. Quota fondo pensione ({pct} anno prec.)</span><Amount cents={s.pension} /></div>
        <p class="msg small">
          {#if s.prev.paid === 0}
            Non risultano versamenti sul fondo pensione nel {s.year - 1}: scrivi qui sotto, nello storico, quanto hai versato.
          {:else if s.prev.manual === undefined && s.prev.extra > 0}
            Avendo versato l'anno scorso {eur(s.prev.ordinary)} più il rimborso IRPEF di {eur(s.prev.extra)} percepito nel corso dell'anno (totale {eur(s.prev.paid)}),
            il {pct} da reinvestire entro il 23 dicembre è pari a {eur(s.quota)}: il restante Surplus (escluso il fondo bollette) è interamente utilizzabile per acquistare quote ETF.
          {:else}
            Avendo versato nell'anno solare precedente {eur(s.prev.paid)} sul Fondo Pensione, il {pct} di rimborso IRPEF stimato è pari a {eur(s.quota)}:
            questa quota del tuo Surplus attuale è riservata al versamento aggiuntivo del 23 dicembre{pensionPocket ? ` su ${pensionPocket.name}` : ''}.
          {/if}
        </p>
        {#if s.current.extra > 0}
          <p class="c-3 small">Versamento aggiuntivo del {s.year} già fatto: {eur(s.current.extra)}{s.pensionToPay > 0 ? `, mancano ${eur(s.pensionToPay)}` : ''}.</p>
        {/if}
        {#if s.pension < s.pensionToPay}
          <p class="c-3 small">Il surplus non basta per tutta la quota: ne sono riservati {eur(s.pension)} su {eur(s.pensionToPay)}.</p>
        {/if}
      </div>

      <div class="part">
        <div class="row"><span class="lname">3. Surplus netto investibile (ETF)</span><Amount cents={s.etf} /></div>
        <p class="c-3 small">
          Surplus − fondo bollette − quota fondo pensione. Comprende le eccedenze degli stipendi e i resti mensili del PAC non spesi per quote intere.
          Il 23 dicembre si comprano il massimo di quote intere{etfPocket ? ` su ${etfPocket.name}` : ''}.
        </p>
      </div>
    </Card>

    <Card title="Storico fondo pensione">
      <p class="c-3 small">Versamenti entrati in {pensionPocket?.name ?? 'fondo pensione'}: ordinari (es. 100 €/mese) e aggiuntivi di dicembre. Il {pct} di un anno è la quota da reinvestire l'anno dopo.</p>
      <ul class="mini">
        {#each history as h (h.year)}
          <li>
            <span>{h.year}{h.manual !== undefined ? ' (scritto a mano)' : h.extra ? ` · ${eur(h.ordinary)} + ${eur(h.extra)} extra` : ''}</span>
            <span>{eur(h.paid)} → {eur(pensionQuota(h.paid))} nel {h.year + 1}</span>
          </li>
        {/each}
      </ul>
      <div class="form">
        <TextField
          label="Versato nel {s.year - 1} (se mancano i movimenti)"
          inputmode="decimal"
          placeholder={formatCents(s.prev.fromData, { symbol: false })}
          bind:value={prevText}
          error={prevError}
          hint="Lascia vuoto per usare i movimenti dell'app."
        />
        <Button variant="secondary" onclick={savePrev}>Salva</Button>
      </div>
      {#if !pensionPocket}
        <p class="c-3 small">Scegli il pocket del fondo pensione in Impostazioni → Stipendio e piano.</p>
      {/if}
    </Card>

    <Card title="Chiusura annuale del 23 dicembre">
      {#if beforeClosing}
        <p class="c-3 small">Si fa il 23 dicembre: fino ad allora è un'anteprima con il saldo di oggi.</p>
      {/if}
      <ol class="steps">
        <li class:ok={step1ok}>
          <span class="dot">{#if step1ok}<Check size={14} strokeWidth={3} />{:else}1{/if}</span>
          <div class="grow">
            <p class="lname">Su {main.name} restano {eur(keepOnMain)}</p>
            <p class="c-3 small">Cuscinetto {eur(s.cushion)} + fondo bollette {eur(s.bills)}. Saldo di oggi {eur(s.balance)}.</p>
            {#if !step1ok}<p class="warn small"><TriangleAlert size={14} /> Il saldo è sotto: niente versamenti né acquisti finché non torna sopra.</p>{/if}
          </div>
        </li>
        <li class:ok={s.quota > 0 && s.pensionToPay === 0}>
          <span class="dot">{#if s.quota > 0 && s.pensionToPay === 0}<Check size={14} strokeWidth={3} />{:else}2{/if}</span>
          <div class="grow">
            <p class="lname">Bonifico su {pensionPocket?.name ?? 'fondo pensione'}: {eur(s.pensionToPay > 0 ? s.pension : s.quota)}</p>
            <p class="c-3 small">La quota del {pct} calcolata sul versato del {s.year - 1}.</p>
            {#each pensionPayments as t (t.id)}
              <p class="c-3 small">Fatto il {dayLabel(t.date)}: {eur(t.legs.find((l) => l.amount > 0)?.amount ?? 0)}.</p>
            {/each}
            {#if s.pension > 0}
              {#if pensionPocket}
                <Button variant={beforeClosing ? 'secondary' : 'primary'} disabled={!step1ok} onclick={() => app.payPension(s.pension, app.today)}>Ho fatto il bonifico di {eur(s.pension)}</Button>
              {:else}
                <p class="c-3 small">Scegli il pocket del fondo pensione in Impostazioni → Stipendio e piano.</p>
              {/if}
            {/if}
          </div>
        </li>
        <li class:ok={s.etfBuys.length > 0}>
          <span class="dot">{#if s.etfBuys.length}<Check size={14} strokeWidth={3} />{:else}3{/if}</span>
          <div class="grow">
            <p class="lname">Quote intere ETF con {eur(s.etf)}</p>
            {#each s.etfBuys as t (t.id)}
              <p class="c-3 small">{t.description} il {dayLabel(t.date)}: {eur(t.legs.find((l) => l.amount > 0)?.amount ?? 0)}.</p>
            {/each}
            <div class="form">
              <TextField label="Prezzo di una quota" inputmode="decimal" placeholder="128,00" bind:value={priceText} error={priceError} />
            </div>
            {#if price > 0}
              <p class="c-2 small">
                {buy.shares} {buy.shares === 1 ? 'quota' : 'quote'} × {eur(price)} = <strong>{eur(buy.cost)}</strong>; restano {eur(buy.rest)} su {main.name} nel surplus.
              </p>
              {#if buy.shares > 0}
                {#if etfPocket}
                  <Button variant={beforeClosing ? 'secondary' : 'primary'} disabled={!step1ok} onclick={() => app.buyEtf(buy.shares, price, app.today)}>Ho comprato {buy.shares} {buy.shares === 1 ? 'quota' : 'quote'} ({eur(buy.cost)})</Button>
                {:else}
                  <p class="c-3 small">Scegli il pocket ETF in Impostazioni → Stipendio e piano.</p>
                {/if}
              {/if}
            {/if}
          </div>
        </li>
      </ol>
    </Card>
  {/if}
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    padding: calc(var(--sp-2) + env(safe-area-inset-top)) var(--gutter) var(--sp-5);
  }
  .sub-head {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    margin-bottom: var(--sp-2);
  }
  .back {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    margin-left: calc(-1 * var(--sp-2));
    border-radius: 50%;
    color: var(--text-2);
  }
  .small {
    font-size: var(--fs-callout);
  }
  .hero {
    display: grid;
    gap: var(--sp-1);
    padding: var(--sp-5);
    border-radius: var(--r-lg);
    background: var(--hero-bg);
    box-shadow: var(--shadow-1), var(--card-ring);
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--sp-3);
  }
  .row.total {
    margin: var(--sp-2) 0 var(--sp-1);
    padding-top: var(--sp-2);
    border-top: 1px solid var(--hairline-strong);
    color: var(--positive);
    font-weight: var(--fw-bold);
    align-items: center;
  }
  .row.bills {
    padding: 2px var(--sp-2);
    margin: 0 calc(-1 * var(--sp-2));
    border-radius: var(--r-sm, 8px);
    background: var(--accent-soft, var(--surface-2));
    color: var(--accent-ink);
    font-weight: var(--fw-medium);
  }
  .op {
    display: inline-block;
    width: 1.1em;
    color: var(--text-3);
  }
  .lname {
    font-weight: var(--fw-medium);
  }
  .part + .part {
    margin-top: var(--sp-3);
    padding-top: var(--sp-3);
    border-top: 1px solid var(--hairline);
  }
  .part p {
    margin-top: var(--sp-1);
  }
  .msg {
    padding: var(--sp-3);
    border-radius: var(--r-md, 12px);
    background: var(--surface-2);
    color: var(--text-2);
  }
  .mini {
    display: grid;
    gap: 2px;
    margin: var(--sp-2) 0 0;
    padding: 0;
    list-style: none;
    font-size: var(--fs-callout);
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .mini li {
    display: flex;
    justify-content: space-between;
    gap: var(--sp-3);
  }
  .neg {
    color: var(--negative, var(--text-2));
  }
  .form {
    display: grid;
    gap: var(--sp-2);
    margin-top: var(--sp-3);
  }
  .steps {
    display: grid;
    gap: var(--sp-4);
    margin: var(--sp-2) 0 0;
    padding: 0;
    list-style: none;
  }
  .steps li {
    display: flex;
    gap: var(--sp-3);
    align-items: flex-start;
  }
  .grow {
    flex: 1;
    display: grid;
    gap: var(--sp-1);
  }
  .dot {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: var(--fs-caption);
    font-weight: var(--fw-bold);
    box-shadow: inset 0 0 0 2px var(--hairline-strong);
  }
  .steps li.ok .dot {
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: none;
  }
  .warn {
    display: flex;
    gap: var(--sp-1);
    align-items: center;
    color: var(--warning, var(--text-2));
  }
</style>
