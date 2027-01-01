import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { io } from 'socket.io-client';
import { motion, useReducedMotion } from 'framer-motion';
import { Activity, ArrowRight, ArrowUpRight, BarChart3, Building2, CalendarDays, Layers3, ScanLine, ShieldCheck, Zap } from 'lucide-react';
import { SERVER_URL, useAuth } from '../context/AuthContext';
import './landing.css';

const indices = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'];
type Quote = { value: number; time: string };

function MarketStrip() {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [connected, setConnected] = useState(false);
  const { getAccessToken } = useAuth();
  useEffect(() => {
    const socket = io(SERVER_URL, { transports: location.hostname === 'localhost' ? ['polling', 'websocket'] : ['websocket'], auth: { token: getAccessToken() }, reconnection: true });
    let lastRequested = 0;
    const request = () => { lastRequested = Date.now(); indices.forEach(index => socket.emit('request_full_data', { index })); };
    socket.on('connect', () => { setConnected(true); request(); });
    socket.on('disconnect', () => setConnected(false));
    socket.on('new_data', () => { if (Date.now() - lastRequested > 60000) request(); });
    socket.on('full_data', (data: { message?: string; index_value?: number; data?: { timestamp?: string }[] }) => {
      const index = indices.find(name => data.message === `Complete data sent for ${name}`);
      if (index && typeof data.index_value === 'number' && data.index_value > 0) setQuotes(prev => ({ ...prev, [index]: { value: data.index_value!, time: data.data?.at(-1)?.timestamp || '' } }));
    });
    return () => { socket.disconnect(); };
  }, [getAccessToken]);
  return <div className="landing-ticker" aria-label="Index snapshots"><div className="landing-ticker-label"><span className={connected ? 'ticker-dot online' : 'ticker-dot'} />{connected ? 'NSE SNAPSHOTS' : 'CONNECTING'}</div><div className="ticker-window"><div className="ticker-track">{[0, 1].map(copy => <div className="ticker-group" aria-hidden={copy === 1} key={copy}>{indices.map(index => <div key={index} className="ticker-item"><span>{index}</span><strong>{quotes[index] ? quotes[index].value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}</strong><small>{quotes[index]?.time || 'Awaiting snapshot'}</small></div>)}</div>)}</div></div></div>;
}

const reveals = [
  { id: 'markets', number: '01', icon: Activity, eyebrow: 'VOLATILITY & GREEKS', title: 'Know the range.\nSee the risk.', text: 'Bring expected moves, India VIX and option Greeks together in one clear view.', tags: ['Expected range', 'India VIX', 'Live Greeks'], variant: 'range' },
  { id: 'order-flow', number: '02', icon: Layers3, eyebrow: 'PRICE STRUCTURE', title: 'See the zones\nthat matter.', text: 'Explore sampled order blocks and breaker zones alongside the price action that created them.', tags: ['Order blocks', 'Breakers', 'Price zones'], variant: 'blocks' },
  { id: 'smc', number: '03', icon: ScanLine, eyebrow: 'SMART MONEY CONCEPTS', title: 'Structure, made\nvisible.', text: 'Follow confirmed breaks, changes of character and equal levels across your session.', tags: ['BOS / CHoCH', 'EQH / EQL', 'Session view'], variant: 'structure' },
];
function Preview({ variant }: { variant: string }) {
  return <div className={`landing-preview preview-${variant}`} aria-label="Illustrative product preview"><div className="preview-top"><span><i /> TERMINAL / {variant.toUpperCase()}</span><span>ILLUSTRATION</span></div><div className="preview-grid"><svg viewBox="0 0 520 220" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id={`line-${variant}`} x1="0" x2="1" y1="0" y2="0"><stop stopColor="#577cff"/><stop offset="1" stopColor="#63f2ca"/></linearGradient></defs>{variant === 'blocks' && <><rect x="110" y="116" width="260" height="31" fill="#55d5ad" opacity=".13"/><rect x="290" y="45" width="220" height="27" fill="#fb7185" opacity=".12"/></>}{variant === 'structure' && <><line x1="65" x2="247" y1="119" y2="119" stroke="#70dbbb" strokeDasharray="5 5"/><line x1="270" x2="460" y1="65" y2="65" stroke="#a08dff" strokeDasharray="5 5"/><text x="190" y="109" fill="#70dbbb" fontSize="12">BOS</text><text x="370" y="55" fill="#a08dff" fontSize="12">CHoCH</text></>}<path d="M0 178 L28 165 L47 173 L73 140 L93 152 L120 124 L146 139 L170 110 L190 122 L220 83 L244 105 L273 92 L300 108 L327 70 L350 82 L379 55 L410 74 L438 48 L470 57 L520 25" fill="none" stroke={`url(#line-${variant})`} strokeWidth="3" vectorEffect="non-scaling-stroke"/></svg></div><div className="preview-foot"><span><i /> Sample visualization</span><span>Designed for clarity <ArrowUpRight size={14}/></span></div></div>;
}
const pillars = [
  { id: 'fno', icon: BarChart3, number: '01', title: 'F&O Intelligence', description: 'A focused workspace for options, volatility and market structure.', features: ['Option Chain', 'Expected Range', 'Live Greeks', 'Order Blocks', 'SMC Engine'], live: true },
  { id: 'stocks', icon: Building2, number: '02', title: 'Stocks & Equities', description: 'Discover opportunities across NSE stocks with deeper market context.', features: ['Stock screeners', 'Delivery & volume tracking', 'Market structure'], live: false },
  { id: 'ipos', icon: CalendarDays, number: '03', title: 'IPO Tracker', description: 'Follow new listings from the calendar through their market debut.', features: ['IPO calendar', 'Category subscription tracker', 'Allotment tracker', 'Peer valuations'], live: true },
];

const phases = [
  { number: '01', state: 'LIVE', title: 'F&O intelligence', description: 'Option Chain, Greeks, Expected Range & SMC Terminal', live: true },
  { number: '02', state: 'NEXT', title: 'NSE cash stocks', description: 'Screeners & institutional flow', live: false },
  { number: '03', state: 'AVAILABLE', title: 'IPO intelligence', description: 'Subscriptions & allotment checks', live: true },
];

export default function LandingPage() {
  const reduced = useReducedMotion();
  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="landing-brand" href="#top"><span className="brand-icon"><Activity size={20}/></span><span>OI<span className="brand-muted"> MARKET</span></span></a>
        <nav aria-label="Product sections">
          <Link className="landing-nav-live" to="/app">F&amp;O Terminal <span className="nav-live-dot" aria-label="live" /></Link>
          <a href="#stocks">Stocks <span className="nav-soon">Soon</span></a>
          <Link to="/ipo">IPOs</Link>
          <a href="#roadmap">Roadmap</a>
        </nav>
        <Link className="landing-nav-cta" to="/app">Launch F&amp;O Terminal <ArrowUpRight size={15}/></Link>
      </header>
      <main id="top">
        <section className="landing-hero">
          <div className="horizon" aria-hidden="true"/>
          <motion.div className="hero-content" initial={reduced ? false : {opacity:0,y:18}} animate={{opacity:1,y:0}} transition={{duration:.3}}>
            <div className="hero-eyebrow"><span aria-hidden="true"/> LIVE ON NSE · F&amp;O AND IPOs NOW, STOCKS NEXT</div>
            <h1>Read the market.<br/><span>Not the noise.</span></h1>
            <p>Institutional F&amp;O analytics, live option chain &amp; SMC intelligence—plus IPO research and allotment checks.</p>
            <div className="hero-actions"><Link to="/app" className="landing-primary">Launch F&amp;O Terminal <ArrowRight size={17}/></Link><a href="#roadmap" className="landing-secondary">Explore Roadmap <ArrowRight size={15}/></a></div>
            <div className="hero-note"><ShieldCheck size={15}/> F&amp;O and IPO intelligence available · Stocks coming soon</div>
          </motion.div>
          <div className="hero-art" aria-hidden="true"><div className="hero-orbit orbit-one"/><div className="hero-orbit orbit-two"/><div className="hero-center"><Activity size={32}/></div></div>
        </section>
        <MarketStrip/>
        <section className="suite-section" id="suite">
          <div className="suite-heading"><div><span className="section-label">ONE MARKET. THREE PERSPECTIVES.</span><h2>An intelligence suite<br/><span>built to grow with you.</span></h2></div><p>Start with F&amp;O today. Explore what comes next as the platform expands across Indian markets.</p></div>
          <div className="suite-grid">
            {pillars.map((pillar, index) => <motion.article id={pillar.id} key={pillar.id} className={`suite-card ${pillar.live ? 'suite-card-live' : ''}`} initial={reduced ? false : {opacity:0,y:18}} whileInView={{opacity:1,y:0}} viewport={{once:true,amount:.15}} transition={{duration:.3,delay:reduced ? 0 : index*.07}}>
              <div className="suite-card-top"><div className="suite-icon"><pillar.icon size={22}/></div><span className={`suite-status ${pillar.live ? 'status-live' : 'status-soon'}`}>{pillar.live && <i/>}{pillar.live ? 'LIVE NOW' : 'COMING SOON'}</span></div>
              <div className="suite-card-content"><span className="suite-number">/ {pillar.number}</span><h3>{pillar.title}</h3><p>{pillar.description}</p><ul>{pillar.features.map(feature => <li key={feature}><span aria-hidden="true"/> {feature}</li>)}</ul></div>
              {pillar.id === 'ipos' ? <Link className="suite-link" to="/ipo">Open IPO Intelligence <ArrowUpRight size={15}/></Link> : pillar.live ? <Link className="suite-link" to="/app" aria-label="Launch F&O Intelligence terminal">Launch F&amp;O Terminal <ArrowUpRight size={15}/></Link> : <a className="suite-link suite-link-soon" href="#roadmap">Explore the roadmap <ArrowRight size={15}/></a>}
            </motion.article>)}
          </div>
        </section>
        <section className="roadmap-section" id="roadmap">
          <motion.div initial={reduced ? false : {opacity:0,y:14}} whileInView={{opacity:1,y:0}} viewport={{once:true,amount:.2}} transition={{duration:.3}}>
            <div className="roadmap-heading"><div><span className="section-label">THE ROAD AHEAD</span><h2>One terminal. A broader view.</h2></div><p>Our planned rollout, starting with the F&amp;O tools available today.</p></div>
            <div className="roadmap-grid">{phases.map((phase, index) => <motion.div className={`roadmap-phase ${phase.live ? 'phase-live' : ''}`} key={phase.number} initial={reduced ? false : {opacity:0,y:8}} whileInView={{opacity:1,y:0}} viewport={{once:true}} transition={{duration:.25,delay:reduced ? 0 : index*.08}}><div className="roadmap-track"><span/></div><div className="roadmap-meta">PHASE {phase.number} <span>{phase.state}</span></div><h3>{phase.title}</h3><p>{phase.description}</p></motion.div>)}</div>
            <p className="roadmap-note">Upcoming features are planned and are not yet available.</p>
          </motion.div>
        </section>
        <section id="option-chain" className="landing-intro"><span className="section-label">F&amp;O, LIVE TODAY</span><h2>Less noise.<br/><span>More market context.</span></h2><p>Move between options, volatility and price structure without losing sight of the bigger picture.</p></section>
        <section className="landing-showcase">{reveals.map((item, i) => <motion.article id={item.id} className={`showcase-row ${i % 2 ? 'reverse' : ''}`} key={item.id} initial={reduced ? false : {opacity:0,y:24}} whileInView={{opacity:1,y:0}} viewport={{once:true, amount:.2}} transition={{duration:.3}}><div className="showcase-copy"><span className="section-label"><item.icon size={16}/> {item.eyebrow} <span className="showcase-number">/ {item.number}</span></span><h3>{item.title}</h3><p>{item.text}</p><div className="showcase-tags">{item.tags.map(tag => <span key={tag}>{tag}</span>)}</div><Link to="/app">Open F&amp;O terminal <ArrowRight size={16}/></Link></div><Preview variant={item.variant}/></motion.article>)}</section>
        <section className="landing-end"><Zap size={24}/><h2>Ready to see more?</h2><p>Bring the market into focus, starting with F&amp;O intelligence.</p><Link className="landing-primary" to="/app">Launch F&amp;O Terminal <ArrowRight size={17}/></Link></section>
      </main>
      <footer className="landing-footer"><div><a className="landing-brand" href="#top"><span className="brand-icon"><Activity size={18}/></span> OI MARKET</a><p>Market observations and analytics for informational purposes only. Trading involves risk; this is not investment advice.</p></div><div className="footer-links"><Link to="/app">F&amp;O Terminal</Link><a href="#stocks">Stocks · Soon</a><Link to="/ipo">IPO Intelligence</Link><a href="#roadmap">Roadmap</a></div></footer>
    </div>
  );
}
