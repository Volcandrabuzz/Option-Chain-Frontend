import { useEffect, useState } from 'react';
import { Chart as ChartJS, LinearScale, PointElement, Tooltip, type Plugin } from 'chart.js';
import { Scatter } from 'react-chartjs-2';
import { buildApiUrl } from '../context/AuthContext';
import ZonePriceLegend from './ZonePriceLegend';
import { drawPriceLines, formatClose, futuresPrices, type PriceSample } from './zonePriceLines';

ChartJS.register(LinearScale, PointElement, Tooltip);

type Candle = PriceSample & {time:number; open:number; high:number; low:number; samples:number};
type Zone = {origin:number; top:number; bottom:number; break_time:number|null};
type View = {bullish:Zone[]; bearish:Zone[]; bullish_breakers:Zone[]; bearish_breakers:Zone[];
  labels:{time:number;price:number;down:boolean}[]};
type Settings = {length:number; bulls:number; bears:number; body:boolean; labels:boolean};
type Payload = {candles:Candle[]; timeframe:number; timeframes:number[]; settings:Settings; enabled:boolean; data_source?: string;
  confirmed:View; preview:View|null; live:boolean; ready:boolean};
const stamp = (t:number) => new Date(t*1000).toLocaleString('en-IN', {
  timeZone:'Asia/Kolkata', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false
});
const money = (v:number) => v.toLocaleString('en-IN', {maximumFractionDigits:2});

function ZoneChart({data, preview}:{data:Payload; preview:boolean}) {
  const bars = data.live && !preview ? data.candles.slice(0,-1) : data.candles;
  const state = preview && data.preview ? data.preview : data.confirmed;
  if (!bars.length) return <p>Waiting for {preview ? 'sampled' : 'completed'} candles.</p>;
  const zones = [...state.bullish,...state.bearish,...state.bullish_breakers,...state.bearish_breakers];
  const futures = futuresPrices(bars);
  const lows = [...bars.map(b=>b.low), ...zones.map(z=>z.bottom), ...futures];
  const highs = [...bars.map(b=>b.high), ...zones.map(z=>z.top), ...futures];
  const pad = Math.max(1, (Math.max(...highs)-Math.min(...lows))*.05);
  const paint:Plugin<'scatter'> = {id:'luxalgo-zones', beforeDatasetsDraw(chart) {
    const {ctx,chartArea:a,scales:{x,y}} = chart;
    const px = (time:number) => {
      if (time < bars[0].time) return a.left;
      const i = bars.findIndex(b=>b.time>=time);
      return i<0 ? a.right : x.getPixelForValue(i);
    };
    ctx.save(); ctx.beginPath(); ctx.rect(a.left,a.top,a.width,a.height); ctx.clip();
    for (const [blocks, original, breaker] of [
      [state.bullish,'#2157f3','#ff1100'], [state.bearish,'#ff5d00','#0cb51a'],
      [state.bearish_breakers,'#2157f3','#ff1100'], [state.bullish_breakers,'#ff5d00','#0cb51a']
    ] as const) for (const z of blocks) {
      const top=y.getPixelForValue(z.top), bottom=y.getPixelForValue(z.bottom);
      const segment=(from:number,to:number,color:string,dash:boolean)=>{
        ctx.fillStyle=color+'33'; ctx.fillRect(from,top,to-from,bottom-top);
        ctx.strokeStyle=color; ctx.setLineDash(dash?[6,4]:[]);
        ctx.beginPath(); for (const v of [top,bottom]) {ctx.moveTo(from,v); ctx.lineTo(to,v);} ctx.stroke();
      };
      const split=z.break_time===null?a.right:px(z.break_time);
      segment(px(z.origin),split,original,false);
      if(z.break_time!==null) segment(split,a.right,breaker,true);
    }
    ctx.setLineDash([]);
    const width=Math.max(1,Math.min(10,Math.abs(x.getPixelForValue(1)-x.getPixelForValue(0))*.68));
    bars.forEach((b,i)=>{
      const cx=x.getPixelForValue(i),o=y.getPixelForValue(b.open),c=y.getPixelForValue(b.close);
      ctx.fillStyle=ctx.strokeStyle=b.close>=b.open?'#e2e8f0':'#788498';
      ctx.beginPath();ctx.moveTo(cx,y.getPixelForValue(b.high));ctx.lineTo(cx,y.getPixelForValue(b.low));ctx.stroke();
      ctx.fillRect(cx-width/2,Math.min(o,c),width,Math.max(1,Math.abs(o-c)));
    });
    drawPriceLines(ctx, bars, i => x.getPixelForValue(i), value => y.getPixelForValue(value));
    for(const l of state.labels) if(l.time>=bars[0].time && l.time<=bars[bars.length-1].time) {
      ctx.fillStyle=l.down?'#ff5d00':'#2157f3';ctx.fillText(l.down?'▼':'▲',px(l.time)-4,y.getPixelForValue(l.price)+(l.down?-4:12));
    }
    ctx.restore();
  }};
  return <><ZonePriceLegend bar={bars[bars.length-1]} /><div className="h-80"><Scatter plugins={[paint]} key={JSON.stringify([bars[0].time,bars[bars.length-1],state,preview])}
    data={{datasets:[{label:'Underlying',data:bars.map((b,i)=>({x:i,y:b.close})),pointRadius:0,pointHitRadius:10}]}}
    options={{responsive:true,maintainAspectRatio:false,animation:false, interaction:{intersect:false,mode:'nearest',axis:'x'},
      plugins:{legend:{display:false},tooltip:{callbacks:{label:item=>{
        const b=bars[item.dataIndex]; return [stamp(b.time)+' IST', 'O '+money(b.open)+'  H '+money(b.high),
          'L '+money(b.low)+'  Spot close '+formatClose(b.close), 'Futures close '+formatClose(b.futures_close), b.samples+' samples'];
      }}}},scales:{x:{min:-1,max:bars.length+2,ticks:{maxTicksLimit:6,precision:0,callback:v=>bars[Number(v)]?stamp(bars[Number(v)].time):''}},
      y:{position:'right',min:Math.min(...lows)-pad,max:Math.max(...highs)+pad}}}} /></div></>;
}

export default function OrderBlocksPanel({symbol}:{symbol:string}) {
  const [enabled,toggle]=useState(true),[preview,setPreview]=useState(true);
  const [frame,setFrame]=useState(''),[params,setParams]=useState<Partial<Settings>>({});
  const [data,setData]=useState<Payload|null>(null),[error,setError]=useState('');
  useEffect(()=>{
    if (!enabled) return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    setData(null);setError('');
    async function poll() {
      const query=new URLSearchParams({symbol});
      if(frame)query.set('timeframe',frame);
      Object.entries(params).forEach(([k,v])=>query.set(k,String(v)));
      try {
        const res=await fetch(buildApiUrl('/api/order-blocks')+'?'+query,{signal:controller.signal});
        if(!res.ok)throw new Error(String(res.status));
        const body=await res.json();
        if(!controller.signal.aborted){setData(body);setError('');}
      } catch {if(!controller.signal.aborted)setError('Candle data unavailable. Retrying…');}
      if(!controller.signal.aborted)timer=setTimeout(poll,5000);
    }
    poll();return ()=>{controller.abort();clearTimeout(timer);};
  },[enabled,symbol,frame,params]);
  const styles='rounded border border-gray-600 bg-gray-900 px-2 py-1 text-gray-100';
  return <section className="rounded-xl bg-gray-800 p-4 text-sm text-gray-300 space-y-3">
    <div className="flex justify-between gap-3 items-center"><h2 className="text-lg font-semibold text-white">Order Blocks &amp; Breaker Blocks · {symbol}</h2>
    <label><input type="checkbox" checked={enabled} onChange={e=>toggle(e.target.checked)}/> Show indicator</label></div>
    {enabled && <>{error && <p role="status">{error}</p>}{data ? !data.enabled ? <p>Disabled in server configuration.</p> : <>
      <div className="flex flex-wrap items-center gap-3">
        <label>Interval <select className={styles} value={data.timeframe} onChange={e=>setFrame(e.target.value)}>
          {data.timeframes.map(f=><option key={f} value={f}>{f}m</option>)}</select></label>
        {(['length','bulls','bears'] as const).map((k,i)=><label key={k}>{['Lookback','Bullish zones','Bearish zones'][i]} <input
          className={styles+' w-16'} type="number" defaultValue={data.settings[k]} min={i?0:3} max={i?100:500}
          onBlur={e=>{if(e.target.value && e.target.validity.valid && +e.target.value!==data.settings[k]) setParams(p=>({...p,[k]:+e.target.value}));}}/></label>)}
        {(['body','labels'] as const).map((k,i)=><label key={k}><input type="checkbox" checked={data.settings[k]}
          onChange={e=>setParams({...params,[k]:e.target.checked})}/> {i?'Polarity labels':'Candle bodies'}</label>)}
        <label><input type="checkbox" checked={preview} onChange={e=>setPreview(e.target.checked)}/> Intrabar preview</label>
      </div>
      {data.ready ? <ZoneChart data={data} preview={preview}/> : <p>Waiting for candle archive initialization.</p>}
      <p className="text-xs text-gray-400">{data.data_source} sampled index OHLC · IST · {preview && data.live?'Provisional candle':'Confirmed candles'} ·
        {' '}© LuxAlgo · <a className="underline" href="https://creativecommons.org/licenses/by-nc-sa/4.0/">CC BY-NC-SA 4.0</a></p>
    </> : !error && <p>Loading candles…</p>}</>}
  </section>;
}
