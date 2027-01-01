import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Chart as ChartJS, LinearScale, PointElement, Tooltip, type Plugin } from 'chart.js';
import { Scatter } from 'react-chartjs-2';
import { Clock, Eye, EyeOff, Sliders } from 'lucide-react';
import { buildApiUrl } from '../context/AuthContext';
import ZonePriceLegend from './ZonePriceLegend';
import { drawPriceLines, formatClose, futuresPrices, type PriceSample } from './zonePriceLines';
import { zonePixels } from './zoneGeometry';

ChartJS.register(LinearScale, PointElement, Tooltip);

type Candle = PriceSample & { time: number; open: number; high: number; low: number; samples: number };
type Zone = { origin: number; top: number; bottom: number; break_time: number | null };
type View = {
  bullish: Zone[];
  bearish: Zone[];
  bullish_breakers: Zone[];
  bearish_breakers: Zone[];
  labels: { time: number; price: number; down: boolean }[];
};
type Settings = { length: number; bulls: number; bears: number; body: boolean; labels: boolean };
type Payload = {
  archive?: { minutes: number; limit: number; first: number | null; last: number | null };
  candles: Candle[];
  timeframe: number;
  timeframes: number[];
  settings: Settings;
  enabled: boolean;
  data_source?: string;
  confirmed: View;
  preview: View | null;
  live: boolean;
  ready: boolean;
};

const stamp = (t: number) =>
  new Date(t * 1000).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

const money = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

const zoneKey = (z: Zone) => `${z.origin}:${z.top}:${z.bottom}:${z.break_time}`;

function ZoneChart({ data, preview }: { data: Payload; preview: boolean }) {
  const [highlight, setHighlight] = useState<string | null>(null);
  const chartRef = useRef<ChartJS<'scatter'>>(null);
  const highlightRef = useRef<string | null>(null);
  useEffect(() => { highlightRef.current = highlight; chartRef.current?.draw(); }, [highlight]);
  const reduced = useReducedMotion();
  const [showFutures, setShowFutures] = useState(false);
  const bars = data.live && !preview ? data.candles.slice(0, -1) : data.candles;
  const state = preview && data.preview ? data.preview : data.confirmed;
  if (!bars.length) {
    return (
      <div className="h-52 flex flex-col items-center justify-center rounded-lg border border-dashed border-gray-800 bg-gray-950/60 text-gray-400">
        <Clock className="w-5 h-5 mb-2 text-gray-500 animate-pulse" />
        <p className="text-xs font-medium">
          Waiting for {preview ? 'sampled' : 'completed'} candles…
        </p>
        <p className="text-[11px] text-gray-500 mt-0.5">
          Candles will appear automatically once market observations arrive.
        </p>
      </div>
    );
  }

  const zones = [...state.bullish, ...state.bearish, ...state.bullish_breakers, ...state.bearish_breakers];
  const futures = showFutures ? futuresPrices(bars) : [];
  const lows = [...bars.map((b) => b.low), ...zones.map((z) => z.bottom), ...futures];
  const highs = [...bars.map((b) => b.high), ...zones.map((z) => z.top), ...futures];
  const pad = Math.max(1, (Math.max(...highs) - Math.min(...lows)) * 0.05);

  const paint: Plugin<'scatter'> = {
    id: 'luxalgo-zones',
    beforeDatasetsDraw(chart) {
      const {
        ctx,
        chartArea: a,
        scales: { x, y },
      } = chart;
      const px = (time: number) => {
        if (time < bars[0].time) return a.left;
        const i = bars.findIndex((b) => b.time >= time);
        return i < 0 ? a.right : x.getPixelForValue(i);
      };
      ctx.save();
      ctx.beginPath();
      ctx.rect(a.left, a.top, a.width, a.height);
      ctx.clip();
      for (const [blocks, original, breaker] of [
        [state.bullish, '#2157f3', '#ff1100'],
        [state.bearish, '#ff5d00', '#0cb51a'],
        [state.bearish_breakers, '#2157f3', '#ff1100'],
        [state.bullish_breakers, '#ff5d00', '#0cb51a'],
      ] as const) {
        for (const z of blocks) {
          const band = zonePixels(z.top, z.bottom, v => y.getPixelForValue(v));
          const top = band.y;
          const bottom = band.y + band.height;
          const segment = (from: number, to: number, color: string, dash: boolean) => {
            const active = highlightRef.current === zoneKey(z);
            ctx.fillStyle = color + (active ? '99' : '55');
            ctx.lineWidth = active ? 3 : 1;
            ctx.fillRect(from, top, to - from, bottom - top);
            ctx.strokeStyle = color;
            ctx.setLineDash(dash ? [6, 4] : []);
            ctx.beginPath();
            for (const v of [top, bottom]) {
              ctx.moveTo(from, v);
              ctx.lineTo(to, v);
            }
            ctx.stroke();
          };
          const split = z.break_time === null ? a.right : px(z.break_time);
          segment(px(z.origin), split, original, false);
          if (z.break_time !== null) segment(split, a.right, breaker, true);
        }
      }
      ctx.setLineDash([]);
      const width = Math.max(1, Math.min(10, Math.abs(x.getPixelForValue(1) - x.getPixelForValue(0)) * 0.68));
      bars.forEach((b, i) => {
        const cx = x.getPixelForValue(i);
        const o = y.getPixelForValue(b.open);
        const c = y.getPixelForValue(b.close);
        ctx.fillStyle = ctx.strokeStyle = b.close >= b.open ? '#e2e8f0' : '#788498';
        ctx.beginPath();
        ctx.moveTo(cx, y.getPixelForValue(b.high));
        ctx.lineTo(cx, y.getPixelForValue(b.low));
        ctx.stroke();
        ctx.fillRect(cx - width / 2, Math.min(o, c), width, Math.max(1, Math.abs(o - c)));
      });
      drawPriceLines(ctx, bars, (i) => x.getPixelForValue(i), (value) => y.getPixelForValue(value), showFutures);
      for (const l of state.labels) {
        if (l.time >= bars[0].time && l.time <= bars[bars.length - 1].time) {
          ctx.fillStyle = l.down ? '#ff5d00' : '#2157f3';
          ctx.fillText(l.down ? '▼' : '▲', px(l.time) - 4, y.getPixelForValue(l.price) + (l.down ? -4 : 12));
        }
      }
      ctx.restore();
    },
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ZonePriceLegend bar={bars[bars.length - 1]} />
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30">
            Bull OB: {state.bullish.length}
          </span>
          <span className="px-2 py-0.5 rounded bg-orange-500/15 text-orange-300 border border-orange-500/30">
            Bear OB: {state.bearish.length}
          </span>
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            Bull Breaker: {state.bullish_breakers.length}
          </span>
          <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
            Bear Breaker: {state.bearish_breakers.length}
          </span>
        </div>
      </div>
      <button type="button" onClick={() => setShowFutures(!showFutures)}
        className="rounded border border-gray-700 px-3 py-1 text-xs text-gray-300">
        {showFutures ? 'Hide futures overlay' : 'Show futures overlay'}
      </button>
      <div className="relative h-[28rem] rounded-lg border border-gray-800 bg-gray-950/90 p-2" onMouseLeave={() => setHighlight(null)}>
        <Scatter
          ref={chartRef}
          plugins={[paint]}
          key={JSON.stringify([bars[0].time, bars[bars.length - 1], state, preview, showFutures])}
          data={{
            datasets: [
              {
                label: 'Underlying',
                data: bars.map((b, i) => ({ x: i, y: b.close })),
                pointRadius: 0,
                pointHitRadius: 10,
              },
            ],
          }}
          options={{
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { intersect: false, mode: 'nearest', axis: 'x' },
            onHover: (event) => {
              const chart = chartRef.current;
              if (!chart || event.x == null || event.y == null) return;
              const { x, y } = chart.scales;
              const px = (time: number) => { if (time < bars[0].time) return chart.chartArea.left; const i = bars.findIndex(b => b.time >= time); return i < 0 ? chart.chartArea.right : x.getPixelForValue(i); };
              const hit = zones.find(z => event.x! >= px(z.origin) && event.x! <= chart.chartArea.right && event.y! >= Math.min(y.getPixelForValue(z.top), y.getPixelForValue(z.bottom)) && event.y! <= Math.max(y.getPixelForValue(z.top), y.getPixelForValue(z.bottom)));
              setHighlight(hit ? zoneKey(hit) : null);
            },
            plugins: {
              legend: { display: false },
              tooltip: {
                enabled: false,
                external: ({ chart, tooltip }) => {
                  const parent = chart.canvas.parentElement;
                  if (!parent) return;
                  let element = parent.querySelector<HTMLDivElement>('.zone-chart-tooltip');
                  if (!element) { element = document.createElement('div'); element.className = 'zone-chart-tooltip'; parent.appendChild(element); }
                  if (!tooltip.opacity) { element.style.opacity = '0'; return; }
                  element.textContent = '';
                  const lines = [...tooltip.title, ...tooltip.body.flatMap(item => item.lines)];
                  lines.forEach((line, index) => { const row = document.createElement('div'); row.textContent = line; if (!index) row.className = 'zone-chart-tooltip-title'; element!.appendChild(row); });
                  element.style.opacity = '1';
                  element.style.transform = `translate(${Math.min(tooltip.caretX + 14, chart.width - 215)}px, ${Math.max(8, tooltip.caretY - 35)}px)`;
                },
                backgroundColor: 'rgba(15, 23, 42, 0.95)',
                borderColor: '#334155',
                borderWidth: 1,
                padding: 10,
                callbacks: {
                  label: (item) => {
                    const b = bars[item.dataIndex];
                    return [
                      stamp(b.time) + ' IST',
                      'O ' + money(b.open) + '  H ' + money(b.high),
                      'L ' + money(b.low) + '  Spot close ' + formatClose(b.close),
                      'Futures close ' + formatClose(b.futures_close),
                      b.samples + ' samples',
                    ];
                  },
                },
              },
            },
            scales: {
              x: {
                min: -1,
                max: bars.length + 2,
                grid: { color: 'rgba(55, 65, 81, 0.35)' },
                ticks: {
                  color: '#9ca3af',
                  font: { size: 10 },
                  maxTicksLimit: 6,
                  precision: 0,
                  callback: (v) => (bars[Number(v)] ? stamp(bars[Number(v)].time) : ''),
                },
              },
              y: {
                position: 'right',
                min: Math.min(...lows) - pad,
                max: Math.max(...highs) + pad,
                grid: { color: 'rgba(55, 65, 81, 0.35)' },
                ticks: { color: '#9ca3af', font: { size: 10 } },
              },
            },
          }}
        />
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {([
          [state.bullish, 'Bull OB', '#60a5fa'],
          [state.bearish, 'Bear OB', '#fb923c'],
          [state.bullish_breakers, 'Bull Breaker', '#34d399'],
          [state.bearish_breakers, 'Bear Breaker', '#fb7185'],
        ] as const).flatMap(([blocks, name, color]) => blocks.map((z, i) => (
          <motion.div key={name + z.origin + i} initial={reduced ? false : {opacity: 0, y: 8}} whileInView={{opacity: 1, y: 0}} viewport={{once: true}} transition={{duration: .2, delay: Math.min(i * .04, .12)}} tabIndex={0}
            onMouseEnter={() => setHighlight(zoneKey(z))} onMouseLeave={() => setHighlight(null)} onFocus={() => setHighlight(zoneKey(z))} onBlur={() => setHighlight(null)}
            className={`terminal-zone-card rounded-lg border bg-gray-950 px-3 py-2 text-xs ${highlight === zoneKey(z) ? 'zone-highlighted' : 'border-gray-700'}`}
            style={{ borderLeft: '4px solid ' + color, borderColor: highlight === zoneKey(z) ? color : undefined }}>
            <strong style={{ color }}>{name}</strong>
            <div className="mt-1 font-mono text-gray-100">{money(z.bottom)} – {money(z.top)}</div>
            <div className="text-gray-400">{stamp(z.origin)} IST</div>
          </motion.div>
        )))}
      </div>
    </div>
  );
}

export default function OrderBlocksPanel({ symbol }: { symbol: string }) {
  const [enabled, toggle] = useState(true);
  const [preview, setPreview] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [frame, setFrame] = useState('');
  const [params, setParams] = useState<Partial<Settings>>({});
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setError('');
    async function poll() {
      const query = new URLSearchParams({ symbol });
      if (frame) query.set('timeframe', frame);
      Object.entries(params).forEach(([k, v]) => query.set(k, String(v)));
      try {
        const res = await fetch(buildApiUrl('/api/order-blocks') + '?' + query, { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        const body = await res.json();
        if (!controller.signal.aborted) {
          setData(body);
          setError('');
        }
      } catch {
        if (!controller.signal.aborted) setError('Candle data unavailable. Retrying…');
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 5000);
    }
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, symbol, frame, params]);

  const numInputClass =
    'w-16 rounded-md border border-gray-700 bg-gray-900 px-2 py-1 text-xs font-mono text-white focus:border-blue-500 focus:outline-none';

  return (
    <section className="terminal-surface p-5 space-y-4 mb-6">
      {/* Header Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 ${
          enabled ? 'pb-3 border-b border-gray-700/80' : ''
        }`}
      >
        <div>
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-400 animate-pulse" />
            <h2 className="text-base font-bold text-white tracking-wide">
              Order Blocks &amp; Breaker Blocks
            </h2>
            <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-orange-500/20 text-orange-400 border border-orange-500/30">
              {symbol}
            </span>
          </div>
          <p className="text-xs text-gray-400 mt-0.5">
            {(data?.data_source || 'NSE')} sampled index OHLC · IST ·{' '}
            {preview && data?.live ? 'Intrabar Provisional' : 'Confirmed Candles'}
          </p>
        </div>

        <div className="flex items-center gap-2">
        {enabled && <button type="button" onClick={() => setShowSettings(!showSettings)} aria-expanded={showSettings}
          className="flex items-center gap-2 rounded-lg border border-gray-600 bg-gray-800 px-3 py-1.5 text-xs font-bold text-gray-200">
          <Sliders className="h-3.5 w-3.5" /> Indicator Settings
        </button>}
        <button
          type="button"
          onClick={() => toggle((prev) => !prev)}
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

      {enabled && (
        <>
          {error && (
            <div
              role="status"
              className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-300"
            >
              {error}
            </div>
          )}

          {data ? (
            !data.enabled ? (
              <div className="rounded-lg border border-gray-800 bg-gray-950/60 p-4 text-xs text-gray-400">
                Disabled in server configuration.
              </div>
            ) : (
              <>
                {/* Controls Toolbar */}
                {data.archive && (
                  <p className="text-xs text-gray-400">
                    {data.archive.minutes.toLocaleString()} stored minute candles ·
                    {' '}{data.archive.first ? 'Since ' + stamp(data.archive.first) + ' IST' : 'No history yet'} ·
                    {' '}Limit {data.archive.limit.toLocaleString()} per index
                  </p>
                )}
                <div className="space-y-3 rounded-lg border border-gray-700 bg-gray-950/70 p-4">
                {showSettings && <h3 className="text-sm font-bold text-white">Order Block Settings</h3>}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Timeframe Segmented Pills */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400 mr-1">
                      Interval
                    </span>
                    <div className="inline-flex rounded-lg bg-gray-900 p-0.5 border border-gray-800">
                      {data.timeframes.map((f) => {
                        const active = data.timeframe === f;
                        return (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setFrame(String(f))}
                            className={`px-2.5 py-1 rounded-md text-xs font-bold transition-colors ${
                              active
                                ? 'bg-blue-600 text-white shadow-sm'
                                : 'text-gray-400 hover:text-gray-200'
                            }`}
                          >
                            {f}m
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {showSettings && <>
                  {/* Numeric Settings */}
                  <div className="flex flex-wrap items-center gap-3 text-xs text-gray-300">
                    {(['length', 'bulls', 'bears'] as const).map((k, i) => (
                      <label key={k} className="flex items-center gap-1.5">
                        <span className="text-gray-400 font-medium">
                          {['Lookback', 'Bull Zones', 'Bear Zones'][i]}
                        </span>
                        <input
                          className={numInputClass}
                          type="number"
                          defaultValue={data.settings[k]}
                          min={i ? 0 : 3}
                          max={i ? 100 : 500}
                          onBlur={(e) => {
                            if (
                              e.target.value &&
                              e.target.validity.valid &&
                              +e.target.value !== data.settings[k]
                            ) {
                              setParams((p) => ({ ...p, [k]: +e.target.value }));
                            }
                          }}
                        />
                      </label>
                    ))}
                  </div>

                  {/* Toggle Pill Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {(['body', 'labels'] as const).map((k, i) => {
                      const active = data.settings[k];
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setParams((p) => ({ ...p, [k]: !active }))}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                            active
                              ? 'bg-indigo-600/25 text-indigo-200 border-indigo-500/50'
                              : 'bg-gray-900 text-gray-400 border-gray-700 hover:text-gray-200'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              active ? 'bg-indigo-400' : 'bg-gray-600'
                            }`}
                          />
                          <span>{i ? 'Polarity Labels' : 'Candle Bodies'}</span>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setPreview((prev) => !prev)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
                        preview
                          ? 'bg-emerald-600/25 text-emerald-200 border-emerald-500/50'
                          : 'bg-gray-900 text-gray-400 border-gray-700 hover:text-gray-200'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          preview ? 'bg-emerald-400' : 'bg-gray-600'
                        }`}
                      />
                      <span>Intrabar Preview</span>
                    </button>
                  </div>
                  </>}
                </div>
                {showSettings && <div className="space-y-1 text-xs text-gray-400">
                  <p><strong className="text-gray-200">Candle bodies</strong> uses open and close for block boundaries. Off uses the full high and low.</p>
                  <p><strong className="text-gray-200">Polarity labels</strong> marks detected swing direction on the chart.</p>
                  <p><strong className="text-gray-200">Intrabar preview</strong> includes the forming candle. Preview blocks can change before it closes.</p>
                  <p><strong className="text-gray-200">Lookback</strong> controls swing detection. Bull and bear zones limit how many blocks are displayed.</p>
                  <p>Indicator attribution · LuxAlgo · <a className="underline" href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a></p>
                </div>}
                </div>

                {data.ready ? (
                  <ZoneChart data={data} preview={preview} />
                ) : (
                  <div className="h-44 flex flex-col items-center justify-center rounded-lg border border-dashed border-gray-800 bg-gray-950/60 text-gray-400">
                    <Clock className="w-5 h-5 mb-2 text-gray-500 animate-pulse" />
                    <p className="text-xs font-medium">Waiting for candle archive initialization…</p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 pt-1">
                  <span>
                    {data.data_source} sampled index OHLC · IST ·{' '}
                    {preview && data.live ? 'Provisional candle' : 'Confirmed candles'}
                  </span>
                </div>
              </>
            )
          ) : (
            !error && (
              <div className="h-36 flex items-center justify-center rounded-lg border border-gray-800 bg-gray-950/60 text-xs text-gray-400">
                Loading candles…
              </div>
            )
          )}
        </>
      )}
    </section>
  );
}
