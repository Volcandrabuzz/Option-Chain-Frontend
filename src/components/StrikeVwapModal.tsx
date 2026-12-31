/**
 * StrikeVwapModal.tsx
 *
 * Full-screen popup for a single strike+side showing:
 *  - 1-min OHLC candlestick chart (clock-aligned HH:MM bars, pure SVG)
 *  - VWAP line overlay on the same chart
 *  - Live LTP vs VWAP header badge
 *
 * Opens when a user clicks any row in OptionStrikeSignalTable.
 * Updates live as new socket data arrives (parent passes updated payload).
 */

import React, { useMemo, useRef, useEffect } from 'react';
import { X, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { buildApiUrl } from '../context/AuthContext';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface VwapCandle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  vwap: number | null;
  volume: number | null;
  source?: 'sampled_archive';
  samples?: number;
}

export interface StrikeVwapEntry {
  candles: VwapCandle[];
  ltp: number;
  vwap: number | null;
  expiry?: string | null;
}

// keyed as "25000_CE" / "25000_PE"
export type StrikeVwapPayload = Record<string, StrikeVwapEntry>;

export interface SelectedStrike {
  strike: number;
  side: 'CE' | 'PE';
}

interface StrikeVwapModalProps {
  selected: SelectedStrike | null;       // which strike+side is open
  vwapData: StrikeVwapPayload;           // full payload from backend
  onClose: () => void;
  selectedIndex?: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt2(v: number | null | undefined): string {
  if (v === null || v === undefined || isNaN(v as number)) return '—';
  return (v as number).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function shortTime(ts: string): string {
  // NSE timestamp: "01-Nov-2026 09:16:00" → "09:16"
  if (!ts) return '';
  const parts = ts.split(' ');
  const timePart = parts[1] ?? ts;
  const segments = timePart.split(':');
  return segments.length >= 2 ? `${segments[0]}:${segments[1]}` : timePart;
}

function minuteNumber(ts: string): number | null {
  const m = /^(\d{2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2})/.exec(ts);
  if (!m) return null;
  const month = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase());
  return month < 0 ? null : Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5])) / 60000;
}

// ─── SVG Candlestick + VWAP Chart ────────────────────────────────────────────

const CHART_PADDING = { top: 20, right: 16, bottom: 48, left: 72 };

interface CandleChartProps {
  candles: VwapCandle[];
  width: number;
  height: number;
}

const CandleChart: React.FC<CandleChartProps> = ({ candles, width, height }) => {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (hoveredIdx !== null && hoveredIdx >= candles.length) {
      setHoveredIdx(null);
    }
  }, [candles.length, hoveredIdx]);

  if (!candles || candles.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500 text-sm">
        Waiting for first 1-min candle (closes at next minute mark)…
      </div>
    );
  }

  const innerW = width - CHART_PADDING.left - CHART_PADDING.right;
  const innerH = height - CHART_PADDING.top - CHART_PADDING.bottom;

  // Price range across candles + VWAP
  const allPrices: number[] = [];
  candles.forEach(c => {
    allPrices.push(c.high, c.low, c.open, c.close);
    if (c.vwap !== null && Number.isFinite(c.vwap)) allPrices.push(c.vwap);
  });
  const rawMin = Math.min(...allPrices);
  const rawMax = Math.max(...allPrices);
  const pad = (rawMax - rawMin) * 0.08 || rawMax * 0.01 || 1;
  const priceMin = rawMin - pad;
  const priceMax = rawMax + pad;
  const priceRange = priceMax - priceMin;

  const toY = (price: number) =>
    CHART_PADDING.top + innerH - ((price - priceMin) / priceRange) * innerH;

  // X positions: crisp slim candlestick proportions matching standard trading charts
  const candleCount = candles.length;
  const firstMinute = minuteNumber(candles[0].time);
  const positions = candles.map((c, i) => {
    const minute = minuteNumber(c.time);
    return firstMinute !== null && minute !== null ? minute - firstMinute : i;
  });
  const step = innerW / (Math.max(candleCount - 1, positions[positions.length - 1]) + 2);
  const candleW = Math.max(3, Math.min(8, step * 0.52));

  const xOf = (i: number) => CHART_PADDING.left + step * (positions[i] + 1);

  // Y grid lines (5 levels)
  const gridLevels = 5;
  const yGridLines = Array.from({ length: gridLevels }, (_, i) => {
    const frac = i / (gridLevels - 1);
    const price = priceMin + frac * priceRange;
    const y = toY(price);
    return { y, price };
  });

  // VWAP line points
  const vwapSegments: string[][] = [];
  candles.forEach((c, i) => {
    if (c.vwap === null || !Number.isFinite(c.vwap)) return;
    const prev = candles[i - 1];
    if (!prev || prev.vwap === null || !Number.isFinite(prev.vwap) || positions[i] - positions[i - 1] !== 1) vwapSegments.push([]);
    vwapSegments[vwapSegments.length - 1].push(`${xOf(i)},${toY(c.vwap)}`);
  });

  // X-axis labels: show every N to avoid clutter
  const labelEvery = Math.max(1, Math.ceil(candleCount / 10));

  const updateHoverFromClientX = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const relX = clientX - rect.left;
    if (relX < CHART_PADDING.left || relX > CHART_PADDING.left + innerW) {
      setHoveredIdx(null);
      return;
    }
    const nearest = positions.reduce((best, _, i) => Math.abs(xOf(i) - relX) < Math.abs(xOf(best) - relX) ? i : best, 0);
    setHoveredIdx(Math.abs(xOf(nearest) - relX) <= step / 2 ? nearest : null);
  };

  const activeCandle = hoveredIdx !== null ? candles[hoveredIdx] : candles[candles.length - 1];
  const hoveredCandle = hoveredIdx !== null ? candles[hoveredIdx] : null;
  const hoveredX = hoveredIdx !== null ? xOf(hoveredIdx) : 0;
  const hoveredY = hoveredCandle ? toY(hoveredCandle.close) : 0;
  const tooltipW = 168;
  const tooltipH = 124;
  const tooltipX =
    hoveredX + tooltipW + 18 <= CHART_PADDING.left + innerW
      ? hoveredX + 12
      : Math.max(CHART_PADDING.left + 6, hoveredX - tooltipW - 12);
  const tooltipY = Math.max(
    CHART_PADDING.top + 4,
    Math.min(CHART_PADDING.top + innerH - tooltipH - 4, hoveredY - tooltipH / 2)
  );

  return (
    <div className="relative">
      {/* Live OHLC + VWAP Readout Bar (updates on candle hover) */}
      {activeCandle && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-1.5 bg-gray-900/90 border-b border-gray-800 text-[11px] font-mono">
          <span className="text-gray-400 font-semibold">
            {hoveredCandle ? 'Candle' : 'Latest'}:{' '}
            <span className="text-gray-200">{shortTime(activeCandle.time)}</span>
          </span>
          <span>
            O <span className="text-gray-200 font-bold">{fmt2(activeCandle.open)}</span>
          </span>
          <span>
            H <span className="text-emerald-400 font-bold">{fmt2(activeCandle.high)}</span>
          </span>
          <span>
            L <span className="text-rose-400 font-bold">{fmt2(activeCandle.low)}</span>
          </span>
          <span>
            C{' '}
            <span className={`font-bold ${activeCandle.close >= activeCandle.open ? 'text-emerald-400' : 'text-rose-400'}`}>
              {fmt2(activeCandle.close)}
            </span>
          </span>
          <span>
            VWAP <span className="text-amber-300 font-bold">{fmt2(activeCandle.vwap)}</span>
          </span>
          <span className="text-gray-400">
            Vol <span className="text-gray-200">{activeCandle.volume === null ? '—' : activeCandle.volume.toLocaleString('en-IN')}</span>
          </span>
          {activeCandle.source === 'sampled_archive' && <span className="text-amber-300">Recovered sampled estimate</span>}
        </div>
      )}

      <svg
        ref={svgRef}
        width={width}
        height={height}
        className="select-none overflow-visible cursor-crosshair"
        onMouseMove={(e) => updateHoverFromClientX(e.clientX)}
        onMouseLeave={() => setHoveredIdx(null)}
        onTouchStart={(e) => {
          if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX);
        }}
        onTouchMove={(e) => {
          if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX);
        }}
      >
        {/* Grid lines */}
        {yGridLines.map(({ y, price }, i) => (
          <g key={i}>
            <line
              x1={CHART_PADDING.left}
              y1={y}
              x2={CHART_PADDING.left + innerW}
              y2={y}
              stroke="#374151"
              strokeWidth={0.75}
              strokeDasharray="4,4"
            />
            <text
              x={CHART_PADDING.left - 6}
              y={y + 4}
              textAnchor="end"
              fontSize={10}
              fill="#9CA3AF"
              fontFamily="monospace"
            >
              {price.toFixed(2)}
            </text>
          </g>
        ))}

        {/* Hovered vertical crosshair & highlight band */}
        {hoveredIdx !== null && (
          <g>
            <rect
              x={hoveredX - Math.max(8, step * 0.45)}
              y={CHART_PADDING.top}
              width={Math.max(16, step * 0.9)}
              height={innerH}
              fill="rgba(148, 163, 184, 0.08)"
            />
            <line
              x1={hoveredX}
              y1={CHART_PADDING.top}
              x2={hoveredX}
              y2={CHART_PADDING.top + innerH}
              stroke="#94a3b8"
              strokeWidth={1}
              strokeDasharray="3,3"
            />
          </g>
        )}

        {/* Candles */}
        {candles.map((c, i) => {
          const cx = xOf(i);
          const isGreen = c.close >= c.open;
          const color = isGreen ? '#22c55e' : '#ef4444';
          const bodyTop = toY(Math.max(c.open, c.close));
          const bodyBot = toY(Math.min(c.open, c.close));
          const bodyH = Math.max(1.5, bodyBot - bodyTop);
          const wickTop = toY(c.high);
          const wickBot = toY(c.low);
          const isHovered = i === hoveredIdx;

          return (
            <g key={i}>
              {/* Invisible wide hit column so hovering thin candles/wicks is effortless */}
              <rect
                x={cx - step / 2}
                y={CHART_PADDING.top}
                width={step}
                height={innerH}
                fill="transparent"
              />
              {/* High-Low wick */}
              <line
                x1={cx}
                y1={wickTop}
                x2={cx}
                y2={wickBot}
                stroke={color}
                strokeWidth={isHovered ? 1.8 : 1.2}
              />
              {/* Open-Close body */}
              <rect
                x={cx - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                fill={isGreen ? 'rgba(34,197,94,0.9)' : 'rgba(239,68,68,0.9)'}
                stroke={isHovered ? '#ffffff' : color}
                strokeWidth={isHovered ? 1.25 : 0.8}
                rx={0.5}
              />
            </g>
          );
        })}

        {/* VWAP line */}
        {vwapSegments.map((points, i) => points.length > 1 && (
          <polyline key={i}
            points={points.join(' ')}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={1.75}
            strokeLinejoin="round"
            strokeLinecap="round"
            opacity={0.95}
          />
        ))}
        {/* VWAP dots */}
        {candles.map((c, i) => {
          if (c.vwap === null || !Number.isFinite(c.vwap)) return null;
          const isHovered = i === hoveredIdx;
          return (
            <circle
              key={i}
              cx={xOf(i)}
              cy={toY(c.vwap)}
              r={isHovered ? 4 : 2}
              fill="#f59e0b"
              stroke={isHovered ? '#ffffff' : '#1f2937'}
              strokeWidth={isHovered ? 1.5 : 1}
            />
          );
        })}

        {/* X-axis labels */}
        {candles.map((c, i) => {
          if (i % labelEvery !== 0 && i !== candles.length - 1) return null;
          return (
            <text
              key={i}
              x={xOf(i)}
              y={CHART_PADDING.top + innerH + 28}
              textAnchor="middle"
              fontSize={9}
              fill="#6B7280"
              fontFamily="monospace"
            >
              {shortTime(c.time)}
            </text>
          );
        })}

        {/* Axis borders */}
        <line
          x1={CHART_PADDING.left}
          y1={CHART_PADDING.top}
          x2={CHART_PADDING.left}
          y2={CHART_PADDING.top + innerH}
          stroke="#4B5563"
          strokeWidth={1}
        />
        <line
          x1={CHART_PADDING.left}
          y1={CHART_PADDING.top + innerH}
          x2={CHART_PADDING.left + innerW}
          y2={CHART_PADDING.top + innerH}
          stroke="#4B5563"
          strokeWidth={1}
        />

        {/* Floating OHLC + VWAP Tooltip on Hover */}
        {hoveredCandle && (
          <g transform={`translate(${tooltipX}, ${tooltipY})`} className="pointer-events-none">
            <rect
              width={tooltipW}
              height={tooltipH}
              rx={8}
              fill="rgba(15, 23, 42, 0.96)"
              stroke="#475569"
              strokeWidth={1}
            />
            <text x={10} y={18} fontSize={10} fontWeight="bold" fill="#94a3b8" fontFamily="monospace">
              {shortTime(hoveredCandle.time)}
            </text>
            <text x={10} y={36} fontSize={11} fill="#cbd5e1" fontFamily="monospace">
              Open:  {fmt2(hoveredCandle.open)}
            </text>
            <text x={10} y={53} fontSize={11} fill="#34d399" fontFamily="monospace">
              High:  {fmt2(hoveredCandle.high)}
            </text>
            <text x={10} y={70} fontSize={11} fill="#fb7185" fontFamily="monospace">
              Low:   {fmt2(hoveredCandle.low)}
            </text>
            <text
              x={10}
              y={87}
              fontSize={11}
              fontWeight="bold"
              fill={hoveredCandle.close >= hoveredCandle.open ? '#34d399' : '#fb7185'}
              fontFamily="monospace"
            >
              Close: {fmt2(hoveredCandle.close)}
            </text>
            <text x={10} y={104} fontSize={11} fontWeight="bold" fill="#fbbf24" fontFamily="monospace">
              VWAP:  {fmt2(hoveredCandle.vwap)}
            </text>
            <text x={10} y={118} fontSize={9.5} fill="#94a3b8" fontFamily="monospace">
              Vol:   {hoveredCandle.volume === null ? '—' : hoveredCandle.volume.toLocaleString('en-IN')}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};

// ─── Main Modal Component ─────────────────────────────────────────────────────

export const StrikeVwapModal: React.FC<StrikeVwapModalProps> = ({
  selected,
  vwapData,
  onClose,
  selectedIndex = 'NIFTY',
}) => {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [history, setHistory] = React.useState<{ key: string; expiry?: string; candles: VwapCandle[]; archiveAvailable: boolean } | null>(null);
  const [historyStatus, setHistoryStatus] = React.useState('');
  const [activeSide, setActiveSide] = React.useState<'CE' | 'PE'>(selected?.side ?? 'CE');

  useEffect(() => {
    if (selected) {
      setActiveSide(selected.side);
    }
  }, [selected]);

  // Close on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  // Start at the latest candle when changing contracts.
  useEffect(() => {
    followLatest.current = true;
    if (chartContainerRef.current) {
      chartContainerRef.current.scrollLeft = chartContainerRef.current.scrollWidth;
    }
  }, [selected?.strike, activeSide]);

  const currentSide = activeSide;
  const historyKey = selected ? `${selectedIndex}:${selected.strike}:${currentSide}` : '';
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setHistoryStatus('Loading earlier sampled history…');
    async function load() {
      try {
        const query = new URLSearchParams({ index: selectedIndex, strike: String(selected!.strike), side: currentSide });
        const res = await fetch(`${buildApiUrl('/api/strike-vwap/history')}?${query}`, { signal: controller.signal });
        if (!res.ok) throw new Error('history unavailable');
        const data = await res.json() as { ready: boolean; expiry?: string; candles: VwapCandle[]; archive_available?: boolean; message?: string };
        if (!controller.signal.aborted) {
          setHistory({ key: historyKey, expiry: data.expiry, candles: data.candles || [], archiveAvailable: !!data.archive_available });
          setHistoryStatus(data.ready ? '' : (data.message || 'History is not ready.'));
        }
      } catch {
        if (!controller.signal.aborted) setHistoryStatus('Could not refresh earlier sampled history.');
      }
      if (!controller.signal.aborted) timer = setTimeout(load, 60000);
    }
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [historyKey]);

  const entry = useMemo<StrikeVwapEntry | null>(() => {
    if (!selected) return null;
    const key = `${selected.strike}_${currentSide}`;
    return vwapData[key] ?? null;
  }, [selected, currentSide, vwapData]);

  const candles = useMemo(() => {
    const merged = new Map<string, VwapCandle>();
    const live = entry?.candles || [];
    const liveDay = live[live.length - 1]?.time.split(' ')[0];
    if (history?.key === historyKey && (!entry?.expiry || history.expiry === entry.expiry)) {
      history.candles.filter(c => !liveDay || c.time.startsWith(`${liveDay} `)).forEach(c => merged.set(c.time, c));
    }
    live.filter(c => !liveDay || c.time.startsWith(`${liveDay} `)).forEach(c => merged.set(c.time, c)); // live candles retain their original values
    return [...merged.values()].sort((a, b) => (minuteNumber(a.time) ?? 0) - (minuteNumber(b.time) ?? 0));
  }, [entry, history, historyKey]);
  const candleCount = candles.length;
  const lastCandleTime = candles[candleCount - 1]?.time;
  useEffect(() => {
    const chart = chartContainerRef.current;
    if (chart && followLatest.current) chart.scrollLeft = chart.scrollWidth;
  }, [candleCount, lastCandleTime]);

  if (!selected) return null;

  const ltp = entry?.ltp ?? null;
  const vwap = entry?.vwap ?? (candles.length > 0 ? candles[candles.length - 1].vwap : null);

  const ltpAboveVwap =
    ltp !== null && vwap !== null
      ? ltp > vwap
        ? 'above'
        : ltp < vwap
        ? 'below'
        : 'equal'
      : null;

  // Chart sizing — slim trading candle spacing so many candles read cleanly
  const firstMinute = candles.length ? minuteNumber(candles[0].time) : null;
  const lastMinute = candles.length ? minuteNumber(candles[candles.length - 1].time) : null;
  const chartMinutes = firstMinute !== null && lastMinute !== null ? lastMinute - firstMinute + 1 : candles.length;
  const CHART_W = Math.max(600, chartMinutes * 16 + 110);
  const CHART_H = 340;

  return (
    // Backdrop
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {/* Modal card */}
      <div className="relative w-full max-w-5xl bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl flex flex-col max-h-[92vh]">

        {/* ── Header ── */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-700 shrink-0">
          <div className="flex items-center gap-3">
            {/* CE / PE Side Toggle */}
            <div className="flex items-center p-0.5 rounded-lg bg-gray-800 border border-gray-700">
              <button
                type="button"
                onClick={() => setActiveSide('CE')}
                className={`px-3 py-1 rounded-md text-xs font-black transition-all ${
                  currentSide === 'CE'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                CE (Call)
              </button>
              <button
                type="button"
                onClick={() => setActiveSide('PE')}
                className={`px-3 py-1 rounded-md text-xs font-black transition-all ${
                  currentSide === 'PE'
                    ? 'bg-green-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                PE (Put)
              </button>
            </div>

            <h2 className="text-xl font-extrabold text-white tracking-wide flex items-center gap-2">
              <span className="px-2 py-0.5 rounded text-xs font-bold bg-orange-500/20 text-orange-400 border border-orange-500/30">
                {selectedIndex}
              </span>
              <span>Strike</span>{' '}
              <span className="text-yellow-300 font-mono">
                {selected.strike.toLocaleString('en-IN')}
              </span>
            </h2>
            <span className="text-xs text-gray-400 hidden sm:inline">1-min Candles + VWAP</span>
          </div>

          {/* LTP vs VWAP badges */}
          <div className="flex items-center gap-3 mr-10">
            {/* LTP */}
            <div className="flex flex-col items-center bg-gray-800 rounded-lg px-4 py-2 border border-gray-600 min-w-[90px]">
              <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">LTP</span>
              <span className="text-lg font-extrabold text-white font-mono">
                {ltp !== null ? fmt2(ltp) : '—'}
              </span>
            </div>

            {/* Arrow / Direction */}
            {ltpAboveVwap === 'above' && (
              <div className="flex flex-col items-center gap-0.5">
                <TrendingUp className="h-6 w-6 text-emerald-400" />
                <span className="text-[10px] font-bold text-emerald-400">ABOVE</span>
              </div>
            )}
            {ltpAboveVwap === 'below' && (
              <div className="flex flex-col items-center gap-0.5">
                <TrendingDown className="h-6 w-6 text-rose-400" />
                <span className="text-[10px] font-bold text-rose-400">BELOW</span>
              </div>
            )}
            {ltpAboveVwap === 'equal' && (
              <div className="flex flex-col items-center gap-0.5">
                <Minus className="h-6 w-6 text-yellow-400" />
                <span className="text-[10px] font-bold text-yellow-400">AT VWAP</span>
              </div>
            )}

            {/* VWAP */}
            <div className="flex flex-col items-center bg-gray-800 rounded-lg px-4 py-2 border border-amber-500/40 min-w-[90px]">
              <span className="text-[10px] text-amber-400 font-semibold uppercase tracking-wider">VWAP</span>
              <span className="text-lg font-extrabold text-amber-300 font-mono">
                {vwap !== null ? fmt2(vwap) : '—'}
              </span>
            </div>

            {/* Diff */}
            {ltp !== null && vwap !== null && (
              <div className="flex flex-col items-center bg-gray-800 rounded-lg px-3 py-2 border border-gray-600 min-w-[80px]">
                <span className="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">Diff</span>
                <span className={`text-base font-extrabold font-mono ${ltp > vwap ? 'text-emerald-400' : ltp < vwap ? 'text-rose-400' : 'text-yellow-400'}`}>
                  {ltp > vwap ? '+' : ''}{fmt2(ltp - vwap)}
                </span>
              </div>
            )}
          </div>

          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 rounded-full hover:bg-gray-700 text-gray-400 hover:text-white transition-colors"
            title="Close (Esc)"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* ── Chart area ── */}
        <div className="flex-1 overflow-auto p-4">
          {candles.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-72 gap-4">
              <div className="h-10 w-10 rounded-full border-4 border-amber-500 border-t-transparent animate-spin" />
              <div className="text-center">
                <p className="text-gray-300 font-semibold">Waiting for first 1-min candle</p>
                {historyStatus && <p className="text-amber-300 text-xs mt-2">{historyStatus}</p>}
                <p className="text-gray-500 text-sm mt-1">
                  1-minute candles align to clock minute boundaries (HH:MM) like Zerodha.
                  <br />
                  Keep this window open and data will appear automatically once the minute closes.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Legend */}
              <div className="flex items-center gap-5 text-[11px] text-gray-400 mb-3 flex-wrap">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block w-4 h-3 rounded-sm bg-green-500/80 border border-green-500" />
                  Bullish candle (Close ≥ Open)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block w-4 h-3 rounded-sm bg-red-500/80 border border-red-500" />
                  Bearish candle (Close &lt; Open)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block w-8 h-0.5 bg-amber-400 rounded" />
                  VWAP line
                </span>
                <span className="ml-auto text-gray-500 font-mono">
                  {candles.length} candle{candles.length !== 1 ? 's' : ''}
                </span>
              </div>

              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
                <span>First available: {shortTime(candles[0].time)} · {historyStatus || (history?.key === historyKey && !history.archiveAvailable ? 'Archive unavailable; showing available observations.' : 'Earlier unrecorded minutes cannot be recovered.')}</span>
                <div className="flex gap-2">
                  <button type="button" className="rounded border border-gray-600 px-2 py-1 hover:bg-gray-800" onClick={() => { followLatest.current = false; chartContainerRef.current?.scrollTo({ left: 0, behavior: 'smooth' }); }}>← First</button>
                  <button type="button" className="rounded border border-gray-600 px-2 py-1 hover:bg-gray-800" onClick={() => { followLatest.current = true; chartContainerRef.current?.scrollTo({ left: chartContainerRef.current.scrollWidth, behavior: 'smooth' }); }}>Latest →</button>
                </div>
              </div>
              {candles.some(c => c.source === 'sampled_archive') && <p className="mb-3 text-xs text-amber-300">Recovered history uses saved NSE price snapshots. Its highs, lows, volume and rolling VWAP are approximate; missing minutes are not filled. Live candles retain their original values.</p>}

              {/* Scrollable chart */}
              <div
                ref={chartContainerRef}
                tabIndex={0}
                aria-label="Session candles, scroll horizontally to review earlier prices"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  followLatest.current = el.scrollWidth - el.clientWidth - el.scrollLeft < 32;
                }}
                className="overflow-x-scroll bg-gray-950 rounded-xl border border-gray-700/60"
              >
                <CandleChart
                  candles={candles}
                  width={CHART_W}
                  height={CHART_H}
                />
              </div>

              {/* Full session candle table */}
              <div className="mt-4">
                <h4 className="text-xs font-semibold text-gray-400 mb-2 uppercase tracking-wider">
                  Session Candles
                </h4>
                <div className="max-h-72 overflow-auto rounded-lg border border-gray-700/60">
                  <table className="w-full text-xs font-mono text-center">
                    <thead className="sticky top-0 z-10 bg-gray-800 text-gray-300 uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="py-2 px-3 text-left">Time</th>
                        <th className="py-2 px-3">Open</th>
                        <th className="py-2 px-3">High</th>
                        <th className="py-2 px-3">Low</th>
                        <th className="py-2 px-3">Close</th>
                        <th className="py-2 px-3 text-amber-400">VWAP</th>
                        <th className="py-2 px-3">Volume</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-800/80">
                      {[...candles].reverse().map((c, i) => {
                        const bull = c.close >= c.open;
                        return (
                          <tr key={i} className={i === 0 ? 'bg-gray-800/60' : ''}>
                            <td className="py-1.5 px-3 text-left text-gray-400">{shortTime(c.time)}</td>
                            <td className="py-1.5 px-3 text-gray-200">{fmt2(c.open)}</td>
                            <td className="py-1.5 px-3 text-emerald-400">{fmt2(c.high)}</td>
                            <td className="py-1.5 px-3 text-rose-400">{fmt2(c.low)}</td>
                            <td className={`py-1.5 px-3 font-bold ${bull ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {fmt2(c.close)}
                            </td>
                            <td className="py-1.5 px-3 text-amber-300 font-bold">{fmt2(c.vwap)}</td>
                            <td className="py-1.5 px-3 text-gray-300">
                              {c.volume === null ? '—' : c.volume.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="px-6 py-2.5 border-t border-gray-700 bg-gray-900/80 rounded-b-2xl shrink-0 flex items-center justify-between text-[11px] text-gray-500">
          <span>Click anywhere outside or press <kbd className="px-1 py-0.5 bg-gray-700 rounded text-gray-300">Esc</kbd> to close</span>
          <span>Updates on 1-min candle close</span>
        </div>
      </div>
    </div>
  );
};

export default StrikeVwapModal;

