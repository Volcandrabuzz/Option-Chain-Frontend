export const checks = {
  KFintech: 'https://ipostatus.kfintech.com/',
  'MUFG Intime': 'https://in.mpms.mufg.com/Initial_Offer/public-issues.html',
  Bigshare: 'https://www.bigshareonline.com/ipo_Allotment.html',
  NSE: 'https://www.nseindia.com/products/dynaContent/equities/ipos/ipo_login.jsp',
  BSE: 'https://www.bseindia.com/investors/appli_check.aspx',
};
export const sources = {
  offer: 'https://nsearchives.nseindia.com/content/equities/IPO_RHP_HYUNDAI.pdf',
  basis: 'https://nsearchives.nseindia.com/web/sites/default/files/inline-files/BOA_HUYNDAI.pdf',
  sector: 'https://www.niftyindices.com/Index_Dashboard/Index_Dashboard_SEP2024.pdf',
  directory: 'https://www.nseindia.com/market-data/all-upcoming-issues-ipo',
};
export interface IpoEnrichment {
  label: string; asOf: string; source: string; basis: string; years: string[];
  financials: Record<string, number[]>; objects: string[];
}
export interface Issue {
  symbol: string; company: string; board: string; open: string; close: string;
  sector?: string; listing?: string; allotment?: string; registrar?: string;
  fresh?: number; price?: string; lot?: string; size?: string; asOf?: string;
  total?: number | string; qib?: number; nii?: number; retail?: number;
  small?: number; big?: number; filed?: boolean; prospectus?: string; faceValue?: string; leadManagers?: string; drhp?: string; basisOfAllotment?: string; description?: string; sector_mapping?: SectorMapping; enrichment?: IpoEnrichment; subscriptionSource?: string; termsSource?: string;
}
// Final pre-rejection bid quantities from the NSE basis-of-allotment notice.
export const archived: Issue = {
  symbol: 'HYUNDAI', company: 'Hyundai Motor India', board: 'Mainboard', sector: 'Automobiles',
  open: '2024-10-15', close: '2024-10-17', allotment: '2024-10-19', listing: '2024-10-22',
  registrar: 'KFintech', fresh: 0, price: '₹1,865–1,960', lot: '7', size: '₹27,870.16 cr (cap)',
  asOf: '19 Oct 2024 · final filing', total: 1.96, qib: 6.97, nii: (4634126+8254547)/(7070815+14141630),
  retail: 0.48, small: 0.66, big: 0.58, filed: true,
};
export const financials = [
  ['Operating revenue (₹ cr)', '47,378.43', '60,307.58', '69,829.06'],
  ['PAT (₹ cr)', '2,901.59', '4,709.25', '6,060.04'],
  ['Diluted EPS (₹)', '35.71', '57.96', '74.58'],
  ['RoNW (%)', '17.21', '23.48', '56.82'],
  ['Debt / equity', '—', '—', '0.07'],
];
export const todayIST = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const status = (i: Issue, today: string) => i.listing && i.listing <= today ? 'Listed' : today < i.open ? 'Upcoming' : today > i.close ? 'Closed' : 'Open';
export const multiple = (n?: number|string) => n == null || !Number.isFinite(Number(n)) ? '—' : Number(n).toFixed(2)+'×';
export const odds = (n?: number) => !n || n <= 0 ? '—' : n <= 1 ? 'Within quota' : (100/n).toFixed(1)+'%';
export const displayDate = (date?: string) => date ? new Date(date+'T12:00:00Z').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}) : '—';
export function registrarUrl(name = '') {
  if (/kfin|karvy/i.test(name)) return checks.KFintech;
  if (/intime|mufg/i.test(name)) return checks['MUFG Intime'];
  if (/bigshare/i.test(name)) return checks.Bigshare;
  return checks.NSE;
}

export function parsePrice(value?: string | null) {
  const numbers = value?.match(/\d[\d,]*(?:\.\d+)?/g)?.map(v => Number(v.replace(/,/g, ''))) ?? [];
  return numbers.length ? { low: numbers[0], high: numbers.length > 1 ? numbers[1] : numbers[0] } : null;
}
export function parseLot(value?: string | null) {
  const match = value?.match(/^\s*([\d,]+)(?:\s*(?:equity|shares|sh|$))/i);
  return match ? Number(match[1].replace(/,/g, '')) : null;
}
export function parseIssue(value?: string | null, knownFresh?: number | null, upper?: number) {
  if (!value) return { total: null, fresh: knownFresh ?? null };
  const number = '[\\d,]+(?:\\.\\d+)?';
  const amountPattern = new RegExp(`(?:₹|Rs\\.?)\\s*(${number})\\s*(crores?|cr|million|billion)`, 'gi');
  const amounts = [...value.matchAll(amountPattern)].map(m => ({ value: Number(m[1].replace(/,/g, '')) * (/million/i.test(m[2]) ? .1 : /billion/i.test(m[2]) ? 100 : 1), index: m.index! }));
  const freshMatch = value.match(new RegExp(`fresh issue[^.;]*?(?:₹|Rs\\.?)\\s*(${number})\\s*(crores?|cr|million|billion)`, 'i'));
  const sharesMatch = value.match(/offer (?:for|of) sale[^.;]*?([\d,]+)\s+equity shares/i);
  let total = amounts.length === 1 && !/offer for sale/i.test(value) ? amounts[0].value : null;
  let fresh = knownFresh ?? null;
  if (freshMatch && sharesMatch && upper) {
    const f = Number(freshMatch[1].replace(/,/g,'')) * (/million/i.test(freshMatch[2]) ? .1 : /billion/i.test(freshMatch[2]) ? 100 : 1);
    const ofs = Number(sharesMatch[1].replace(/,/g,'')) * upper / 10000000;
    total = f + ofs;
    fresh = total > 0 ? f / total * 100 : null;
  } else if (knownFresh === 0 && sharesMatch && upper) total = Number(sharesMatch[1].replace(/,/g,'')) * upper / 10000000;
  else if (amounts.length === 1 && (knownFresh === 0 || knownFresh === 100)) total = amounts[0].value;
  return { total, fresh };
}
export const money = (v: number) => '₹' + v.toLocaleString('en-IN', {maximumFractionDigits: 2});
export function estimatedAllotment(close: string) {
  const date = new Date(close + 'T12:00:00Z');
  do { date.setUTCDate(date.getUTCDate()+1); } while ([0,6].includes(date.getUTCDay()));
  return date.toISOString().slice(0,10);
}

export interface SectorMapping { name: string | null; index: string | null; inferred: boolean }
export function resolveIpoSector(name: string, rawSector?: string | null, description?: string | null): SectorMapping {
  const rules: [RegExp, string, string][] = [
    [/cable|electrical|power/i, 'Power / Electricals', 'Nifty Energy'],
    [/food|beverage|consumer|fmcg/i, 'Food / FMCG', 'Nifty FMCG'],
    [/software|technology|\bIT\b/i, 'Information Technology', 'Nifty IT'],
    [/pharma|health|medical/i, 'Pharma / Healthcare', 'Nifty Pharma'],
    [/finance|financ|bank|capital|insurance/i, 'Financial Services', 'Nifty Financial Services'],
    [/realty|real estate|infra|construction|buildspace/i, 'Infrastructure / Realty', 'Nifty Realty'],
    [/automobile|automotive|motors|auto/i, 'Automobiles', 'Nifty Auto'],
  ];
  const match = [rawSector, description, name].filter(Boolean).map(text => rules.find(([pattern]) => pattern.test(text!))).find(Boolean);
  return {name: rawSector || match?.[1] || null, index: match?.[2] || null, inferred: !rawSector && !!match};
}
