import { useEffect, useMemo, useRef, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, type Chart, type ChartOptions, type Plugin, type ScriptableLineSegmentContext } from 'chart.js';
import { buildApiUrl } from '../../context/AuthContext';
import { classifyPremiumLink } from './premiumChartSegments';
import { LiveValue } from '../terminal/LiveValue';
import { PanelSkeleton } from '../terminal/TerminalUI';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend);
type Point = { time: number; bucket: number; spot: number; ce: number | null; pe: number | null; combined: number | null; ce_average: number | null; pe_average: number | null; ce_change: number | null; pe_change: number | null; combined_change: number | null; ce_pct: number | null; pe_pct: number | null; combined_pct: number | null; ce_strikes: number[]; pe_strikes: number[]; missing_ce: number[]; missing_pe: number[]; segment: number };
type Response = { ready: boolean; message?: string; recovery?: string; series?: Point[]; latest?: Point; expiry?: string; session?: string; basket_changes?: number; opening_atm?: number; current_atm?: number; coverage?: {first: number; observed_minutes: number; elapsed_minutes: number; partial: boolean}; freshness?: {age_seconds: number; stale: boolean; individual_quote_age_known: boolean} };
type Metadata = { expiries: string[]; strikes: Record<string, number[]> };
const field = 'bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100';
const fmt = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const signed = (n: number | null | undefined, suffix = '') => n == null || !Number.isFinite(n) ? '—' : `${n > 0 ? '+' : ''}${fmt(n)}${suffix}`;
const changeColor = (n: number | null | undefined) => n == null || n === 0 ? 'text-slate-400' : n > 0 ? 'text-emerald-400' : 'text-rose-400';
const ageLabel = (seconds: number) => seconds < 60 ? `${seconds}s ago` : seconds < 3600 ? `${Math.floor(seconds / 60)}m ago` : seconds < 86400 ? `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ago` : `${Math.floor(seconds / 86400)}d ago`;
const clock = (n?: number) => n ? new Date(n * 1000).toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata', hour12: false}) : '—';
const isoExpiry = (s: string) => { const m = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(s); if (!m) return s; const month = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase()); return month < 0 ? s : `${m[3]}-${String(month+1).padStart(2,'0')}-${m[1]}`; };

export default function PremiumDecayPanel({ index, expiry, liveTimestamp }: {index: string; expiry: string; liveTimestamp: string}) {
  const [meta, setMeta] = useState<Metadata>({expiries: [], strikes: {}});
  const [mode, setMode] = useState('current'), [width, setWidth] = useState(5), [center, setCenter] = useState('');
  const [ce, setCE] = useState<number[]>([]), [pe, setPE] = useState<number[]>([]);
  const [timeframe, setTimeframe] = useState(1), [baseline, setBaseline] = useState('first'), [overlay, setOverlay] = useState(false);
  const [view, setView] = useState<Response | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const [cursor, setCursor] = useState<number | null>(null);
  const [chartView, setChartView] = useState<'change' | 'total' | 'combined' | 'all'>('change');
  const [pointSpacing, setPointSpacing] = useState(14);
  const [connectGaps, setConnectGaps] = useState(true);
  const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({});
  const cursorRef = useRef<number | null>(null);
  const chartRefs = useRef<Array<Chart<'line'> | null>>([]);
  const chartScrollRefs = useRef<Array<HTMLDivElement | null>>([]);
  const chartScrollOffset = useRef(0);
  const leftAxisRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const rightAxisRefs = useRef<Array<HTMLCanvasElement | null>>([]);
  const selectedExpiry = isoExpiry(expiry);
  const strikes = meta.strikes[selectedExpiry] || [];
  useEffect(() => { setCE([]); setPE([]); setCenter(''); setView(null); }, [index, expiry]);
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    async function loadFilters() {
      try {
        const response = await fetch(`${buildApiUrl('/api/premium-decay/filters')}?index=${encodeURIComponent(index)}`, {signal: controller.signal});
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) setMeta(data);
      } catch { if (!controller.signal.aborted) setMeta({expiries: [], strikes: {}}); }
      if (!controller.signal.aborted) timer = setTimeout(loadFilters, 15000);
    }
    loadFilters();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [index, liveTimestamp]);
  const query = useMemo(() => new URLSearchParams({ index, expiry: selectedExpiry, mode, range: String(width), center, ce: ce.join(','), pe: pe.join(','), timeframe: String(timeframe), baseline }).toString(), [index, selectedExpiry, mode, width, center, ce, pe, timeframe, baseline]);
  useEffect(() => { setView(null); setLoading(true); setCursor(null); cursorRef.current = null; }, [query]);
  useEffect(() => {
    if (!selectedExpiry || (mode === 'fixed' && !center)) { setView(null); setLoading(false); return; }
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    setError('');
    async function load() {
      try {
        const res = await fetch(`${buildApiUrl('/api/premium-decay/history')}?${query}`, {signal: controller.signal});
        const data = await res.json(); if (!res.ok) throw new Error(data.error || 'Unable to load premium data');
        if (!controller.signal.aborted) { setView(data); setError(''); setLoading(false); }
      } catch (e) { if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : 'Unable to load premium data'); setLoading(false); } }
      if (!controller.signal.aborted) timer = setTimeout(load, 15000);
    }
    load(); return () => { controller.abort(); clearTimeout(timer); };
  }, [query, liveTimestamp]);
  const {rows, gapSummary} = useMemo(() => {
    const out: Array<Point | null> = [];
    let missingIntervals = 0, basketChanges = 0, incompleteCalls = 0, incompletePuts = 0, baselinePending = 0;
    (view?.series || []).forEach((p, i, a) => {
      if (i) {
        const gap = Math.min(375, Math.max(0, Math.round((p.bucket - a[i-1].bucket) / (timeframe*60)) - 1));
        missingIntervals += gap;
        for (let n = 0; n < gap; n++) out.push(null);
        if (p.segment !== a[i-1].segment) { basketChanges++; if (!gap) out.push(null); }
      }
      if (p.missing_ce?.length) incompleteCalls++;
      if (p.missing_pe?.length) incompletePuts++;
      if ((p.ce != null && p.ce_change == null) || (p.pe != null && p.pe_change == null)) baselinePending++;
      out.push(p);
    });
    return {rows: out, gapSummary: {missingIntervals, basketChanges, incompleteCalls, incompletePuts, baselinePending}};
  }, [view, timeframe]);
  const labels = rows.map(p => p ? clock(p.time).slice(0,5) : '');
  const active = cursor == null ? view?.latest : rows[cursor] || undefined;
  const paintAxis = (chart: Chart<'line'>, canvas: HTMLCanvasElement | null, scaleName: string, side: 'left' | 'right') => {
    if (!canvas) return;
    const ratio = chart.currentDevicePixelRatio || 1, width = 68, height = chart.height;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    }
    canvas.style.width = `${width}px`; canvas.style.height = `${height}px`;
    const ctx = canvas.getContext('2d'), scale = chart.scales[scaleName];
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!scale) return;
    const top = Math.max(0, chart.chartArea.top - 9), bottom = Math.min(height, chart.chartArea.bottom + 9);
    ctx.fillStyle = '#020617'; ctx.fillRect(0, top, width, bottom - top);
    ctx.font = '11px system-ui, sans-serif'; ctx.fillStyle = side === 'right' ? '#fbbf24' : '#94a3b8';
    ctx.textBaseline = 'middle'; ctx.textAlign = side === 'left' ? 'right' : 'left';
    scale.ticks.forEach((tick, i) => { const y = scale.getPixelForTick(i); if (Number.isFinite(y)) ctx.fillText(Array.isArray(tick.label) ? tick.label.join(' ') : String(tick.label ?? tick.value), side === 'left' ? width - 7 : 7, y); });
    ctx.save(); ctx.translate(side === 'left' ? 10 : width-10, height / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText(side === 'left' ? 'Premium points' : 'Underlying', 0, 0); ctx.restore();
  };
  const crosshair: Plugin<'line'> = { id: 'premium-shared-crosshair', afterDatasetsDraw(chart) {
    const i = cursorRef.current;
    if (i == null || !chart.scales.x || i >= labels.length) return;
    const x = chart.scales.x.getPixelForValue(i); const ctx = chart.ctx;
    ctx.save(); ctx.strokeStyle = '#94a3b8'; ctx.setLineDash([4,4]); ctx.beginPath(); ctx.moveTo(x, chart.chartArea.top); ctx.lineTo(x, chart.chartArea.bottom); ctx.stroke(); ctx.restore();
  }};
  const options: ChartOptions<'line'> = { responsive: true, maintainAspectRatio: false, animation: false, normalized: true,
    interaction: {mode: 'index', intersect: false}, plugins: {legend: {display: false}, tooltip: {enabled: true, mode: 'index', intersect: false, callbacks: {title: items => { const point = rows[items[0]?.dataIndex]; return point ? `${clock(point.time)} IST` : ''; }}}},
    onHover: (_event, elements) => { const next = elements[0]?.index ?? null; if (next === cursorRef.current) return; cursorRef.current = next; setCursor(next); chartRefs.current.forEach(c => c?.draw()); },
    scales: {x: {ticks: {color: '#94a3b8', maxTicksLimit: Math.max(8, Math.min(36, Math.ceil(rows.length / 12)))}, grid: {color: '#1e293b'}}, y: {ticks: {color: '#94a3b8'}, grid: {color: '#1e293b'}}, ...(overlay ? {spot: {position: 'right', ticks: {color: '#fbbf24'}, grid: {drawOnChartArea: false}}} : {})} };
  const renderChart = (title: string, description: string, keys: Array<keyof Point>, slot: number) => {
    const names: Record<string,string> = {ce_change:'Call change', pe_change:'Put change', ce:'Call premium', pe:'Put premium', combined:'Combined premium'};
    const colors: Record<string,string> = {ce_change:'#38bdf8', pe_change:'#fb923c', ce:'#38bdf8', pe:'#fb923c', combined:'#a78bfa'};
    const datasets = keys.map(k => {
      // Chart.js invokes segment callbacks for the skipped null points too.
      // Find the actual observations on each side before classifying the link.
      const endpoints = (ctx: ScriptableLineSegmentContext) => classifyPremiumLink(rows, k, ctx.p0DataIndex, ctx.p1DataIndex);
      return {label: names[k], data: rows.map(p => p ? p[k] as number | null : null), borderColor: colors[k], backgroundColor: colors[k], pointRadius: 0, borderWidth: 2, spanGaps: connectGaps, hidden: !!hiddenSeries[`${slot}:${String(k)}`], segment: {
        borderDash: (ctx: ScriptableLineSegmentContext) => {const link = endpoints(ctx); return link.gap || link.basketChange ? [5, 5] : [];},
        borderColor: (ctx: ScriptableLineSegmentContext) => slot === 0 && endpoints(ctx).basketChange ? 'transparent' : colors[k],
      }};
    });
    if (overlay) datasets.push({label: 'Underlying', data: rows.map(p => p?.spot ?? null), borderColor: '#fbbf24', backgroundColor: '#fbbf24', pointRadius: 0, borderWidth: 2, spanGaps: false, hidden: !!hiddenSeries[`${slot}:spot`], segment: {borderDash: () => [], borderColor: () => '#fbbf24'}, ...{yAxisID:'spot'}});
    const chartOptions: ChartOptions<'line'> = {...options, scales: {...options.scales, y: {ticks: {color: '#94a3b8'}, grid: {color: ctx => slot === 0 && ctx.tick.value === 0 ? '#94a3b8' : '#1e293b'}, title: {display: true, text: 'Premium points', color: '#94a3b8'}, ...(slot === 0 ? {beginAtZero: true} : {})}}};
    const pinnedAxes: Plugin<'line'> = {id: `premium-pinned-axes-${slot}`, afterDraw(chart) {paintAxis(chart, leftAxisRefs.current[slot], 'y', 'left'); paintAxis(chart, rightAxisRefs.current[slot], 'spot', 'right');}};
    const legendButton = (key: string, label: string, color: string) => {const id = `${slot}:${key}`, visible = !hiddenSeries[id]; return <button key={id} type="button" aria-pressed={visible} onClick={() => setHiddenSeries(prev => ({...prev, [id]: !prev[id]}))} className={`flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-slate-800 ${visible ? 'text-slate-300' : 'text-slate-500 line-through'}`}><span className="h-2.5 w-2.5 rounded-sm" style={{backgroundColor: color}}/>{label}</button>;};
    return <div className="rounded-lg border border-slate-800 bg-slate-950 p-4"><div className="mb-3"><h4 className="text-sm font-bold text-slate-100">{title}</h4><p className="mt-1 text-xs text-slate-400">{description}</p><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Toggle chart lines">{keys.map(k => legendButton(String(k), names[k], colors[k]))}{overlay && legendButton('spot', 'Underlying · right axis', '#fbbf24')}</div></div><div className="relative"><canvas aria-hidden="true" ref={el => {leftAxisRefs.current[slot] = el;}} className="absolute left-0 top-0 z-10 pointer-events-none"/>{overlay && <canvas aria-hidden="true" ref={el => {rightAxisRefs.current[slot] = el;}} className="absolute right-0 top-0 z-10 pointer-events-none"/>}<div className="overflow-x-scroll overscroll-x-contain" tabIndex={0} role="region" aria-label={`${title}, scroll horizontally to view the session`} ref={el => {chartScrollRefs.current[slot] = el; if (el && Math.abs(el.scrollLeft-chartScrollOffset.current) > 1) el.scrollLeft = chartScrollOffset.current;}} onScroll={e => {const left = e.currentTarget.scrollLeft; chartScrollOffset.current = left; chartScrollRefs.current.forEach(other => {if (other && other !== e.currentTarget && Math.abs(other.scrollLeft-left) > 1) other.scrollLeft = left;});}}><div className={chartView === 'all' ? 'h-72' : 'h-80 sm:h-[26rem]'} style={{width: Math.max(900, rows.length * pointSpacing + 160), minWidth: '100%'}}><Line ref={c => { chartRefs.current[slot] = c ?? null; }} data={{labels, datasets}} options={chartOptions} plugins={[crosshair, pinnedAxes]}/></div></div></div></div>;
  };
  const latest = view?.latest;
  const summary = [
    {label: 'Call premium', value: latest?.ce, change: latest?.ce_change, percent: latest?.ce_pct, color: 'text-sky-400'},
    {label: 'Put premium', value: latest?.pe, change: latest?.pe_change, percent: latest?.pe_pct, color: 'text-orange-400'},
    {label: 'Combined premium', value: latest?.combined, change: latest?.combined_change, percent: latest?.combined_pct, color: 'text-violet-400'},
  ];
  return <section className="terminal-surface p-4 space-y-4" aria-label="Premium Decay Analysis">
    <header><h2 className="text-lg font-bold text-white">Premium Decay Analysis</h2><p className="text-xs text-slate-400">{index} · expiry {expiry || '—'} · uses index and expiry selected above</p></header>
    <p className="text-xs text-amber-300">Premium changes also reflect price movement and implied volatility; they are not pure theta decay. Snapshots are sampled; individual last-trade ages are unavailable.</p>
    <div className="flex flex-wrap items-end gap-3 text-xs text-slate-400">
      <label>Basket mode<br/><select className={field} value={mode} onChange={e => setMode(e.target.value)}><option value="current">Current ATM · same strikes across session</option><option value="rolling">Historical rolling ATM · resets on change</option><option value="opening">ATM · fixed first observation</option><option value="fixed">Fixed strike range</option><option value="custom">Custom CE / PE</option></select></label>
      {mode !== 'custom' && <label>Strikes either side<br/><select className={field} value={width} onChange={e => setWidth(Number(e.target.value))}>{Array.from({length: 31}, (_,i) => <option key={i}>{i}</option>)}</select></label>}
      {mode === 'fixed' && <label>Center strike<br/><select className={field} value={center} onChange={e => setCenter(e.target.value)}><option value="">Select strike</option>{strikes.map(s => <option key={s} value={s}>{s}</option>)}</select></label>}
      <label>Timeframe<br/><select className={field} value={timeframe} onChange={e => setTimeframe(Number(e.target.value))}>{[1,3,5,15,60].map(n => <option key={n} value={n}>{n === 60 ? '1 hour' : `${n} min`}</option>)}</select></label>
      <label>Baseline<br/><select className={field} value={baseline} onChange={e => setBaseline(e.target.value)}><option value="first">First valid observation</option><option value="minute_close">First completed minute close</option></select></label>
      <label className="flex items-center gap-2 pb-1"><input type="checkbox" checked={overlay} onChange={e => setOverlay(e.target.checked)}/>Underlying overlay</label>
      <label className="flex items-center gap-2 pb-1"><input type="checkbox" checked={connectGaps} onChange={e => setConnectGaps(e.target.checked)}/>Connect missing observations with dashes</label>
    </div>
    {mode === 'current' && <p className="text-xs text-slate-400">The chart compares the contracts around the latest observed ATM across the session. Earlier values are recalculated if the current ATM changes; this is retrospective analysis.</p>}
    {mode === 'custom' && <div className="flex gap-4 flex-wrap">{(['CE','PE'] as const).map(side => <label key={side} className="text-xs text-slate-400">{side} contracts · hold Ctrl to select multiple<br/><select multiple className={`${field} mt-1 min-w-36 h-28`} value={(side === 'CE' ? ce : pe).map(String)} onChange={e => (side === 'CE' ? setCE : setPE)(Array.from(e.target.selectedOptions, o => Number(o.value)))}>{strikes.map(s => <option key={s} value={s}>{s} {side}</option>)}</select></label>)}</div>}
    {loading && <PanelSkeleton label="Loading premium observations" />}
    {error && <p className="text-sm text-rose-400">{error}</p>}
    {!loading && !error && !view?.ready && <p className="text-sm text-slate-400">{view?.message || 'Select an available expiry and basket to begin.'}</p>}
    {view?.ready && <><div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-400"><span>Last observation: <strong className="text-slate-200">{clock(view.latest?.time)} IST</strong></span><span className={view.freshness?.stale ? 'text-amber-400' : 'text-emerald-400'}>{view.freshness?.stale ? 'Not live' : 'Current snapshot'}{view.freshness ? ` · ${ageLabel(view.freshness.age_seconds)}` : ''}</span><span>{view.coverage?.observed_minutes} of {view.coverage?.elapsed_minutes} elapsed minutes observed</span><span>{view.coverage?.partial ? `Partial data · first observation ${clock(view.coverage.first)} IST` : 'Session coverage observed'}</span></div>
      {view.recovery === 'loading' && <p className="text-xs text-slate-400">Recovering earlier saved snapshots…</p>}
      {view.recovery === 'unavailable' && <p className="text-xs text-amber-300">Saved snapshots could not be loaded; showing observations available in memory.</p>}
      {((view.latest?.missing_ce.length || 0) > 0 || (view.latest?.missing_pe.length || 0) > 0) && <p className="text-xs text-amber-300">Latest snapshot is missing CE: {view.latest?.missing_ce.join(', ') || 'none'}; PE: {view.latest?.missing_pe.join(', ') || 'none'}. Totals for an incomplete side are unavailable.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-100">Last observed premiums <span className="font-normal text-slate-400">· points</span></h3><span className="text-xs text-slate-400">Change vs {baseline === 'first' ? 'first valid observation' : 'first completed minute'}{mode === 'rolling' ? ' of current basket' : ''}</span></div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">{summary.map(item => <div key={item.label} className="terminal-surface terminal-card p-4"><div className={`text-xs font-semibold ${item.color}`}>{item.label}</div><LiveValue value={item.value} format={fmt} className="text-2xl font-bold text-white mt-1"/><div className={`text-sm font-mono font-semibold mt-2 tabular-nums ${changeColor(item.change)}`}>{signed(item.change)} <span className="font-normal">({signed(item.percent, '%')})</span></div><div className="text-xs text-slate-500 mt-1">change from baseline</div></div>)}</div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3"><div><h3 className="text-sm font-bold text-slate-100">Explore the session</h3><p className="text-xs text-slate-400 mt-1">Hover over a chart or choose a time to inspect values. Gaps show missing observations or basket changes.</p></div><div className="flex flex-wrap gap-1 rounded-lg bg-slate-950 p-1" role="group" aria-label="Premium chart view">{([['change','Premium change'],['total','Total premium'],['combined','Combined'],['all','Show all']] as const).map(([key,label]) => <button key={key} type="button" aria-pressed={chartView === key} onClick={() => setChartView(key)} className={`rounded-md px-3 py-2 text-xs font-semibold ${chartView === key ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}>{label}</button>)}</div></div>
      <div className="rounded-lg border border-amber-900/60 bg-amber-950/20 px-3 py-2 text-xs text-amber-200"><strong>Data coverage:</strong> {gapSummary.missingIntervals} missing {timeframe === 60 ? '1-hour' : `${timeframe}-minute`} intervals; {gapSummary.incompleteCalls} observations with missing call quotes; {gapSummary.incompletePuts} with missing put quotes; {gapSummary.basketChanges} basket changes.{gapSummary.baselinePending > 0 && ` ${gapSummary.baselinePending} observations are waiting for a baseline.`} Dashed lines indicate missing observations or a basket change; intermediate prices are not estimated. Change charts reset and break when the basket changes.</div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400"><span>Scroll sideways to explore the session</span><button type="button" className={field} onClick={() => {const el = chartScrollRefs.current.find(Boolean); if (el) el.scrollBy({left: -Math.max(300, el.clientWidth * .7), behavior: 'smooth'});}}>← Earlier</button><button type="button" className={field} onClick={() => {const el = chartScrollRefs.current.find(Boolean); if (el) el.scrollBy({left: Math.max(300, el.clientWidth * .7), behavior: 'smooth'});}}>Later →</button><button type="button" className={field} disabled={pointSpacing <= 6} onClick={() => setPointSpacing(n => Math.max(6, n-4))} aria-label="Reduce chart spacing">−</button><span>Chart spacing</span><button type="button" className={field} disabled={pointSpacing >= 30} onClick={() => setPointSpacing(n => Math.min(30, n+4))} aria-label="Increase chart spacing">+</button></div>
      <div className="flex flex-wrap items-end gap-3"><label className="text-xs text-slate-400">Inspect time<br/><select className={`${field} mt-1 min-w-36`} value={cursor ?? ''} onChange={e => { const i = e.target.value === '' ? null : Number(e.target.value); cursorRef.current = i; setCursor(i); chartRefs.current.forEach(c => c?.draw()); }}><option value="">Latest observation</option>{rows.map((p,i) => p && <option value={i} key={`${p.time}-${i}`}>{clock(p.time)} IST{p.segment > 1 ? ` · basket ${p.segment}` : ''}</option>)}</select></label><div className="text-xs text-slate-400 pb-1">{cursor == null ? 'Latest observation' : 'Selected observation'}: <strong className="text-slate-200">{clock(active?.time)} IST</strong></div></div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs"><div className="rounded-lg bg-slate-800/60 p-3"><span className="text-sky-400 font-semibold">Calls</span><div className="text-slate-100 font-bold mt-1 tabular-nums">{fmt(active?.ce)}</div><div className={changeColor(active?.ce_change)}>{signed(active?.ce_change)} vs baseline</div></div><div className="rounded-lg bg-slate-800/60 p-3"><span className="text-orange-400 font-semibold">Puts</span><div className="text-slate-100 font-bold mt-1 tabular-nums">{fmt(active?.pe)}</div><div className={changeColor(active?.pe_change)}>{signed(active?.pe_change)} vs baseline</div></div><div className="rounded-lg bg-slate-800/60 p-3"><span className="text-violet-400 font-semibold">Combined</span><div className="text-slate-100 font-bold mt-1 tabular-nums">{fmt(active?.combined)}</div><div className={changeColor(active?.combined_change)}>{signed(active?.combined_change)} vs baseline</div></div><div className="rounded-lg bg-slate-800/60 p-3"><span className="text-amber-400 font-semibold">Underlying</span><div className="text-slate-100 font-bold mt-1 tabular-nums">{fmt(active?.spot)}</div><div className="text-slate-400">index value</div></div></div>
      <div className="space-y-3" onMouseLeave={() => {cursorRef.current = null; setCursor(null); chartRefs.current.forEach(c => c?.draw());}}>{(chartView === 'change' || chartView === 'all') && renderChart('Call vs put premium change', 'Movement from the selected baseline. The zero line is the baseline.', ['ce_change','pe_change'], 0)}{(chartView === 'total' || chartView === 'all') && renderChart('Total premium', 'The sum of the selected call and put premiums, shown separately.', ['ce','pe'], 1)}{(chartView === 'combined' || chartView === 'all') && renderChart('Combined premium', 'Call premium plus put premium for the selected basket.', ['combined'], 2)}</div>
      <details className="rounded-lg border border-slate-800 px-3 py-2 text-xs text-slate-400"><summary className="cursor-pointer font-semibold text-slate-300">Basket details · {latest?.ce_strikes.length ?? 0} calls · {latest?.pe_strikes.length ?? 0} puts</summary><div className="mt-2 space-y-1 break-words"><p>First observed ATM: {view.opening_atm} · Basket changes: {view.basket_changes}. Each rolling basket has its own baseline.</p><p>Calls: {(active?.ce_strikes || []).join(', ') || '—'}</p><p>Puts: {(active?.pe_strikes || []).join(', ') || '—'}</p><p>Average call premium: {fmt(active?.ce_average)} · Average put premium: {fmt(active?.pe_average)}</p></div></details></>}
  </section>;
}
