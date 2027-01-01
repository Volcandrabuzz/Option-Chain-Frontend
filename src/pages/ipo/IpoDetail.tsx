import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowUpRight, ChevronDown, Clipboard, ExternalLink } from 'lucide-react';
import { buildApiUrl } from '../../context/AuthContext';
import { Issue, checks, displayDate, money, multiple, odds, parseIssue, parseLot, parsePrice, registrarUrl, resolveIpoSector, sources, status, todayIST } from './data';
import './ipo.css';
import './ipo-detail.css';

const sections = ['Overview', 'Subscription', 'Financials', 'Use of Funds', 'Reservation', 'Allotment', 'Documents'] as const;
const safeDocument = (url?: string) => url && /^https:\/\/(?:nsearchives\.nseindia\.com|www\.nseindia\.com)\//i.test(url) ? url : null;
const linkName = (name: string | undefined) => registrarUrl(name) === checks.NSE ? 'NSE status portal' : name;
function OfficialLink({href, children}: {href: string; children: React.ReactNode}) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children} <ExternalLink size={13}/></a>;
}

export default function IpoDetail() {
  const { slug = '' } = useParams();
  const [issue, setIssue] = useState<Issue | null>(null);
  const [message, setMessage] = useState('Loading NSE issue directory…');
  const [section, setSection] = useState<string>('Overview');
  const [menu, setMenu] = useState(false);
  const [modal, setModal] = useState(false);
  const [toast, setToast] = useState('');
  const reduced = useReducedMotion();
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const directory = await fetch(buildApiUrl('/api/ipo/issues'), {signal: controller.signal});
        if (!directory.ok) throw new Error('NSE issue directory unavailable.');
        const data = await directory.json();
        const match: Issue | undefined = data.issues?.find((row: Issue) => row.symbol.toLowerCase() === slug.toLowerCase());
        if (!match) throw new Error(data.unavailable?.length ? 'Issue unavailable while the NSE directory is incomplete.' : 'No matching issue found in the NSE directory.');
        setIssue(match);
        setMessage('');
        const details = await fetch(buildApiUrl(`/api/ipo/issues/${encodeURIComponent(match.symbol)}/${match.board === 'SME' ? 'SME' : 'EQ'}`), {signal:controller.signal});
        if (details.ok) {
          const fields = await details.json();
          if (!controller.signal.aborted) {
            setIssue({...match, ...fields});
            if (fields.partial) setMessage('Some NSE details could not be refreshed.');
          }
        } else if (!controller.signal.aborted) setMessage('NSE issue details are unavailable.');
      } catch (error) {
        if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : 'Unable to load issue.');
      }
    }
    setIssue(null);
    load();
    const timer = window.setInterval(load, 300000);
    return () => {controller.abort(); window.clearInterval(timer);};
  }, [slug]);
  const price = parsePrice(issue?.price), lot = parseLot(issue?.lot);
  const offer = parseIssue(issue?.size, issue?.fresh, price?.high);
  const sector = issue ? resolveIpoSector(issue.company, issue.sector, issue.description) : null;
  const currentStatus = issue ? status(issue, todayIST()) : '';
  const prompt = useMemo(() => issue ? [
    `Review ${issue.company} IPO for educational purposes. Source page: ${window.location.href}`,
    `Sector: ${sector?.name || 'unavailable'}${sector?.inferred ? ' (keyword inference)' : ''}.`,
    `NSE subscriptions as of ${issue.asOf || 'unavailable'}: QIB ${multiple(issue.qib)}, NII ${multiple(issue.nii)}, retail ${multiple(issue.retail)}, total ${multiple(issue.total)}.`,
    `Fresh / OFS split: ${offer.fresh == null ? 'unavailable' : `approximately ${offer.fresh.toFixed(1)}% / ${(100-offer.fresh).toFixed(1)}%`}.`,
    'Checklist: verify the latest offer documents and dates; summarize business and risks; assess financials, valuation, use of proceeds, sector and peers; explain subscription and allotment limitations. Cite sources and mark unknowns. Do not give investment advice.'
  ].join('\n') : '', [issue, sector?.name, sector?.inferred, offer.fresh]);
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(prompt); setToast('Prompt copied'); }
    catch { setToast('Unable to copy. Please check clipboard permissions.'); }
    setMenu(false);
  }
  if (!issue) return <main className="ipo terminal-shell"><div className="ipo-wrap"><p><Link to="/ipo"><ArrowLeft size={15}/> IPO Intelligence</Link></p><p role="status">{message}</p></div></main>;
  const dates = [['Issue opens',issue.open],['Issue closes',issue.close],['Allotment',issue.allotment],['Refunds',undefined],['Shares in demat',undefined],['Listing',issue.listing]] as const;
  const next = dates.findIndex(([, date]) => date && date >= todayIST());
  const lotCost = price && lot && price.high > 0 && lot > 0 ? price.high * lot : null;
  const retailMax = lotCost ? Math.floor(200000 / lotCost) : 0;
  const smallMin = lotCost ? Math.max(1, Math.floor(200000 / lotCost) + 1) : 0;
  const smallMax = lotCost ? Math.floor(1000000 / lotCost) : 0;
  const bigMin = lotCost ? Math.max(1, Math.floor(1000000 / lotCost) + 1) : 0;
  const slabs = lotCost ? [
    ['Retail', retailMax ? `1–${retailMax} lots · ${money(lotCost)}–${money(retailMax * lotCost)}` : 'No whole lot within ₹2 lakh'],
    ['sNII', smallMin <= smallMax ? `${smallMin}–${smallMax} lots · ${money(smallMin * lotCost)}–${money(smallMax * lotCost)}` : 'No whole-lot amount in this range'],
    ['bNII', `From ${bigMin} lots · ${money(bigMin * lotCost)}`],
  ] : [];
  const ratios = [['Retail',issue.retail],['sNII',issue.small],['bNII',issue.big]] as const;
  return <main className="ipo terminal-shell"><div className="ipo-wrap ipo-detail">
    <nav><Link to="/ipo"><ArrowLeft size={15}/> IPO Intelligence</Link><Link to="/app">F&amp;O terminal <ArrowUpRight size={14}/></Link></nav>
    <motion.header className="ipo-detail-header" initial={reduced ? false : {opacity:0,y:10}} animate={{opacity:1,y:0}} transition={{duration:.25}}>
      <div className="ipo-detail-name"><div className="ipo-detail-avatar">{issue.company.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()}</div><div><p>IPO INTELLIGENCE / {issue.symbol}</p><h1>{issue.company}</h1><div className="ipo-detail-badges"><span className={'ipo-badge '+issue.board.toLowerCase()}>{issue.board}</span><span className={'ipo-badge '+currentStatus.toLowerCase()}>{currentStatus}</span>{sector?.name && <span className="ipo-badge">{sector.name}{sector.inferred ? ' · inferred' : ''}</span>}<span className="ipo-badge">NSE issue directory</span></div></div></div>
      <div className="ipo-detail-actions"><div className="ipo-ai-wrap"><button className="ipo-ai" onClick={()=>setMenu(!menu)} aria-expanded={menu}>Ask AI <ChevronDown size={15}/></button>{menu && <div className="ipo-ai-menu"><OfficialLink href={`https://chatgpt.com/?q=${encodeURIComponent(prompt)}`}>Ask ChatGPT</OfficialLink><OfficialLink href={`https://www.perplexity.ai/search?q=${encodeURIComponent(prompt)}`}>Ask Perplexity</OfficialLink><button onClick={copyPrompt}><Clipboard size={14}/> Copy AI Prompt</button></div>}</div><button className="ipo-primary" disabled={currentStatus === 'Upcoming'} onClick={()=>setModal(true)}>{currentStatus === 'Open' ? 'Apply via broker' : currentStatus === 'Upcoming' ? 'Offer upcoming' : 'Check status'}</button><small>Educational summary only — not SEBI-registered investment advice.</small>{toast && <span role="status">{toast}</span>}</div>
    </motion.header>
    {message && <p role="status">{message}</p>}
    <nav className="ipo-subnav" aria-label="IPO detail sections">{sections.map(s=><a key={s} href={'#ipo-'+s.toLowerCase().replace(/ /g,'-')} onClick={()=>setSection(s)}>{s}{section===s && <motion.i layoutId="ipo-detail-section" transition={{duration:.2}}/>}</a>)}</nav>
    <div className="ipo-detail-layout"><div className="ipo-detail-main">
      <section id="ipo-overview" className="ipo-detail-card"><small className="ipo-kicker">ISSUE AT A GLANCE</small><h2>Overview</h2><div className="ipo-overview-grid"><div><small>Price band</small><strong>{price ? money(price.low)+(price.high!==price.low ? ' – '+money(price.high) : '') : '—'}</strong></div><div><small>Issue size</small><strong>{offer.total != null ? money(offer.total)+' Cr' : '—'}</strong></div><div><small>Lot size</small><strong>{lot ? lot.toLocaleString('en-IN')+' shares' : '—'}</strong></div><div><small>Total subscription</small><strong>{multiple(issue.total)}</strong></div></div><p>{issue.size || 'Issue terms are not available from the current NSE response.'}</p></section>
      <section id="ipo-subscription" className="ipo-detail-card"><small className="ipo-kicker">DEMAND MONITOR</small><h2>Subscription</h2><p>{issue.subscriptionSource === 'Cached Snapshot' ? 'Cached Snapshot · ' : ''}{issue.asOf || 'NSE timestamp unavailable'} · category multiples</p><div className="ipo-scroll"><table><thead><tr>{['Observation','QIB','NII','S-NII','B-NII','Retail','Total'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody><tr><th>Latest observed</th>{[issue.qib,issue.nii,issue.small,issue.big,issue.retail,issue.total].map((v,i)=><td key={i}>{multiple(v)}</td>)}</tr></tbody></table></div><div className="ipo-empty"><p>Day-by-day subscription history is not available from the current feed. The latest observation is shown above.</p></div><div className="ipo-category-bars">{[['QIB',issue.qib],['NII',issue.nii],['Retail',issue.retail]].map(([label,value])=><div key={String(label)}><span>{label}</span><div><motion.i initial={reduced ? false : {scaleX:0}} animate={{scaleX:Math.min(1,Number(value || 0)/Math.max(issue.qib || 0,issue.nii || 0,issue.retail || 0,1))}} transition={{duration:.25}}/></div><b>{multiple(value as number | undefined)}</b></div>)}</div></section>
      <section id="ipo-financials" className="ipo-detail-card"><small className="ipo-kicker">FINANCIAL PROFILE</small><h2>Three-year financials</h2>{issue.enrichment ? <><p><strong>{issue.enrichment.label}</strong> · Filing dated {issue.enrichment.asOf}</p><p>{issue.enrichment.basis}</p><div className="ipo-scroll"><table><thead><tr><th>Metric</th>{issue.enrichment.years.map(year=><th key={year}>{year}</th>)}</tr></thead><tbody>{Object.entries(issue.enrichment.financials).map(([metric,values])=><tr key={metric}><th>{metric}</th>{values.map((v,i)=><td key={i}>{v.toLocaleString('en-IN',{maximumFractionDigits:3})}</td>)}</tr>)}</tbody></table></div><OfficialLink href={issue.enrichment.source}>View source filing</OfficialLink></> : <div className="ipo-empty"><strong>Financial snapshot</strong><p>Restated financials can be reviewed in the official filing.</p>{safeDocument(issue.prospectus) && <OfficialLink href={safeDocument(issue.prospectus)!}>View RHP</OfficialLink>}</div>}<h3>Sector &amp; peer valuation</h3><div className="ipo-empty"><p>{sector?.index ? `${sector.index} matched${sector.inferred ? ' by company-name keywords' : ''}. ` : ''}Verified index returns and peer valuations are not available yet.</p>{safeDocument(issue.prospectus) && <OfficialLink href={safeDocument(issue.prospectus)!}>View offer filing</OfficialLink>}</div></section>
      <section id="ipo-use-of-funds" className="ipo-detail-card"><small className="ipo-kicker">CAPITAL ALLOCATION</small><h2>Use of funds</h2>{offer.fresh == null ? <p>Fresh issue / OFS split unavailable.</p> : <><div className="ipo-split ipo-large-split"><motion.span initial={reduced ? false : {scaleX:0}} animate={{scaleX:1}} transition={{duration:.25}} style={{width:offer.fresh+'%',transformOrigin:'left'}}/></div><p>Fresh {offer.fresh.toFixed(1)}% · OFS {(100-offer.fresh).toFixed(1)}%</p></>}{issue.enrichment?.objects?.length ? <><small>{issue.enrichment.label} · {issue.enrichment.asOf}</small><ul className="ipo-object-list">{issue.enrichment.objects.map(item=><li key={item}>{item}</li>)}</ul></> : <div className="ipo-empty"><p>Use-of-funds details are available in the offer filing when published.</p>{safeDocument(issue.prospectus) && <OfficialLink href={safeDocument(issue.prospectus)!}>View RHP</OfficialLink>}</div>}</section>
      <section id="ipo-reservation" className="ipo-detail-card"><small className="ipo-kicker">ALLOCATION</small><h2>Reservation</h2><p>Category reservation details are unavailable from the current feed.</p></section>
      <section id="ipo-allotment" className="ipo-detail-card"><small className="ipo-kicker">OFFICIAL STATUS</small><h2>Allotment</h2><p>Direct official checks · no PAN collected by this platform.</p><div className="ipo-links"><OfficialLink href={registrarUrl(issue.registrar)}>{linkName(issue.registrar)}</OfficialLink><OfficialLink href={checks.NSE}>NSE</OfficialLink><OfficialLink href={checks.BSE}>BSE</OfficialLink></div></section>
      <section id="ipo-documents" className="ipo-detail-card"><small className="ipo-kicker">EXCHANGE FILINGS</small><h2>Documents</h2><div className="ipo-document-list">{[['DRHP',issue.drhp],['RHP',issue.prospectus],['Basis of allotment',issue.basisOfAllotment]].map(([name,url])=>safeDocument(url) ? <OfficialLink key={name} href={safeDocument(url)!}>{name} · NSE filing</OfficialLink> : <span key={name}>{name} <small>Unavailable</small></span>)}</div><p>Exchange links may contain ZIP files rather than PDFs. <OfficialLink href={sources.directory}>NSE directory</OfficialLink></p></section>
    </div><aside className="ipo-detail-rail">
      <section className="ipo-detail-card"><small className="ipo-kicker">KEY DATES</small><h2>Timetable</h2><ol className="ipo-timeline">{dates.map(([label,date],i)=><li key={label} className={i===next?'next':''}><i>{date && date < todayIST() ? '✓' : '·'}</i><div><strong>{label}</strong><small>{date ? displayDate(date) : 'Not reported'}</small></div></li>)}</ol></section>
      <section className="ipo-detail-card"><small className="ipo-kicker">TERMS</small><h2>Issue details</h2>{issue.termsSource && <p>{issue.termsSource} · some offer terms are from the saved NSE observation</p>}<dl>{[['Price band',price ? money(price.low)+(price.low!==price.high ? ' – '+money(price.high) : '') : '—'],['Face value',issue.faceValue || '—'],['Lot size',lot ? lot+' shares' : '—'],['Minimum investment',lot && price ? money(lot*price.high)+' at upper band' : '—'],['Issue size',offer.total != null ? money(offer.total)+' Cr' : '—'],['Registrar',issue.registrar || '—'],['Lead managers',issue.leadManagers || '—']].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
      <section className="ipo-detail-card"><small className="ipo-kicker">APPLICATION SIZES</small><h2>How much you can apply for</h2>{slabs.length ? <><p>At the upper price band · whole lots</p>{slabs.map(([label,value])=><div className="ipo-odds" key={label}><span>{label}</span><b>{value}</b></div>)}<p>Indicative amounts. Check eligibility, offer-specific limits and current broker rules before applying.</p></> : <div className="ipo-empty"><p>Lot size and upper price band are needed to calculate application sizes.</p></div>}</section>
      <section className="ipo-detail-card"><small className="ipo-kicker">ESTIMATED ODDS</small><h2>Allotment</h2>{ratios.map(([label,value])=><div className="ipo-odds" key={label}><span>{label}</span><b>{value && value>1 ? `1 in ${value.toFixed(2)} · ${odds(value)}` : odds(value)}</b></div>)}<p>Indicative 1 ÷ subscription above 1×. Actual allocation depends on valid applications and lot sizes.</p></section>
    </aside></div>
    {modal && <div className="ipo-modal-backdrop" onClick={()=>setModal(false)}><div className="ipo-detail-modal" role="dialog" aria-modal="true" aria-label={currentStatus === 'Open' ? 'Apply via broker' : 'Official status portals'} onClick={e=>e.stopPropagation()}><h2>{currentStatus === 'Open' ? 'Apply via your broker' : 'Official allotment checks'}</h2>{currentStatus === 'Open' ? <p>Open your broker’s IPO section, review the offer and submit your application there.</p> : <div className="ipo-links"><OfficialLink href={registrarUrl(issue.registrar)}>{linkName(issue.registrar)}</OfficialLink><OfficialLink href={checks.NSE}>NSE</OfficialLink><OfficialLink href={checks.BSE}>BSE</OfficialLink></div>}<button className="ipo-primary" onClick={()=>setModal(false)}>Close</button></div></div>}
  </div></main>;
}
