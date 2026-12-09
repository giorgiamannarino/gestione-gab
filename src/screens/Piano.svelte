<script lang="ts">
  import { Check, ChevronRight, CloudUpload, Lock } from '@lucide/svelte';
  import { app } from '../lib/app/store.svelte';
  import { router } from '../lib/app/router.svelte';
  import { euroInputError, formatCents, parseEuroInput } from '../lib/domain/money';
  import { monthName, periodLabel } from '../lib/domain/dates';
  import type { Id } from '../lib/domain/types';
  import type { Plan, PlanLine } from '../lib/domain/plan';
  import { wholeShares } from '../lib/domain/surplus';
  import { billShortfall } from '../lib/domain/stats';
  import { color, icon } from '../lib/ui/icons';
  import { privacy } from '../lib/ui/privacy.svelte';
  import Amount from '../ui/Amount.svelte';
  import Button from '../ui/Button.svelte';
  import Card from '../ui/Card.svelte';
  import IconTile from '../ui/IconTile.svelte';
  import InlineMessage from '../ui/InlineMessage.svelte';
  import TextField from '../ui/TextField.svelte';
  import { longpress } from '../lib/ui/longpress';
  import PlanLineSheet from './parts/PlanLineSheet.svelte';

  const key = $derived(app.period.key);
  const salaryTx = $derived(app.salaryTx);
  // Stipendio inserito fuori dal Piano (importato o a mano): gli spostamenti del mese sono già fatti,
  // quindi "Metti da parte" e "Avanzo del periodo precedente" non servono.
  const salaryFromPlan = $derived(!!salaryTx?.autoKey?.startsWith('salary:'));
  const salary = $derived(salaryTx ? salaryTx.legs.reduce((a, l) => a + l.amount, 0) : 0);
  const plan = $derived(app.planFor(salary));
  const pocket = (id?: Id) => app.data.pockets.find((p) => p.id === id);
  const status = (l: PlanLine) => app.planStatus(l);
  // Fatta: spuntata o fatta per intero con un giroconto. "partial" resta da completare.
  const isDone = (l: PlanLine) => {
    const st = status(l);
    return st === 'auto' || st === 'manual';
  };
  const done = (recurringId: Id) => {
    const l = [...plan.revolut, ...plan.others, ...plan.deadlines].find((x) => x.recurringId === recurringId);
    return l ? isDone(l) : !!app.txByKey(`plan:${recurringId}:${key}`);
  };

  let salaryInput = $state('');
  let salaryError = $state('');
  // Bollette attese in questo periodo: solo informazione. L'accantonamento è già nei fissi e
  // l'eventuale differenza, al pagamento, arriva dai Risparmi: non va tolta anche dalla proposta.
  const billsPocket = $derived(app.data.pockets.find((p) => p.role === 'bills' && !p.archived));
  const billInfo = $derived.by(() => {
    const bill = app.billThisPeriod;
    if (!bill || !billsPocket) return null;
    // Solo i soldi messi da parte per queste bollette. Se sono in ritardo (periodo successivo),
    // l'accantonamento di questo mese è per le bollette seguenti e non si conta.
    const fund = bill.available;
    const line = plan.others.find((l) => l.toPocketId === billsPocket.id);
    const allocation = !bill.late && line && !isDone(line) ? line.amount : 0; // se già spostato è già nel fondo
    return { estimate: bill.estimate, fund, allocation, late: bill.late, shortfall: billShortfall(fund, allocation, bill.estimate) };
  });
  const leftoverTx = $derived(app.txByKey(`plan:leftover:${key}`));
  const checklistDone = $derived([...plan.revolut, ...plan.others, ...plan.deadlines].every((l) => done(l.recurringId)));
  // Voce aperta con la pressione prolungata: si tiene l'id, così dopo una spunta si vede la voce aggiornata.
  let detailId = $state<Id | null>(null);
  const detail = $derived(detailId ? ([...plan.auto, ...plan.revolut, ...plan.others, ...plan.deadlines].find((l) => l.recurringId === detailId) ?? null) : null);
  const eur = (c: number) => (privacy.hidden ? '•••' : formatCents(c));

  // ── Check di inizio mese: stipendio previsto e saldi residui dei pocket Revolut ──
  // Pocket Revolut che ricevono uno spostamento a inizio mese: i loro residui cambiano il bonifico.
  const checkPockets = $derived(
    [...new Set(plan.revolut.map((l) => l.toPocketId))].map((id) => pocket(id)).filter((p) => !!p),
  );
  // Vuoto = il saldo dell'app.
  let balanceInputs = $state<Record<Id, string>>({});
  const balanceText = (id: Id) => balanceInputs[id] ?? formatCents(app.balances.get(id) ?? 0, { symbol: false });
  const balanceError = (id: Id) => (balanceInputs[id] === undefined ? '' : euroInputError(balanceInputs[id], { allowZero: true, allowNegative: true }));
  const checkBalances = $derived.by(() => {
    const m = new Map<Id, number>();
    for (const p of checkPockets) {
      const text = balanceInputs[p.id];
      const v = text === undefined || balanceError(p.id) ? null : parseEuroInput(text);
      if (v !== null) m.set(p.id, v);
    }
    return m;
  });
  const estimate = $derived(euroInputError(salaryInput) ? 0 : (parseEuroInput(salaryInput) ?? 0));
  const preview = $derived(!salaryTx && estimate > 0 ? app.planFor(estimate, checkBalances) : null);

  const surplus = $derived(app.surplus);

  // ── Acquisti a quote intere (es. PAC): budget massimo, si segna il costo vero ──
  const shareLines = $derived(plan.others.filter((l) => l.buyDay));
  const otherLines = $derived(plan.others.filter((l) => !l.buyDay));
  let priceInputs = $state<Record<Id, string>>({});
  let costInputs = $state<Record<Id, string>>({});
  const priceText = (id: Id) => priceInputs[id] ?? (app.data.settings.etfPrice ? formatCents(app.data.settings.etfPrice, { symbol: false }) : '');
  const priceError = (id: Id) => euroInputError(priceText(id), { optional: true });
  const costError = (id: Id) => euroInputError(costInputs[id] ?? '', { optional: true });
  function shareBuy(l: PlanLine) {
    const price = priceError(l.recurringId) ? 0 : (parseEuroInput(priceText(l.recurringId)) ?? 0);
    const b = wholeShares(l.amount, price);
    const custom = costError(l.recurringId) ? null : parseEuroInput(costInputs[l.recurringId] ?? '');
    return { ...b, price, total: custom ?? b.cost };
  }
  const moved = (t: { legs: { amount: number }[] }) => t.legs.find((x) => x.amount > 0)?.amount ?? 0;
  const revolutDate = $derived(app.revolutDate);
  const dayLabel = (d: string) => `${Number(d.slice(8))} ${monthName(Number(d.slice(5, 7)))}`;

  async function registerSalary() {
    const cents = parseEuroInput(salaryInput);
    salaryError = euroInputError(salaryInput);
    if (salaryError || !cents) return;
    if (checkPockets.some((p) => balanceError(p.id))) return;
    salaryError = '';
    await app.registerSalary(cents, app.today, checkBalances.size ? checkBalances : undefined);
    salaryInput = '';
    balanceInputs = {};
  }

  async function moveToSavings(amount: number, id: 'leftover', label: string) {
    const main = app.mainPocket;
    const target = app.savingsTarget;
    if (!main || !target || amount <= 0) return;
    const existing = app.txByKey(`plan:${id}:${key}`);
    if (existing) return app.deleteTx(existing.id, 'Spostamento annullato');
    await app.saveEntry({ kind: 'transfer', date: app.today, amount, fromPocketId: main.id, splits: [{ pocketId: target.id, amount }], description: label, categoryId: 'sys-transfer', source: 'plan', autoKey: `plan:${id}:${key}` });
  }
</script>

<div class="page">
  <header class="head">
    <h1 class="t-title-1">Piano</h1>
    <p class="c-3">{periodLabel(app.period)}</p>
  </header>

  {#if !app.mainPocket}
    <InlineMessage tone="warning">Manca il conto principale: impostalo nei pocket.</InlineMessage>
  {:else if !salaryTx}
    <Card>
      <p class="c-3 small eyebrow">Check di inizio mese</p>
      <h2 class="t-title-3">Quanto sarà lo stipendio di questo mese?</h2>
      <p class="c-2 small">
        Scrivi l'importo previsto e controlla i saldi residui dei pocket Revolut: vedi subito quanto bonificare a Revolut e quanta eccedenza resta su {app.mainPocket.name}.
        Quando lo stipendio arriva, registralo: registro l'entrata su {app.mainPocket.name} e, da soli, gli spostamenti automatici.
      </p>
      <div class="salary-form">
        <TextField label="Stipendio" inputmode="decimal" placeholder="2.345,00" bind:value={salaryInput} error={salaryError} enterkeyhint="done" onkeydown={(e) => e.key === 'Enter' && registerSalary()} />
      </div>
      {#if checkPockets.length}
        <h3 class="flabel">Saldi residui dei pocket Revolut</h3>
        <div class="balances">
          {#each checkPockets as p (p.id)}
            <TextField label={p.name} inputmode="decimal" value={balanceText(p.id)} oninput={(e) => (balanceInputs[p.id] = e.currentTarget.value)} error={balanceError(p.id)} />
          {/each}
        </div>
        <p class="c-3 small hint">Se un saldo è diverso da quello dell'app, alla registrazione dello stipendio lo allineo con una rettifica.</p>
      {/if}
    </Card>
    {#if preview}
      {@render summary(estimate, preview, true)}
      {@render revolutMessage(preview)}
    {/if}
    <Button size="lg" block onclick={registerSalary}>Lo stipendio è arrivato: registralo</Button>
    <p class="c-3 small center">Dopo lo stipendio qui trovi la checklist di cosa spostare dove.</p>
    {@render surplusCard()}
  {:else}
    {@render summary(salary, plan, false)}
    <p class="c-3 small note">
      {#if salaryFromPlan}
        L'eccedenza resta su {app.mainPocket.name} e si somma al Surplus: il 23 dicembre si divide tra fondo pensione e quote ETF.
      {:else}
        L'eccedenza resta su {app.mainPocket.name} e si somma al Surplus, ripartito il 23 dicembre.
      {/if}
    </p>

    {#if plan.auto.length}
      <Card title="Già fatto in automatico">
        {#each plan.auto as l (l.recurringId)}
          {@const to = pocket(l.toPocketId)}
          <div class="line check" use:longpress={() => (detailId = l.recurringId)}>
            <span class="tick on" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
            <span class="lname">{l.name}<span class="c-3 small"> · {pocket(l.fromPocketId)?.name} → {to?.name}</span></span>
            <Amount cents={l.amount} />
          </div>
        {/each}
      </Card>
    {/if}

    {#if plan.revolut.length || plan.others.length || plan.deadlines.length}
      <p class="c-2 small note">
        Indipendentemente da quanto decidi di mettere da parte, segna qui sotto tutti gli spostamenti verso i tuoi pocket.
        Spuntando una voce non paghi nulla: registri solo la ripartizione. Tieni premuta una voce per vedere come è calcolata, cosa c'era già sul pocket e cosa hai già spostato.
      </p>
    {/if}

    {#if plan.revolut.length}
      {@render revolutMessage(plan)}
      <Card title="Da spostare su Revolut">
        {#snippet aside()}<Amount cents={plan.revolutTotal} />{/snippet}
        {#if app.revolutLocked && revolutDate}
          <p class="c-3 small locked"><Lock size={14} strokeWidth={2} /> Bloccato fino al {dayLabel(revolutDate)}, giorno del bonifico: fino ad allora gli importi sono una stima con i saldi di oggi.</p>
        {/if}
        {#each plan.revolut as l (l.recurringId)}
          {@render check(l)}
        {/each}
      </Card>
    {/if}

    {#if shareLines.length}
      <Card title="Acquisto quote">
        <p class="c-3 small">L'importo è il budget massimo: segna quanto sono costate le quote, la differenza resta su {app.mainPocket.name} nel Surplus.</p>
        {#each shareLines as l (l.recurringId)}
          {@const tx = app.txByKey(`plan:${l.recurringId}:${key}`)}
          {@const day = app.dayInPeriod(l.buyDay ?? 0)}
          <div class="share">
            <div class="line">
              <span class="tick" class:on={!!tx} aria-hidden="true">{#if tx}<Check size={14} strokeWidth={3} />{/if}</span>
              <span class="lname">
                {l.name}
                <span class="topup">budget {eur(l.amount)} · acquisto {day ? `il ${dayLabel(day)}` : `il giorno ${l.buyDay}`} su {pocket(l.toPocketId)?.name}</span>
              </span>
              <Amount cents={tx ? moved(tx) : l.amount} tone={tx ? 'muted' : 'default'} />
            </div>
            {#if tx}
              <p class="c-2 small">{tx.description}: {eur(moved(tx))}. Restano <strong>{eur(Math.max(0, l.amount - moved(tx)))}</strong> su {app.mainPocket.name} nel Surplus.</p>
              <Button variant="ghost" onclick={() => app.togglePlanTransfer(l, app.today)}>Annulla l'acquisto</Button>
            {:else}
              {@const b = shareBuy(l)}
              <div class="balances">
                <TextField label="Prezzo di una quota" inputmode="decimal" placeholder="128,00" value={priceText(l.recurringId)} oninput={(e) => (priceInputs[l.recurringId] = e.currentTarget.value)} error={priceError(l.recurringId)} />
                <TextField label="Totale pagato" inputmode="decimal" placeholder={b.cost ? formatCents(b.cost, { symbol: false }) : ''} value={costInputs[l.recurringId] ?? ''} oninput={(e) => (costInputs[l.recurringId] = e.currentTarget.value)} error={costError(l.recurringId)} />
              </div>
              {#if b.price > 0}
                <p class="c-2 small">
                  {b.shares} {b.shares === 1 ? 'quota' : 'quote'} × {eur(b.price)}{b.total !== b.cost ? `, costo effettivo ${eur(b.total)}` : ` = ${eur(b.cost)}`}:
                  restano <strong>{eur(Math.max(0, l.amount - b.total))}</strong> su {app.mainPocket.name} nel Surplus.
                </p>
                <Button variant="secondary" block disabled={b.shares <= 0 || b.total <= 0} onclick={() => app.buyPlanShares(l, b.shares, b.price, b.total, app.today)}>
                  Ho comprato {b.shares} {b.shares === 1 ? 'quota' : 'quote'} ({eur(b.total)})
                </Button>
              {:else}
                <p class="c-3 small">"Totale pagato" serve solo se è diverso da quote × prezzo (es. commissioni).</p>
              {/if}
            {/if}
          </div>
        {/each}
      </Card>
    {/if}

    {#if otherLines.length}
      <Card title="Da spostare su Risparmi">
        {#each otherLines as l (l.recurringId)}
          {@render check(l)}
        {/each}
      </Card>
    {/if}

    {#if plan.deadlines.length}
      <Card title="Scadenze">
        {#each plan.deadlines as l (l.recurringId)}
          {@render check(l)}
        {/each}
      </Card>
    {/if}

    {#if plan.keep.length || plan.safetyMargin}
      <Card title="Resta su {app.mainPocket.name}">
        {#each plan.keep as l (l.recurringId)}
          <div class="line">
            <Lock size={16} strokeWidth={1.75} class="lock" />
            <span class="lname">{l.name}</span>
            <Amount cents={l.amount} tone="muted" />
          </div>
        {/each}
        {#if plan.safetyMargin}
          <div class="line">
            <Lock size={16} strokeWidth={1.75} class="lock" />
            <span class="lname">
              Margine rata bollette
              <span class="topup">
                per gli addebiti diretti (SDD){#if plan.marginFromLeftover}: {eur(plan.marginFromLeftover)} già rimasti dal periodo prima{plan.marginFromSalary ? `, ${eur(plan.marginFromSalary)} dallo stipendio` : ', nulla dallo stipendio'}{/if}
              </span>
            </span>
            <Amount cents={plan.safetyMargin} tone="muted" />
          </div>
        {/if}
      </Card>
    {/if}

    {#if billInfo}
      <Card title="Bollette attese in questo periodo">
        <p class="c-2 small">
          {#if billInfo.late}Le bollette del periodo scorso non sono ancora uscite.{/if}
          Stima {eur(billInfo.estimate)}. Messi da parte per queste bollette: {eur(billInfo.fund)}{billInfo.allocation ? `, e con l'accantonamento del mese si arriva a ${eur(billInfo.fund + billInfo.allocation)}` : ''}.
          {#if billInfo.late}L'accantonamento di questo mese resta per le bollette successive.{/if}
          {#if billInfo.shortfall > 0}
            Mancheranno circa <strong>{eur(billInfo.shortfall)}</strong>, che al pagamento verranno presi da {app.savingsTarget?.name ?? 'Risparmi'}.
          {:else}
            Il fondo basta.
          {/if}
        </p>
      </Card>
    {/if}

    {@render surplusCard()}

    {#if app.savingsTarget && salaryFromPlan}
      {#if plan.leftoverExcess > 0 || leftoverTx}
        <Card title="Avanzo del periodo precedente">
          <p class="c-2 small">
            Prima dello stipendio su {app.mainPocket.name} erano rimasti {eur(plan.leftover)}.
            {#if plan.marginFromLeftover}{eur(plan.marginFromLeftover)} restano come margine rata bollette; gli altri {eur(plan.leftoverExcess)} puoi aggiungerli al risparmio.{:else}Vuoi aggiungerli al risparmio?{/if}
          </p>
          <div class="btn-row">
            <Button variant={leftoverTx ? 'ghost' : 'secondary'} onclick={() => moveToSavings(plan.leftoverExcess, 'leftover', 'Avanzo del periodo')}>
              {leftoverTx ? 'Annulla' : `Aggiungi ${eur(plan.leftoverExcess)}`}
            </Button>
          </div>
        </Card>
      {/if}
    {/if}

    {#if app.deadlineRecap.length}
      <Card title="Riepilogo scadenze">
        {#each app.deadlineRecap as r (r.deadline.id)}
          {@const d = r.deadline}
          <div class="dl">
            <div class="dl-row">
              <span class="lname">{d.name}</span>
              <Amount cents={d.amount} />
            </div>
            <p class="c-3 small">
              {Number(d.dueDate.slice(8))} {monthName(Number(d.dueDate.slice(5, 7)))} {d.dueDate.slice(0, 4)} · {r.daysLeft > 1 ? `tra ${r.daysLeft} giorni` : r.daysLeft === 1 ? 'domani' : r.daysLeft === 0 ? 'oggi' : `scaduta da ${-r.daysLeft} giorni`}{r.paydays > 0 && r.missing > 0 ? ` · ${r.paydays} ${r.paydays === 1 ? 'stipendio' : 'stipendi'} per accantonare, questo compreso` : ''}
            </p>
            <div class="bar" role="progressbar" aria-label="Accantonato per {d.name}" aria-valuemin={0} aria-valuemax={d.amount} aria-valuenow={r.saved}>
              <span style:width="{Math.round((r.saved / d.amount) * 100)}%"></span>
            </div>
            <p class="small dl-nums">
              <span>Messi da parte <strong>{eur(r.saved)}</strong></span>
              <span>{r.missing > 0 ? 'Mancano' : 'Completa'} {#if r.missing > 0}<strong>{eur(r.missing)}</strong>{/if}</span>
            </p>
          </div>
        {/each}
      </Card>
    {/if}

    <Card>
      <div class="backup">
        <IconTile icon={CloudUpload} color="var(--accent-ink)" />
        <div class="grow">
          <p class="lname">{checklistDone ? 'Tutto fatto. Salva il backup' : 'A fine piano, salva il backup'}</p>
          <p class="c-3 small">Un tocco, su iCloud Drive o dove preferisci.</p>
        </div>
        <Button variant="secondary" onclick={() => router.go('/impostazioni/backup')}>Backup</Button>
      </div>
    </Card>
  {/if}
</div>

<PlanLineSheet line={detail} onclose={() => (detailId = null)} />

<!-- Come uno scontrino: stipendio, meno versamenti e margine, uguale eccedenza. -->
{#snippet summary(sal: number, p: Plan, estimate: boolean)}
  <section class="summary" aria-label={estimate ? 'Anteprima del mese' : 'Riepilogo'}>
    <div class="sum-row"><span class="c-2">{estimate ? 'Stipendio previsto' : 'Stipendio'}</span><Amount cents={sal} /></div>
    <div class="sum-row"><span class="c-2"><span class="op">−</span>Versamenti pocket e uscite fisse</span><Amount cents={p.fixedTotal} /></div>
    {#if p.marginFromSalary}
      <div class="sum-row"><span class="c-2"><span class="op">−</span>Margine rata bollette</span><Amount cents={p.marginFromSalary} /></div>
    {/if}
    <div class="sum-row total"><span><span class="op">=</span>Eccedenza</span><Amount cents={p.saveable} size="lg" /></div>
    <p class="sr-only-sentence c-3 small">
      {estimate ? 'Stipendio previsto' : 'Stipendio'} {eur(sal)} → versamenti e fissi {eur(p.fixedTotal)}{p.marginFromSalary ? ` → margine rata bollette ${eur(p.marginFromSalary)}` : ''} → eccedenza {eur(p.saveable)}, che resta su {app.mainPocket?.name} nel Surplus
    </p>
  </section>
{/snippet}

<!-- Bonifico verso Revolut, tolti i residui già presenti nei pocket con ricarica o tetto. -->
{#snippet revolutMessage(p: Plan)}
  {#if p.revolut.length}
    {@const extra = p.revolutFull - p.revolutTotal}
    <InlineMessage tone="info" title="Bonifico verso Revolut">
      {#if extra > 0}
        Fai bonifico a Revolut di <strong>{eur(p.revolutTotal)}</strong> invece di {eur(p.revolutFull)} perché hai già {eur(p.revolutResidual)} residui nei Pocket.
        Surplus extra generato: <strong>+{eur(extra)}</strong>.
      {:else}
        Fai bonifico a Revolut di <strong>{eur(p.revolutTotal)}</strong>.
      {/if}
    </InlineMessage>
  {/if}
{/snippet}

<!-- Surplus del conto principale: oltre il cuscinetto, con il dettaglio e la chiusura del 23 dicembre. -->
{#snippet surplusCard()}
  <button class="surplus-card" onclick={() => router.go('/surplus')}>
    <span class="grow">
      <span class="lname">Surplus su {app.mainPocket?.name}</span>
      <span class="c-3 small block">Oltre il cuscinetto di {eur(surplus.cushion)} · fondo bollette {eur(surplus.bills)} · ETF {eur(surplus.etf)}</span>
    </span>
    <Amount cents={surplus.total} />
    <ChevronRight size={18} class="chev" />
  </button>
{/snippet}

{#snippet check(l: PlanLine)}
  {@const st = status(l)}
  {@const full = l.amount === 0 && (l.mode === 'topUp' || l.cap !== undefined)}
  {@const ok = st === 'auto' || st === 'manual' || full}
  {@const locked = app.revolutLocked && !!pocket(l.toPocketId)?.isRevolut}
  {@const moved = st === 'partial' || (st === 'auto' && l.covers) ? app.planMoved(l).manualAmount : 0}
  {@const to = pocket(l.toPocketId)}
  <button class="line check" class:ok aria-disabled={full || locked} use:longpress={() => (detailId = l.recurringId)} onclick={() => !full && !locked && app.togglePlanTransfer(l, app.today)} role="checkbox" aria-checked={ok}>
    <span class="tick" class:on={ok} aria-hidden="true">{#if ok}<Check size={14} strokeWidth={3} />{/if}</span>
    {#if to}<IconTile icon={icon(to.icon)} color={color(to.color)} size="sm" />{/if}
    <span class="lname">
      {l.name}
      {#if l.mode === 'topUp' && l.remaining !== undefined}
        <span class="topup">
          {#if full}già a posto: rimasti {eur(l.remaining)}{:else if l.remaining !== 0}{eur(l.target)} − {eur(l.remaining)} rimasti{/if}
        </span>
      {:else if l.mode === 'reserve' && l.taken !== undefined}
        <span class="topup">
          {#if l.taken === 0}nessun prelievo: metà del budget di {eur(l.target)}{:else if l.taken < l.target}presi {eur(l.taken)} + {eur((l.base ?? l.amount) - l.taken)}{:else}reintegra i {eur(l.taken)} presi{/if}
        </span>
      {:else if l.dueDate}
        <span class="topup">
          {l.fromPocketId !== app.mainPocket?.id ? `da ${pocket(l.fromPocketId)?.name} ` : ''}su {to?.name} · scade il {Number(l.dueDate.slice(8))} {monthName(Number(l.dueDate.slice(5, 7)))} · {l.paydays === 1 ? 'ultimo stipendio prima della scadenza' : `ancora ${l.paydays} stipendi, questo compreso`}
        </span>
      {/if}
      {#if l.cap !== undefined && l.capBalance !== undefined}
        <span class="topup">
          {#if l.capBalance >= l.cap}tetto di {eur(l.cap)} raggiunto: versamento sospeso{:else}{@const room = l.cap - l.capBalance}{@const n = Math.ceil(room / Math.max(1, l.full ?? l.target))}mancano {eur(room)} al tetto di {eur(l.cap)}{n > 1 ? `: ${n} rate uguali da ${eur(l.amount)}` : ''}{/if}
        </span>
      {/if}
      {#if l.covers && l.base !== undefined}
        {@const covered = l.covers.reduce((a, c) => a + c.amount, 0)}
        <span class="topup">
          {#if covered > l.base}scadenze {eur(covered)} al posto del budget di {eur(l.base)}{:else}budget {eur(l.base)}, comprese le scadenze{/if}:
          {l.covers.map((c) => `${c.name} ${eur(c.amount)}`).join(', ')}
        </span>
      {/if}
      {#if st === 'manual'}
        <span class="topup">fatto con un giroconto dai Movimenti</span>
      {:else if st === 'ignored'}
        <span class="topup">il giroconto dai Movimenti non conta per questa voce: spunta per contarlo di nuovo</span>
      {:else if st === 'partial'}
        <span class="topup warn">già spostati {eur(moved)} con un giroconto: spunta per spostare i {eur(l.amount - moved)} che mancano</span>
      {:else if moved > 0}
        <span class="topup">{eur(moved)} con un giroconto + {eur(l.amount - moved)} con la spunta</span>
      {/if}
    </span>
    <Amount cents={l.amount} tone={ok ? 'muted' : 'default'} />
  </button>
{/snippet}

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    padding: calc(var(--sp-4) + env(safe-area-inset-top)) var(--gutter) var(--sp-5);
  }
  .head {
    margin-bottom: var(--sp-2);
  }
  .small {
    font-size: var(--fs-callout);
  }
  .center {
    text-align: center;
  }
  .salary-form {
    display: grid;
    gap: var(--sp-3);
    margin-top: var(--sp-4);
  }
  .summary {
    display: grid;
    gap: var(--sp-1);
    padding: var(--sp-5);
    border-radius: var(--r-lg);
    background: var(--hero-bg);
    box-shadow: var(--shadow-1), var(--card-ring);
  }
  .op {
    display: inline-block;
    width: 1.1em;
    color: var(--text-3);
  }
  .sum-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .sum-row.total {
    margin-top: var(--sp-2);
    padding-top: var(--sp-2);
    border-top: 1px solid var(--hairline-strong);
    color: var(--positive);
    font-weight: var(--fw-bold);
    align-items: center;
  }
  .note {
    padding: 0 var(--sp-1);
  }
  .eyebrow {
    text-transform: uppercase;
    letter-spacing: 0.06em;
    font-weight: var(--fw-bold);
    margin-bottom: var(--sp-1);
  }
  .flabel {
    margin-top: var(--sp-4);
    font-size: var(--fs-caption);
    font-weight: var(--fw-bold);
    color: var(--text-3);
  }
  .balances {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: var(--sp-3);
    margin-top: var(--sp-2);
  }
  .hint {
    margin-top: var(--sp-2);
  }
  .surplus-card {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    width: 100%;
    padding: var(--sp-4);
    border-radius: var(--r-lg);
    background: var(--surface);
    box-shadow: var(--shadow-1), var(--card-ring);
    text-align: left;
  }
  .surplus-card :global(.chev) {
    color: var(--text-3);
  }
  .block {
    display: block;
    font-weight: var(--fw-regular);
  }
  .share + .share {
    margin-top: var(--sp-3);
    padding-top: var(--sp-3);
    border-top: 1px solid var(--hairline);
  }
  .share {
    display: grid;
    gap: var(--sp-2);
  }
  .locked {
    display: flex;
    gap: var(--sp-2);
    align-items: flex-start;
    margin-bottom: var(--sp-2);
  }
  .sr-only-sentence {
    margin-top: var(--sp-2);
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    width: 100%;
    min-height: 52px;
    text-align: left;
  }
  .line + .line {
    border-top: 1px solid var(--hairline);
  }
  .lname {
    flex: 1;
    font-weight: var(--fw-medium);
  }
  .check.ok .lname {
    color: var(--text-3);
    text-decoration: line-through;
  }
  .topup.warn {
    color: var(--warning, var(--text-2));
    font-weight: var(--fw-medium);
  }
  .topup {
    display: block;
    font-size: var(--fs-caption);
    font-weight: var(--fw-regular);
    color: var(--text-3);
    text-decoration: none;
    font-variant-numeric: tabular-nums;
  }
  .check {
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
    touch-action: manipulation;
  }
  .check[aria-disabled='true'] {
    cursor: default;
  }
  .tick {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    box-shadow: inset 0 0 0 2px var(--hairline-strong);
    transition: background-color var(--dur-base);
  }
  .tick.on {
    background: var(--accent);
    color: var(--on-accent);
    box-shadow: none;
  }
  .line :global(.lock) {
    color: var(--text-3);
    flex: none;
  }
  .btn-row {
    margin-top: var(--sp-3);
  }
  .dl + .dl {
    margin-top: var(--sp-3);
    padding-top: var(--sp-3);
    border-top: 1px solid var(--hairline);
  }
  .dl-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--sp-3);
  }
  .bar {
    height: 6px;
    margin: var(--sp-2) 0 var(--sp-1);
    border-radius: 3px;
    background: var(--surface-2);
    box-shadow: inset 0 0 0 1px var(--hairline);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--positive);
  }
  .dl-nums {
    display: flex;
    justify-content: space-between;
    gap: var(--sp-3);
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .backup {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
  }
  .grow {
    flex: 1;
  }
</style>
