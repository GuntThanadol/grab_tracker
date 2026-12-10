-- ========================================================
-- LINE BOT REMOTE CONTROL (PENDING ACTIONS, UNDO & MEMORY)
-- ========================================================

alter table public.bot_settings
  add column if not exists pending_action jsonb,
  add column if not exists last_undo_snapshot jsonb,
  add column if not exists chat_memory jsonb default '[]'::jsonb;
