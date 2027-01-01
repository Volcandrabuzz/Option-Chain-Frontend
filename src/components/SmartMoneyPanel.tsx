import { useEffect, useMemo, useState } from 'react';
import { buildApiUrl } from '../context/AuthContext';
import { motion } from 'framer-motion';

type Candle = { start: number; end: number; open: number; high: number; low: number; close: number };
type Zone = { id: string; kind: string; scope: string; direction: number; bottom: number; top: number; origin: number; confirmed_at: number; status: string; ended_at: number | null; atr_filter_complete?: boolean; coverage_uncertain?: boolean };
type Event = { type: string; confirmed_at: number; scope?: string; tag?: string | null; side?: string; price?: number; origin?: number; pivot_origin?: number; first_origin?: number; second_origin?: number; first_price?: number; direction?: number; zone?: Zone; coverage_uncertain?: boolean };
type Level = { high: number; low: number; high_origin: number; low_origin: number; coverage: string };
type Snapshot = { bars_processed: number; atr_ready: boolean; internal: { bias: number }; swing: { bias: number }; active_order_blocks: Record<string, Zone[]>; active_fvgs: Zone[]; previous_period_levels: Record<string, Level>; premium_discount: { premium: Band; equilibrium: Band; discount: Band } | null; trailing: { top: number | null; bottom: number | null; top_strength: string; bottom_strength: string } };
type Band = { bottom: number; top: number };
type StructureWarmup = { minimum: number; enough_bars: boolean; high_pivot: boolean; low_pivot: boolean; bias_initialized: boolean };
type View = { ready: boolean; message?: string; quality: string; gaps: number; persistence: string; market_status: string; last_sample: number; warmup_required: number; candles: Candle[]; events: Event[]; snapshot: Snapshot; archive: { minutes: number }; session_start: number; session_end: number; coverage: { observed_minutes: number; expected_so_far: number; session_minutes: number; missing_minutes: number }; missing_intervals: {start: number; end: number}[]; continuity_uncertain: boolean; warmup: { bars_processed: number; atr: { required: number; available: number; ready: boolean }; swing: StructureWarmup; internal: StructureWarmup; equal_levels_ready: boolean; volatility_filter: string } };
type Flags = Record<string, boolean>;
const initial: Flags = { internal: true, swing: true, BOS: true, CHoCH: true, points: false, ob: true, swingOb: false, equal: true, fvg: false, bands: false, levels: false, strength: false, bull: true, bear: true };
const labels: Record<string, string> = { internal: 'Internal', swing: 'Swing', BOS: 'BOS', CHoCH: 'CHoCH', points: 'HH/HL/LH/LL', ob: 'Internal OB', swingOb: 'Swing OB', equal: 'EQH/EQL', fvg: 'FVG', bands: 'Premium / discount', levels: 'Prior D/W/M', strength: 'Strong / weak', bull: 'Bullish', bear: 'Bearish' };
const field = 'rounded border border-gray-700 bg-gray-950 px-2 py-1 text-xs text-gray-200';
const stamp = (ms: number | null | undefined) => ms ? new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) : '—';
const bias = (n: number) => n > 0 ? 'Bullish' : n < 0 ? 'Bearish' : 'Neutral';

export default function SmartMoneyPanel({ symbol }: { symbol: string }) {
  const [frame, setFrame] = useState(5), [enabled, setEnabled] = useState(true);
  const [flags, setFlags] = useState<Flags>(initial), [response, setResponse] = useState<{key: string; data: View} | null>(null);
  const [error, setError] = useState(''), [settings, setSettings] = useState(false), [params, setParams] = useState('');
  const [highlight, setHighlight] = useState<string | null>(null);
  const [zoneFilter, setZoneFilter] = useState<'All' | 'Active' | 'Bull' | 'Bear'>('All');
  const key = new URLSearchParams(`symbol=${encodeURIComponent(symbol)}&timeframe=${frame}${params}`).toString();
  const view = response?.key === key ? response.data : null;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    setError('');
    async function refresh() {
      try {
        const res = await fetch(`${buildApiUrl('/api/smc/history')}?${key}`, { signal: controller.signal });
        if (!res.ok) throw new Error('request');
        const data = await res.json() as View;
        if (!controller.signal.aborted) { setResponse({ key, data }); setError(''); }
      } catch { if (!controller.signal.aborted) setError('Unable to load SMC data. Retrying…'); }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 15000);
    }
    refresh(); return () => { controller.abort(); clearTimeout(timer); };
  }, [key, enabled]);
  const zones = useMemo(() => {
    if (!view?.ready) return [];
    const map = new Map<string, Zone>();
    view.events.forEach(e => { if (e.zone) map.set(e.zone.id, { ...map.get(e.zone.id), ...e.zone }); });
    Object.values(view.snapshot.active_order_blocks).flat().concat(view.snapshot.active_fvgs).forEach(z => map.set(z.id, { ...map.get(z.id), ...z }));
    return [...map.values()].filter(z => (z.direction > 0 ? flags.bull : flags.bear) && (z.kind === 'fvg' ? flags.fvg : z.scope === 'internal' ? flags.ob : flags.swingOb));
  }, [view, flags]);
  function apply(form: HTMLFormElement) {
    const values = new FormData(form), q = new URLSearchParams();
    ['swing_length', 'internal_length', 'equal_length', 'atr_length', 'equal_threshold', 'mitigation', 'volatility_filter', 'fvg_auto_threshold', 'fvg_timeframe'].forEach(k => q.set(k, String(values.get(k))));
    setParams('&' + q.toString()); setSettings(false);
  }
  return <section className="terminal-surface p-5 space-y-4 mb-6" aria-label="Smart Money Concepts">
    <header className="flex flex-wrap justify-between gap-3 border-b border-gray-700 pb-3"><div><h2 className="text-base font-bold text-white">Smart Money Concepts · {symbol}</h2><p className="text-xs text-gray-400 mt-1">NSE spot · sampled OHLC · closed candles · IST</p></div><div className="flex gap-2"><button className={field} onClick={() => setSettings(!settings)}>Settings</button><button className={field} onClick={() => setEnabled(!enabled)}>{enabled ? 'Hide' : 'Show'} indicator</button></div></header>
    {enabled && <>
      <p className="text-xs text-amber-300">Sampled NSE prices are approximate; unsampled highs and lows are unavailable. Price patterns do not prove institutional activity.</p>
      <div className="flex flex-wrap gap-3 items-center text-xs text-gray-300"><label>Timeframe <select className={field} value={frame} onChange={e => { setFrame(Number(e.target.value)); setParams(''); }}>{[1,3,5,15,30,60].map(n => <option key={n} value={n}>{n === 60 ? '1h' : `${n}m`}</option>)}</select></label><span>Latest observed trading session</span></div>
      {settings && <form className="flex flex-wrap gap-3 rounded border border-gray-700 p-3" onSubmit={e => { e.preventDefault(); apply(e.currentTarget); }}>
        {([['swing_length',50,1,300],['internal_length',5,1,100],['equal_length',3,1,100],['atr_length',200,1,500],['equal_threshold',.1,0,.5]] as const).map(([name, val, min, max]) => <label className="text-xs text-gray-400" key={name}>{name.replace(/_/g, ' ')} <input className={`${field} w-20`} type="number" name={name} defaultValue={val} min={min} max={max} step={name === 'equal_threshold' ? .01 : 1} required /></label>)}
        <label className="text-xs text-gray-400">Mitigation <select className={field} name="mitigation"><option value="high_low">High / low</option><option value="close">Close</option></select></label><label className="text-xs text-gray-400">Volatility <select className={field} name="volatility_filter"><option value="atr">ATR</option><option value="cumulative_mean_range">Mean true range</option></select></label><label className="text-xs text-gray-400">FVG timeframe <select className={field} name="fvg_timeframe" defaultValue={frame}>{[1,3,5,15,30,60].filter(f => f >= frame && f % frame === 0).map(f => <option value={f} key={f}>{f} min</option>)}</select></label><label className="text-xs text-gray-400">FVG auto threshold <select className={field} name="fvg_auto_threshold"><option value="true">On</option><option value="false">Off</option></select></label><button className={field} type="submit">Apply</button>
      </form>}
      <fieldset className="flex flex-wrap gap-2"><legend className="sr-only">Visible SMC features</legend>{Object.keys(initial).map(k => <label key={k} className={`${field} cursor-pointer`}><input type="checkbox" checked={flags[k]} onChange={e => setFlags({...flags, [k]: e.target.checked})} /> {labels[k]}</label>)}</fieldset>
      {error && <p role="alert" className="text-red-300 text-xs">{error}</p>}
      {!view ? <p className="text-sm text-gray-400">Loading SMC candles…</p> : !view.ready ? <p className="text-sm text-gray-400">{view.message}</p> : <>
        <p className="text-xs text-gray-400">{stamp(view.session_start)} – {stamp(view.session_end)} IST · {view.coverage.observed_minutes} of {view.coverage.expected_so_far} expected minutes observed ({view.coverage.session_minutes} in full session) · {view.coverage.missing_minutes} missing · {view.gaps} incomplete intervals · {view.persistence} · {view.market_status.replace(/_/g, ' ')} · last sample {stamp(view.last_sample * 1000)}</p>
        <p className="text-xs text-gray-300">Observed completed candles processed: {view.warmup.bars_processed} · ATR: {view.warmup.atr.available}/{view.warmup.atr.required} {view.warmup.atr.ready ? 'ready' : 'not ready'} · Internal: {bias(view.snapshot.internal.bias)} · Swing: {bias(view.snapshot.swing.bias)} · Prior period coverage: observed candles only</p>
        {view.continuity_uncertain && <p role="status" className="rounded border border-amber-700/60 bg-amber-950/30 p-3 text-xs text-amber-200">Missing observations make ATR, structures and zone lifecycle uncertain: unseen prices may have changed them. Previously confirmed events are retained. New FVG patterns require three observed candles after a gap.</p>}
        {view.missing_intervals.length > 0 && <details className="text-xs text-amber-300"><summary className="cursor-pointer">Missing sampled intervals (IST)</summary><ul>{view.missing_intervals.map((gap, i) => <li key={i}>{stamp(gap.start)} – {stamp(gap.end)}</li>)}</ul></details>}
        {(!view.warmup.atr.ready || !view.warmup.swing.bias_initialized || !view.warmup.internal.bias_initialized) && <div role="status" className="rounded border border-amber-700/60 bg-amber-950/30 p-3 text-xs text-amber-200 space-y-1">
          {!view.warmup.atr.ready && <p>ATR warm-up is incomplete. EQH/EQL detection requires ATR; ATR-based order-block candidate filtering uses raw prices until ATR is ready.</p>}
          {!view.warmup.swing.bias_initialized && <p>Swing trend is unknown. Pivot discovery needs at least {view.warmup.swing.minimum} closed candles, and a qualifying structure break is also required to establish a bias.</p>}
          {!view.warmup.internal.bias_initialized && <p>Internal trend is unknown. Pivot discovery needs at least {view.warmup.internal.minimum} closed candles and a qualifying break.</p>}
        </div>}
        {view.events.some(e => e.zone?.atr_filter_complete === false) && <p className="text-xs text-amber-300">Some order blocks used candidates from before ATR was ready; these are marked “ATR filter incomplete” even if ATR is ready now.</p>}
        {view.candles.length ? <SMCChart candles={view.candles} events={view.events} zones={zones} snapshot={view.snapshot} flags={flags} start={view.session_start} end={view.session_end} frame={frame} highlight={highlight} setHighlight={setHighlight} /> : <p className="text-sm text-gray-400">Waiting for complete sampled candles.</p>}
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-950/60 p-1 w-fit" aria-label="Filter zone table">{(['All', 'Active', 'Bull', 'Bear'] as const).map(filter => <button type="button" key={filter} onClick={() => setZoneFilter(filter)} aria-pressed={zoneFilter === filter} className="relative px-3 py-1.5 text-xs text-slate-300"><span className="relative z-10">{filter}</span>{zoneFilter === filter && <motion.span layoutId="smc-zone-filter" className="absolute inset-0 rounded-md bg-slate-700" transition={{type:'spring', duration:.25, bounce:0}}/>}</button>)}</div>
        <div className="max-h-48 overflow-auto text-xs text-gray-300"><table className="w-full text-left"><thead><tr><th>Zone</th><th>Range</th><th>Origin (IST)</th><th>Confirmed (IST)</th><th>Status</th></tr></thead><tbody>{zones.filter(z => zoneFilter === 'All' || (zoneFilter === 'Active' ? z.status === 'active' : zoneFilter === 'Bull' ? z.direction > 0 : z.direction < 0)).slice().reverse().map(z => <tr key={z.id} tabIndex={0} onMouseEnter={() => setHighlight(z.id)} onMouseLeave={() => setHighlight(null)} onFocus={() => setHighlight(z.id)} onBlur={() => setHighlight(null)} className={`border-t border-gray-800 outline-none ${highlight === z.id ? 'bg-white/10' : 'hover:bg-white/5 focus:bg-white/10'}`}><td>{z.scope} {z.kind} {z.direction > 0 ? 'bull' : 'bear'}{z.atr_filter_complete === false && <span className="text-amber-300"> · ATR filter incomplete</span>}{z.coverage_uncertain && <span className="text-amber-300"> · gap uncertainty</span>}</td><td>{z.bottom.toFixed(2)}–{z.top.toFixed(2)}</td><td>{stamp(z.origin)}</td><td>{stamp(z.confirmed_at)}</td><td><span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 ${z.status === 'active' ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-700/40 text-slate-400'}`}>{z.status === 'active' && <span className="smc-active-dot" />}{z.status}</span>{z.ended_at ? ` · ${stamp(z.ended_at)}` : ''}</td></tr>)}</tbody></table></div>
      </>}
    </>}
  </section>;
}

function SMCChart({ candles, events, zones, snapshot, flags, start, end, frame, highlight, setHighlight }: { candles: Candle[]; events: Event[]; zones: Zone[]; snapshot: Snapshot; flags: Flags; start: number; end: number; frame: number; highlight: string | null; setHighlight: (id: string | null) => void }) {
  const [zoom, setZoom] = useState(1);
  const bars = candles, width = Math.max(900, Math.ceil((end-start)/(frame*60000)) * 9 * zoom), height = 440, left = 8, right = 70, top = 20, bottom = 35;
  const low = Math.min(...bars.map(b => b.low)), high = Math.max(...bars.map(b => b.high)), pad = Math.max((high-low)*.07, .01);
  const y = (v: number) => top + (high + pad - v) / (high - low + 2*pad) * (height-top-bottom);
  const x = (t: number) => left + Math.max(0, Math.min(1, (t-start)/(end-start))) * (width-left-right);
  const shown = events.filter(e => e.confirmed_at >= start && e.confirmed_at <= end);
  return <div className="space-y-2"><div className="flex gap-2 text-xs text-gray-400"><span>Full session · scroll horizontally · hover marks for origin and confirmation</span><button className={`${field} terminal-zoom`} onClick={() => setZoom(Math.min(3, zoom+.5))}>Zoom in</button><button className={`${field} terminal-zoom`} onClick={() => setZoom(Math.max(.5, zoom-.5))}>Zoom out</button></div><div className="overflow-auto border border-gray-800 rounded bg-gray-950"><svg width={width} height={height} role="img" aria-label="SMC confirmed NSE sampled candles and overlays">
    {[0,1,2,3,4].map(i => { const p = low + (high-low)*i/4; return <g key={i}><line x1={left} x2={width-right} y1={y(p)} y2={y(p)} stroke="#273449"/><text x={width-right+4} y={y(p)+4} fill="#94a3b8" fontSize="10">{p.toFixed(2)}</text></g>; })}
    {flags.bands && snapshot.premium_discount && (['premium', 'equilibrium', 'discount'] as const).map(name => { const b = snapshot.premium_discount![name]; return <rect key={name} x={left} y={y(b.top)} width={width-left-right} height={Math.max(1,y(b.bottom)-y(b.top))} fill={name === 'premium' ? '#ef4444' : name === 'discount' ? '#10b981' : '#a78bfa'} opacity=".10"><title>{name} {b.bottom.toFixed(2)}–{b.top.toFixed(2)}</title></rect>; })}
    {zones.filter(z => z.origin <= end && (!z.ended_at || z.ended_at >= start)).map(z => <g key={z.id} onMouseEnter={() => setHighlight(z.id)} onMouseLeave={() => setHighlight(null)}><rect x={x(z.origin)} y={y(z.top)} width={Math.max(1,x(z.ended_at ?? end)-x(z.origin))} height={Math.max(2,y(z.bottom)-y(z.top))} fill={z.direction > 0 ? '#10b981' : '#f43f5e'} opacity={highlight === z.id ? .5 : .20} stroke={highlight === z.id ? '#fff' : 'none'} strokeWidth={highlight === z.id ? 2 : 0}><title>{z.scope} {z.kind}, origin {stamp(z.origin)}, confirmed {stamp(z.confirmed_at)}, {z.status}{z.atr_filter_complete === false ? ', ATR filter incomplete' : ''}{z.coverage_uncertain ? ', gap uncertainty' : ''}</title></rect>{z.kind === 'fvg' && <line x1={x(z.origin)} x2={x(z.ended_at ?? end)} y1={y((z.top+z.bottom)/2)} y2={y((z.top+z.bottom)/2)} stroke="#94a3b8" strokeDasharray="3 3" />}</g>)}
    {bars.map(b => { const mid = (x(b.start)+x(b.end))/2, body = Math.max(1,(x(b.end)-x(b.start))*.6); return <g key={b.start} stroke={b.close >= b.open ? '#b5f5df' : '#fda4af'} fill={b.close >= b.open ? '#34d399' : '#fb7185'}><title>{stamp(b.start)} O {b.open} H {b.high} L {b.low} C {b.close}; closed {stamp(b.end)}</title><line x1={mid} x2={mid} y1={y(b.high)} y2={y(b.low)} /><rect x={mid-body/2} y={Math.min(y(b.open),y(b.close))} width={body} height={Math.max(1,Math.abs(y(b.open)-y(b.close)))} /></g>; })}
    {shown.filter(e => e.type === 'structure_break' && !!e.tag && flags[e.tag] && !!e.scope && flags[e.scope] && (e.direction! > 0 ? flags.bull : flags.bear)).map((e,i) => <g key={`b${i}`}><line x1={x(e.pivot_origin!)} x2={x(e.confirmed_at)} y1={y(e.price!)} y2={y(e.price!)} stroke={e.direction! > 0 ? '#34d399' : '#fb7185'} strokeDasharray={e.scope === 'internal' ? '4 3' : undefined}/><text x={x(e.confirmed_at)} y={y(e.price!)-4} fill="#e2e8f0" fontSize="10">{e.tag}{e.coverage_uncertain ? '*' : ''}<title>{e.scope} {e.tag}, pivot {stamp(e.pivot_origin)}, confirmed {stamp(e.confirmed_at)}{e.coverage_uncertain ? ', uncertain after missing observations' : ''}</title></text></g>)}
    {shown.filter(e => e.type === 'pivot' && flags.points && !!e.scope && flags[e.scope] && e.tag).map((e,i) => <text key={`p${i}`} x={x(e.origin!)} y={y(e.price!)+(e.side === 'high' ? -8 : 14)} fill="#cbd5e1" fontSize="10">{e.tag}{e.coverage_uncertain ? '*' : ''}<title>Origin {stamp(e.origin)}, confirmed {stamp(e.confirmed_at)}{e.coverage_uncertain ? ', uncertain after missing observations' : ''}</title></text>)}
    {flags.equal && shown.filter(e => e.type === 'equal_level').map((e,i) => <g key={`e${i}`}><line x1={x(e.first_origin!)} x2={x(e.second_origin!)} y1={y(e.first_price!)} y2={y(e.price!)} stroke="#fbbf24" strokeDasharray="2 3"/><text x={x(e.second_origin!)} y={y(e.price!)-4} fill="#fbbf24" fontSize="10">{e.tag}{e.coverage_uncertain ? '*' : ''}<title>Confirmed {stamp(e.confirmed_at)}{e.coverage_uncertain ? ', uncertain after missing observations' : ''}</title></text></g>)}
    {flags.levels && Object.entries(snapshot.previous_period_levels).flatMap(([period,l]) => (['high','low'] as const).map(side => <g key={period+side}><line x1={left} x2={width-right} y1={y(l[side])} y2={y(l[side])} stroke="#60a5fa" strokeDasharray="5 4"/><text x={width-right-48} y={y(l[side])-3} fill="#93c5fd" fontSize="10">P{period}{side === 'high' ? 'H' : 'L'}<title>Observed candles only; occurrence {stamp(l[`${side}_origin`])}</title></text></g>))}
    {flags.strength && (['top','bottom'] as const).map(side => snapshot.trailing[side] != null && <text key={side} x={left+5} y={y(snapshot.trailing[side]!)-5} fill="#c4b5fd" fontSize="10">{snapshot.trailing[`${side}_strength`]} {side}</text>)}
    <text x={left} y={height-8} fill="#94a3b8" fontSize="10">{stamp(start)} IST</text><text x={width-right-130} y={height-8} fill="#94a3b8" fontSize="10">{stamp(end)} IST</text>
  </svg></div></div>;
}
