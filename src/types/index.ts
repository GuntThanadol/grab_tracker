export interface Entry {
  id: string;
  user_id?: string;
  date: string;
  grab: number;
  tip: number;
  tip_system?: number | null;
  trips?: number | null;
  odometer?: number | null;
  distance: number | null;
  oil: number;
  oil_real: number;
  credit: number;
  withdraw: number;
  hours: number | null;
  note: string;
  created_at?: string;
  updated_at?: string;
}

export interface FuelSettings {
  id?: number;
  user_id?: string;
  brand: 'bcp' | 'ptt';
  fuel_type: string;
  rate_km_per_l: number;
  manual_price: number | null;
  last_fetched_price: number;
  last_fetched_date: string;
}

export type TabType = 'dashboard' | 'entry' | 'history' | 'monthly';

export type UserRole = 'admin' | 'user' | 'guest';

export interface PendingBotAction {
  type: 'upsert_entry' | 'delete_entry';
  date: string;
  draft?: Record<string, unknown>;
  target_entry?: Entry | null;
  transcript?: string;
  created_at: string;
}

export interface BotUndoSnapshot {
  action: 'create' | 'update' | 'delete';
  date: string;
  before: Entry | null;
  after: Entry | null;
  summary: string;
  committed_at: string;
}

export interface BotChatMemoryTurn {
  role: 'user' | 'model';
  text: string;
  ts: string;
}

export interface BotSettings {
  id?: number;
  daily_goal: number;
  weekly_trips_goal: number;
  monthly_goal: number;
  engine_oil_interval_km: number;
  last_engine_oil_odo: number;
  gear_oil_interval_km: number;
  last_gear_oil_odo: number;
  tax_expire_date: string | null;
  last_notified_oil_date?: string;
  last_weekly_report_date?: string;
  pending_draft?: Record<string, unknown> | null;
  pending_action?: PendingBotAction | null;
  last_undo_snapshot?: BotUndoSnapshot | null;
  chat_memory?: BotChatMemoryTurn[] | null;
  updated_at?: string;
}
