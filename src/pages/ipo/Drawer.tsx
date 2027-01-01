import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ExternalLink, X } from 'lucide-react';
import { financials, Issue, multiple, odds, sources, parsePrice, parseIssue, money, checks, registrarUrl } from './data';

export function External({href, children}: {href:string; children:React.ReactNode}) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children} <ExternalLink size={12}/></a>;
}

export default function Drawer({issue, dismiss}: {issue:Issue; dismiss:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const broker = useRef<HTMLDialogElement>(null);
  const reduced = useReducedMotion();
  const [category, setCategory] = useState<'retail'|'small'|'big'>('retail');
  const [scenario, setScenario] = useState('');
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const demand = scenario === '' ? issue[category] : Number(scenario);
  return <motion.dialog ref={ref} className="ipo-dialog ipo-drawer" aria-label="IPO Analysis" onCancel={e=>{e.preventDefault();dismiss();}}
    onClick={e=>{if(e.target===ref.current && e.clientX < ref.current.getBoundingClientRect().left) dismiss();}}
    initial={{opacity:0,x:reduced?0:60}} animate={{opacity:1,x:0}} exit={{opacity:0,x:reduced?0:60}} transition={{duration:.2}}>
    <header><div><small>{issue.board}{issue.sector && ` · ${issue.sector}`}</small><h2>{issue.company}</h2></div><button autoFocus onClick={dismiss} aria-label="Close analysis"><X size={19}/></button></header>
    <section><h3>Issue breakdown</h3><p>{(()=>{const parsed=parseIssue(issue.size,issue.fresh,parsePrice(issue.price)?.high); return parsed.total != null ? money(parsed.total)+' Cr' : 'Issue size unavailable';})()}</p>{issue.size && <p>{issue.size}</p>}{(()=>{const f=parseIssue(issue.size,issue.fresh,parsePrice(issue.price)?.high).fresh;return f==null ? <small>Fresh / OFS split unavailable</small> : <><div className="ipo-split"><span style={{width:f+'%'}}/></div><small>Fresh {f.toFixed(1)}% · OFS {(100-f).toFixed(1)}%</small></>;})()}</section>
    <section><h3>Category demand</h3>{(['qib','nii','retail'] as const).map((key)=><div className="ipo-demand-row" key={key}><span>{key.toUpperCase()}</span><div className="ipo-demand-track"><span style={{transform:`scaleX(${Math.min(1,(issue[key] || 0)/Math.max(issue.qib||0,issue.nii||0,issue.retail||0,1))})`}}/></div><b>{multiple(issue[key])}</b></div>)}</section>
    <section><h3>Official allotment checks</h3><div className="ipo-links"><External href={registrarUrl(issue.registrar)}>{registrarUrl(issue.registrar) === checks.NSE ? 'NSE check' : issue.registrar}</External><External href={checks.BSE}>BSE</External></div></section>
    <section><h3>Three-year financial snapshot</h3>
      {issue.filed ? <><p>Restated consolidated figures from the red herring prospectus.</p><table><thead><tr>{['Metric','FY22','FY23','FY24'].map(s=><th key={s}>{s}</th>)}</tr></thead>
      <tbody>{financials.map(([metric,...values])=><tr key={metric}><th>{metric}</th>{values.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody></table><External href={sources.offer}>Offer filing</External></> : <p>Financial statements await a verified DRHP or RHP for this issue. {issue.prospectus?.startsWith("https://nsearchives.nseindia.com/") && <External href={issue.prospectus}>NSE offer document</External>}</p>}</section>
    <section><h3>Sector tailwinds</h3>{issue.filed ? <><p>Nifty Auto · as of 30 Sep 2024, before bidding opened</p><strong>+3.26% <small>1 month</small>　+7.77% <small>3 months</small></strong><p><External href={sources.sector}>NSE Indices report</External></p></> : <p>No matched sector index observation available.</p>}</section>
    <section><h3>Peer valuation</h3>{issue.filed ? <><table><thead><tr><th>Company</th><th>FY24 P/E</th></tr></thead><tbody>{[['Hyundai · cap price ÷ diluted EPS',multiple(1960/74.58)],['Maruti Suzuki','29.38×'],['Tata Motors','11.36×'],['Mahindra & Mahindra','29.96×']].map(([n,v])=><tr key={n}><th>{n}</th><td>{v}</td></tr>)}</tbody></table><p>Peer closing prices on 4 Oct 2024. <External href={sources.offer}>Basis of offer price</External></p></> : <p>Verified offer EPS and comparable peer prices are pending.</p>}</section>
    <section><h3>Allotment probability calculator</h3><label>Applicant category <select value={category} onChange={e=>{setCategory(e.target.value as typeof category);setScenario('');}}><option value="retail">Retail</option><option value="small">sHNI</option><option value="big">bHNI</option></select></label>
    <p>Reported subscription {multiple(issue[category])}</p><label>Scenario multiple <input type="number" min="0.01" step="any" placeholder="Use reported multiple" value={scenario} onChange={e=>setScenario(e.target.value)}/></label>
    <p><strong>{demand && demand > 1 ? `1 in ${demand.toFixed(2)} (${odds(demand)})` : odds(demand)}</strong> · {scenario ? 'Your scenario' : 'Reported demand'}</p><small>Above 1×, this estimate divides one by the subscription multiple. Application counts, lot sizes, eligibility and the final allocation can change individual odds.</small></section>
    <button className="ipo-action" onClick={()=>broker.current?.showModal()}>Apply via Broker</button>
    <dialog ref={broker} className="ipo-dialog ipo-broker" aria-label="Broker instructions"><h3>Apply via your broker</h3><p>During the bidding window, open the IPO section of your broker account, select the company, review the offer document and submit your bid. Check the mandate details in your own banking app.</p><External href="https://zerodha.com/ipo/">Open broker IPO portal</External><form method="dialog"><button>Close instructions</button></form></dialog>
  </motion.dialog>;
}
