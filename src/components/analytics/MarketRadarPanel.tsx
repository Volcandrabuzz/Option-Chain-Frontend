import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { buildApiUrl } from '../../context/AuthContext';
import { PanelSkeleton } from '../terminal/TerminalUI';

type Side = 'CE' | 'PE';
type Evidence = {previous_oi: number | null; current_oi: number | null; oi_change: number | null; oi_percent: number | null; oi_baseline_time?: number; previous_premium: number | null; current_premium: number | null; premium_change: number | null; premium_percent: number | null; volume?: number; volume_change?: number; coverage: number; observation_count: number; baseline_time: number};
type RadarEvent = {id: string; type: string; index: string; expiry: string; strike: number | null; previous_strike?: number; side: Side | null; basket?: {ce: number[]; pe: number[]}; detected_at: number; last_seen: number; ended_at: number | null; window_minutes: number; severity: string; status: string; explanation: string; evidence: Evidence; freshness: {age_seconds: number; snapshot_stale: boolean; individual_quote_age_known: boolean}};
type EventResponse = {events: RadarEvent[]; freshness: {latest: number | null; age_seconds?: number | null; stale: boolean; individual_quote_age_known?: boolean}; thresholds: Record<string, number>; dropped_snapshots: number; recovery: string; notice: string};
type Cell = {oi: number | null; oi_change: number | null; ltp: number | null; volume_change: number | null};
type SeriesResponse = {ready: boolean; message?: string; recovery?: string; recovery_truncated?: boolean; timeframe?: number; atm_strike?: number; columns?: Array<{bucket: number; time: number; observed_minutes: number; expected_minutes: number; source: string}>; rows?: Array<{strike: number; CE: Cell[]; PE: Cell[]}>; freshness?: {latest: number; age_seconds: number; stale: boolean}; quality?: string};
const field = 'rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100';
const fmt = (n: number | null | undefined, digits = 0) => n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('en-IN', {minimumFractionDigits: digits, maximumFractionDigits: digits});
const delta = (n: number | null | undefined, digits = 0) => n == null || !Number.isFinite(n) ? '—' : `${n > 0 ? '+' : ''}${fmt(n, digits)}`;
const color = (n: number | null | undefined) => n == null || n === 0 ? 'text-slate-400' : n > 0 ? 'text-emerald-400' : 'text-rose-400';
const time = (n: number | null | undefined) => n ? new Date(n*1000).toLocaleTimeString('en-IN', {timeZone:'Asia/Kolkata',hour12:false}) : '—';
const name = (s: string) => s.replace(/^ce_/, 'Call ').replace(/^pe_/, 'Put ').replace(/_/g, ' ').replace(/\b\w/g, x => x.toUpperCase());
const normalizeExpiry = (s: string) => {const m = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(s); if (!m) return s; const i = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase()); return i < 0 ? s : `${m[3]}-${String(i+1).padStart(2,'0')}-${m[1]}`;};
const kinds = ['ce_oi_buildup','pe_oi_buildup','ce_oi_unwinding','pe_oi_unwinding','support_migration','resistance_migration','long_buildup','short_buildup','short_covering','long_unwinding','premium_expansion','premium_compression'];

export default function MarketRadarPanel({view, index, expiry, liveTimestamp, availableStrikes, onOpenStrike}: {view: 'chain' | 'events'; index: string; expiry: string; liveTimestamp: string; availableStrikes: number[]; onOpenStrike: (strike: number, side: Side) => void}) {
  const reducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(true), [mode, setMode] = useState<'atm'|'custom'>('atm');
  const [width, setWidth] = useState(5), [custom, setCustom] = useState<number[]>([]), [frame, setFrame] = useState(1), [limit, setLimit] = useState(10);
  const [kind, setKind] = useState('all'), [severity, setSeverity] = useState('all');
  const [side, setSide] = useState<Side>('CE'), [metric, setMetric] = useState<keyof Cell>('oi_change');
  const [selected, setSelected] = useState<{strike:number; side:Side; bucket:number} | null>(null);
  const [activeOnly, setActiveOnly] = useState(false);
  const [data, setData] = useState<{key: string; scope: string; events: EventResponse; series: SeriesResponse} | null>(null);
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const selectedExpiry = normalizeExpiry(expiry);
  useEffect(() => {setCustom([]); setSelected(null);}, [index, expiry]);
  const query = useMemo(() => new URLSearchParams({index, expiry:selectedExpiry, timeframe:String(frame), mode, range:String(width), strikes:custom.join(','), limit:String(limit)}).toString(), [index,selectedExpiry,frame,mode,width,custom,limit]);
  const eventQuery = useMemo(() => new URLSearchParams({index, expiry:selectedExpiry, type:kind, severity, limit:'100'}).toString(), [index,selectedExpiry,kind,severity]);
  const key = `${query}|${eventQuery}`;
  const scope = `${index}|${selectedExpiry}`;
  const current = data?.scope === scope ? data : null;
  const updating = !!current && current.key !== key;
  useEffect(() => {
    if (!expanded || !selectedExpiry) {setLoading(false); return;}
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    setLoading(true); setError('');
    async function load() {
      try {
        const [events, series] = await Promise.all([
          fetch(`${buildApiUrl('/api/market-radar/events')}?${eventQuery}`, {signal:controller.signal}),
          fetch(`${buildApiUrl('/api/market-radar/series')}?${query}`, {signal:controller.signal})
        ]);
        if (!events.ok || !series.ok) throw new Error('Unable to load market radar data.');
        const [e,s] = await Promise.all([events.json() as Promise<EventResponse>, series.json() as Promise<SeriesResponse>]);
        if (!controller.signal.aborted) {setData({key, scope, events:e, series:s}); setError(''); setLoading(false);}
      } catch (e) {if (!controller.signal.aborted) {setError(e instanceof Error ? e.message : 'Unable to load market radar.'); setLoading(false);}}
      if (!controller.signal.aborted) timer = setTimeout(load, 15000);
    }
    load(); return () => {controller.abort(); clearTimeout(timer);};
  }, [key,liveTimestamp,expanded]);
  const evt = current?.events, series = current?.series;
  const visibleEvents = (evt?.events || []).filter(e => !activeOnly || e.status === 'active');
  const metricLabels: Record<keyof Cell,string> = {oi_change:'OI change', oi:'Total OI', ltp:'LTP', volume_change:'Volume change'};
  const magnitudes = (series?.rows || []).flatMap(row => row[side].map(cell => Math.abs(cell[metric] ?? 0)));
  const maxMagnitude = Math.max(1, ...magnitudes);
  const selectedRow = series?.rows?.find(row => row.strike === selected?.strike);
  const selectedIndex = series?.columns?.findIndex(column => column.bucket === selected?.bucket) ?? -1;
  const selectedCell = selectedRow && selected && selectedIndex >= 0 ? selectedRow[selected.side][selectedIndex] : null;
  const heatColor = (value: number | null) => {
    if (value == null) return 'transparent';
    const intensity = 0.12 + Math.min(1, Math.abs(value) / maxMagnitude) * 0.62;
    if (metric === 'oi_change') return value === 0 ? 'rgba(100,116,139,.12)' : value > 0 ? `rgba(16,185,129,${intensity})` : `rgba(244,63,94,${intensity})`;
    return `rgba(14,165,233,${intensity})`;
  };
  return <section className="terminal-surface p-4 space-y-4" aria-label="Live OI Event Radar">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-bold text-white">{view === 'events' ? 'Live OI Event Radar' : 'Time-series OI heatmap'} <span className="text-xs text-cyan-400">Experimental</span></h2><p className="text-xs text-slate-400 mt-1">{index} · expiry {expiry || '—'} · use the index and expiry filters above</p></div><button type="button" className={field} onClick={() => setExpanded(!expanded)}>{expanded ? 'Hide view' : 'Show view'}</button></header>
    <AnimatePresence initial={false}>{expanded && <motion.div initial={reducedMotion ? false : {opacity:0,y:-4}} animate={{opacity:1,y:0}} exit={reducedMotion ? {} : {opacity:0,y:-4}} transition={{duration:.2}} className="space-y-4">{view === 'events' && <><p className="text-xs text-amber-300">Experimental thresholds are not statistically validated. OI and price patterns do not prove option writing or institutional activity; individual option last-trade ages are unavailable.</p><p className="text-xs text-slate-400">Events start when the radar is running. Saved snapshots can restore the time-series chain, but earlier alerts are not reconstructed.</p>
      </>}
      {loading && !current && <PanelSkeleton label="Loading radar observations" />}{error && <p className="text-sm text-rose-400">{error}</p>}
      {view === 'events' && evt && <><div className="flex flex-wrap gap-4 text-xs text-slate-400"><span>Last snapshot: {time(evt.freshness.latest)} IST</span><span className={evt.freshness.stale ? 'text-amber-400' : 'text-emerald-400'}>{evt.freshness.stale ? 'Snapshot stale or unavailable' : 'Snapshot current'}</span><span>Recovery: {evt.recovery}</span>{evt.dropped_snapshots > 0 && <span className="text-amber-400">{evt.dropped_snapshots} radar snapshots skipped</span>}</div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-400"><label>Event type<br/><select className={field} value={kind} onChange={e => setKind(e.target.value)}><option value="all">All types</option>{kinds.map(k => <option key={k} value={k}>{name(k)}</option>)}</select></label><label>Severity<br/><select className={field} value={severity} onChange={e => setSeverity(e.target.value)}><option value="all">All severities</option>{['low','medium','high'].map(s => <option key={s} value={s}>{name(s)}</option>)}</select></label><label className="flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={activeOnly} onChange={e => setActiveOnly(e.target.checked)}/>Active only</label></div>
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-white">Market events <span className="font-normal text-slate-400">· {visibleEvents.length} shown</span></h3><p className="text-xs text-slate-400 mt-1">OI and option-price movements for each detected window. Open a card for the evidence.</p></div></div>
          {updating ? <p className="text-xs text-slate-400 mt-3">Updating the selected filters…</p> : visibleEvents.length === 0 ? <p className="text-xs text-slate-400 mt-3">No qualifying events for this selection. Fresh observations and a valid baseline are needed.</p> : <div className="mt-3 grid grid-cols-1 xl:grid-cols-2 gap-3 max-h-[65vh] overflow-y-auto">{visibleEvents.map(e => <details key={e.id} className="rounded-xl border border-slate-700 bg-slate-900 overflow-hidden"><summary className="cursor-pointer list-none p-4 hover:bg-slate-800"><div className="flex flex-wrap items-center justify-between gap-2"><div><strong className="text-sm text-white">{name(e.type)}</strong><span className="ml-2 text-sm font-bold text-cyan-300">{e.strike == null ? 'Premium basket' : `${fmt(e.strike)} ${e.side || ''}`}</span></div><span className="text-xs text-slate-400">{time(e.detected_at)} IST · {e.window_minutes} min</span></div><div className="grid grid-cols-2 gap-3 mt-3"><div className="rounded-lg bg-slate-950 px-3 py-2"><span className="text-xs text-slate-400">OI change</span><div className={`font-bold tabular-nums ${color(e.evidence.oi_change)}`}>{delta(e.evidence.oi_change)} <span className="text-xs">({delta(e.evidence.oi_percent,2)}%)</span></div></div><div className="rounded-lg bg-slate-950 px-3 py-2"><span className="text-xs text-slate-400">Option premium change</span><div className={`font-bold tabular-nums ${color(e.evidence.premium_change)}`}>{delta(e.evidence.premium_change,2)} <span className="text-xs">({delta(e.evidence.premium_percent,2)}%)</span></div></div></div><div className="mt-3 flex gap-3 text-xs"><span className={e.severity === 'high' ? 'text-rose-300' : e.severity === 'medium' ? 'text-amber-300' : 'text-cyan-300'}>{name(e.severity)} severity</span><span className="text-slate-400">{name(e.status)}</span><span className="ml-auto text-cyan-300">View evidence ↓</span></div></summary><div className="space-y-2 border-t border-slate-700 p-4 text-xs text-slate-300"><p>{e.explanation}</p><p>OI: {fmt(e.evidence.previous_oi)} → {fmt(e.evidence.current_oi)} · Premium: {fmt(e.evidence.previous_premium,2)} → {fmt(e.evidence.current_premium,2)}</p><p>Window begins {time(e.evidence.baseline_time)} IST{e.evidence.oi_baseline_time != null && e.evidence.oi_baseline_time !== e.evidence.baseline_time ? ` · OI baseline ${time(e.evidence.oi_baseline_time)} IST` : ''} · {e.evidence.observation_count} observations · coverage {fmt(e.evidence.coverage*100,0)}% · snapshot {e.freshness.snapshot_stale ? 'stale' : 'current'}; individual quote age unknown.</p>{e.basket && <p className="break-words">Fixed basket · Calls {e.basket.ce.join(', ')} · Puts {e.basket.pe.join(', ')}</p>}{e.strike != null && e.side && <button type="button" className={field} onClick={() => onOpenStrike(e.strike!,e.side!)}>Open {fmt(e.strike)} {e.side} strike analysis</button>}</div></details>)}</div>}
        </div>
        <p className="text-xs text-slate-500">For basket events, OI is summed across the selected contracts. Its baseline snapshot can differ from the sampled premium baseline; the API includes both times.</p><details className="text-xs text-slate-400"><summary className="cursor-pointer text-slate-300">Experimental threshold settings</summary><p className="mt-2">Set RADAR_&lt;SETTING&gt; environment variables and restart the backend. Settings apply centrally to all users.</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{Object.entries(evt.thresholds).map(([k,v]) => <span key={k}>{k.replace(/_/g,' ')}: {v}</span>)}</div></details></>}
      {view === 'chain' && <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-3"><div><h3 className="text-sm font-bold text-white">Time-series option chain</h3><p className="text-xs text-slate-400 mt-1">Δ OI compares actual consecutive interval observations. Incremental volume is shown only when available and monotonic; dashes mean unavailable.</p></div>
        <div className="flex flex-wrap items-end gap-3 text-xs text-slate-400"><label>Strikes<br/><select className={field} value={mode} onChange={e => setMode(e.target.value as 'atm'|'custom')}><option value="atm">ATM range</option><option value="custom">Custom strikes</option></select></label>{mode === 'atm' ? <label>Either side of ATM<br/><select className={field} value={width} onChange={e => setWidth(Number(e.target.value))}>{Array.from({length:21},(_,i) => <option key={i} value={i}>{i}</option>)}</select></label> : <label>Hold Ctrl to select strikes<br/><select multiple className={`${field} h-24 min-w-32`} value={custom.map(String)} onChange={e => setCustom(Array.from(e.target.selectedOptions,o => Number(o.value)))}>{availableStrikes.map(s => <option value={s} key={s}>{s}</option>)}</select></label>}<label>Interval<br/><select className={field} value={frame} onChange={e => setFrame(Number(e.target.value))}>{[1,3,5,15,60].map(n => <option value={n} key={n}>{n===60?'1 hour':`${n} min`}</option>)}</select></label><label>Timestamps<br/><select className={field} value={limit} onChange={e => setLimit(Number(e.target.value))}>{[5,10,20,50,100].map(n => <option value={n} key={n}>{n}</option>)}</select></label></div>
        {!selectedExpiry && <p className="text-xs text-slate-400">Select an expiry above.</p>}{updating && <p className="text-xs text-slate-400">Updating the selected filters…</p>}{!updating && series && !series.ready && <p className="text-xs text-slate-400">{series.message}</p>}{!updating && series?.recovery_truncated && <p className="text-xs text-amber-400">Archived observation recovery reached its limit; the displayed session may be incomplete.</p>}
        {!updating && series?.ready && <>
          <p className="text-xs text-slate-400">ATM {fmt(series.atm_strike)} · last {time(series.freshness?.latest)} IST · {series.freshness?.stale ? 'snapshot stale' : 'snapshot current'} · individual quote age unknown.</p>
          <div className="flex flex-wrap items-end gap-3 text-xs text-slate-400">
            <label>Option side<br/><select className={field} value={side} onChange={e => {setSide(e.target.value as Side); setSelected(null);}}><option value="CE">Calls (CE)</option><option value="PE">Puts (PE)</option></select></label>
            <div><span>Choose measure</span><div className="flex flex-wrap gap-1 mt-1" role="group" aria-label="Heatmap measure">{(Object.keys(metricLabels) as Array<keyof Cell>).map(key => <button type="button" key={key} aria-pressed={metric === key} onClick={() => setMetric(key)} className={`${field} ${metric === key ? "bg-blue-600 border-blue-500 text-white" : "hover:bg-slate-800"}`}>{metricLabels[key]}</button>)}</div></div>
            <span className="pb-2">{metric === 'oi_change' ? 'Green = addition · Red = reduction · darker = smaller' : 'Brighter blue = larger value'} · — = unavailable</span>
          </div>
          <div className="max-h-[65vh] overflow-auto rounded-lg border border-slate-800" role="region" tabIndex={0} aria-label="Time-series option chain heatmap, scroll horizontally and vertically">
            <table className="text-xs min-w-full border-collapse text-center"><thead className="sticky top-0 z-20 bg-slate-900"><tr><th className="sticky left-0 z-30 bg-slate-900 px-3 py-3 text-left">Strike</th>{series.columns?.map(c => <th className="min-w-28 px-2 py-2 text-slate-300" key={c.bucket}>{time(c.time)}<span className="block text-[10px] font-normal text-slate-500">{c.observed_minutes}/{c.expected_minutes} min</span></th>)}</tr></thead><tbody>
              {series.rows?.map(row => <tr className="border-t border-slate-800" key={row.strike}><th className="sticky left-0 z-10 bg-slate-950 px-3 py-2 text-left"><button type="button" className="text-cyan-300 hover:underline" onClick={() => onOpenStrike(row.strike,side)}>{fmt(row.strike)} {side}</button></th>{row[side].map((cell,i) => {const column = series.columns?.[i]; const value = cell[metric]; return <td key={column?.bucket ?? i} className="p-0.5"><button type="button" className="w-full rounded px-2 py-3 font-semibold tabular-nums hover:ring-2 hover:ring-cyan-300 focus:ring-2 focus:ring-cyan-300" style={{backgroundColor:heatColor(value)}} onClick={() => column && setSelected({strike:row.strike,side,bucket:column.bucket})} aria-label={`${fmt(row.strike)} ${side}, ${time(column?.time)}, ${metricLabels[metric]} ${metric === 'oi_change' ? delta(value) : fmt(value, metric === 'ltp' ? 2 : 0)}`}>{metric === 'oi_change' ? delta(value) : fmt(value, metric === 'ltp' ? 2 : 0)}</button></td>;})}</tr>)}
            </tbody></table>
          </div>
          {selectedCell && selected && <div className="rounded-lg border border-cyan-900 bg-slate-900 p-3 text-xs text-slate-300 flex flex-wrap gap-x-5 gap-y-2"><strong className="text-white">{fmt(selected.strike)} {selected.side} · {time(series.columns?.[selectedIndex]?.time)} IST</strong><span>OI {fmt(selectedCell.oi)}</span><span className={color(selectedCell.oi_change)}>OI change {delta(selectedCell.oi_change)}</span><span>LTP {fmt(selectedCell.ltp,2)}</span><span>Volume change {fmt(selectedCell.volume_change)}</span><button type="button" className="text-cyan-300 underline" onClick={() => onOpenStrike(selected.strike,selected.side)}>Open strike analysis</button></div>}
          <p className="text-xs text-slate-500">Select a cell to inspect all values. Change compares observed interval closes; incomplete buckets are marked above each column.</p>
        </>}
      </div>}</motion.div>}</AnimatePresence>
  </section>;
}
