"use client";

import { useActionState, useDeferredValue, useId, useMemo, useState } from "react";
import { deleteScenario, saveScenario, type ScenarioState } from "@/app/scenarios/actions";
import { amortise, formatRate, parseRate } from "@/domain/loan";
import {
  CHANGE_KINDS,
  HORIZONS,
  changeProblem,
  project,
  simulate,
  summarize,
  type Baseline,
  type Change,
  type ChangeKind,
} from "@/domain/scenario";
import { shiftMonth } from "@/domain/budgets";
import { monthLabel } from "@/lib/chart-scale";
import { formatAmount, parseAmount, toDecimalString, type CurrencyCode } from "@/lib/money";
import { FanChart } from "./charts/fan-chart";
import { ChartCard } from "./charts/shared";

const BASELINE_COLOR = "var(--viz-series-1)";
const SCENARIO_COLOR = "var(--viz-series-2)";
const RUNS = 500;

interface Props {
  baseline: Baseline;
  scenario: { id: string; name: string; horizonMonths: number; changes: Change[] };
  canWrite: boolean;
}

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900";
const label = "block text-xs font-medium text-neutral-500";

const snapshot = (name: string, horizon: number, changes: readonly Change[]) => JSON.stringify({ name, horizon, changes });

/**
 * The scenario editor. The engine is pure TypeScript, so every edit is
 * re-projected and re-simulated right here, without a round trip; saving
 * sends the result to the server, which validates it all again.
 */
export function ScenarioWorkbench({ baseline, scenario, canWrite }: Props) {
  const currency = baseline.currency;
  const [name, setName] = useState(scenario.name);
  const [horizon, setHorizon] = useState(scenario.horizonMonths);
  const [changes, setChanges] = useState<Change[]>(scenario.changes);
  const [newKind, setNewKind] = useState<ChangeKind>("loan");
  const [state, save, saving] = useActionState<ScenarioState, FormData>(saveScenario, {});

  // Compared with what the server has; after a save, refresh() brings the new props.
  // The server trims the name, so compare trimmed.
  const dirty = snapshot(name.trim(), horizon, changes) !== snapshot(scenario.name, scenario.horizonMonths, scenario.changes);

  const problems = new Map(changes.map((c) => [c.id, changeProblem(c)]));
  const valid = changes.filter((c) => problems.get(c.id) === null);

  // Simulation is the slow part (500 runs); let typing stay responsive while it catches up.
  const deferred = useDeferredValue(valid);
  const result = useMemo(() => {
    const base = project(baseline, [], horizon);
    const scen = project(baseline, deferred, horizon);
    return {
      base,
      scen,
      baseSummary: summarize(base),
      scenSummary: summarize(scen),
      baseSim: simulate(baseline, [], horizon, RUNS),
      scenSim: simulate(baseline, deferred, horizon, RUNS),
    };
  }, [baseline, deferred, horizon]);
  const stale = deferred !== valid;

  const update = (id: string, patch: Partial<Change>) => setChanges((cs) => cs.map((c) => (c.id === id ? ({ ...c, ...patch } as Change) : c)));
  const remove = (id: string) => setChanges((cs) => cs.filter((c) => c.id !== id));
  const add = () => setChanges((cs) => [...cs, blankChange(newKind, baseline)]);

  const { baseSummary: b, scenSummary: s } = result;
  const fmt = (v: number) => formatAmount(v, currency);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-64 flex-1">
          <label htmlFor="scenario-name" className={label}>
            Scenario name
          </label>
          <input id="scenario-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} disabled={!canWrite} className={`${input} text-base font-medium`} />
        </div>
        <div>
          <label htmlFor="scenario-horizon" className={label}>
            Look ahead
          </label>
          <select id="scenario-horizon" value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className={input}>
            {HORIZONS.map((h) => (
              <option key={h} value={h}>
                {h % 12 === 0 ? `${h / 12} year${h === 12 ? "" : "s"}` : `${h} months`}
              </option>
            ))}
          </select>
        </div>
      </div>

      <section aria-label="Outcome" className={`grid gap-4 sm:grid-cols-2 lg:grid-cols-4 transition-opacity ${stale ? "opacity-60" : ""}`}>
        <Tile
          title={`Net worth in ${monthLabel(result.scen.rows.at(-1)!.month, true)}`}
          value={fmt(s.endNetWorth)}
          delta={s.endNetWorth - b.endNetWorth}
          currency={currency}
          note={`Without changes: ${fmt(b.endNetWorth)}`}
        />
        <Tile
          title="Lowest cash"
          value={fmt(s.lowestCash)}
          tone={s.lowestCash < 0 ? "bad" : undefined}
          delta={s.lowestCash - b.lowestCash}
          currency={currency}
          note={`in ${monthLabel(s.lowestMonth, true)}`}
        />
        <Tile
          title="Chance of running short"
          value={pct(result.scenSim.shortfallChance)}
          tone={result.scenSim.shortfallChance >= 0.2 ? "bad" : result.scenSim.shortfallChance > 0 ? "warn" : undefined}
          note={
            s.firstShortfall
              ? `Expected to go below zero in ${monthLabel(s.firstShortfall, true)}`
              : `Without changes: ${pct(result.baseSim.shortfallChance)}, from ${RUNS} simulated futures`
          }
        />
        <Tile title="Interest paid" value={fmt(s.totalInterest)} note={s.totalInterest > 0 ? "on loans in this scenario, over this period" : "No new loans"} />
      </section>

      <ChartCard
        title="Cash you can spend"
        subtitle="Checking, savings, cash and cards together. Lines are the expected path; shading is where 8 in 10 simulated futures land."
        table={<ProjectionTable baseline={result.baseSim.bands} scenario={result.scenSim.bands} currency={currency} />}
      >
        <FanChart
          currency={currency}
          ariaLabel={`Projected cash over ${horizon} months, with and without the scenario's changes`}
          series={[
            { name: "Without changes", color: BASELINE_COLOR, points: result.baseSim.bands },
            { name: name.trim() || "This scenario", color: SCENARIO_COLOR, points: result.scenSim.bands },
          ]}
        />
      </ChartCard>

      <section aria-label="Changes" className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Changes</h2>
        {changes.length === 0 && (
          <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700">
            No changes yet, so this is your current path. Add one below to see what it does.
          </p>
        )}
        <ul className="space-y-3">
          {changes.map((c, i) => (
            <li key={c.id} className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800" aria-label={`Change ${i + 1}: ${CHANGE_KINDS[c.kind]}`}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">{CHANGE_KINDS[c.kind]}</h3>
                <button type="button" onClick={() => remove(c.id)} className="text-sm text-red-700 hover:underline dark:text-red-400">
                  Remove
                </button>
              </div>
              <ChangeEditor change={c} baseline={baseline} onChange={(patch) => update(c.id, patch)} />
              {problems.get(c.id) && (
                <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
                  {problems.get(c.id)}
                </p>
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="new-change-kind" className="sr-only">
            Kind of change
          </label>
          <select id="new-change-kind" value={newKind} onChange={(e) => setNewKind(e.target.value as ChangeKind)} className={`${input} w-auto`}>
            {(Object.keys(CHANGE_KINDS) as ChangeKind[]).map((k) => (
              <option key={k} value={k} disabled={(k === "adjust_schedule" || k === "pause_schedule") && baseline.schedules.length === 0}>
                {CHANGE_KINDS[k]}
              </option>
            ))}
          </select>
          <button type="button" onClick={add} disabled={changes.length >= 30} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-900">
            Add change
          </button>
        </div>
      </section>

      {canWrite ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
          <form action={save}>
            <input type="hidden" name="id" value={scenario.id} />
            <input type="hidden" name="name" value={name} />
            <input type="hidden" name="horizon" value={horizon} />
            <input type="hidden" name="changes" value={JSON.stringify(changes)} />
            <button
              type="submit"
              disabled={saving || !dirty}
              className="rounded-md bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300"
            >
              {saving ? "Saving…" : "Save scenario"}
            </button>
          </form>
          {dirty && !saving && <span className="text-sm text-amber-700 dark:text-amber-400">Unsaved changes</span>}
          {state.error && (
            <span role="alert" className="text-sm text-red-700 dark:text-red-400">
              {state.error}
            </span>
          )}
          {state.savedAt && !dirty && !state.error && <span className="text-sm text-emerald-700 dark:text-emerald-400">Scenario saved.</span>}
          <form
            action={deleteScenario}
            className="ml-auto"
            onSubmit={(e) => {
              if (!window.confirm(`Delete "${scenario.name}"? This can't be undone.`)) e.preventDefault();
            }}
          >
            <input type="hidden" name="id" value={scenario.id} />
            <button type="submit" className="text-sm text-red-700 hover:underline dark:text-red-400">
              Delete scenario
            </button>
          </form>
        </div>
      ) : (
        <p className="text-sm text-neutral-500">You can try changes here, but only owners and editors can save them.</p>
      )}
    </div>
  );
}

const pct = (p: number) => (p === 0 ? "0%" : p < 0.01 ? "under 1%" : `${Math.round(p * 100)}%`);

function Tile({
  title,
  value,
  note,
  delta,
  currency,
  tone,
}: {
  title: string;
  value: string;
  note?: string;
  delta?: number;
  currency?: CurrencyCode;
  tone?: "bad" | "warn";
}) {
  const toneClass = tone === "bad" ? "text-red-700 dark:text-red-400" : tone === "warn" ? "text-amber-700 dark:text-amber-400" : "";
  return (
    <div className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="text-xs font-medium text-neutral-500">{title}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${toneClass}`}>{value}</div>
      {delta !== undefined && currency && delta !== 0 && (
        <div className={`text-sm tabular-nums ${delta < 0 ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
          {formatAmount(delta, currency, { signDisplay: "always" })} vs. no changes
        </div>
      )}
      {note && <div className="mt-1 text-xs text-neutral-500">{note}</div>}
    </div>
  );
}

function ProjectionTable({
  baseline,
  scenario,
  currency,
}: {
  baseline: { month: string; p50: number }[];
  scenario: { month: string; p10: number; p50: number; p90: number }[];
  currency: CurrencyCode;
}) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-neutral-500">
        <tr>
          <th className="py-1 pr-4 font-medium">Month</th>
          <th className="py-1 pr-4 text-right font-medium">Without changes</th>
          <th className="py-1 pr-4 text-right font-medium">Scenario, expected</th>
          <th className="py-1 text-right font-medium">Scenario, likely range</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {scenario.map((row, i) => (
          <tr key={row.month} className="border-t border-neutral-200 dark:border-neutral-800">
            <td className="py-1 pr-4">{monthLabel(row.month, true)}</td>
            <td className="py-1 pr-4 text-right">{formatAmount(baseline[i].p50, currency)}</td>
            <td className="py-1 pr-4 text-right">{formatAmount(row.p50, currency)}</td>
            <td className="py-1 text-right">
              {formatAmount(row.p10, currency)} – {formatAmount(row.p90, currency)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------- Editing one change ---------- */

function newId(): string {
  return `chg_${crypto.randomUUID()}`;
}

/** A sensible starting point for each kind, fitted to this household. */
export function blankChange(kind: ChangeKind, baseline: Baseline): Change {
  const start = baseline.startMonth;
  const firstSchedule = baseline.schedules[0]?.id ?? "";
  switch (kind) {
    case "loan":
      return { id: newId(), kind, label: "New loan", principal: 10_000_00, aprBps: 800, termMonths: 48, startMonth: start, purchase: 10_000_00 };
    case "adjust_schedule":
      return { id: newId(), kind, scheduleId: firstSchedule, percent: 5, startMonth: start };
    case "pause_schedule":
      return { id: newId(), kind, scheduleId: firstSchedule, startMonth: start, endMonth: shiftMonth(start, 2) };
    case "category_change":
      return { id: newId(), kind, categoryId: baseline.categories[0]?.id ?? "", percent: -10, startMonth: start };
    case "recurring":
      return { id: newId(), kind, label: "New monthly cost", startMonth: start, endMonth: null, monthlyAmount: -100_00 };
    case "one_off":
      return { id: newId(), kind, label: "One-off cost", month: start, amount: -500_00 };
  }
}

function ChangeEditor({ change: c, baseline, onChange }: { change: Change; baseline: Baseline; onChange: (patch: Partial<Change>) => void }) {
  const currency = baseline.currency;
  const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-4";
  switch (c.kind) {
    case "loan": {
      const terms = { principal: c.principal, aprBps: c.aprBps, termMonths: c.termMonths };
      let preview: string | null = null;
      try {
        const a = amortise(terms);
        preview = `${formatAmount(a.payment, currency)} a month from ${monthLabel(shiftMonth(c.startMonth, 1), true)}, ${formatAmount(a.totalInterest, currency)} interest in total`;
      } catch {
        preview = null;
      }
      return (
        <div className="space-y-3">
          <div className={grid}>
            <Text label="Name" value={c.label} onChange={(label) => onChange({ label })} />
            <Amount label="Borrow" currency={currency} value={c.principal} onChange={(principal) => onChange({ principal })} />
            <Rate value={c.aprBps} onChange={(aprBps) => onChange({ aprBps })} />
            <Int label="Term (months)" value={c.termMonths} min={1} max={600} onChange={(termMonths) => onChange({ termMonths })} />
            <Amount label="Spend on purchase" currency={currency} value={c.purchase} onChange={(purchase) => onChange({ purchase })} hint="Price of what you buy; 0 if the money stays in the bank" />
            <Month label="Starts" value={c.startMonth} min={baseline.startMonth} onChange={(m) => onChange({ startMonth: m ?? "" })} required />
          </div>
          {preview && <p className="text-sm text-neutral-600 dark:text-neutral-400">{preview}</p>}
        </div>
      );
    }
    case "adjust_schedule":
      return (
        <div className={grid}>
          <Schedule baseline={baseline} value={c.scheduleId} onChange={(scheduleId) => onChange({ scheduleId })} />
          <Int label="Change (%)" value={c.percent} min={-100} max={1000} onChange={(percent) => onChange({ percent })} />
          <Month label="From" value={c.startMonth} min={baseline.startMonth} onChange={(m) => onChange({ startMonth: m ?? "" })} required />
        </div>
      );
    case "pause_schedule":
      return (
        <div className={grid}>
          <Schedule baseline={baseline} value={c.scheduleId} onChange={(scheduleId) => onChange({ scheduleId })} />
          <Month label="Stops from" value={c.startMonth} min={baseline.startMonth} onChange={(m) => onChange({ startMonth: m ?? "" })} required />
          <Month label="Back in (blank: never)" value={c.endMonth ? shiftMonth(c.endMonth, 1) : null} min={c.startMonth} onChange={(m) => onChange({ endMonth: m ? shiftMonth(m, -1) : null })} />
        </div>
      );
    case "category_change":
      return (
        <div className={grid}>
          <Select
            label="Spending on"
            value={c.categoryId}
            onChange={(categoryId) => onChange({ categoryId })}
            options={baseline.categories.map((cat) => ({ value: cat.id, label: `${cat.name} (${formatAmount(cat.mean, currency)}/mo)` }))}
          />
          <Int label="Change (%)" value={c.percent} min={-100} max={1000} onChange={(percent) => onChange({ percent })} />
          <Month label="From" value={c.startMonth} min={baseline.startMonth} onChange={(m) => onChange({ startMonth: m ?? "" })} required />
        </div>
      );
    case "recurring":
      return (
        <div className={grid}>
          <Text label="Name" value={c.label} onChange={(label) => onChange({ label })} />
          <Signed label="Each month" currency={currency} value={c.monthlyAmount} onChange={(monthlyAmount) => onChange({ monthlyAmount })} />
          <Month label="From" value={c.startMonth} min={baseline.startMonth} onChange={(m) => onChange({ startMonth: m ?? "" })} required />
          <Month label="Until (blank: no end)" value={c.endMonth} min={c.startMonth} onChange={(endMonth) => onChange({ endMonth })} />
        </div>
      );
    case "one_off":
      return (
        <div className={grid}>
          <Text label="Name" value={c.label} onChange={(label) => onChange({ label })} />
          <Signed label="Amount" currency={currency} value={c.amount} onChange={(amount) => onChange({ amount })} />
          <Month label="When" value={c.month} min={baseline.startMonth} onChange={(month) => onChange({ month: month ?? "" })} required />
        </div>
      );
  }
}

/* ---------- Fields ---------- */

/** Stable across server render and hydration, unlike a random id. */
function useFieldId(name: string): string {
  return `${useId()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

function Text({ label: text, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useFieldId(text);
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      <input id={id} value={value} maxLength={80} onChange={(e) => onChange(e.target.value)} className={input} />
    </div>
  );
}

/**
 * A money field that keeps what was typed. An unreadable amount is passed up
 * as NaN, which the change's own validation reports.
 */
function Amount({ label: text, value, currency, onChange, hint }: { label: string; value: number; currency: CurrencyCode; onChange: (v: number) => void; hint?: string }) {
  const id = useFieldId(text);
  const [raw, setRaw] = useState(() => (Number.isFinite(value) ? toDecimalString(Math.abs(value), currency) : ""));
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      <input
        id={id}
        inputMode="decimal"
        value={raw}
        title={hint}
        onChange={(e) => {
          setRaw(e.target.value);
          const parsed = parseAmount(e.target.value, currency);
          onChange(parsed === null || parsed < 0 ? NaN : parsed);
        }}
        className={`${input} text-right tabular-nums`}
      />
    </div>
  );
}

/** An amount with a direction: money in (positive) or money out (negative). */
function Signed({ label: text, value, currency, onChange }: { label: string; value: number; currency: CurrencyCode; onChange: (v: number) => void }) {
  const id = useFieldId(`${text}-dir`);
  const [sign, setSign] = useState<1 | -1>(value > 0 ? 1 : -1);
  const [abs, setAbs] = useState(Math.abs(value));
  return (
    <div className="grid grid-cols-[auto_1fr] items-end gap-2">
      <div>
        <label htmlFor={id} className={label}>
          Direction
        </label>
        <select
          id={id}
          value={sign}
          onChange={(e) => {
            const s = Number(e.target.value) as 1 | -1;
            setSign(s);
            onChange(s * abs);
          }}
          className={input}
        >
          <option value={-1}>Money out</option>
          <option value={1}>Money in</option>
        </select>
      </div>
      <Amount
        label={text}
        currency={currency}
        value={Math.abs(value)}
        onChange={(v) => {
          setAbs(v);
          onChange(sign * v);
        }}
      />
    </div>
  );
}

function Rate({ value, onChange }: { value: number; onChange: (bps: number) => void }) {
  const id = useFieldId("rate");
  const [raw, setRaw] = useState(() => formatRate(value).replace("%", ""));
  return (
    <div>
      <label htmlFor={id} className={label}>
        Interest rate (APR %)
      </label>
      <input
        id={id}
        inputMode="decimal"
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          onChange(parseRate(e.target.value) ?? NaN);
        }}
        className={`${input} text-right tabular-nums`}
      />
    </div>
  );
}

function Int({ label: text, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const id = useFieldId(text);
  const [raw, setRaw] = useState(() => (Number.isFinite(value) ? String(value) : ""));
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      <input
        id={id}
        type="number"
        step={1}
        min={min}
        max={max}
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          const n = Number(e.target.value);
          onChange(e.target.value.trim() !== "" && Number.isInteger(n) ? n : NaN);
        }}
        className={`${input} text-right tabular-nums`}
      />
    </div>
  );
}

function Month({
  label: text,
  value,
  min,
  onChange,
  required = false,
}: {
  label: string;
  value: string | null;
  min?: string;
  onChange: (v: string | null) => void;
  required?: boolean;
}) {
  const id = useFieldId(text);
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      <input id={id} type="month" value={value ?? ""} min={min} required={required} onChange={(e) => onChange(e.target.value || null)} className={input} />
    </div>
  );
}

function Select({ label: text, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const id = useFieldId(text);
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={input}>
        {!options.some((o) => o.value === value) && <option value={value}>Choose…</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function Schedule({ baseline, value, onChange }: { baseline: Baseline; value: string; onChange: (v: string) => void }) {
  return (
    <Select
      label="Bill or paycheck"
      value={value}
      onChange={onChange}
      options={baseline.schedules.map((s) => ({ value: s.id, label: `${s.name} (${formatAmount(s.amount, baseline.currency, { signDisplay: "always" })})` }))}
    />
  );
}
