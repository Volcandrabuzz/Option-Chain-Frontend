/**
 * API Client for V4 Strategy Rule Monitor & EMA Telemetry.
 * Interacts with /api/paper-trading endpoints (signal-only mode).
 */
import { buildApiUrl } from '../context/AuthContext';

export type V4RuleId = 'R01' | 'R02' | 'R03' | 'R04' | 'R05' | 'R06' | 'R07' | 'R08' | 'R09' | 'R10' | 'R11';
export type V4DecisionAction = 'NONE' | 'HOLD' | 'ENTER' | 'EXIT';

export interface V4Decision {
  strategy_version: 'v4';
  timestamp: string;
  index: string;
  action: V4DecisionAction;
  rule?: V4RuleId | null;
  blocked_by?: string | null;
  diagnostics?: {
    levels?: { r1?: number; s1?: number; r2?: number; s2?: number };
    setups?: string[];
    rejections?: Record<string, number>;
    reason?: string;
    selected_strike?: number;
    state?: string;
    [key: string]: unknown;
  };
  entry_intent?: {
    signal_id: string;
    rule: V4RuleId;
    active_rules?: V4RuleId[];
    stop_spot?: number | null;
    target_spot?: number | null;
    net_credit?: number | null;
    target_short_ask?: number | null;
    strike_step?: number | null;
    hedge_strike_offset?: number | null;
    expires_at?: string | null;
    execution_status: string;
    legs?: Array<{
      side: 'CE' | 'PE';
      transaction: string;
      strike: number;
      expiry: string;
      planned_price: number;
      role: string;
    }>;
  } | null;
}

export interface PaperStageTranche {
  stage: number;
  timeframe: string;
  trigger: string;
  allocation_pct: number;
  budget: number;
  lots: number;
  quantity: number;
  entry_ask: number;
  deployed_cost: number;
  timestamp: string;
}

export interface R03Basket {
  state: string;
  budget: number;
  broker_cash: number;
  cash_source?: 'upstox_live' | 'paper_virtual_fallback' | string;
  buy_premium_paid: number;
  sell_premium_received: number;
  net_strategy_premium: number;
  required_hedged_margin: number;
  naked_short_margin?: number;
  margin_saved?: number;
  margin_reduction_pct?: number;
  hedge_margin_verified?: boolean;
  estimated_entry_charges?: number;
  peak_capital: number;
  charges: number | null;
  realized_pnl: number | null;
  unrealized_pnl: number | null;
  short_ce_strike?: number;
  short_pe_strike?: number;
  hedge_ce_strike?: number;
  hedge_pe_strike?: number;
  strike_step?: number | null;
  hedge_strike_offset?: number | null;
  lot_size?: number;
  requested_lots?: number;
  final_lots?: number;
  open_quantities: Record<string, number>;
  quotes: Record<string, {bid: number; ask: number; bid_qty?: number; ask_qty?: number; quote_age_seconds?: number; quote_time: string}>;
  fills: Array<{role: string; transaction: string; phase: string; strike: number; expiry: string;
    quantity: number; lots: number; fill_price: number; charges?: number | null; filled_at: string; quote_bid: number | null; quote_ask: number | null}>;
}

export interface PaperExecutionStatus {
  index: string;
  mode: string;
  data_provider: string;
  account_capital: number;
  base_capital: number;
  reserve_capital: number;
  max_deployable_capital: number;
  stage_budgets?: {
    stage_1: number;
    stage_2: number;
    stage_3: number;
    reserve: number;
  };
  realized_pnl: number;
  unrealized_pnl: number | null;
  total_trades: number;
  winning_trades: number;
  losing_trades: number;
  last_action_note: string;
  skipped_events?: Array<{ timestamp: string; stage: number; rule: string; reason: string }>;
  session_closed_trades?: number;
  session_realized_pnl?: number;
  open_position?: {
    signal_id: string;
    index: string;
    rule: V4RuleId;
    side: string;
    strike?: number | null;
    expiry: string;
    lot_size: number;
    total_lots: number;
    total_quantity: number;
    avg_entry_price: number | null;
    deployed_capital: number;
    max_deployable_capital: number;
    remaining_deployable_capital: number;
    filled_stages: number[];
    tranches: PaperStageTranche[];
    basket?: R03Basket;
    current_bid: number | null;
    current_ask: number | null;
    unrealized_pnl: number | null;
  } | null;
  recent_trades: Array<{
    signal_id: string;
    rule: V4RuleId;
    side: string;
    strike?: number | null;
    total_lots: number;
    total_quantity: number;
    avg_entry_price: number | null;
    exit_bid: number;
    realized_pnl: number;
    exit_reason: string;
    stages_count: number;
    closed_at: string;
  }>;
}

export interface EngineStatus {
  index_name: string;
  state: 'WAITING' | 'CANDIDATE' | 'DISABLED';
  strategy_enabled: boolean;
  spot_price: number;
  ema_5m: number | null;
  ema_5m_slope: number | null;
  ema_2m?: number | null;
  ema_2m_slope?: number | null;
  ema_1m: number | null;
  ema_1m_slope: number | null;
  spread: number;
  spread_momentum: number;
  pe_cumulative_change: number;
  ce_cumulative_change: number;
  candidate_signal: 'BUY_CE' | 'BUY_PE' | null;
  confirmation_count: number;
  timestamp: string;
  strategy_version?: 'v4';
  latest_decision?: V4Decision | null;
  paper_execution?: PaperExecutionStatus | null;
}

export interface StrategyConfig {
  r03_max_lots?: number | null;
  r03_max_utilization_pct?: number;
  r03_hedge_strike_offset?: number;
  r03_allow_paper_cash_fallback?: boolean;
  config_key: string;
  strategy_enabled: boolean;
  active_index: string;
  virtual_capital?: number;
  max_daily_loss?: number;
  max_daily_trades?: number;
  max_quote_age_seconds?: number;
  v4_max_spread_ticks?: number;
  [key: string]: unknown;
}

export const fetchPaperTradingStatus = async (
  index?: string
): Promise<{ success: boolean; status: EngineStatus }> => {
  const url = new URL(buildApiUrl('/api/paper-trading/status'));
  if (index) url.searchParams.set('index', index);
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Status fetch failed: ${res.status}`);
  return res.json();
};

export const sendPaperTradingControl = async (
  action: string,
  payload: Record<string, any> = {}
): Promise<any> => {
  const res = await fetch(buildApiUrl('/api/paper-trading/control'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...payload })
  });
  if (!res.ok) throw new Error(`Control action failed: ${res.status}`);
  return res.json();
};

export const fetchPaperTradingConfig = async (
  index?: string
): Promise<{ success: boolean; config: StrategyConfig }> => {
  const url = new URL(buildApiUrl('/api/paper-trading/config'));
  if (index) url.searchParams.set('index', index);
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Config fetch failed: ${res.status}`);
  return res.json();
};

export const updatePaperTradingConfig = async (
  updates: Partial<StrategyConfig>
): Promise<{ success: boolean; config: StrategyConfig }> => {
  const res = await fetch(buildApiUrl('/api/paper-trading/config'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates)
  });
  if (!res.ok) throw new Error(`Config update failed: ${res.status}`);
  return res.json();
};

export interface AllIndicesResponse {
  success: boolean;
  timestamp: string;
  active_display_index: string;
  indices: Record<string, EngineStatus>;
}

export interface EmaCandle {
  time: string;
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  is_completed: boolean;
  ema_9: number | null;
}

export interface EmaCandlesResponse {
  success: boolean;
  index: string;
  timeframe: string;
  candles: EmaCandle[];
  candles_5m?: EmaCandle[];
  candles_2m?: EmaCandle[];
  candles_1m?: EmaCandle[];
  diagnostics?: any;
  ema_status: {
    ema_5m: number | null;
    ema_5m_ready: boolean;
    ema_5m_valid: boolean;
    status_5m: string;
    direction_5m: string;
    ema_5m_candles_count?: number;
    ema_5m_slope?: number;
    ema_2m?: number | null;
    ema_2m_ready?: boolean;
    ema_2m_valid?: boolean;
    status_2m?: string;
    direction_2m?: string;
    ema_2m_candles_count?: number;
    ema_2m_slope?: number;
    ema_1m: number | null;
    ema_1m_ready: boolean;
    ema_1m_candles_count?: number;
    status_1m: string;
    direction_1m: string;
    ema_1m_slope?: number;
  };
}

export interface EmaDiagnosticsResponse {
  success: boolean;
  index: string;
  diagnostics: {
    aggregator_time: string;
    timeframe_5m: any;
    timeframe_1m: any;
  };
}

export interface SignalAuditResponse {
  success: boolean;
  index: string;
  total: number;
  audits: V4Decision[];
}

export interface PaperExecutionEvent {
  _id?: string;
  event_type: 'ENTRY_FILLED' | 'ENTRY_SKIPPED' | 'SCALE_IN_FILLED' | 'SCALE_IN_SKIPPED' | 'EXIT_FILLED' | 'LEG_FILLED' | 'EXIT_PENDING';
  filled_at?: string;
  fill_price?: number;
  quote_ask?: number | null;
  phase?: string;
  transaction?: string;
  basket?: R03Basket;
  funding?: {one_lot_peak?: number; budget?: number; risk_budget?: number; expiry_loss_with_entry_charges?: number};
  timestamp: string;
  index: string;
  signal_id?: string;
  rule?: V4RuleId | string;
  side?: string;
  strike?: number | null;
  stage?: number;
  trigger?: string;
  reason?: string;
  spot?: number;
  entry_ask?: number;
  quote_bid?: number;
  exit_price?: number;
  avg_entry_price?: number;
  quantity?: number;
  lots?: number;
  realized_pnl?: number;
  holding_seconds?: number;
  exit_detail?: string | null;
  decision_diagnostics?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PaperExecutionLogResponse {
  success: boolean;
  index: string;
  total: number;
  events: PaperExecutionEvent[];
}

export const fetchAllIndicesStatus = async (): Promise<AllIndicesResponse> => {
  const res = await fetch(buildApiUrl('/api/paper-trading/all-indices'));
  if (!res.ok) throw new Error(`All indices status failed: ${res.status}`);
  return res.json();
};

export const fetchEmaCandles = async (
  index: string = 'NIFTY',
  timeframe: string = '5m'
): Promise<EmaCandlesResponse> => {
  const url = new URL(buildApiUrl('/api/paper-trading/ema-candles'));
  url.searchParams.set('index', index);
  url.searchParams.set('timeframe', timeframe);
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`EMA candles failed: ${res.status}`);
  return res.json();
};

export const fetchEmaDiagnostics = async (index: string = 'NIFTY'): Promise<EmaDiagnosticsResponse> => {
  const url = new URL(buildApiUrl('/api/paper-trading/ema-diagnostics'));
  url.searchParams.set('index', index);
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`EMA diagnostics failed: ${res.status}`);
  return res.json();
};

export const fetchSignalAudit = async (
  index: string = 'NIFTY',
  limit: number = 20
): Promise<SignalAuditResponse> => {
  const url = new URL(buildApiUrl('/api/paper-trading/signal-audit'));
  url.searchParams.set('index', index);
  url.searchParams.set('limit', String(limit));
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Signal audit failed: ${res.status}`);
  return res.json();
};

export const fetchPaperExecutionLog = async (
  index: string = 'NIFTY',
  limit: number = 100
): Promise<PaperExecutionLogResponse> => {
  const url = new URL(buildApiUrl('/api/paper-trading/execution-log'));
  url.searchParams.set('index', index);
  url.searchParams.set('limit', String(limit));
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Paper execution log failed: ${res.status}`);
  return res.json();
};
