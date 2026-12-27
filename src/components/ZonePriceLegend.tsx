import { formatClose, futuresColor, spotColor, type PriceSample } from './zonePriceLines';

export default function ZonePriceLegend({ bar }: { bar: PriceSample }) {
  return <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs tabular-nums">
    <span style={{ color: spotColor }}>━ Spot close <strong>{formatClose(bar.close)}</strong></span>
    <span style={{ color: futuresColor }}>┄ Futures close <strong>{formatClose(bar.futures_close)}</strong></span>
  </div>;
}
