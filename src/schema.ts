// All schema. CREATE TABLE IF NOT EXISTS — idempotent.

export const SCHEMA_DDL = [
  // ---- session-derived from JSONL ingest ----
  `CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'ide',
    cwd TEXT,
    git_branch TEXT,
    model TEXT,
    started_at TEXT,
    ended_at TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_create_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    effective_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL,
    duration_ms INTEGER,
    error_count INTEGER NOT NULL DEFAULT 0,
    rate_limit_hit INTEGER NOT NULL DEFAULT 0,
    stop_reason TEXT,
    title TEXT,
    synced_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions(started_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_cwd ON sessions(cwd)`,

  `CREATE TABLE IF NOT EXISTS token_usage (
    date TEXT NOT NULL,
    model TEXT NOT NULL,
    source TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_create_tokens INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (date, model, source)
  )`,

  `CREATE TABLE IF NOT EXISTS tool_calls (
    session_id TEXT NOT NULL,
    tool_use_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    ts TEXT NOT NULL,
    duration_ms INTEGER,
    error TEXT,
    PRIMARY KEY (session_id, tool_use_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tool_calls_name_ts ON tool_calls(tool_name, ts)`,

  // ---- OTEL ingest ----
  `CREATE TABLE IF NOT EXISTS otel_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_name TEXT NOT NULL,
    session_id TEXT,
    prompt_id TEXT,
    timestamp TEXT NOT NULL,
    model TEXT,
    tool_name TEXT,
    tool_success INTEGER,
    tool_duration_ms INTEGER,
    tool_error TEXT,
    cost_usd REAL,
    api_duration_ms INTEGER,
    input_tokens INTEGER,
    output_tokens INTEGER,
    cache_read_tokens INTEGER,
    cache_create_tokens INTEGER,
    speed TEXT,
    error_message TEXT,
    status_code TEXT,
    attempt_count INTEGER,
    skill_name TEXT,
    skill_source TEXT,
    prompt_length INTEGER,
    decision TEXT,
    decision_source TEXT,
    request_id TEXT,
    tool_result_size_bytes INTEGER,
    mcp_server_scope TEXT,
    plugin_name TEXT,
    plugin_version TEXT,
    marketplace_name TEXT,
    install_trigger TEXT,
    mcp_server_name TEXT,
    mcp_tool_name TEXT,
    received_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_otel_events_ts ON otel_events(timestamp DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_otel_events_event ON otel_events(event_name, timestamp DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_otel_events_session ON otel_events(session_id, timestamp DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_otel_events_tool ON otel_events(tool_name, timestamp DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_otel_events_mcp ON otel_events(mcp_server_name, mcp_tool_name)`,

  `CREATE TABLE IF NOT EXISTS otel_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    metric_name TEXT NOT NULL,
    metric_type TEXT NOT NULL,
    value REAL NOT NULL,
    session_id TEXT,
    model TEXT,
    timestamp TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_otel_metrics_name_ts ON otel_metrics(metric_name, timestamp DESC)`,

  // ---- MCP ----
  `CREATE TABLE IF NOT EXISTS mcp_stats (
    server TEXT PRIMARY KEY,
    tools INTEGER,
    total_tokens INTEGER,
    error TEXT,
    measured_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_schemas (
    server TEXT NOT NULL,
    tool TEXT NOT NULL,
    schema_json TEXT,
    tokens INTEGER,
    collected_at TEXT NOT NULL,
    PRIMARY KEY (server, tool)
  )`,

  // ---- Skills ----
  `CREATE TABLE IF NOT EXISTS skills (
    name TEXT PRIMARY KEY,
    environment TEXT NOT NULL,
    description TEXT,
    path TEXT,
    autonomy_level TEXT NOT NULL DEFAULT 'review',
    user_invocable INTEGER NOT NULL DEFAULT 0,
    script_count INTEGER NOT NULL DEFAULT 0,
    last_modified TEXT
  )`,

  // ---- KV / activity / live state ----
  `CREATE TABLE IF NOT EXISTS system_state (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    detail TEXT,
    metadata TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_activities_event_ts ON activities(event_type, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS live_session_state (
    session_id TEXT PRIMARY KEY,
    state TEXT,
    current_tool TEXT,
    updated_at TEXT NOT NULL
  )`,

  // ---- internal: incremental JSONL parsing ----
  `CREATE TABLE IF NOT EXISTS jsonl_offsets (
    path TEXT PRIMARY KEY,
    offset INTEGER NOT NULL,
    mtime REAL NOT NULL,
    session_id TEXT
  )`,

  // ---- Subagent (Task tool) sessions ----
  // Subagent JSONLs live at <parent_dir>/<parent_session_id>/subagents/agent-<hex>.jsonl
  // Their sessionId field equals the parent's (collision risk → separate table keyed by agent_id).
  // parent_tool_use_id is correlated by timestamp from the parent's Task tool_use.
  `CREATE TABLE IF NOT EXISTS subagent_sessions (
    agent_id TEXT PRIMARY KEY,
    parent_session_id TEXT NOT NULL,
    parent_tool_use_id TEXT,
    agent_type TEXT,
    description TEXT,
    cwd TEXT,
    model TEXT,
    started_at TEXT,
    ended_at TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens INTEGER NOT NULL DEFAULT 0,
    cache_create_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    effective_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL,
    duration_ms INTEGER,
    event_count INTEGER NOT NULL DEFAULT 0,
    jsonl_path TEXT NOT NULL,
    file_mtime_ms REAL NOT NULL DEFAULT 0,
    synced_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_subagent_parent ON subagent_sessions(parent_session_id, started_at)`,
  `CREATE INDEX IF NOT EXISTS idx_subagent_parent_tooluse ON subagent_sessions(parent_tool_use_id)`,

  // ---- Phase 2: Mission Control ----
  `CREATE TABLE IF NOT EXISTS ops_tasks (
    task_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    prompt TEXT NOT NULL,
    cwd TEXT,
    model TEXT,
    schedule_id TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    session_id TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    started_at TEXT,
    ended_at TEXT,
    priority TEXT NOT NULL DEFAULT 'medium',
    quadrant TEXT,
    requires_approval INTEGER NOT NULL DEFAULT 0,
    risk_level TEXT NOT NULL DEFAULT 'low',
    dry_run INTEGER NOT NULL DEFAULT 0,
    execution_mode TEXT NOT NULL DEFAULT 'stream',
    assigned_skill TEXT,
    approved_at TEXT,
    duration_ms INTEGER,
    output_summary TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ops_tasks_status ON ops_tasks(status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_tasks_schedule ON ops_tasks(schedule_id)`,

  `CREATE TABLE IF NOT EXISTS ops_schedules (
    schedule_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    cron TEXT NOT NULL,
    prompt TEXT NOT NULL,
    cwd TEXT,
    model TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    next_fire_at TEXT,
    last_fire_at TEXT,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS ops_decisions (
    decision_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    prompt TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    answer TEXT,
    created_at TEXT NOT NULL,
    answered_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ops_decisions_status ON ops_decisions(status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_decisions_session ON ops_decisions(session_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_decisions_dedup ON ops_decisions(session_id, prompt)`,

  `CREATE TABLE IF NOT EXISTS ops_inbox (
    message_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    body TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ops_inbox_read ON ops_inbox(read, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_inbox_session ON ops_inbox(session_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_inbox_dedup ON ops_inbox(session_id, body)`,
  // ---- Phase 3: Telegram bridge ----
  `CREATE TABLE IF NOT EXISTS notification_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    type        TEXT NOT NULL,
    ref_id      TEXT NOT NULL,
    chat_id     TEXT NOT NULL,
    telegram_msg_id INTEGER,
    sent_at     TEXT NOT NULL,
    snoozed_until TEXT
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_log_dedup ON notification_log(type, ref_id, chat_id)`,
  `CREATE INDEX IF NOT EXISTS idx_notification_log_sent ON notification_log(sent_at DESC)`,

  `CREATE TABLE IF NOT EXISTS telegram_state (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  )`,
];
