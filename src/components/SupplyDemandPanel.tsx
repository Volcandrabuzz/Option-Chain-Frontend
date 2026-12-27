import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { buildApiUrl } from '../context/AuthContext';
import SupplyDemandChart from './SupplyDemandChart';
import { interval, money, stamp, status, type Appearance, type Candle, type Zone } from './supplyDemandView';

const frames = [1, 5, 15, 30, 45, 60, 120, 180, 240, 1440, 10080];
const numeric = [
  ['atr_length', 'ATR length', 14, 2, undefined, 1], ['base_max', 'Max base candles', 3, 1, 6, 1],
  ['base_mult', 'Base body × ATR', 0.5, 0.1, undefined, 0.1],
  ['departure_mult', 'Departure body × ATR', 1.5, 0.5, undefined, 0.1],
  ['max_base_range', 'Max base range / ATR (0 = off)', 0, 0, undefined, 0.1],
  ['buffer_ticks', 'Breach buffer (ticks)', 0, 0, undefined, 1],
  ['per_side', 'Zones per side per interval', 20, 1, 100, 1],
  ['max_active', 'Max active zones', 240, 1, 250, 1], ['max_history', 'Max historical zones', 100, 0, 200, 1],
] as const;
const toggles = [
  ['require_breakout', 'Require close outside base'], ['flip_supply', 'Flip broken supply to demand'],
  ['flip_demand', 'Flip broken demand to supply'], ['keep_broken', 'Keep invalidated zones'],
] as const;
type View = { ready: boolean; message?: string; data_source?: string; candles: Candle[]; active: Zone[]; history: Zone[]; counts: Record<string, number> };
const field = 'rounded border border-gray-600 bg-gray-900 px-2 py-1 text-gray-100';
const defaultLook: Appearance = { supply: '#ef4444', demand: '#22c55e', testedAlpha: 90, labels: true, borders: false };

export default function SupplyDemandPanel({symbol}: {symbol: string}) {
  const [enabled, setEnabled] = useState(true);
  const [frame, setFrame] = useState(5);
  const [sources, setSources] = useState([15, 60, 240]);
  const [useChart, setUseChart] = useState(true);
  const [params, setParams] = useState('');
  const [look, setLook] = useState(defaultLook);
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [response, setResponse] = useState<{ key: string; view: View } | null>(null);
  const [error, setError] = useState('');
  const query = new URLSearchParams(params);
  Object.entries({ symbol, frame: String(frame), sources: sources.join(','), use_chart: String(useChart) })
    .forEach(([key, value]) => query.set(key, value));
  const key = query.toString();
  const view = response?.key === key ? response.view : null;
  const zones = useMemo(() => view?.ready ? [...view.history, ...view.active] : [], [view]);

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
        if (!controller.signal.aborted) { setResponse({ key, view: next }); setError(''); }
      } catch {
        if (!controller.signal.aborted) setError('Candle update unavailable. Retrying…');
      }
      if (!controller.signal.aborted) timer = setTimeout(load, 15000);
    }
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [enabled, key]);

  function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const next = new URLSearchParams();
    for (const [name] of numeric) next.set(name, String(form.get(name)));
    for (const [name] of toggles) next.set(name, String(form.has(name)));
    next.set('break_mode', String(form.get('break_mode')));
    setParams(next.toString());
    setLook({ supply: String(form.get('supply')), demand: String(form.get('demand')),
      testedAlpha: Number(form.get('testedAlpha')), labels: form.has('labels'), borders: form.has('borders') });
  }

  return <section className="space-y-3 rounded-xl bg-gray-800 p-4 text-sm text-gray-300" aria-label="Supply and demand">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold text-white">Supply &amp; Demand · {symbol}</h2>
      <label><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Show indicator</label>
    </div>
    <div hidden={!enabled} className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label>Chart interval <select className={field} value={frame} onChange={e => setFrame(Number(e.target.value))}>
          {frames.map(f => <option key={f} value={f}>{interval(f)}</option>)}
        </select></label>
        <label><input type="checkbox" checked={useChart} onChange={e => setUseChart(e.target.checked)} /> Use chart interval for zones</label>
      </div>
      <fieldset className="flex flex-wrap gap-x-3 gap-y-1">
        <legend className="mb-1 text-xs text-slate-400">Additional zone intervals</legend>
        {frames.map(f => <label key={f} className={f < frame ? 'opacity-40' : ''}>
          <input type="checkbox" checked={sources.includes(f)} disabled={f < frame} onChange={e => setSources(prev =>
            e.target.checked ? [...prev, f].sort((a, b) => a - b) : prev.filter(n => n !== f))} /> {interval(f)}
        </label>)}
      </fieldset>
      <details><summary className="cursor-pointer text-sky-300">Indicator settings</summary>
        <form className="mt-3 space-y-3" onSubmit={apply}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {numeric.map(([name, label, value, min, max, step]) => <label key={name} className="flex flex-col gap-1">
              {label}<input className={field} required type="number" {...{name, min, max, step}} defaultValue={value} /></label>)}
            <label className="flex flex-col gap-1">Invalidate using <select name="break_mode" className={field}>
              {['Wick', 'Body', 'Close'].map(mode => <option key={mode}>{mode}</option>)}</select></label>
          </div>
          <div className="flex flex-wrap gap-3">{toggles.map(([name, label]) => <label key={name}>
            <input type="checkbox" name={name} defaultChecked /> {label}</label>)}</div>
          <div className="flex flex-wrap items-center gap-3">
            <label>Supply <input type="color" name="supply" defaultValue={defaultLook.supply} /></label>
            <label>Demand <input type="color" name="demand" defaultValue={defaultLook.demand} /></label>
            <label>Tested transparency (%) <input className={field + ' w-16'} type="number" name="testedAlpha" required
              min={0} max={100} defaultValue={90} /></label>
            <label><input type="checkbox" name="labels" defaultChecked /> Zone labels</label>
            <label><input type="checkbox" name="borders" /> Zone borders</label>
          </div>
          <button className={field} type="submit">Apply settings</button>
        </form>
      </details>
      {error && <p role="status" className="text-amber-300">{error}</p>}
      {!view ? !error && <p role="status">Loading sampled candles…</p> : !view.ready ? <p>{view.message}</p> :
        !view.candles.length ? <p>Waiting for a completed {interval(frame)} candle.</p> : <>
          <SupplyDemandChart candles={view.candles} zones={zones} look={look} />
          <div className="flex flex-wrap items-center gap-3">
            <label>Zone list <select className={field} value={tab} onChange={e => setTab(e.target.value as typeof tab)}>
              <option value="active">Active ({view.active.length})</option>
              <option value="history">Invalidated ({view.history.length})</option>
            </select></label>
            <span className="text-xs text-slate-400">{view.data_source} sampled index OHLC · Confirmed candles · IST</span>
          </div>
          {view[tab].length ? <div className="overflow-auto max-h-64"><table className="w-full text-left text-xs tabular-nums">
            <thead className="sticky top-0 bg-gray-800"><tr>{['Zone', 'Interval', 'Price range', 'Status', 'Confirmed (IST)', 'First retest (IST)', 'Invalidated (IST)', 'Lineage']
              .map(label => <th className="p-2" key={label}>{label}</th>)}</tr></thead><tbody>
              {view[tab].slice().reverse().map(z => <tr className="border-t border-gray-700" key={z.zone_id}>
                <td className="p-2 font-semibold" style={{color: z.side === 'Supply' ? look.supply : look.demand}}>{z.side}</td>
                <td className="p-2">{interval(z.frame)}</td><td className="p-2 whitespace-nowrap">{money(z.bottom)} – {money(z.top)}</td>
                <td className="p-2">{status(z)}</td><td className="p-2 whitespace-nowrap">{stamp(z.confirmed)}</td>
                <td className="p-2 whitespace-nowrap">{z.first_retest_at != null ? stamp(z.first_retest_at) : '—'}</td>
                <td className="p-2 whitespace-nowrap">{z.end ? stamp(z.end) : '—'}</td>
                <td className="p-2">{z.zone_id && <details>
                  <summary className="cursor-pointer whitespace-nowrap">{z.flipped ? 'Flip ' + z.flip_count : 'Original zone'}</summary>
                  <dl className="mt-1 whitespace-nowrap"><dt>Zone ID</dt><dd>{z.zone_id}</dd>
                    {z.parent_zone_id && <><dt>Parent zone ID</dt><dd>{z.parent_zone_id}</dd>
                      <dt>Original zone ID</dt><dd>{z.original_zone_id}</dd></>}</dl>
                </details>}</td>
              </tr>)}</tbody></table></div> : <p>No {tab === 'active' ? 'active' : 'invalidated'} zones in the available history.</p>}
          <p className="text-xs text-slate-400">Completed candles by interval · {Object.entries(view.counts)
            .map(([f, n]) => interval(Number(f)) + ' ' + n).join(' · ')}</p>
        </>}
    </div>
  </section>;
}
