import { useEffect, useMemo, useRef, useState } from 'react';
import { buildApiUrl } from '../context/AuthContext';
import type { Socket } from 'socket.io-client';

const frames = [1, 3, 5, 15, 30, 60, 240];
const label = (f: number) => f < 60 ? `${f}m` : `${f / 60}h`;
const number = (v: number | null | undefined) => v == null ? '—' : v.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const stamp = (v: number | null | undefined) => v == null ? '—' : new Date(v * 1000).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
type Point = {time: number; end: number; open: number; high: number; low: number; close: number; atr?: number | null; value?: number | null; direction?: number | null; ema?: number | null; sequence?: number; live?: boolean};
type Event = {id: string; time: number; confirmed_at: number; symbol: string; timeframe: number; previous_direction: number; direction: number; close: number; value: number};
type Summary = {timeframe: number; ready: boolean; status: string; direction: number | null; value: number | null; spot: number | null; distance: number | null; percent: number | null; last_reversal: number | null; candles_since_reversal: number | null; last_confirmed: number | null; latest_market_data: number | null; freshness: string; gaps: number; gap_reason: string | null};
type View = Summary & {available: boolean; message?: string; points: Point[]; events: Event[]; live: Point | null; summary: Summary[]; data_source: string};
type Settings = {frame: number; length: number; multiplier: number; emaLength: number; showLine: boolean; shading: boolean; arrows: boolean; ema: boolean};
const defaults: Settings = { frame: 5, length: 3, multiplier: 3.3, emaLength: 200, showLine: true, shading: true, arrows: true, ema: false };
const preferenceKey = 'supertrend_settings_v1';
function initialSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(preferenceKey) || '{}');
    return {frame: frames.includes(raw.frame) ? raw.frame : 5,
      length: Number.isInteger(raw.length) && raw.length >= 1 && raw.length <= 1000 ? raw.length : 3,
      multiplier: Number.isFinite(raw.multiplier) && raw.multiplier > 0 && raw.multiplier <= 1000 ? raw.multiplier : 3.3,
      emaLength: Number.isInteger(raw.emaLength) && raw.emaLength >= 1 && raw.emaLength <= 10000 ? raw.emaLength : 200,
      showLine: typeof raw.showLine === 'boolean' ? raw.showLine : true,
      shading: typeof raw.shading === 'boolean' ? raw.shading : true,
      arrows: typeof raw.arrows === 'boolean' ? raw.arrows : true,
      ema: typeof raw.ema === 'boolean' ? raw.ema : false};
  } catch { return defaults; }
}
const field = 'rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs text-slate-100';
const direction = (value: number | null) => value === 1 ? 'Bullish' : value === -1 ? 'Bearish' : 'Warming up';
const directionColor = (value: number | null) => value === 1 ? 'text-emerald-400' : value === -1 ? 'text-rose-400' : 'text-slate-400';

function Chart({ points, events, settings }: {points: Point[]; events: Event[]; settings: Settings}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{x: number; offset: number} | null>(null);
  const [width, setWidth] = useState(0);
  const [count, setCount] = useState(80);
  const [offset, setOffset] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const end = Math.max(1, points.length - Math.min(offset, Math.max(0, points.length - 1)));
  const start = Math.max(0, end - count);
  const shown = points.slice(start, end);
  const eventTimes = useMemo(() => new Set(events.map(e => e.time)), [events]);
  useEffect(() => {
    if (!canvas.current) return;
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !width || !shown.length) return;
    const ctx = el.getContext('2d'); if (!ctx) return;
    const h = 360, ratio = window.devicePixelRatio || 1, right = 72, left = 8, top = 12, bottom = 30;
    el.width = width * ratio; el.height = h * ratio; ctx.scale(ratio, ratio);
    const values = shown.flatMap(p => [p.low, p.high, ...(settings.showLine && p.value != null ? [p.value] : []), ...(settings.ema && p.ema != null ? [p.ema] : [])]);
    const min = Math.min(...values), max = Math.max(...values), pad = Math.max((max - min) * .07, .1);
    const y = (v: number) => top + (max + pad - v) / (max - min + 2 * pad) * (h - top - bottom);
    const step = (width - left - right) / shown.length;
    const x = (i: number) => left + (i + .5) * step;
    ctx.font = '11px system-ui';
    for (let i = 0; i <= 4; i++) { const v = min + (max - min) * i / 4; ctx.fillStyle = '#283548'; ctx.fillRect(left, y(v), width - left - right, 1); ctx.fillStyle = '#aab8ca'; ctx.fillText(number(v), width - right + 5, y(v) + 4); }
    if (settings.shading && settings.showLine) shown.forEach((p, i) => {
      if (p.value == null || p.direction == null) return;
      ctx.fillStyle = p.direction === 1 ? 'rgba(16,185,129,.09)' : 'rgba(244,63,94,.09)';
      const a = y((p.high + p.low) / 2), b = y(p.value); ctx.fillRect(x(i) - step / 2, Math.min(a, b), step + 1, Math.abs(a - b));
    });
    shown.forEach((p, i) => {
      const up = p.close >= p.open; ctx.fillStyle = up ? '#d3e4e1' : '#8a9aa9';
      ctx.fillRect(x(i) - .5, y(p.high), 1, Math.max(1, y(p.low) - y(p.high)));
      const body = Math.max(1, Math.min(9, step * .65)); ctx.fillRect(x(i) - body / 2, Math.min(y(p.open), y(p.close)), body, Math.max(1, Math.abs(y(p.open) - y(p.close))));
    });
    if (settings.showLine) shown.forEach((p, i) => {
      if (i === 0 || p.value == null || p.direction == null) return;
      const prev = shown[i - 1]; if (prev.value == null || prev.direction !== p.direction || prev.sequence !== p.sequence) return;
      ctx.strokeStyle = p.direction === 1 ? '#34d399' : '#fb7185'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x(i - 1), y(prev.value)); ctx.lineTo(x(i), y(p.value)); ctx.stroke();
    });
    if (settings.ema) { ctx.strokeStyle = '#a78bfa'; ctx.lineWidth = 1.3; ctx.beginPath(); let started = false; shown.forEach((p, i) => { if (p.ema == null) {started = false; return;} if (!started || (i > 0 && p.sequence !== shown[i - 1].sequence)) ctx.moveTo(x(i), y(p.ema)); else ctx.lineTo(x(i), y(p.ema)); started = true; }); ctx.stroke(); }
    if (settings.arrows) shown.forEach((p, i) => { if (!eventTimes.has(p.time) || p.direction == null) return; const bullish = p.direction === 1, yy = y(bullish ? p.low : p.high) + (bullish ? 10 : -10); ctx.fillStyle = bullish ? '#34d399' : '#fb7185'; ctx.beginPath(); ctx.moveTo(x(i), yy + (bullish ? -5 : 5)); ctx.lineTo(x(i) - 4, yy + (bullish ? 3 : -3)); ctx.lineTo(x(i) + 4, yy + (bullish ? 3 : -3)); ctx.closePath(); ctx.fill(); });
    const last = [...shown].reverse().find(p => p.value != null); if (settings.showLine && last?.value != null) { ctx.fillStyle = last.direction === 1 ? '#047857' : '#be123c'; ctx.fillRect(width - right, y(last.value) - 9, right, 18); ctx.fillStyle = 'white'; ctx.fillText(number(last.value), width - right + 5, y(last.value) + 4); }
    ctx.fillStyle = '#aab8ca'; for (let i = 0; i < shown.length; i += Math.max(1, Math.ceil(shown.length / Math.max(1, width / 130)))) ctx.fillText(stamp(shown[i].time), x(i), h - 8);
    if (hover !== null && hover >= 0 && hover < shown.length) { ctx.strokeStyle = '#94a3b8'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(x(hover), top); ctx.lineTo(x(hover), h - bottom); ctx.stroke(); ctx.setLineDash([]); }
  }, [width, shown, settings, eventTimes, hover]);
  const selected = shown[hover ?? shown.length - 1];
  return <figure className="space-y-2">
    <figcaption className="min-h-5 text-xs text-slate-400 tabular-nums">{selected ? <>{stamp(selected.time)} IST · O {number(selected.open)} · H {number(selected.high)} · L {number(selected.low)} · C {number(selected.close)} · ST {number(selected.value)} {selected.live && '· Open candle'}</> : 'Waiting for completed candles'}</figcaption>
    <canvas ref={canvas} className="block w-full h-[360px] rounded border border-slate-700 bg-slate-950 touch-none" aria-label="Supertrend spot candlestick chart; drag to pan, scroll to zoom" role="img"
      onWheel={e => { e.preventDefault(); setCount(v => Math.max(15, Math.min(500, v + (e.deltaY > 0 ? 10 : -10)))); }}
      onPointerDown={e => {drag.current = {x: e.clientX, offset}; e.currentTarget.setPointerCapture(e.pointerId);}}
      onPointerUp={() => {drag.current = null;}}
      onPointerLeave={() => setHover(null)}
      onPointerMove={e => {const rect = e.currentTarget.getBoundingClientRect(); if (drag.current) setOffset(Math.max(0, Math.min(points.length - 1, drag.current.offset + Math.round((e.clientX - drag.current.x) / Math.max(1, (rect.width - 80) / shown.length))))); const i = Math.floor((e.clientX - rect.left - 8) / (rect.width - 80) * shown.length); setHover(i >= 0 && i < shown.length ? i : null);}} />
    <div className="text-[11px] text-slate-500">Drag to pan · Scroll to zoom · Times shown in IST</div>
  </figure>;
}

export default function SupertrendPanel({ symbol, socket }: {symbol: string; socket: Socket | null}) {
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState('');
  const current = useRef<View | null>(null);
  useEffect(() => { try { localStorage.setItem(preferenceKey, JSON.stringify(settings)); } catch { /* storage is optional */ } }, [settings]);
  useEffect(() => {
    const abort = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    let loading = false, pending = false;
    current.current = null; setView(null); setError('');
    async function load() {
      if (loading) { pending = true; return; }
      loading = true;
      clearTimeout(timer);
      try {
        const previous = current.current;
        const after = previous?.points.at(-1)?.time || 0;
        const query = new URLSearchParams({symbol, timeframe: String(settings.frame), atr_length: String(settings.length), multiplier: String(settings.multiplier), ema_length: String(settings.emaLength), after: String(after)});
        const response = await fetch(buildApiUrl('/api/supertrend') + '?' + query, {signal: abort.signal});
        if (!response.ok) throw new Error('Request failed');
        const next: View = await response.json();
        if (abort.signal.aborted) return;
        if (next.available && previous?.available) next.points = [...previous.points, ...next.points].slice(-500);
        current.current = next; setView(next); setError('');
      } catch { if (!abort.signal.aborted) setError('Supertrend update unavailable. Retrying…'); }
      loading = false;
      if (!abort.signal.aborted) {
        if (pending) { pending = false; void load(); }
        else timer = setTimeout(load, 15000);
      }
    }
    const onCandle = (message: {symbol?: string}) => { if (message.symbol === symbol) void load(); };
    socket?.on('nse_candle_update', onCandle);
    load(); return () => {socket?.off('nse_candle_update', onCandle); abort.abort(); clearTimeout(timer);};
  }, [symbol, socket, settings.frame, settings.length, settings.multiplier, settings.emaLength]);
  const points = useMemo(() => view?.available ? [...view.points, ...(view.live ? [view.live] : [])] : [], [view]);
  const valid = view?.summary?.filter(row => row.ready) || [];
  const bullish = valid.filter(row => row.direction === 1).length, bearish = valid.filter(row => row.direction === -1).length;
  const change = <K extends keyof Settings>(key: K, value: Settings[K]) => setSettings(s => ({...s, [key]: value}));
  return <section className="terminal-surface p-5 space-y-4 mb-6 text-slate-100" aria-label="Supertrend">
    <div><h2 className="text-base font-bold">Supertrend <span className="text-xs text-orange-400">{symbol}</span></h2><p className="text-xs text-slate-400 mt-1">NSE sampled spot · Confirmed candles · TradingView parity unverified</p></div>
    <div className="flex flex-wrap items-end gap-3 text-xs text-slate-300">
      <label>Timeframe <select className={field} value={settings.frame} onChange={e => change('frame', Number(e.target.value))}>{frames.map(f => <option key={f} value={f}>{label(f)}</option>)}</select></label>
      <label>ATR length <input className={field + ' w-16'} type="number" min="1" max="1000" value={settings.length} onChange={e => {const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= 1000) change('length', n);}} /></label>
      <label>Multiplier <input className={field + ' w-20'} type="number" min="0.01" max="1000" step="0.1" value={settings.multiplier} onChange={e => {const n = Number(e.target.value); if (Number.isFinite(n) && n > 0 && n <= 1000) change('multiplier', n);}} /></label>
      <label>EMA length <input className={field + ' w-20'} type="number" min="1" max="10000" value={settings.emaLength} onChange={e => {const n = Number(e.target.value); if (Number.isInteger(n) && n >= 1 && n <= 10000) change('emaLength', n);}} /></label>
      {([['showLine', 'Supertrend'], ['shading', 'Shading'], ['arrows', 'Arrows'], ['ema', 'EMA']] as const).map(([key, text]) => <label className="inline-flex gap-1 items-center" key={key}><input type="checkbox" checked={settings[key]} onChange={e => change(key, e.target.checked)} /> {text}</label>)}
      <button className={field} onClick={() => setSettings(defaults)}>Reset settings</button>
    </div>
    {error && <div role="status" className="text-xs text-amber-400">{error}</div>}
    {!view?.available ? <div className="text-sm text-slate-400 py-10 text-center">{view?.message || 'Loading sampled candles…'}</div> : <>
      {!view.ready && <div role="status" className="text-xs text-slate-400">{view.status === 'stale' ? 'Data stale · Waiting for current market samples' : `Warming up · ${view.gap_reason || 'Waiting for enough completed candles'}`}</div>}
      <Chart points={points} events={view.events} settings={settings}/>
      <div className="text-xs text-slate-400">Last confirmed candle: {stamp(view.last_confirmed)} IST · Latest market sample: {stamp(view.latest_market_data)} IST · Feed: {view.freshness.replace('_', ' ')}</div>
      <div className="text-xs text-slate-300">{!valid.length ? 'Insufficient data' : `${bullish} of ${valid.length} valid timeframes bullish · ${bearish} of ${valid.length} bearish${bullish && bearish ? ' · Mixed trend' : ''}`} <span className="text-slate-500">({valid.length} of {frames.length} available)</span></div>
      <div className="overflow-x-auto"><table className="w-full text-left text-xs tabular-nums"><thead className="text-slate-400"><tr>{['Timeframe', 'Trend', 'Supertrend', 'Distance', 'Distance %', 'Last reversal', 'Candles since', 'Status'].map(x => <th key={x} className="p-2 whitespace-nowrap">{x}</th>)}</tr></thead><tbody>{view.summary.map(row => <tr key={row.timeframe} onClick={() => change('frame', row.timeframe)} className="border-t border-slate-800 hover:bg-slate-800 cursor-pointer" tabIndex={0} onKeyDown={e => {if (e.key === 'Enter') change('frame', row.timeframe);}}><td className="p-2">{label(row.timeframe)}</td><td className={'p-2 ' + directionColor(row.direction)}>{row.status === 'stale' ? 'Unavailable' : direction(row.direction)}</td><td className="p-2">{number(row.value)}</td><td className="p-2">{number(row.distance)}</td><td className="p-2">{row.percent == null ? '—' : number(row.percent) + '%'}</td><td className="p-2 whitespace-nowrap">{stamp(row.last_reversal)}</td><td className="p-2">{row.candles_since_reversal ?? '—'}</td><td className="p-2">{row.ready ? 'Ready' : row.status === 'stale' ? 'Stale' : 'Warming up'}</td></tr>)}</tbody></table></div>
      <details><summary className="cursor-pointer text-xs text-slate-300">Reversal history ({view.events.length})</summary><div className="overflow-x-auto max-h-56"><table className="w-full text-left text-xs tabular-nums"><thead><tr>{['Time (IST)', 'Index', 'Timeframe', 'Previous', 'New', 'Close', 'Supertrend'].map(x => <th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{[...view.events].reverse().map(e => <tr key={e.id} className="border-t border-slate-800"><td className="p-2 whitespace-nowrap">{stamp(e.confirmed_at)}</td><td className="p-2">{e.symbol}</td><td className="p-2">{label(e.timeframe)}</td><td className="p-2">{direction(e.previous_direction)}</td><td className={'p-2 ' + directionColor(e.direction)}>{direction(e.direction)}</td><td className="p-2">{number(e.close)}</td><td className="p-2">{number(e.value)}</td></tr>)}</tbody></table></div></details>
    </>}
  </section>;
}
