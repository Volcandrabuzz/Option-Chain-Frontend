import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, ArrowLeft, ShieldCheck } from 'lucide-react';
import { buildApiUrl } from '../../context/AuthContext';
import Drawer, { External } from './Drawer';
import { checks, displayDate, Issue, multiple, odds, registrarUrl, sources, status, todayIST, parsePrice, parseLot, parseIssue, money } from './data';
import './ipo.css';

const tabs = ['IPO Explorer', 'Subscription Tracker', 'Allotment Status Hub'] as const;
const headers = [
  ['Company','Sub multiple','Fresh / OFS','Price band','Lot size','Issue size','Open / Close','Allotment','Listing'],
  ['Company','Total','QIB','NII','Retail','Retail odds','Close','As of'],
  ['Company','Allotment date','Status / Check','Registrar','Listing date'],
];
function Demand({issue}: {issue:Issue}) {
  const values = [issue.qib, issue.nii, issue.retail];
  if (values.some(v=>v==null)) return null;
  const sum = values.reduce<number>((a,v)=>a+(v??0),0);
  return <div className="ipo-bars" title={['QIB','NII','Retail'].map((s,i)=>s+' '+multiple(values[i])).join(' · ')}>
    {values.map((v,i)=><div key={i} style={{flex:v || 0}}><motion.i initial={{scaleX:0}} animate={{scaleX:1}} transition={{duration:.2}} style={{background:['#62e6b7','#96a8fc','#e9b96d'][i]}}/></div>)}{!sum && <small>0×</small>}
  </div>;
}
function Pills({label,items,value,select}:{label:string;items:string[];value:string;select:(s:string)=>void}) {
  return <div className="ipo-pills" role="group" aria-label={label}>{items.map(item=><button key={item} aria-pressed={item===value} onClick={()=>select(item)}>{item}</button>)}</div>;
}
function Head({index}:{index:number}) {
  return <thead><tr>{headers[index].map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead>;
}
function Hub({rows,today}:{rows:Issue[];today:string}) {
  const cutoff = new Date(today+'T00:00:00Z');
  cutoff.setUTCDate(cutoff.getUTCDate()-30);
  const recent = rows.filter(i => i.close <= today && i.close >= cutoff.toISOString().slice(0,10)).sort((a,b)=>b.close.localeCompare(a.close)).slice(0,25);
  return <><p className="ipo-privacy"><ShieldCheck size={16}/> Direct official registrar check — zero PAN stored</p><h3>Recent / Pending Allotments</h3><p>Estimated T+1 skips weekends. Exchange holidays may change the date.</p><div className="ipo-scroll"><table><thead><tr>{['Company','Closed','Allotment','Registrar','Status / Check','Listing'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{recent.map(i=><tr key={i.symbol}><th>{i.company}</th><td>{displayDate(i.close)}</td><td>{i.allotment ? displayDate(i.allotment) : 'Est. T+1'}{!i.allotment && <small>Unconfirmed · holiday dependent</small>}</td><td>{i.registrar || 'Not reported'}</td><td><External href={registrarUrl(i.registrar)}>{registrarUrl(i.registrar) === checks.NSE ? 'NSE check' : i.registrar}</External></td><td>{displayDate(i.listing)}</td></tr>)}</tbody></table></div>{!recent.length && <p>No issues closed in the past 30 days in the available NSE directory.</p>}<h3>Official status portals</h3><div className="ipo-links">{Object.entries(checks).map(([label,url])=><External key={label} href={url}>{label}</External>)}</div></>;
}

export default function IpoPage() {
  const [tab,setTab] = useState(0), [stage,setStage] = useState('All'), [board,setBoard] = useState('Both');
  const [rows,setRows] = useState<Issue[]>([]), [details,setDetails] = useState<Record<string,Partial<Issue>>>({});
  const [notice,setNotice] = useState('Loading NSE directory…'), [revision,refresh] = useState(0);
  const [search,setSearch] = useState('');
  const [page,setPage] = useState(0), [selected,setSelected] = useState<Issue|null>(null);
  const today = todayIST();
  useEffect(()=>{
    const timer = window.setInterval(()=>refresh(v=>v+1),300000);
    return ()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    const controller = new AbortController();
    fetch(buildApiUrl('/api/ipo/issues'),{signal:controller.signal}).then(r=>{
      if(!r.ok) throw Error();
      return r.json();
    }).then(data=>{
      if (!Array.isArray(data.issues)) throw Error();
      setRows(data.issues);
      const missing = Object.values(data.unclassified || {}).reduce<number>((sum, count) => sum + Number(count), 0);
      const unavailable = data.unavailable?.length ? 'NSE refresh unavailable for '+data.unavailable.join(', ')+'. Showing available records.' : 'NSE issue directory · refreshed every 5 minutes';
      setNotice(unavailable + (missing ? ` · ${missing} NSE records have incomplete fields and could not be classified` : ''));
    }).catch(()=>{if(!controller.signal.aborted)setNotice('NSE directory unavailable. Showing previously received records, if any.');});
    return ()=>controller.abort();
  },[revision]);
  const all = useMemo(()=>rows.map(i=>({...i,...details[i.symbol]})).sort((a,b)=>b.open.localeCompare(a.open)),[rows,details]);
  const filtered = useMemo(()=>all.filter(i=>(tab!==0 || stage==='All' || (stage===status(i,today) || (stage==='Closed' && status(i,today)==='Listed'))) && (tab!==0 || board==='Both' || i.board===board) && i.company.toLowerCase().includes(search.toLowerCase())),[all,stage,board,tab,today,search]);
  const current = Math.min(page,Math.max(0,Math.ceil(filtered.length/8)-1));
  const visible = useMemo(()=>filtered.slice(current*8,current*8+8),[filtered,current]);
  const visibleKey = visible.map(i=>i.symbol+':'+i.board).join(',');
  useEffect(()=>{
    
    const c = new AbortController();
    const cutoff = new Date(today+'T00:00:00Z');
    cutoff.setUTCDate(cutoff.getUTCDate()-30);
    const pending = (tab===2 ? all.filter(i=>i.close<=today && i.close>=cutoff.toISOString().slice(0,10)).sort((a,b)=>b.close.localeCompare(a.close)).slice(0,25) : visible).filter(i=>!i.filed);
    async function load() {
      while(pending.length && !c.signal.aborted) {
        const i=pending.shift()!;
        try {
          const path='/api/ipo/issues/'+encodeURIComponent(i.symbol)+'/'+(i.board==='SME'?'SME':'EQ');
          const response=await fetch(buildApiUrl(path),{signal:c.signal});
          if(response.ok) {
            const fields=await response.json();
            if(!c.signal.aborted)setDetails(d=>({...d,[i.symbol]:fields}));
          }
        } catch { /* Directory fields remain readable when a detail request fails. */ }
      }
    }
    void load(); void load();
    return ()=>c.abort();
  },[visibleKey,revision,tab]);
  return <main className="ipo terminal-shell"><div className="ipo-wrap">
    <nav><Link to="/"><Activity size={18}/> OI MARKET</Link><Link to="/app"><ArrowLeft size={14}/> F&amp;O terminal</Link></nav>
    <header className="ipo-title"><h1>IPO Intelligence <span>&amp; Allotment</span></h1><p>Explore public issues, compare category demand and check your allotment.</p></header>
    <div className="ipo-kpis">{[['Open Issues',String(all.filter(i=>status(i,today)==='Open').length)],['Upcoming',String(all.filter(i=>status(i,today)==='Upcoming').length)],['Highest Subscribed',(()=>{const found=all.filter(i=>Number(i.total)>0).sort((a,b)=>Number(b.total)-Number(a.total))[0];return found ? found.company+' · '+multiple(found.total) : 'Awaiting data';})()],['Total Tracked',String(all.length)]].map(([label,value],i)=><motion.div key={label} initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{duration:.25,delay:i*.04}}><small>{label}</small><strong>{i===0 && Number(value)>0 && <span className="ipo-live-dot"/>}{value}</strong>{i===2 && <small>Among loaded subscriptions</small>}</motion.div>)}</div>
    <div className="ipo-tabs">{tabs.map((name,i)=><button key={name} aria-pressed={tab===i} onClick={()=>{setTab(i);setPage(0);setSearch('');}}>{name}{tab===i && <motion.i layoutId="ipo-tab" transition={{duration:.22}}/>}</button>)}</div>
    <section className="ipo-panel"><div className="ipo-source"><span role="status">{notice}{all.length>0 && ' · Subscription totals load for visible issues'}</span><External href={sources.directory}>NSE directory</External></div>
    {tab===0 && <div className="ipo-controls"><Pills label="Offer status" items={['All','Open','Upcoming','Closed']} value={stage} select={v=>{setStage(v);setPage(0);}}/><label className="ipo-search"><span className="sr-only">Search companies</span><input placeholder="Search companies" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label><Pills label="Board" items={['Both','Mainboard','SME']} value={board} select={v=>{setBoard(v);setPage(0);}}/></div>}
    {tab===2 ? <Hub rows={all} today={today}/> : <>
      <div className="ipo-scroll"><table><Head index={tab}/><tbody>{visible.map(base=>{
        const i={...base,...details[base.symbol]};
        const price=parsePrice(i.price), lot=parseLot(i.lot), offer=parseIssue(i.size,i.fresh,price?.high);
        const noSme = i.board==='SME' && ![i.qib,i.nii,i.retail].some(v=>v != null && v>0);
        return <tr key={i.symbol} onClick={()=>setSelected(i)} className="ipo-click"><th><div className="ipo-company-wrap"><span className="ipo-avatar">{i.company.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()}</span><div><button className="ipo-company" onClick={e=>{e.stopPropagation();setSelected(i);}}>{i.company}</button><small><span className={'ipo-badge '+i.board.toLowerCase()}>{i.board}</span> <span className={'ipo-badge '+status(i,today).toLowerCase()}>{status(i,today)}</span> {i.sector && <span className="ipo-badge">{i.sector}</span>}</small></div></div></th>
          <td>{tab===1 && noSme && Number(i.total)===0 ? <span className="ipo-badge">N/A (SME)</span> : multiple(i.total)}<Demand issue={i}/></td>
          {tab===0 ? <><td>{offer.fresh==null?'—':<>Fresh {Math.round(offer.fresh)}%<small>OFS {Math.round(100-offer.fresh)}%</small><div className="ipo-split"><span style={{width:offer.fresh+'%'}}/></div></>}</td><td>{price ? money(price.low)+(price.low!==price.high?' – '+money(price.high):'') : '—'}</td><td>{lot ? lot.toLocaleString('en-IN')+' sh':'—'}{lot && price && <small>{money(lot*price.high)} min.</small>}</td><td>{offer.total!=null ? money(offer.total)+' Cr' : '—'}{offer.total!=null && /offer (?:for|of) sale/i.test(i.size || '') && <small>At upper band</small>}</td><td>{displayDate(i.open)}<small>{displayDate(i.close)}</small></td><td>{displayDate(i.allotment)}</td><td>{displayDate(i.listing)}</td></> :
          <><td>{noSme ? <span className="ipo-badge">N/A (SME)</span> : multiple(i.qib)}</td><td>{noSme ? 'N/A' : multiple(i.nii)}</td><td>{noSme ? 'N/A' : multiple(i.retail)}</td><td>{noSme ? 'N/A' : odds(i.retail)}</td><td>{displayDate(i.close)}</td><td>{i.asOf || '—'}</td></>}
        </tr>;
      })}</tbody></table></div>
      {!filtered.length && <p>No issues match these filters in the available directory.</p>}
      <div className="ipo-pager"><small>QIB · NII · Retail bars compare subscription multiples. — indicates unavailable data.</small><button disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>{current+1} / {Math.max(1,Math.ceil(filtered.length/8))}</span><button disabled={(current+1)*8>=filtered.length} onClick={()=>setPage(current+1)}>Next</button></div>
      {tab===1 && <p>Retail odds use 1 ÷ retail multiple above 1×. Actual allotment depends on valid applications and lot sizes.</p>}
    </>}</section>
    <AnimatePresence>{selected && <Drawer key={selected.symbol} issue={{...selected,...details[selected.symbol]}} dismiss={()=>setSelected(null)}/>}</AnimatePresence>
  </div></main>;
}
