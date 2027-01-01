import type { R03Basket } from '../../services/paperTradingApi';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { IndexSwitcher, PanelSkeleton } from '../../components/terminal/TerminalUI';
import { LiveValue } from '../../components/terminal/LiveValue';
import { io, Socket } from 'socket.io-client';
import { SERVER_URL, buildApiUrl } from '../../context/AuthContext';
import { loadPivotLevels } from '../../utils/storage';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip as ChartTooltip,
  Legend as ChartLegend,
  Filler
} from 'chart.js';
import annotationPlugin from 'chartjs-plugin-annotation';
import { Line } from 'react-chartjs-2';

const rupees = (amount?: number | null) => amount == null ? '—' :
  '₹' + amount.toLocaleString('en-IN', {maximumFractionDigits: 2});

function BasketDetails({basket}: {basket: R03Basket}) {
  const offsetLabel = basket.hedge_strike_offset != null ? `±${basket.hedge_strike_offset} strikes` : '—';
  const stepLabel = basket.strike_step != null ? `${basket.strike_step} pts` : '—';
  const marginBenefit = basket.margin_saved != null
    ? `${rupees(basket.margin_saved)}${basket.margin_reduction_pct != null ? ` (${basket.margin_reduction_pct.toFixed(1)}%)` : ''}`
    : '—';
  const finalLots = basket.final_lots ?? basket.requested_lots;
  return <div className="space-y-2 text-xs text-slate-300">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-semibold">{basket.state} · NSE BUY-first hedged paper fills</span>
      <span className="font-mono text-[11px] text-cyan-300">
        Step {stepLabel} · Offset {offsetLabel} · Final lots {finalLots ?? '—'}{basket.cash_source ? ` · Cash: ${basket.cash_source}` : ''}
      </span>
    </div>
    {(basket.short_pe_strike != null && basket.hedge_pe_strike != null && basket.short_ce_strike != null && basket.hedge_ce_strike != null) && (
      <div className="rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 font-mono text-[11px] text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
        <span>PE: SELL {basket.short_pe_strike} / BUY {basket.hedge_pe_strike}</span>
        <span>CE: SELL {basket.short_ce_strike} / BUY {basket.hedge_ce_strike}</span>
      </div>
    )}
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {Object.entries({
        'BUY hedge premium paid': rupees(basket.buy_premium_paid),
        'SELL short premium received': rupees(basket.sell_premium_received),
        'Net entry credit': rupees(basket.net_strategy_premium),
        'Naked margin est.': rupees(basket.naked_short_margin),
        'Reduced hedged margin': rupees(basket.required_hedged_margin),
        'Margin saved (BUY-first)': marginBenefit,
        'Peak funding incl. charges': rupees(basket.peak_capital),
        'Est. / actual charges': rupees(basket.charges ?? basket.estimated_entry_charges),
        'Final lots': finalLots != null ? `${finalLots}${basket.lot_size ? ` (${finalLots * basket.lot_size} qty)` : ''}` : '—',
        'Budget': rupees(basket.budget),
        'Realized incl. charges': rupees(basket.realized_pnl),
        'Unrealized': rupees(basket.unrealized_pnl),
      }).map(([label,value]) =>
        <div key={label}><dt className="text-slate-400">{label}</dt><dd className="font-mono">{value}</dd></div>)}
    </dl>
    <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr>
      {['Leg / expiry','Action','Fill time (IST)','Fill bid / ask','Paper fill','Lots / qty','Open qty'].map(x=><th key={x}>{x}</th>)}
    </tr></thead><tbody>{basket.fills.map((f,i)=><tr key={i}>
      <td>{f.strike} {f.role} · {f.expiry}</td><td>{f.phase} {f.transaction}</td><td>{f.filled_at.replace('T',' ')}</td>
      <td>{rupees(f.quote_bid)} / {rupees(f.quote_ask)}</td><td>{rupees(f.fill_price)}</td>
      <td>{f.lots} / {f.quantity}</td><td>{basket.open_quantities[f.role]}</td>
    </tr>)}</tbody></table></div>
  </div>;
}

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  ChartTooltip,
  ChartLegend,
  Filler,
  annotationPlugin
);

import {
  EngineStatus,
  StrategyConfig,
  EmaCandle,
  fetchPaperTradingStatus,
  sendPaperTradingControl,
  fetchPaperTradingConfig,
  updatePaperTradingConfig,
  fetchAllIndicesStatus,
  fetchEmaCandles,
  fetchPaperExecutionLog,
  PaperExecutionEvent
} from '../../services/paperTradingApi';
import {
  Play,
  Pause,
  Sliders,
  TrendingUp,
  Activity,
  Clock,
  X,
  Eye,
  EyeOff
} from 'lucide-react';

const INDICES = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'];

const V4_RULE_LABELS: Record<string, string> = {
  R01: 'Opening above R1: CE breakout',
  R02: 'Opening below S1: PE breakdown',
  R03: 'Range: R2/S2 credit setup',
  R04: 'Resistance rejection: PE',
  R05: 'Intraday R1 breakout: CE',
  R06: 'Support bounce: CE',
  R07: 'Intraday S1 breakdown: PE',
  R08: 'Failed R1 breakout: PE',
  R09: 'Failed S1 breakdown: CE',
  R10: 'Bearish OI + EMA retest: PE',
  R11: 'Bullish OI + EMA retest: CE',
};

export const PaperTradingPage: React.FC = () => {
  const reducedMotion = useReducedMotion();
  const [signalDetailsOpen, setSignalDetailsOpen] = useState(true);
  const [selectedIndex, setSelectedIndex] = useState<string>('NIFTY');
  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [config, setConfig] = useState<StrategyConfig | null>(null);
  const [allIndices, setAllIndices] = useState<Record<string, EngineStatus>>({});
  const [emaCandles, setEmaCandles] = useState<EmaCandle[]>([]);
  const [candles2m, setCandles2m] = useState<EmaCandle[]>([]);
  const [candles1m, setCandles1m] = useState<EmaCandle[]>([]);
  const [emaStatusData, setEmaStatusData] = useState<any>(null);
  const [executionEvents, setExecutionEvents] = useState<PaperExecutionEvent[]>([]);
  const [dashboardOiLevels, setDashboardOiLevels] = useState<{
    r1?: number | null;
    r2?: number | null;
    s1?: number | null;
    s2?: number | null;
  }>({});
  const [showRsLevels, setShowRsLevels] = useState<boolean>(true);

  const [isActionLoading, setIsActionLoading] = useState<boolean>(false);
  const [isConfigOpen, setIsConfigOpen] = useState<boolean>(false);
  const [configForm, setConfigForm] = useState<Partial<StrategyConfig>>({});

  const socketRef = useRef<Socket | null>(null);

  // 1. Initial Load & Background Polling Fallback
  const loadInitialData = useCallback(async () => {
    try {
      const [resStatus, resConfig, resAll, resCandles, resExecutionLog, resDashData] = await Promise.allSettled([
        fetchPaperTradingStatus(selectedIndex),
        fetchPaperTradingConfig(selectedIndex),
        fetchAllIndicesStatus(),
        fetchEmaCandles(selectedIndex, '5m'),
        fetchPaperExecutionLog(selectedIndex, 100),
        fetch(buildApiUrl(`/api/data?index=${encodeURIComponent(selectedIndex)}`)).then((r) =>
          r.ok ? r.json() : null
        )
      ]);
      if (resStatus.status === 'fulfilled' && resStatus.value.success) {
        setStatus(resStatus.value.status);
      }
      if (resConfig.status === 'fulfilled' && resConfig.value.success) {
        setConfig(resConfig.value.config);
        setConfigForm(resConfig.value.config);
      }
      if (resAll.status === 'fulfilled' && resAll.value.success) {
        setAllIndices(resAll.value.indices);
      }
      if (resCandles.status === 'fulfilled' && resCandles.value.success) {
        setEmaCandles(resCandles.value.candles || []);
        setCandles2m(resCandles.value.candles_2m || []);
        setCandles1m(resCandles.value.candles_1m || []);
        setEmaStatusData(resCandles.value.ema_status || null);
      }
      if (resExecutionLog.status === 'fulfilled' && resExecutionLog.value.success) {
        setExecutionEvents(resExecutionLog.value.events || []);
      }
      if (resDashData.status === 'fulfilled' && resDashData.value?.success) {
        const verifiedLevels = resDashData.value.oi_levels_basis === 'nse_day_change_oi' ? resDashData.value.oi_levels : null;
        setDashboardOiLevels({
          r1: verifiedLevels?.r1 ?? null,
          r2: verifiedLevels?.r2 ?? null,
          s1: verifiedLevels?.s1 ?? null,
          s2: verifiedLevels?.s2 ?? null,
        });
      }
    } catch (err) {
      console.error('Error fetching strategy data:', err);
    }
  }, [selectedIndex]);

  useEffect(() => {
    setDashboardOiLevels({});
    loadInitialData();
    const interval = setInterval(() => loadInitialData(), 3000);
    return () => clearInterval(interval);
  }, [loadInitialData]);

  // 2. Real-time WebSocket Stream
  useEffect(() => {
    const socket = io(SERVER_URL, {
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 10,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('request_paper_trading_status', { index: selectedIndex });
    });

    socket.on('paper_trading_all_indices', (allData: any) => {
      if (allData && allData.indices) {
        setAllIndices(allData.indices);
        if (allData.indices[selectedIndex]) {
          setStatus(allData.indices[selectedIndex]);
        }
      }
    });

    socket.on(`paper_trading_update_${selectedIndex}`, (newStatus: EngineStatus) => {
      if (newStatus) {
        setStatus(newStatus);
        setAllIndices((prev) => ({ ...prev, [newStatus.index_name]: newStatus }));
      }
    });

    socket.on('paper_trading_update', (newStatus: EngineStatus) => {
      if (newStatus) {
        setAllIndices((prev) => ({ ...prev, [newStatus.index_name]: newStatus }));
        if (newStatus.index_name === selectedIndex) {
          setStatus(newStatus);
        }
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [selectedIndex]);

  const handleToggleStrategy = async () => {
    setIsActionLoading(true);
    try {
      const isEnabled = status?.strategy_enabled;
      await sendPaperTradingControl(isEnabled ? 'stop' : 'start', {
        broadcast: true,
        index: selectedIndex,
      });
      await loadInitialData();
    } catch (err: any) {
      alert(`Action failed: ${err.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsActionLoading(true);
    try {
      const res = await updatePaperTradingConfig({
        broadcast: true,
        index: selectedIndex,
        virtual_capital: Number(configForm.virtual_capital ?? config?.virtual_capital ?? 500000),
        r03_max_lots: configForm.r03_max_lots ?? null,
        r03_max_utilization_pct: configForm.r03_max_utilization_pct ?? 20,
        r03_hedge_strike_offset: Number(configForm.r03_hedge_strike_offset ?? config?.r03_hedge_strike_offset ?? 5),
        max_daily_loss: Number(configForm.max_daily_loss ?? config?.max_daily_loss ?? 10000),
        max_daily_trades: Number(configForm.max_daily_trades ?? config?.max_daily_trades ?? 10),
        max_quote_age_seconds: Number(configForm.max_quote_age_seconds ?? config?.max_quote_age_seconds ?? 30),
        v4_max_spread_ticks: Number(configForm.v4_max_spread_ticks ?? config?.v4_max_spread_ticks ?? 10),
      } as Partial<StrategyConfig> & { broadcast: boolean; index: string });
      if (res.success) {
        setConfig(res.config);
        setIsConfigOpen(false);
        await loadInitialData();
      }
    } catch (err: any) {
      alert(`Failed to save config: ${err.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  const getStateBadge = () => {
    if (!status?.strategy_enabled) {
      return (
        <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-slate-800 text-slate-400 border border-slate-700">
          MONITOR STOPPED
        </span>
      );
    }
    const action = status.latest_decision?.action;
    if (action === 'ENTER') {
      return (
        <span className="px-2.5 py-1 text-xs font-black rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
          V4 ENTRY SIGNAL
        </span>
      );
    }
    if (action === 'EXIT') {
      return (
        <span className="px-2.5 py-1 text-xs font-black rounded-lg bg-rose-500/20 text-rose-400 border border-rose-500/40">
          V4 EXIT SIGNAL
        </span>
      );
    }
    return (
      <span className="px-2.5 py-1 text-xs font-bold rounded-lg bg-blue-500/20 text-blue-400 border border-blue-500/40">
        EVALUATING V4 RULES
      </span>
    );
  };

  const v4Decision = status?.latest_decision;
  const v4Levels = v4Decision?.diagnostics?.levels;
  const userPivotLevels = useMemo(() => {
    try {
      return loadPivotLevels(selectedIndex) || {};
    } catch {
      return {};
    }
  }, [selectedIndex, emaCandles.length]);

  // Resolve dashboard-equivalent Resistance (R1/R2) & Support (S1/S2) levels
  const chartLevels = useMemo(() => {
    const r1: number | null = dashboardOiLevels.r1 ?? null;
    const r2: number | null = dashboardOiLevels.r2 ?? null;
    const s1: number | null = dashboardOiLevels.s1 ?? null;
    const s2: number | null = dashboardOiLevels.s2 ?? null;

    return {
      r1,
      r2,
      s1,
      s2,
      userR1: typeof userPivotLevels.r1 === 'number' ? userPivotLevels.r1 : null,
      userR2: typeof userPivotLevels.r2 === 'number' ? userPivotLevels.r2 : null,
      userPivot: typeof userPivotLevels.pivot === 'number' ? userPivotLevels.pivot : null,
      userS1: typeof userPivotLevels.s1 === 'number' ? userPivotLevels.s1 : null,
      userS2: typeof userPivotLevels.s2 === 'number' ? userPivotLevels.s2 : null,
    };
  }, [dashboardOiLevels, userPivotLevels]);

  const emaLevelAnnotations = useMemo(() => {
    if (!showRsLevels) return {};
    const annotations: Record<string, any> = {};

    if (chartLevels.r2) {
      annotations.r2Line = {
        type: 'line' as const,
        yMin: chartLevels.r2,
        yMax: chartLevels.r2,
        borderColor: '#991B1B',
        borderWidth: 2,
        borderDash: [10, 5],
        label: {
          display: true,
          content: `R2: ${chartLevels.r2}`,
          position: 'start' as const,
          backgroundColor: '#991B1B',
          color: '#FFFFFF',
          padding: 4,
          font: { size: 9, weight: 'bold' as const },
        },
      };
    }
    if (chartLevels.r1) {
      annotations.r1Line = {
        type: 'line' as const,
        yMin: chartLevels.r1,
        yMax: chartLevels.r1,
        borderColor: '#EF4444',
        borderWidth: 2,
        borderDash: [10, 5],
        label: {
          display: true,
          content: `R1: ${chartLevels.r1}`,
          position: 'start' as const,
          backgroundColor: '#EF4444',
          color: '#FFFFFF',
          padding: 4,
          font: { size: 9, weight: 'bold' as const },
        },
      };
    }
    if (chartLevels.s1) {
      annotations.s1Line = {
        type: 'line' as const,
        yMin: chartLevels.s1,
        yMax: chartLevels.s1,
        borderColor: '#10B981',
        borderWidth: 2,
        borderDash: [10, 5],
        label: {
          display: true,
          content: `S1: ${chartLevels.s1}`,
          position: 'start' as const,
          backgroundColor: '#10B981',
          color: '#FFFFFF',
          padding: 4,
          font: { size: 9, weight: 'bold' as const },
        },
      };
    }
    if (chartLevels.s2) {
      annotations.s2Line = {
        type: 'line' as const,
        yMin: chartLevels.s2,
        yMax: chartLevels.s2,
        borderColor: '#047857',
        borderWidth: 2,
        borderDash: [10, 5],
        label: {
          display: true,
          content: `S2: ${chartLevels.s2}`,
          position: 'start' as const,
          backgroundColor: '#047857',
          color: '#FFFFFF',
          padding: 4,
          font: { size: 9, weight: 'bold' as const },
        },
      };
    }
    if (chartLevels.userR2) {
      annotations.userR2Line = {
        type: 'line' as const,
        yMin: chartLevels.userR2,
        yMax: chartLevels.userR2,
        borderColor: '#DC2626',
        borderWidth: 2,
        label: {
          display: true,
          content: `User R2: ${chartLevels.userR2}`,
          position: 'end' as const,
          backgroundColor: '#DC2626',
          color: '#FFFFFF',
          padding: 3,
          font: { size: 8, weight: 'bold' as const },
        },
      };
    }
    if (chartLevels.userR1) {
      annotations.userR1Line = {
        type: 'line' as const,
        yMin: chartLevels.userR1,
        yMax: chartLevels.userR1,
        borderColor: '#EF4444',
        borderWidth: 2,
        label: {
          display: true,
          content: `User R1: ${chartLevels.userR1}`,
          position: 'end' as const,
          backgroundColor: '#EF4444',
          color: '#FFFFFF',
          padding: 3,
          font: { size: 8, weight: 'bold' as const },
        },
      };
    }
    if (chartLevels.userPivot) {
      annotations.userPivotLine = {
        type: 'line' as const,
        yMin: chartLevels.userPivot,
        yMax: chartLevels.userPivot,
        borderColor: '#FBBF24',
        borderWidth: 2,
        label: {
          display: true,
          content: `Pivot: ${chartLevels.userPivot}`,
          position: 'center' as const,
          backgroundColor: '#FBBF24',
          color: '#000000',
          padding: 3,
          font: { size: 8, weight: 'bold' as const },
        },
      };
    }
    if (chartLevels.userS1) {
      annotations.userS1Line = {
        type: 'line' as const,
        yMin: chartLevels.userS1,
        yMax: chartLevels.userS1,
        borderColor: '#10B981',
        borderWidth: 2,
        label: {
          display: true,
          content: `User S1: ${chartLevels.userS1}`,
          position: 'end' as const,
          backgroundColor: '#10B981',
          color: '#FFFFFF',
          padding: 3,
          font: { size: 8, weight: 'bold' as const },
        },
      };
    }
    if (chartLevels.userS2) {
      annotations.userS2Line = {
        type: 'line' as const,
        yMin: chartLevels.userS2,
        yMax: chartLevels.userS2,
        borderColor: '#047857',
        borderWidth: 2,
        label: {
          display: true,
          content: `User S2: ${chartLevels.userS2}`,
          position: 'end' as const,
          backgroundColor: '#047857',
          color: '#FFFFFF',
          padding: 3,
          font: { size: 8, weight: 'bold' as const },
        },
      };
    }

    return annotations;
  }, [showRsLevels, chartLevels]);
  const formatAuditTime = (timestamp?: string) => timestamp
    ? new Date(timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'medium' })
    : '—';
  const eventLabel = (event: PaperExecutionEvent) => {
    if (event.event_type === 'LEG_FILLED') return `${event.phase} ${event.transaction} · paper fill`;
    if (event.event_type === 'EXIT_PENDING') return 'Exit pending';
    if (event.event_type === 'ENTRY_FILLED') return `Opened ${event.stage === 1 ? 'stage 1' : 'position'}`;
    if (event.event_type === 'SCALE_IN_FILLED') return `Added stage ${event.stage}`;
    if (event.event_type === 'EXIT_FILLED') return 'Closed all lots';
    return event.event_type === 'ENTRY_SKIPPED' ? 'Entry skipped' : 'Scale-in skipped';
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-100 p-4 sm:p-6 font-sans terminal-numbers">
      <div className="max-w-[1700px] mx-auto space-y-5">

        {/* ── Top Header & Global Controls ────────────────────────────────────── */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
                <span className="bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-400 bg-clip-text text-transparent">
                  V4 Strategy Rule Monitor
                </span>
              </h1>
              <span className="text-[11px] font-black px-2 py-0.5 rounded-full bg-emerald-950 border border-emerald-800 text-emerald-400">
                V4 · SIGNAL + PAPER LEDGER
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Evaluates R01–R11 option rules and simulates 20% / 20% / 40% staged paper trades against live quotes
            </p>
          </div>

          <div className="flex items-center gap-3">
            {getStateBadge()}

            <button
              onClick={handleToggleStrategy}
              disabled={isActionLoading}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 shadow-lg transition-all active:scale-95 ${
                status?.strategy_enabled
                  ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30 ring-1 ring-rose-400'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30 ring-1 ring-emerald-400'
              }`}
            >
              {status?.strategy_enabled ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{status?.strategy_enabled ? 'PAUSE RULE MONITOR' : 'START RULE MONITOR'}</span>
            </button>
          </div>
        </div>

        {/* ── All Indices Live Parallel Monitoring Grid ────────────────────────── */}
        <div className="bg-slate-900/70 p-4 rounded-xl border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-300">
                Parallel Multi-Index Strategy Engines (4 Independently Monitored Streams)
              </h2>
            </div>
            <span className="text-[11px] text-slate-400">
              Continuous background monitoring active for NIFTY, BANKNIFTY, FINNIFTY & MIDCPNIFTY
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {INDICES.map((idx) => {
              const eng = allIndices[idx] || (idx === selectedIndex ? status : null);
              const paper = eng?.paper_execution;
              const paperPosition = paper?.open_position;
              const lastTrade = paper?.recent_trades?.[paper.recent_trades.length - 1];
              const isCurrent = idx === selectedIndex;
              const action = eng?.latest_decision?.action;
              const decisionLabel = action === 'ENTER'
                ? 'V4 ENTRY'
                : action === 'EXIT'
                ? 'V4 EXIT'
                : !eng?.strategy_enabled
                ? 'STOPPED'
                : 'EVALUATING';
              return (
                <div
                  key={idx}
                  onClick={async () => {
                    setSelectedIndex(idx);
                    await sendPaperTradingControl('set_index', { index: idx });
                  }}
                  className={`terminal-card p-3.5 rounded-xl border cursor-pointer ${action === 'ENTER' ? 'terminal-signal' : ''} ${
                    isCurrent
                      ? 'bg-slate-850/90 border-blue-500 shadow-lg shadow-blue-500/10 ring-1 ring-blue-500/50'
                      : 'bg-slate-950/70 border-slate-800 hover:border-slate-700 hover:bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-black text-sm text-white flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${eng?.strategy_enabled ? 'bg-emerald-400 animate-pulse' : 'bg-slate-600'}`} />
                      {idx}
                    </span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      action === 'ENTER'
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                        : action === 'EXIT'
                        ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                        : 'bg-slate-800 text-slate-300'
                    }`}>
                      {decisionLabel}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between items-baseline">
                      <span className="text-slate-400 text-[11px]">Spot Price:</span>
                      <LiveValue value={eng?.spot_price || null} format={value => `₹${value.toLocaleString('en-IN', {maximumFractionDigits:2})}`} className="font-bold text-white"/>
                    </div>

                    <div className="flex justify-between items-baseline">
                      <span className="text-slate-400 text-[11px]">V4 Rule:</span>
                      <span className="font-mono font-bold text-cyan-300">
                        {eng?.latest_decision?.rule || '—'}
                      </span>
                    </div>

                    <div className="flex justify-between items-baseline">
                      <span className="text-slate-400 text-[11px]">5m EMA:</span>
                      <span className="text-[11px] font-mono text-slate-300">
                        {eng?.ema_5m ? `₹${eng.ema_5m.toLocaleString()}` : 'Warmup'}
                        {eng?.ema_5m_slope !== null && eng?.ema_5m_slope !== undefined
                          ? ` (${eng.ema_5m_slope > 0 ? '+' : ''}${eng.ema_5m_slope})`
                          : ''}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 border-t border-slate-800 pt-2 space-y-1.5 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Paper position:</span>
                      <span className={paperPosition ? 'font-bold text-blue-300' : 'text-slate-500'}>
                        {paperPosition
                          ? `${paperPosition.side} · ${paperPosition.total_lots} lots`
                          : 'Flat'}
                      </span>
                    </div>
                    {paperPosition && (
                      <div className="flex justify-between gap-2 text-slate-400">
                        <span>{paperPosition.strike ?? '—'} · Qty {paperPosition.total_quantity}</span>
                        <span>Stages {paperPosition.filled_stages.length}/3</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Realized:</span>
                      <span className={`font-mono font-bold ${(paper?.realized_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {(paper?.realized_pnl ?? 0) >= 0 ? '+' : ''}₹{(paper?.realized_pnl ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-400">Unrealized:</span>
                      <span className={`font-mono font-bold ${(paper?.unrealized_pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {rupees(paper?.unrealized_pnl)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 text-slate-400">
                      <span>Capital ₹{(paper?.account_capital ?? 0).toLocaleString('en-IN')}</span>
                      <span>Trades {paper?.total_trades ?? 0} (W:{paper?.winning_trades ?? 0}/L:{paper?.losing_trades ?? 0})</span>
                    </div>
                    {lastTrade && (
                      <div className="truncate text-slate-400" title={`${lastTrade.exit_reason} · ${lastTrade.closed_at}`}>
                        Last closed: {lastTrade.rule} {lastTrade.side} · {lastTrade.total_lots} lots ·{' '}
                        <span className={lastTrade.realized_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {lastTrade.realized_pnl >= 0 ? '+' : ''}₹{lastTrade.realized_pnl.toFixed(2)}
                        </span>
                      </div>
                    )}
                    {paper?.last_action_note && !paperPosition && (
                      <div className="truncate text-slate-500" title={paper.last_action_note}>
                        {paper.last_action_note.replace(/_/g, ' ')}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Subheader Controls Bar ─────────────────────────────────────────── */}
        <div className="flex flex-wrap items-center justify-between gap-3 terminal-surface p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400 font-semibold mr-1">Active Index:</span>
            <IndexSwitcher indices={INDICES} selected={selectedIndex} layoutId="paper-index" onSelect={idx => {setSelectedIndex(idx); void sendPaperTradingControl('set_index', {index: idx});}} />
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsConfigOpen(true)}
              className="p-1.5 text-slate-400 hover:text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all"
              title="Monitor Settings"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
          </div>
        </div>

        {/* ── V4 Rule Monitor Summary Cards ───────────────────────────────────── */}
        <motion.div initial={reducedMotion ? false : {opacity:0, y:8}} animate={{opacity:1,y:0}} transition={{duration:.25}} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="terminal-surface terminal-card p-4 space-y-2">
            <span className="text-xs text-slate-400 font-semibold">Latest V4 Action</span>
            <div className="text-xl font-black text-white">{v4Decision?.action || 'WAITING'}</div>
            <p className="text-[11px] text-slate-500">
              {v4Decision?.timestamp || status?.timestamp || 'Waiting for market snapshot'}
            </p>
          </div>

          <div className={`terminal-surface terminal-card p-4 space-y-2 ${v4Decision?.entry_intent || v4Decision?.diagnostics?.setups?.length ? 'terminal-signal' : ''}`}>
            <span className="text-xs text-slate-400 font-semibold">Matched Rule</span>
            <div className="text-sm font-black text-cyan-300">
              {v4Decision?.rule
                ? `${v4Decision.rule} · ${V4_RULE_LABELS[v4Decision.rule] || 'V4 rule'}`
                : 'No rule triggered'}
            </div>
            <p className="text-[11px] text-slate-500">
              {v4Decision?.blocked_by
                ? `Waiting: ${v4Decision.blocked_by.replace(/_/g, ' ')}`
                : 'Rule status from the latest snapshot'}
            </p>
          </div>

          <div className="terminal-surface terminal-card p-4 space-y-2">
            <span className="text-xs text-slate-400 font-semibold">Strategy reference levels</span>
            {v4Levels ? (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs font-mono">
                <span className="text-rose-300">R1: <LiveValue value={v4Levels.r1}/></span>
                <span className="text-rose-400">R2: <LiveValue value={v4Levels.r2}/></span>
                <span className="text-emerald-300">S1: <LiveValue value={v4Levels.s1}/></span>
                <span className="text-emerald-400">S2: <LiveValue value={v4Levels.s2}/></span>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Levels are warming up or unavailable.</p>
            )}
            <p className="text-[11px] text-slate-500">A crossing can use the prior confirmed levels briefly; the chart shows the latest levels.</p>
          </div>

          <div className="terminal-surface terminal-card p-4 space-y-2">
            <span className="text-xs text-cyan-300 font-bold">Mode</span>
            <div className="text-sm font-black text-cyan-200">Signal + Paper Sim</div>
            <p className="text-[11px] text-cyan-100/70">
              V4 evaluates R01–R11 signals; PaperExecution simulates 20/20/40 fills locally.
            </p>
          </div>
        </motion.div>

        {/* ── V4 Rule Decision Details ───────────────────────────────────────── */}
        <div className="terminal-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider">
                V4 Strategy Decision · {selectedIndex}
              </h2>
              <p className="text-[11px] text-slate-500 mt-1">Rule evaluation signal output only.</p>
            </div>
            <span className="text-[10px] font-black px-2 py-1 rounded border border-cyan-800 bg-cyan-950/50 text-cyan-300">
              VERSION {v4Decision?.strategy_version || 'V4'}
            </span>
          </div>

          {!status ? <PanelSkeleton label="Waiting for strategy snapshot" /> : v4Decision?.entry_intent ? (
            <div className="terminal-signal rounded-lg border border-emerald-800 bg-emerald-950/30 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-black text-emerald-300">
                  Entry signal · {v4Decision.entry_intent.rule}
                </span>
                <span className="text-[10px] font-bold uppercase text-cyan-300">
                  {v4Decision.entry_intent.execution_status.replace(/_/g, ' ')}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                {V4_RULE_LABELS[v4Decision.entry_intent.rule] || 'V4 entry rule'}
              </p>
              <button type="button" aria-expanded={signalDetailsOpen} onClick={() => setSignalDetailsOpen(!signalDetailsOpen)} className="text-xs text-emerald-300 hover:text-white">{signalDetailsOpen ? 'Hide signal details' : 'Show signal details'}</button>
              <AnimatePresence initial={false}>{signalDetailsOpen && <motion.div key="signal-details" initial={reducedMotion ? false : {opacity:0,y:-4}} animate={{opacity:1,y:0}} exit={reducedMotion ? {} : {opacity:0,y:-4}} transition={{duration:.18}}>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-mono tabular-nums text-slate-400">
                <span>Spot stop: {v4Decision.entry_intent.stop_spot ?? '—'}</span>
                <span>Spot target: {v4Decision.entry_intent.target_spot ?? '—'}</span>
                {v4Decision.entry_intent.net_credit != null && (
                  <span>Net credit: ₹{v4Decision.entry_intent.net_credit.toFixed(2)}</span>
                )}
                {v4Decision.entry_intent.target_short_ask != null && (
                  <span>Target short ask: ≤ ₹{v4Decision.entry_intent.target_short_ask.toFixed(2)}</span>
                )}
                {v4Decision.entry_intent.hedge_strike_offset != null && (
                  <span>Hedge offset: ±{v4Decision.entry_intent.hedge_strike_offset} strikes{v4Decision.entry_intent.strike_step != null ? ` (step ${v4Decision.entry_intent.strike_step})` : ''}</span>
                )}
                <span>Signal ID: {v4Decision.entry_intent.signal_id}</span>
                <span>Confirming rules: {v4Decision.entry_intent.active_rules?.join(', ') || v4Decision.entry_intent.rule}</span>
              </div>
              {v4Decision.entry_intent.legs?.map((leg, i) => (
                <p key={i} className="text-xs font-mono text-slate-300">
                  {leg.transaction} {leg.strike} {leg.side} · {leg.expiry} · ₹{leg.planned_price.toFixed(2)}
                </p>
              ))}
              </motion.div>}</AnimatePresence>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4 space-y-2">
              <p className="text-sm font-bold text-slate-200">
                {v4Decision?.blocked_by
                  ? `No entry: ${v4Decision.blocked_by.replace(/_/g, ' ')}`
                  : v4Decision?.action === 'HOLD'
                  ? 'No entry condition triggered on this snapshot.'
                  : 'Waiting for the next market snapshot.'}
              </p>
              {v4Decision?.diagnostics?.setups && v4Decision.diagnostics.setups.length > 0 && (
                <p className="text-xs text-slate-400">
                  Active setups:{' '}
                  {v4Decision.diagnostics.setups
                    .map((rule) => `${rule} ${V4_RULE_LABELS[rule] || ''}`)
                    .join(' · ')}
                </p>
              )}
              {v4Decision?.diagnostics?.reason && (
                <p className="text-xs text-amber-300">Selection: {v4Decision.diagnostics.reason.replace(/_/g, ' ')}</p>
              )}
              {Boolean((v4Decision?.diagnostics as Record<string, any> | undefined)?.r03_rejection?.reason) && (
                <p className="text-xs text-amber-300">
                  R03 blocked: {String((v4Decision?.diagnostics as Record<string, any>).r03_rejection.reason).replace(/_/g, ' ')}
                  {(v4Decision?.diagnostics as Record<string, any>).r03_rejection.target_hedge_strike != null ? ` · target strike ${(v4Decision?.diagnostics as Record<string, any>).r03_rejection.target_hedge_strike}` : ''}
                </p>
              )}
              {v4Decision?.diagnostics?.rejections && (
                <p className="text-xs text-slate-400">
                  Rejected strikes: {Object.entries(v4Decision.diagnostics.rejections)
                    .map(([reason, count]) => `${reason.replace(/_/g, ' ')} (${count})`).join(' · ') || 'None'}
                </p>
              )}
            </div>
          )}
        </div>

        {/* ── 20/20/40 Staged Paper Execution Ledger ─────────────────────────── */}
        {status?.paper_execution && (
          <div className="terminal-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-black text-white uppercase tracking-wider">
                  Staged Paper Execution (20% / 20% / 40% + 20% Reserve) · {selectedIndex}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Feed: <span className="text-slate-300 font-semibold uppercase">{status.paper_execution.data_provider}</span> · Buys at ASK, exits at BID · 20/20/40/20: ₹{(status.paper_execution.stage_budgets?.stage_1 ?? status.paper_execution.account_capital * 0.2).toLocaleString('en-IN')} / ₹{(status.paper_execution.stage_budgets?.stage_2 ?? status.paper_execution.account_capital * 0.2).toLocaleString('en-IN')} / ₹{(status.paper_execution.stage_budgets?.stage_3 ?? status.paper_execution.account_capital * 0.4).toLocaleString('en-IN')} / Reserve ₹{status.paper_execution.reserve_capital.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="text-slate-300">
                  Capital: <strong className="text-white">₹{status.paper_execution.account_capital.toLocaleString('en-IN')}</strong>
                </span>
                <span className={status.paper_execution.realized_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                  Realized: <strong>{status.paper_execution.realized_pnl >= 0 ? '+' : ''}₹{status.paper_execution.realized_pnl.toFixed(2)}</strong>
                </span>
              </div>
            </div>

            {status.paper_execution.open_position ? (
              <div className="rounded-lg border border-blue-800/70 bg-blue-950/25 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-black text-blue-300">
                    {status.paper_execution.open_position.basket?.state ?? 'OPEN'} {status.paper_execution.open_position.rule} · {status.paper_execution.open_position.strike ?? ''} {status.paper_execution.open_position.side} · {status.paper_execution.open_position.total_lots} lots ({status.paper_execution.open_position.total_quantity} qty, lot size {status.paper_execution.open_position.lot_size})
                  </span>
                  <span>MTM {rupees(status.paper_execution.open_position.unrealized_pnl)}</span>
                </div>
                {status.paper_execution.open_position.basket ? <BasketDetails basket={status.paper_execution.open_position.basket}/> : <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs font-mono text-slate-400">
                  <span>Avg Ask Entry: ₹{status.paper_execution.open_position.avg_entry_price?.toFixed(2)}</span>
                  <span>Live Bid/Ask: ₹{status.paper_execution.open_position.current_bid?.toFixed(2)} / ₹{status.paper_execution.open_position.current_ask?.toFixed(2)}</span>
                  <span>Deployed: ₹{status.paper_execution.open_position.deployed_capital.toLocaleString('en-IN')} / ₹{status.paper_execution.open_position.max_deployable_capital.toLocaleString('en-IN')}</span>
                  <span>Stages filled: [{status.paper_execution.open_position.filled_stages.join(', ')}]</span>
                </div>}
                {status.paper_execution.last_action_note === 'EXIT_WAITING_FOR_NSE_QUOTE' && (
                  <p className="text-xs text-amber-300">Exit pending until an executable NSE quote arrives.</p>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400 flex flex-wrap justify-between gap-2">
                <span>No open simulated position · {status.paper_execution.last_action_note}</span>
                <span>Trades: {status.paper_execution.total_trades} (W:{status.paper_execution.winning_trades} / L:{status.paper_execution.losing_trades})</span>
              </div>
            )}
            {!!status.paper_execution.skipped_events?.length && (
              <div className="space-y-1 rounded-lg border border-amber-900 bg-amber-950/20 p-3">
                <p className="text-xs font-bold text-amber-300">Recent skipped fills</p>
                {[...status.paper_execution.skipped_events].reverse().map((event, i) => (
                  <p key={i} className="text-xs text-slate-300">
                    {event.timestamp} · {event.rule} · Stage {event.stage} · {event.reason.replace(/_/g, ' ')}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Durable paper execution audit trail ─────────────────────────── */}
        <div className="terminal-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-black text-white uppercase tracking-wider">Paper Trade Audit Log · {selectedIndex}</h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Persisted fills, skipped orders, prices, stage triggers and every exit reason for debugging.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400">{executionEvents.length} events</span>
          </div>

          {executionEvents.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/50 p-6 text-center text-xs text-slate-500">
              No paper execution events yet. The first entry, scale-in, skipped order or exit will appear here.
            </div>
          ) : (
            <div className="max-h-[520px] overflow-auto rounded-lg border border-slate-800">
              <table className="w-full min-w-[1000px] text-xs">
                <thead className="sticky top-0 bg-slate-950 text-slate-400">
                  <tr className="border-b border-slate-800">
                    <th className="px-3 py-2 text-left font-bold">Time</th>
                    <th className="px-3 py-2 text-left font-bold">Event / reason</th>
                    <th className="px-3 py-2 text-left font-bold">Trade</th>
                    <th className="px-3 py-2 text-right font-bold">Entry / exit</th>
                    <th className="px-3 py-2 text-right font-bold">Spot</th>
                    <th className="px-3 py-2 text-right font-bold">Qty</th>
                    <th className="px-3 py-2 text-right font-bold">P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {executionEvents.map((event, index) => (
                    <tr key={event._id || `${event.timestamp}-${index}`} className="border-b border-slate-800/70 last:border-0 hover:bg-slate-800/40">
                      <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{event.filled_at ? event.filled_at.replace('T', ' ') + ' IST' : formatAuditTime(event.timestamp)}</td>
                      <td className="px-3 py-2">
                        <div className={event.event_type.includes('SKIPPED') ? 'font-bold text-amber-300' : event.event_type === 'EXIT_FILLED' ? 'font-bold text-rose-300' : 'font-bold text-emerald-300'}>
                          {eventLabel(event)}
                        </div>
                        <div className="mt-0.5 text-slate-500">
                          {String(event.exit_detail || event.reason || event.trigger || V4_RULE_LABELS[String(event.rule)] || 'Signal confirmed').replace(/_/g, ' ')}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-slate-300">
                        <div>{event.rule || '—'} · {event.strike ?? '—'} {event.side || ''}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500">{event.signal_id || '—'}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-300">
                        {event.basket && <details><summary>Basket accounting</summary><BasketDetails basket={event.basket}/></details>}
                        {event.funding?.one_lot_peak != null && <div>One lot {rupees(event.funding.one_lot_peak)} · Budget {rupees(event.funding.budget)} · Risk limit {rupees(event.funding.risk_budget)}</div>}
                        {event.fill_price != null && <div>Bid {rupees(event.quote_bid)} / Ask {rupees(event.quote_ask)}</div>}
                        {event.fill_price != null ? rupees(event.fill_price) : event.exit_price != null && (event.rule !== 'R03' || event.exit_price > 0) ? `₹${event.exit_price.toFixed(2)} exit` : event.entry_ask != null ? `₹${event.entry_ask.toFixed(2)} ask` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-slate-300">{event.spot != null ? `₹${event.spot.toLocaleString('en-IN')}` : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-300">{event.quantity != null ? `${event.quantity} (${event.lots ?? 0}L)` : '—'}</td>
                      <td className={`px-3 py-2 text-right font-mono font-bold ${event.realized_pnl == null ? 'text-slate-500' : event.realized_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {event.realized_pnl != null ? `${event.realized_pnl >= 0 ? '+' : ''}₹${event.realized_pnl.toFixed(2)}` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ── Authoritative 9 EMA & Candlestick Stream Diagnostic Panel ──────── */}
        <div className="terminal-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-400" />
              <h2 className="text-sm font-black text-white uppercase tracking-wider">
                Authoritative 9 EMA & Candle Aggregation ({selectedIndex})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[10px] font-black px-2 py-0.5 rounded border ${
                (emaStatusData?.status_5m || (status?.ema_5m ? 'READY' : 'WARMING_UP')) === 'READY'
                  ? 'bg-emerald-950 text-emerald-400 border-emerald-800'
                  : (emaStatusData?.status_5m || 'WARMING_UP') === 'STALE'
                  ? 'bg-rose-950 text-rose-400 border-rose-800'
                  : 'bg-amber-950 text-amber-400 border-amber-800'
              }`}>
                5m State: {emaStatusData?.status_5m || (status?.ema_5m ? 'READY' : 'WARMING_UP')}
              </span>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded border ${
                (emaStatusData?.status_2m || (status?.ema_2m ? 'READY' : 'WARMING_UP')) === 'READY'
                  ? 'bg-emerald-950 text-emerald-400 border-emerald-800'
                  : (emaStatusData?.status_2m || 'WARMING_UP') === 'STALE'
                  ? 'bg-rose-950 text-rose-400 border-rose-800'
                  : 'bg-amber-950 text-amber-400 border-amber-800'
              }`}>
                2m State: {emaStatusData?.status_2m || (status?.ema_2m ? 'READY' : 'WARMING_UP')}
              </span>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded border ${
                (emaStatusData?.status_1m || (status?.ema_1m ? 'READY' : 'WARMING_UP')) === 'READY'
                  ? 'bg-emerald-950 text-emerald-400 border-emerald-800'
                  : (emaStatusData?.status_1m || 'WARMING_UP') === 'STALE'
                  ? 'bg-rose-950 text-rose-400 border-rose-800'
                  : 'bg-amber-950 text-amber-400 border-amber-800'
              }`}>
                1m State: {emaStatusData?.status_1m || (status?.ema_1m ? 'READY' : 'WARMING_UP')}
              </span>
              <span className="text-[10px] font-bold px-2.5 py-1 rounded border border-slate-700 bg-slate-950 text-slate-300">
                5m Interval Base
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-400 block font-semibold">Current 9 EMA</span>
              <span className="text-base font-black text-white">
                ₹{status?.ema_5m ? status.ema_5m.toLocaleString() : 'Warmup (<9)'}
              </span>
              <span className="text-[10px] text-slate-500 block">Formula: 0.2*C + 0.8*EMA</span>
            </div>

            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-400 block font-semibold">EMA Slope</span>
              <span className={`text-base font-black ${(status?.ema_5m_slope || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {(status?.ema_5m_slope || 0) >= 0 ? '+' : ''}{status?.ema_5m_slope ?? 0.0}
              </span>
              <span className="text-[10px] text-slate-500 block">Current - Previous EMA</span>
            </div>

            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-400 block font-semibold">2m Mid EMA</span>
              <span className="text-base font-black text-purple-400">
                ₹{status?.ema_2m ? status.ema_2m.toLocaleString() : 'Warmup'}
              </span>
              <span className="text-[10px] text-slate-500 block">Slope: {status?.ema_2m_slope ?? 0.0}</span>
            </div>

            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-400 block font-semibold">1m Fast EMA</span>
              <span className="text-base font-black text-slate-200">
                ₹{status?.ema_1m ? status.ema_1m.toLocaleString() : 'Warmup'}
              </span>
              <span className="text-[10px] text-slate-500 block">Slope: {status?.ema_1m_slope ?? 0.0}</span>
            </div>

            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-400 block font-semibold">Idempotency Shield</span>
              <span className="text-base font-black text-emerald-400">ACTIVE</span>
              <span className="text-[10px] text-slate-500 block">Rejects duplicate ticks</span>
            </div>

            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-400 block font-semibold">Staleness Guard</span>
              <span className="text-base font-black text-cyan-400">&le; 12.5 min</span>
              <span className="text-[10px] text-slate-500 block">Auto-STALE at 2.5x timeframe</span>
            </div>

            <div className="bg-slate-950 p-3 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-400 block font-semibold">Validated Samples</span>
              <span className="text-base font-black text-white">
                {emaStatusData?.ema_5m_candles_count ?? emaCandles.length}
              </span>
              <span className="text-[10px] text-slate-500 block">
                5m closed samples
              </span>
            </div>
          </div>

          {/* Chart.js 1m, 2m & 5m EMA Candlestick Overlay Chart */}
          <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-slate-300">
                  {selectedIndex} Multi-EMA Stream Visualizer (5m Interval Base)
                </span>
                <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-400 inline-block"></span> Underlying Close
                </span>
                <span className="flex items-center gap-1.5 text-[11px] text-cyan-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 inline-block"></span> 5m EMA(9)
                </span>
                <span className="flex items-center gap-1.5 text-[11px] text-purple-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-purple-400 inline-block"></span> 2m EMA(9)
                </span>
                <span className="flex items-center gap-1.5 text-[11px] text-amber-400">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block"></span> 1m EMA(9)
                </span>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                <button
                  type="button"
                  onClick={() => setShowRsLevels((prev) => !prev)}
                  className={`px-2 py-0.5 rounded border flex items-center gap-1 transition-colors ${
                    showRsLevels
                      ? 'bg-emerald-950/60 border-emerald-700/70 text-emerald-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                  title="Toggle R1/R2/S1/S2 resistance and support lines on the EMA chart"
                >
                  {showRsLevels ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>R/S Levels: {showRsLevels ? 'ON' : 'OFF'}</span>
                </button>
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-cyan-400">
                  Live Provisional EMA Active
                </span>
              </div>
            </div>

            {emaCandles.length > 0 ? (
              <div className="h-72 w-full">
                <Line
                  data={{
                    labels: emaCandles.map((c) => {
                      const t = c.time || c.timestamp || '';
                      return t.includes(' ') ? t.split(' ')[1] : t;
                    }),
                    datasets: [
                      {
                        label: `${selectedIndex} Close`,
                        data: emaCandles.map((c) => c.close),
                        borderColor: '#94a3b8',
                        backgroundColor: 'rgba(148, 163, 184, 0.05)',
                        borderWidth: 1.5,
                        pointRadius: 2,
                        pointHoverRadius: 4,
                        tension: 0.15,
                        fill: true,
                      },
                      {
                        label: '5m EMA(9)',
                        data: emaCandles.map((c) => c.ema_9),
                        borderColor: '#06b6d4',
                        backgroundColor: 'transparent',
                        borderWidth: 2,
                        pointRadius: 0,
                        tension: 0.2,
                        spanGaps: true,
                      },
                      {
                        label: '2m EMA(9)',
                        data: emaCandles.map((c) => {
                          const cTime = new Date(c.time || c.timestamp).getTime();
                          const matching2m = candles2m
                            .filter((c2) => new Date(c2.time || c2.timestamp).getTime() <= cTime && c2.ema_9 !== null)
                            .slice(-1)[0];
                          return matching2m ? matching2m.ema_9 : null;
                        }),
                        borderColor: '#a855f7',
                        backgroundColor: 'transparent',
                        borderWidth: 1.5,
                        borderDash: [3, 3],
                        pointRadius: 0,
                        tension: 0.2,
                        spanGaps: true,
                      },
                      {
                        label: '1m EMA(9)',
                        data: emaCandles.map((c) => {
                          const cTime = new Date(c.time || c.timestamp).getTime();
                          const matching1m = candles1m
                            .filter((c1) => new Date(c1.time || c1.timestamp).getTime() <= cTime && c1.ema_9 !== null)
                            .slice(-1)[0];
                          return matching1m ? matching1m.ema_9 : null;
                        }),
                        borderColor: '#f59e0b',
                        backgroundColor: 'transparent',
                        borderWidth: 1.5,
                        borderDash: [4, 4],
                        pointRadius: 0,
                        tension: 0.2,
                        spanGaps: true,
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                      mode: 'index',
                      intersect: false,
                    },
                    plugins: {
                      legend: { display: false },
                      annotation: {
                        annotations: emaLevelAnnotations,
                      },
                      tooltip: {
                        backgroundColor: '#0f172a',
                        titleColor: '#e2e8f0',
                        bodyColor: '#cbd5e1',
                        borderColor: '#334155',
                        borderWidth: 1,
                        padding: 10,
                        callbacks: {
                          label: (context) => {
                            const val = context.parsed.y;
                            const isLast = context.dataIndex === emaCandles.length - 1;
                            const isDeveloping = isLast && emaCandles[emaCandles.length - 1]?.is_completed === false;
                            const suffix = isDeveloping && context.dataset.label?.includes('EMA') ? ' (Provisional)' : '';
                            return ` ${context.dataset.label}: ₹${val !== null && val !== undefined ? Number(val).toFixed(2) : 'N/A'}${suffix}`;
                          },
                        },
                      },
                    },
                    scales: {
                      x: {
                        grid: { color: 'rgba(51, 65, 85, 0.25)' },
                        ticks: { color: '#64748b', font: { size: 10 }, maxTicksLimit: 12 },
                      },
                      y: {
                        grid: { color: 'rgba(51, 65, 85, 0.25)' },
                        ticks: {
                          color: '#64748b',
                          font: { size: 10 },
                          callback: (value) => `₹${Number(value).toLocaleString()}`,
                        },
                      },
                    },
                  }}
                />
              </div>
            ) : (
              <div className="h-44 flex flex-col items-center justify-center text-slate-500 border border-dashed border-slate-800 rounded-lg">
                <Clock className="w-6 h-6 mb-2 text-slate-600 animate-pulse" />
                <span className="text-xs font-semibold">Streaming Candlesticks for {selectedIndex}...</span>
                <span className="text-[10px] text-slate-600 mt-1">
                  Candles aggregate on 1m, 2m, and 5m discrete boundaries. EMA begins after 9 completed closes.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* ── Latest V4 Decision Telemetry ──────────────────────────────────── */}
        <div className="terminal-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between border-b border-slate-800 pb-3 gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-black text-white uppercase tracking-wider">Latest V4 Decision</h2>
            </div>
            <span className="text-xs text-slate-400">
              {selectedIndex} · {v4Decision?.timestamp || 'No decision snapshot yet'}
            </span>
          </div>
          {v4Decision ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                <span className="text-slate-500 block mb-1">Action</span>
                <strong className="text-white">{v4Decision.action}</strong>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                <span className="text-slate-500 block mb-1">Rule</span>
                <strong className="text-cyan-300">
                  {v4Decision.rule ? `${v4Decision.rule} · ${V4_RULE_LABELS[v4Decision.rule] || 'V4 rule'}` : 'No rule matched'}
                </strong>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                <span className="text-slate-500 block mb-1">Status / reason</span>
                <strong className="text-slate-200">
                  {v4Decision.blocked_by?.replace(/_/g, ' ') || v4Decision.diagnostics?.state || 'Evaluated'}
                </strong>
              </div>
              {v4Decision.diagnostics?.setups && v4Decision.diagnostics.setups.length > 0 && (
                <div className="md:col-span-3 bg-slate-950 border border-slate-800 rounded-lg p-3">
                  <span className="text-slate-500 block mb-1">Active setups</span>
                  <span className="text-slate-200">
                    {v4Decision.diagnostics.setups
                      .map((rule) => `${rule} · ${V4_RULE_LABELS[rule] || 'V4 rule'}`)
                      .join('  |  ')}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="py-8 text-center text-slate-500 text-xs">
              No V4 decision has been received for {selectedIndex} yet.
            </div>
          )}
        </div>

      </div>

      {/* ── V4 Rule Monitor Settings ────────────────────────────────────────── */}
      {isConfigOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-lg shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-black text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-blue-400" />
                V4 Rule Monitor Settings
              </h3>
              <button
                type="button"
                onClick={() => setIsConfigOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="Close settings"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveConfig} className="space-y-4 text-xs">
              <div className="rounded-lg border border-cyan-800 bg-cyan-950/30 p-3 text-cyan-200">
                V4 stays signal-only; Total Paper Capital dynamically scales the 20% / 20% / 40% (+ 20% reserve) simulator.
              </div>
              <div>
                <label htmlFor="virtualCapital" className="text-slate-400 font-bold block mb-1">
                  Total Paper Capital (₹) — Scales 20% / 20% / 40% + 20% Reserve
                </label>
                <input
                  id="virtualCapital"
                  type="number"
                  min="1000"
                  step="1000"
                  value={configForm.virtual_capital ?? 500000}
                  onChange={(e) => setConfigForm({ ...configForm, virtual_capital: Number(e.target.value) })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white font-mono"
                />
              </div>
              <label className="block">R03 maximum lots
                <input type="number" min="0" step="1" placeholder="Funding and risk limits"
                  className="block bg-slate-950 p-2" value={configForm.r03_max_lots ?? ''}
                  onChange={e=>setConfigForm({...configForm, r03_max_lots:e.target.value === '' ? null : Number(e.target.value)})}/>
              </label>
              <label className="block">R03 maximum capital utilization (%)
                <input type="number" min="0" max="100" step="any" className="block bg-slate-950 p-2"
                  value={configForm.r03_max_utilization_pct ?? 20}
                  onChange={e=>setConfigForm({...configForm,r03_max_utilization_pct:Number(e.target.value)})}/>
              </label>
              <label className="block">R03 hedge strike offset (± strikes)
                <input type="number" min="1" max="50" step="1" className="block bg-slate-950 p-2"
                  value={configForm.r03_hedge_strike_offset ?? 5}
                  onChange={e=>setConfigForm({...configForm,r03_hedge_strike_offset:Number(e.target.value)})}/>
              </label>
              <div>
                <label htmlFor="maxDailyLoss" className="text-slate-400 font-bold block mb-1">
                  Maximum Daily Loss (₹)
                </label>
                <input
                  id="maxDailyLoss"
                  type="number"
                  min="0"
                  value={configForm.max_daily_loss ?? 10000}
                  onChange={(e) => setConfigForm({ ...configForm, max_daily_loss: Number(e.target.value) })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white font-mono"
                />
              </div>
              <div>
                <label htmlFor="maxSpreadTicks" className="text-slate-400 font-bold block mb-1">
                  Maximum Spread (ticks of ₹0.05)
                </label>
                <input id="maxSpreadTicks" type="number" min="1" max="20" step="1"
                  value={configForm.v4_max_spread_ticks ?? 10}
                  onChange={(e) => setConfigForm({ ...configForm, v4_max_spread_ticks: Number(e.target.value) })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white font-mono" />
                <p className="text-slate-500 mt-1">The 1.5% spread cap also applies.</p>
              </div>
              <div>
                <label htmlFor="maxQuoteAge" className="text-slate-400 font-bold block mb-1">
                  Maximum NSE Quote Age (seconds)
                </label>
                <input id="maxQuoteAge" type="number" min="5" max="60" step="1"
                  value={configForm.max_quote_age_seconds ?? 30}
                  onChange={(e) => setConfigForm({ ...configForm, max_quote_age_seconds: Number(e.target.value) })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white font-mono" />
              </div>
              <div>
                <label htmlFor="maxDailyTrades" className="text-slate-400 font-bold block mb-1">
                  Maximum Daily Entry Signals
                </label>
                <input
                  id="maxDailyTrades"
                  type="number"
                  min="0"
                  value={configForm.max_daily_trades ?? 10}
                  onChange={(e) => setConfigForm({ ...configForm, max_daily_trades: Number(e.target.value) })}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-white font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsConfigOpen(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isActionLoading}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold"
                >
                  Save Limits
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
