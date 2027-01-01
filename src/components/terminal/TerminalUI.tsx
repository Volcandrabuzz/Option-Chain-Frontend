import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

export function IndexSwitcher({indices, selected, onSelect, layoutId = 'index-pill'}: {indices: string[]; selected: string; onSelect: (index: string) => void; layoutId?: string}) {
  const reduced = useReducedMotion();
  return <div className="terminal-index-switcher" role="group" aria-label="Select index">{indices.map(index => <button key={index} type="button" aria-pressed={selected === index} onClick={() => onSelect(index)} className={`terminal-index-button ${selected === index ? 'is-active' : ''}`}>
    {selected === index && <motion.span layoutId={layoutId} className="terminal-index-pill" transition={reduced ? {duration: 0} : {type:'spring', duration: .3, bounce: .12}}/>}<span className="relative z-10">{index}</span>
  </button>)}</div>;
}

export function PanelSkeleton({label = 'Waiting for market data'}: {label?: string}) {
  return <div className="terminal-skeleton" role="status" aria-label={label}><span className="sr-only">{label}</span><div className="terminal-skeleton-line w-1/4"/><div className="terminal-skeleton-line w-2/5"/><div className="terminal-skeleton-chart"><div className="terminal-skeleton-line h-1/2 w-full"/><div className="terminal-skeleton-line h-1/3 w-full"/></div><span className="text-xs text-slate-400">{label}</span></div>;
}

export function StreamStatus({connected, timestamp, expiry}: {connected: boolean; timestamp?: string; expiry?: string | null}) {
  const lastReceived = useRef<number | null>(null);
  const previousTimestamp = useRef('');
  const [now, setNow] = useState(Date.now);
  const [interval, setIntervalSeconds] = useState<number | null>(null);
  useEffect(() => {
    if (timestamp && timestamp !== previousTimestamp.current) {
      if (previousTimestamp.current) {
        const received = Date.now();
        if (lastReceived.current != null) setIntervalSeconds(Math.max(0, (received-lastReceived.current)/1000));
        lastReceived.current = received;
        setNow(received);
      }
      previousTimestamp.current = timestamp;
    }
  }, [timestamp]);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  const age = lastReceived.current == null ? null : Math.max(0, Math.floor((now-lastReceived.current)/1000));
  return <div className="terminal-feed" role="status"><span className={`terminal-feed-dot ${connected ? 'is-connected' : ''}`}>{connected && <span className="terminal-feed-ping"/>}</span><span>{connected ? 'Socket connected' : 'Socket disconnected'}</span><span className="terminal-feed-divider"/><span>Last NSE snapshot <span className="font-mono tabular-nums text-slate-200">{timestamp || '—'}</span></span><span className="terminal-feed-divider"/><span>Update age <span className="font-mono tabular-nums text-slate-200">{age == null ? '—' : `${age}s`}</span></span><span className="terminal-feed-divider"/><span>Observed interval <span className="font-mono tabular-nums text-slate-200">{interval == null ? '—' : `${interval.toFixed(1)}s`}</span></span><span className="terminal-feed-divider"/><span>Expiry <span className="font-mono tabular-nums text-slate-200">{expiry || '—'}</span></span></div>;
}
