import { memo, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

type Props = {value: number | null | undefined; format?: (value: number) => string; className?: string; fallback?: string};

/** Visual tick feedback only; the displayed value is always the supplied value. */
export const LiveValue = memo(function LiveValue({value, format, className = '', fallback = '—'}: Props) {
  const previous = useRef<number | null>(null);
  const [tick, setTick] = useState<{id: number; direction: 'up' | 'down'} | null>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (value == null || !Number.isFinite(value)) { previous.current = null; return; }
    const old = previous.current;
    previous.current = value;
    if (old != null && old !== value && !reduced) setTick(t => ({id: (t?.id ?? 0) + 1, direction: value > old ? 'up' : 'down'}));
  }, [value, reduced]);
  return <motion.span className={`relative isolate inline-block rounded font-mono tabular-nums ${className}`} animate={tick && !reduced ? {scale: [1, 1.035, 1]} : {scale: 1}} transition={{duration:.3}}>
    {tick && !reduced && <motion.span key={tick.id} aria-hidden="true" className={`pointer-events-none absolute -inset-x-1 inset-y-0 -z-10 rounded ${tick.direction === 'up' ? 'bg-emerald-400/25' : 'bg-rose-400/25'}`} initial={{opacity: 0, scale: .96}} animate={{opacity: [0, 1, 0], scale: [1, 1.035, 1]}} transition={{duration: .3}} />}
    {value == null || !Number.isFinite(value) ? fallback : format ? format(value) : value.toLocaleString('en-IN')}
  </motion.span>;
});
