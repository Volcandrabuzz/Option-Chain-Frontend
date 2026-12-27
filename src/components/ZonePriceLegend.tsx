import { formatClose, futuresColor, spotColor, type PriceSample } from './zonePriceLines';

export default function ZonePriceLegend({ bar }: { bar: PriceSample }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-gray-950 border border-gray-800 font-mono"
        style={{ color: spotColor }}
      >
        <span className="inline-block w-3 h-0.5 rounded" style={{ backgroundColor: spotColor }} />
        Spot <strong className="text-white">{formatClose(bar.close)}</strong>
      </span>
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-gray-950 border border-gray-800 font-mono"
        style={{ color: futuresColor }}
      >
        <span
          className="inline-block w-3 h-0 border-t-2 border-dashed"
          style={{ borderColor: futuresColor }}
        />
        Futures <strong className="text-white">{formatClose(bar.futures_close)}</strong>
      </span>
    </div>
  );
}
