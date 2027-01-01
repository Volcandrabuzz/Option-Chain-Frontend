import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import SupertrendPanel from '../src/components/SupertrendPanel';
import '../src/index.css';
function Fixture() {
  const [symbol, setSymbol] = useState('NIFTY');
  return <main className="terminal-shell p-6"><div className="max-w-[1400px] mx-auto"><label className="text-white text-sm">Fixture index <select value={symbol} onChange={e => setSymbol(e.target.value)} className="bg-slate-800 p-2 m-2">{['NIFTY','BANKNIFTY','FINNIFTY','MIDCPNIFTY'].map(s => <option key={s}>{s}</option>)}</select></label><SupertrendPanel symbol={symbol} socket={null}/></div></main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
