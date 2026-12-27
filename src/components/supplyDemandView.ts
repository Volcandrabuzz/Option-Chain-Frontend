import type { PriceSample } from './zonePriceLines';
export type Candle = PriceSample & { time: number; end: number; open: number; high: number; low: number };
export type Zone = { side: 'Supply' | 'Demand'; frame: number; top: number; bottom: number; start: number;
  confirmed: number; tested: boolean; flipped: boolean; end: number; first_retest_at: number | null;
  zone_id: string; parent_zone_id: string | null; original_zone_id: string; flip_count: number };
export type Appearance = { supply: string; demand: string; testedAlpha: number; labels: boolean; borders: boolean };
export const interval = (frame: number) => frame === 10080 ? '1W' : frame === 1440 ? '1D' :
  frame >= 60 ? (frame / 60) + 'h' : frame + 'm';
const date = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short',
  hour: '2-digit', minute: '2-digit', hour12: false });
export const stamp = (time: number) => date.format(time * 1000);
const price = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n: number) => price.format(n);
export const status = (z: Zone) => z.end ? 'Invalidated' : (z.flipped ? 'Flipped / ' : '') + (z.tested ? 'Tested' : 'Fresh');
