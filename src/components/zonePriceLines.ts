export type PriceSample = { close: number; futures_close?: number | null };

export const spotColor = '#38bdf8';
export const futuresColor = '#fbbf24';
const priceFormat = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatClose(price: number | null | undefined) {
  return typeof price === 'number' && Number.isFinite(price) ? priceFormat.format(price) : 'Unavailable';
}

export function futuresPrices(bars: PriceSample[]): number[] {
  return bars.flatMap(b => typeof b.futures_close === 'number' && Number.isFinite(b.futures_close) ? [b.futures_close] : []);
}

export function drawPriceLines(ctx: CanvasRenderingContext2D, bars: PriceSample[],
  x: (i: number) => number, y: (price: number) => number, showFutures = true) {
  ctx.save();
  for (const field of ['close', 'futures_close'] as const) {
    if (field === 'futures_close' && !showFutures) continue;
    ctx.strokeStyle = ctx.fillStyle = field === 'close' ? spotColor : futuresColor;
    ctx.lineWidth = 1.6;
    ctx.setLineDash(field === 'close' ? [] : [5, 3]);
    ctx.beginPath();
    let previous = false;
    bars.forEach((bar, i) => {
      const price = bar[field];
      if (typeof price !== 'number' || !Number.isFinite(price)) {
        previous = false;
        return;
      }
      const px = x(i), py = y(price);
      if (previous) ctx.lineTo(px, py);
      else {
        ctx.moveTo(px, py);
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }
      previous = true;
    });
    ctx.stroke();
  }
  ctx.restore();
}
