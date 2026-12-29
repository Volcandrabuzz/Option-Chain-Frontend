import { useEffect, useRef, useState } from 'react';
import { interval, money, stamp, status, type Appearance, type Candle, type Zone } from './supplyDemandView';
import ZonePriceLegend from './ZonePriceLegend';
import { drawPriceLines, futuresPrices } from './zonePriceLines';
import { zonePixels } from './zoneGeometry';

const left = 8, right = 76, top = 12, bottom = 32;

export default function SupplyDemandChart({
  candles,
  zones,
  look,
}: {
  candles: Candle[];
  zones: Zone[];
  look: Appearance;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [showFutures, setShowFutures] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !candles.length) return;
    function draw() {
      if (!canvas) return;
      const width = canvas.clientWidth,
        height = canvas.clientHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx || width <= left + right) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.scale(ratio, ratio);
      const visible = zones.filter((z) => !z.end || z.end > candles[0].time);
      const futures = showFutures ? futuresPrices(candles) : [];
      const min = Math.min(...candles.map((b) => b.low), ...visible.map((z) => z.bottom), ...futures);
      const max = Math.max(...candles.map((b) => b.high), ...visible.map((z) => z.top), ...futures);
      const pad = Math.max((max - min) * 0.04, 0.05);
      const y = (p: number) => top + ((max + pad - p) / (max - min + 2 * pad)) * (height - top - bottom);
      const step = (width - right - left) / candles.length;
      const x = (i: number) => left + step * i;
      const boundary = (time: number) => {
        const i = candles.findIndex((b) => b.end > time);
        if (i < 0) return x(candles.length);
        const b = candles[i];
        return x(i + Math.max(0, (time - b.time) / (b.end - b.time)));
      };
      ctx.font = '11px system-ui';
      for (let i = 0; i <= 4; i++) {
        const value = min + ((max - min) * i) / 4;
        ctx.fillStyle = '#263346';
        ctx.fillRect(left, y(value), width - left - right, 1);
        ctx.fillStyle = '#aab8ca';
        ctx.fillText(money(value), width - right + 7, y(value) + 4);
      }
      for (const z of visible) {
        const from = boundary(z.start),
          to = z.end ? boundary(z.end) : width - right;
        const color = z.side === 'Supply' ? look.supply : look.demand;
        const band = zonePixels(z.top, z.bottom, y);
        const h = band.height;
        ctx.fillStyle = color;
        ctx.globalAlpha = z.end ? 0.12 : z.tested ? Math.max(0.24, 1 - look.testedAlpha / 100) : 0.32;
        ctx.fillRect(from, band.y, to - from, h);
        ctx.globalAlpha = 1;
        if (look.borders || !z.end) {
          ctx.strokeStyle = color;
          ctx.strokeRect(from, band.y, to - from, h);
        }
        if (look.labels) {
          ctx.save();
          const label = interval(z.frame) + ' ' + z.side;
          ctx.font = 'bold 10px system-ui';
          ctx.fillStyle = color;
          ctx.textAlign = 'right';
          if (to - from > ctx.measureText(label).width + 12) {
            ctx.fillStyle = '#0b1220';
            ctx.fillRect(to - ctx.measureText(label).width - 9, band.y - 12, ctx.measureText(label).width + 8, 13);
            ctx.fillStyle = color;
            ctx.fillText(label, to - 4, band.y - 2);
          }
          ctx.restore();
        }
      }
      const body = Math.max(1, Math.min(9, step * 0.7));
      candles.forEach((b, i) => {
        const mid = x(i + 0.5);
        ctx.fillStyle = b.close >= b.open ? '#e2e8f0' : '#8795a8';
        ctx.fillRect(mid, y(b.high), 1, Math.max(1, y(b.low) - y(b.high)));
        ctx.fillRect(
          mid - body / 2,
          Math.min(y(b.open), y(b.close)),
          body,
          Math.max(1, Math.abs(y(b.open) - y(b.close)))
        );
      });
      ctx.fillStyle = '#aab8ca';
      drawPriceLines(ctx, candles, (i) => x(i + 0.5), y, showFutures);
      const ticks = Math.max(1, Math.min(candles.length, Math.floor((width - right - left) / 115)));
      for (let j = 0; j < ticks; j++) {
        const i = Math.floor((j * candles.length) / ticks);
        ctx.fillText(stamp(candles[i].time), x(i), height - 9);
      }
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [candles, zones, look, showFutures]);

  const selected = candles[hover ?? candles.length - 1] ?? candles[candles.length - 1];

  return (
    <figure className="space-y-2.5">
      {selected && (
        <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400 tabular-nums">
          <ZonePriceLegend bar={selected} />
          <div className="flex flex-wrap items-center gap-3 px-2.5 py-1 rounded-md bg-gray-950 border border-gray-800 font-mono text-[11px]">
            <span className="text-gray-300">{stamp(selected.time)} IST</span>
            <span>
              O <strong className="text-white">{money(selected.open)}</strong>
            </span>
            <span>
              H <strong className="text-emerald-300">{money(selected.high)}</strong>
            </span>
            <span>
              L <strong className="text-rose-300">{money(selected.low)}</strong>
            </span>
          </div>
        </figcaption>
      )}
      <button type="button" onClick={() => setShowFutures(!showFutures)}
        className="rounded border border-gray-700 px-3 py-1 text-xs text-gray-300">
        {showFutures ? 'Hide futures overlay' : 'Show futures overlay'}
      </button>
      <div className="rounded-lg border border-gray-800 bg-gray-950/90 p-2">
        <canvas
          ref={ref}
          className="w-full h-[28rem] block rounded"
          aria-label="Confirmed index candles with supply and demand zones"
          role="img"
          onPointerLeave={() => setHover(null)}
          onPointerMove={(e) => {
            const bounds = e.currentTarget.getBoundingClientRect();
            const i = Math.floor(
              ((e.clientX - bounds.left - left) / (bounds.width - left - right)) * candles.length
            );
            setHover(i >= 0 && i < candles.length ? i : null);
          }}
        />
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {zones.filter(z => !z.end).slice(0, 12).map(z => (
          <div key={z.zone_id} className="rounded-lg border border-gray-700 bg-gray-950 px-3 py-2 text-xs"
            style={{ borderLeft: '4px solid ' + (z.side === 'Supply' ? look.supply : look.demand) }}>
            <strong style={{ color: z.side === 'Supply' ? look.supply : look.demand }}>
              {interval(z.frame)} {z.side}
            </strong>
            <span className="float-right text-gray-400">{status(z)}</span>
            <div className="mt-1 font-mono text-gray-100">{money(z.bottom)} – {money(z.top)}</div>
          </div>
        ))}
      </div>
    </figure>
  );
}
