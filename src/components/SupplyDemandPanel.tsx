import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Clock, Eye, EyeOff, Sliders } from 'lucide-react';
import { buildApiUrl } from '../context/AuthContext';
import SupplyDemandChart from './SupplyDemandChart';
import { interval, money, stamp, status, type Appearance, type Candle, type Zone } from './supplyDemandView';

const frames = [1, 5, 15, 30, 45, 60, 120, 180, 240, 1440, 10080];
const numeric = [
  ['atr_length', 'ATR length', 14, 2, undefined, 1],
  ['base_max', 'Max base candles', 3, 1, 6, 1],
  ['base_mult', 'Base body × ATR', 0.5, 0.1, undefined, 0.1],
  ['departure_mult', 'Departure body × ATR', 1.5, 0.5, undefined, 0.1],
  ['max_base_range', 'Max base range / ATR (0 = off)', 0, 0, undefined, 0.1],
  ['buffer_ticks', 'Breach buffer (ticks)', 0, 0, undefined, 1],
  ['per_side', 'Zones per side per interval', 20, 1, 100, 1],
  ['max_active', 'Max active zones', 240, 1, 250, 1],
  ['max_history', 'Max historical zones', 100, 0, 200, 1],
] as const;
const toggles = [
  ['require_breakout', 'Require close outside base'],
  ['flip_supply', 'Flip broken supply to demand'],
  ['flip_demand', 'Flip broken demand to supply'],
  ['keep_broken', 'Keep invalidated zones'],
] as const;

type View = {
  archive?: { minutes: number; limit: number; first: number | null; last: number | null };
  ready: boolean;
  message?: string;
  data_source?: string;
  candles: Candle[];
  active: Zone[];
  history: Zone[];
  counts: Record<string, number>;
};

const field =
  'rounded-md border border-gray-700 bg-gray-900 px-2.5 py-1.5 text-xs text-gray-100 focus:border-blue-500 focus:outline-none';
const defaultLook: Appearance = {
  supply: '#ef4444',
  demand: '#22c55e',
  testedAlpha: 90,
  labels: true,
  borders: false,
};

export default function SupplyDemandPanel({ symbol }: { symbol: string }) {
  const [enabled, setEnabled] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [frame, setFrame] = useState(5);
  const [sources, setSources] = useState([15, 60, 240]);
  const [useChart, setUseChart] = useState(true);
  const [params, setParams] = useState('');
  const [look, setLook] = useState(defaultLook);
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [response, setResponse] = useState<{ key: string; view: View } | null>(null);
  const [error, setError] = useState('');

  const query = new URLSearchParams(params);
  Object.entries({ symbol, frame: String(frame), sources: sources.join(','), use_chart: String(useChart) }).forEach(
    ([key, value]) => query.set(key, value)
  );
  const key = query.toString();
  const view = response?.key === key ? response.view : null;
  const zones = useMemo(() => (view?.ready ? [...view.history, ...view.active] : []), [view]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setError('');
    async function load() {
      try {
        const result = await fetch(buildApiUrl('/api/supply-demand') + '?' + key, { signal: controller.signal });
        if (!result.ok) throw new Error(String(result.status));
        const next: View = await result.json();
        if (!controller.signal.aborted) {
          setResponse({ key, view: next });
          setError('');
        }
      } catch {
        if (!controller.signal.aborted) setError('Candle update unavailable. Retrying…');
      }
      if (!controller.signal.aborted) timer = setTimeout(load, 15000);
    }
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, key]);

  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const next = new URLSearchParams();
    for (const [name] of numeric) next.set(name, String(form.get(name)));
    for (const [name] of toggles) next.set(name, String(form.has(name)));
    next.set('break_mode', String(form.get('break_mode')));
    setParams(next.toString());
    setLook({
      supply: String(form.get('supply')),
      demand: String(form.get('demand')),
      testedAlpha: Number(form.get('testedAlpha')),
      labels: form.has('labels'),
      borders: form.has('borders'),
    });
    setShowSettings(false);
  }

  return (
    <section
      className="bg-gray-900 rounded-xl p-5 border border-gray-700/80 shadow-2xl space-y-4 mb-6"
      aria-label="Supply and demand"
    >
      {/* Header Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 ${
          enabled ? 'pb-3 border-b border-gray-700/80' : ''
        }`}
      >
        <div>
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <h2 className="text-base font-bold text-white tracking-wide">Supply &amp; Demand</h2>
            <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-orange-500/20 text-orange-400 border border-orange-500/30">
              {symbol}
            </span>
          </div>
          <p className="text-xs text-gray-400 mt-0.5">
            {(view?.data_source || 'NSE')} sampled index OHLC · Multi-timeframe zone tracker · IST
          </p>
        </div>

        <div className="flex items-center gap-2">
          {enabled && (
            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              aria-expanded={showSettings}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                showSettings
                  ? 'bg-blue-600/25 border-blue-500/50 text-blue-200'
                  : 'bg-gray-800 hover:bg-gray-700 text-gray-200 border-gray-600'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>Indicator Settings</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setEnabled((prev) => !prev)}
            aria-expanded={enabled}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition-colors ${
              enabled
                ? 'bg-gray-800 hover:bg-gray-700 text-gray-200 border-gray-600'
                : 'bg-blue-600 hover:bg-blue-500 text-white border-blue-500'
            }`}
          >
            {enabled ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{enabled ? 'Hide Indicator' : 'Show Indicator'}</span>
          </button>
        </div>
      </div>

      <div hidden={!enabled} className="space-y-4">
        {view?.archive && (
          <p className="text-xs text-gray-400">
            {view.archive.minutes.toLocaleString()} stored minute candles ·
            {' '}{view.archive.first ? 'Since ' + stamp(view.archive.first) + ' IST' : 'No history yet'} ·
            {' '}Limit {view.archive.limit.toLocaleString()} per index
          </p>
        )}
        {/* Timeframe & Zone Interval Toolbar */}
        <div className="rounded-lg border border-gray-800 bg-gray-950/70 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                Chart Interval
              </span>
              <div className="flex flex-wrap gap-1 rounded-lg bg-gray-900 p-1 border border-gray-800">
                {frames.map((f) => {
                  const active = frame === f;
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFrame(f)}
                      className={`px-2 py-0.5 rounded text-xs font-bold transition-colors ${
                        active ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {interval(f)}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setUseChart((prev) => !prev)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                useChart
                  ? 'bg-emerald-600/25 text-emerald-200 border-emerald-500/50'
                  : 'bg-gray-900 text-gray-400 border-gray-700 hover:text-gray-200'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${useChart ? 'bg-emerald-400' : 'bg-gray-600'}`}
              />
              <span>Use Chart Interval for Zones</span>
            </button>
          </div>

          <fieldset className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-800/80">
            <legend className="sr-only">Additional zone intervals</legend>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mr-1">
              HTF Overlays
            </span>
            {frames.map((f) => {
              const disabled = f < frame;
              const checked = sources.includes(f);
              return (
                <label
                  key={f}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer select-none transition-colors ${
                    disabled
                      ? 'opacity-35 cursor-not-allowed bg-gray-900/50 border-gray-800 text-gray-500'
                      : checked
                      ? 'bg-indigo-600/25 border-indigo-500/50 text-indigo-200'
                      : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-gray-200'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={checked}
                    disabled={disabled}
                    onChange={(e) =>
                      setSources((prev) =>
                        e.target.checked ? [...prev, f].sort((a, b) => a - b) : prev.filter((n) => n !== f)
                      )
                    }
                  />
                  {interval(f)}
                </label>
              );
            })}
          </fieldset>
        </div>

        {/* Collapsible Indicator Settings */}
        {showSettings && (
          <form
            className="rounded-lg border border-gray-700/80 bg-gray-950/90 p-4 space-y-4"
            onSubmit={apply}
          >
            <div className="flex items-center justify-between border-b border-gray-800 pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-gray-200">
                Zone Detection &amp; Appearance Parameters
              </span>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="text-xs text-gray-400 hover:text-white"
              >
                Close
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {numeric.map(([name, label, value, min, max, step]) => (
                <label key={name} className="flex flex-col gap-1 text-xs text-gray-400">
                  <span className="font-medium">{label}</span>
                  <input
                    className={field + ' font-mono'}
                    required
                    type="number"
                    {...{ name, min, max, step }}
                    defaultValue={value}
                  />
                </label>
              ))}
              <label className="flex flex-col gap-1 text-xs text-gray-400">
                <span className="font-medium">Invalidate using</span>
                <select name="break_mode" className={field}>
                  {['Wick', 'Body', 'Close'].map((mode) => (
                    <option key={mode}>{mode}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              {toggles.map(([name, label]) => (
                <label
                  key={name}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-gray-900 border border-gray-800 text-xs text-gray-300 cursor-pointer"
                >
                  <input type="checkbox" className="accent-blue-500 rounded" name={name} defaultChecked />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-800">
              <div className="flex flex-wrap items-center gap-4 text-xs text-gray-300">
                <label className="inline-flex items-center gap-2">
                  <span>Supply</span>
                  <input
                    type="color"
                    name="supply"
                    defaultValue={defaultLook.supply}
                    className="h-6 w-8 rounded bg-transparent border border-gray-700 cursor-pointer"
                  />
                </label>
                <label className="inline-flex items-center gap-2">
                  <span>Demand</span>
                  <input
                    type="color"
                    name="demand"
                    defaultValue={defaultLook.demand}
                    className="h-6 w-8 rounded bg-transparent border border-gray-700 cursor-pointer"
                  />
                </label>
                <label className="inline-flex items-center gap-2">
                  <span>Tested transparency (%)</span>
                  <input
                    className={field + ' w-16 font-mono'}
                    type="number"
                    name="testedAlpha"
                    required
                    min={0}
                    max={100}
                    defaultValue={90}
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" className="accent-blue-500" name="labels" defaultChecked />
                  <span>Zone labels</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" className="accent-blue-500" name="borders" />
                  <span>Zone borders</span>
                </label>
              </div>

              <button
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white shadow-sm transition-colors"
                type="submit"
              >
                Apply Settings
              </button>
            </div>
          </form>
        )}

        {error && (
          <div
            role="status"
            className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-300"
          >
            {error}
          </div>
        )}

        {!view ? (
          !error && (
            <div
              role="status"
              className="h-40 flex flex-col items-center justify-center rounded-lg border border-gray-800 bg-gray-950/60 text-xs text-gray-400"
            >
              <Clock className="w-5 h-5 mb-2 text-gray-500 animate-pulse" />
              <span>Loading sampled candles…</span>
            </div>
          )
        ) : !view.ready ? (
          <div className="h-40 flex flex-col items-center justify-center rounded-lg border border-dashed border-gray-800 bg-gray-950/60 text-xs text-gray-400">
            <Clock className="w-5 h-5 mb-2 text-gray-500 animate-pulse" />
            <span>{view.message}</span>
          </div>
        ) : !view.candles.length ? (
          <div className="h-44 flex flex-col items-center justify-center rounded-lg border border-dashed border-gray-800 bg-gray-950/60 text-gray-400">
            <Clock className="w-5 h-5 mb-2 text-gray-500 animate-pulse" />
            <p className="text-xs font-medium">
              Waiting for a completed {interval(frame)} candle…
            </p>
            <p className="text-[11px] text-gray-500 mt-0.5">
              Completed session candles render automatically as intervals close.
            </p>
          </div>
        ) : (
          <>
            <SupplyDemandChart candles={view.candles} zones={zones} look={look} />

            {/* Zone List Filter Tabs & Table */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="inline-flex rounded-lg bg-gray-950 p-0.5 border border-gray-800">
                <button
                  type="button"
                  onClick={() => setTab('active')}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                    tab === 'active' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  Active ({view.active.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('history')}
                  className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
                    tab === 'history' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-gray-200'
                  }`}
                >
                  Invalidated ({view.history.length})
                </button>
              </div>
              <span className="text-[11px] text-gray-400">
                {view.data_source} sampled index OHLC · Confirmed candles · IST
              </span>
            </div>

            {view[tab].length ? (
              <div className="overflow-auto max-h-64 rounded-lg border border-gray-800 bg-gray-950/70">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="sticky top-0 bg-gray-950 text-gray-300 border-b border-gray-800">
                    <tr>
                      {[
                        'Zone',
                        'Interval',
                        'Price range',
                        'Status',
                        'Confirmed (IST)',
                        'First retest (IST)',
                        'Invalidated (IST)',
                        'Lineage',
                      ].map((label) => (
                        <th className="px-3 py-2 font-semibold" key={label}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {view[tab]
                      .slice()
                      .reverse()
                      .map((z) => (
                        <tr
                          className="border-t border-gray-800/70 hover:bg-gray-900/60 transition-colors"
                          key={z.zone_id}
                        >
                          <td
                            className="px-3 py-2 font-bold"
                            style={{ color: z.side === 'Supply' ? look.supply : look.demand }}
                          >
                            {z.side}
                          </td>
                          <td className="px-3 py-2 font-mono">{interval(z.frame)}</td>
                          <td className="px-3 py-2 whitespace-nowrap font-mono text-gray-100">
                            {money(z.bottom)} – {money(z.top)}
                          </td>
                          <td className="px-3 py-2">{status(z)}</td>
                          <td className="px-3 py-2 whitespace-nowrap text-gray-300">
                            {stamp(z.confirmed)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-gray-400">
                            {z.first_retest_at != null ? stamp(z.first_retest_at) : '—'}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-gray-400">
                            {z.end ? stamp(z.end) : '—'}
                          </td>
                          <td className="px-3 py-2">
                            {z.zone_id && (
                              <details>
                                <summary className="cursor-pointer whitespace-nowrap text-sky-300">
                                  {z.flipped ? 'Flip ' + z.flip_count : 'Original zone'}
                                </summary>
                                <dl className="mt-1 whitespace-nowrap text-[11px] text-gray-400">
                                  <dt className="font-semibold">Zone ID</dt>
                                  <dd className="font-mono">{z.zone_id}</dd>
                                  {z.parent_zone_id && (
                                    <>
                                      <dt className="font-semibold mt-1">Parent zone ID</dt>
                                      <dd className="font-mono">{z.parent_zone_id}</dd>
                                      <dt className="font-semibold mt-1">Original zone ID</dt>
                                      <dd className="font-mono">{z.original_zone_id}</dd>
                                    </>
                                  )}
                                </dl>
                              </details>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-gray-800 bg-gray-950/50 py-6 text-center text-xs text-gray-500">
                No {tab === 'active' ? 'active' : 'invalidated'} zones in the available history.
              </div>
            )}

            <p className="text-[11px] text-gray-500 font-mono">
              Completed candles: {Object.entries(view.counts).map(([f, n]) => interval(Number(f)) + ' ' + n).join(' · ')}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
