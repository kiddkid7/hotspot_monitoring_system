CREATE DATABASE IF NOT EXISTS hotspot_monitoring_system
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_general_ci;

USE hotspot_monitoring_system;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(40) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  display_name VARCHAR(40) NOT NULL,
  avatar_url VARCHAR(255) NULL,
  role VARCHAR(16) NOT NULL,
  status VARCHAR(16) NOT NULL,
  notify_enabled TINYINT(1) NOT NULL DEFAULT 1,
  email_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  notify_min_importance VARCHAR(16) NOT NULL DEFAULT 'high',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS auth_tokens (
  token CHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  PRIMARY KEY (token),
  KEY idx_auth_tokens_user (user_id),
  CONSTRAINT fk_auth_tokens_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS user_topics (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  topic VARCHAR(40) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_topics (user_id, topic),
  CONSTRAINT fk_user_topics_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS user_schedules (
  user_id BIGINT UNSIGNED NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  mode VARCHAR(16) NOT NULL DEFAULT 'interval',
  interval_minutes INT UNSIGNED NOT NULL DEFAULT 30,
  daily_time CHAR(5) NOT NULL DEFAULT '09:00',
  next_run DATETIME NULL,
  last_run DATETIME NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (user_id),
  KEY idx_user_schedules_due (enabled, next_run),
  CONSTRAINT fk_user_schedules_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS user_emails (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(120) NOT NULL,
  remark VARCHAR(80) NOT NULL DEFAULT '',
  smtp_host VARCHAR(120) NOT NULL DEFAULT '',
  smtp_port INT NOT NULL DEFAULT 465,
  smtp_user VARCHAR(120) NOT NULL DEFAULT '',
  smtp_password VARCHAR(200) NOT NULL DEFAULT '',
  smtp_from VARCHAR(120) NOT NULL DEFAULT '',
  smtp_ssl TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_emails (user_id, email),
  CONSTRAINT fk_user_emails_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(64) NOT NULL,
  setting_value TEXT NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS crawl_jobs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  trigger_type VARCHAR(16) NOT NULL,
  status VARCHAR(16) NOT NULL,
  keywords VARCHAR(255) NULL,
  hotspot_count INT UNSIGNED NOT NULL DEFAULT 0,
  message VARCHAR(255) NULL,
  started_at DATETIME NOT NULL,
  finished_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_crawl_jobs_started (started_at),
  KEY idx_crawl_jobs_user (user_id),
  CONSTRAINT fk_crawl_jobs_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS hotspot_trends (
  user_id BIGINT UNSIGNED NOT NULL,
  url VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  job_id BIGINT UNSIGNED NOT NULL,
  topic VARCHAR(80) NOT NULL,
  title VARCHAR(255) NOT NULL,
  platform VARCHAR(20) NOT NULL,
  observed_at DATETIME NOT NULL,
  last_found_at DATETIME NOT NULL,
  history JSON NOT NULL,
  PRIMARY KEY (user_id, url),
  KEY idx_trend_recent (user_id, observed_at),
  CONSTRAINT fk_trend_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_trend_job FOREIGN KEY (job_id) REFERENCES crawl_jobs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  crawl_job_id BIGINT UNSIGNED NULL,
  user_goal VARCHAR(500) NOT NULL,
  intent VARCHAR(16) NULL,
  keyword VARCHAR(80) NULL,
  status VARCHAR(16) NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_sessions_user (user_id, id),
  KEY idx_sessions_job (crawl_job_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_sessions_job FOREIGN KEY (crawl_job_id) REFERENCES crawl_jobs (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id BIGINT UNSIGNED NOT NULL,
  role VARCHAR(16) NOT NULL,
  content TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_messages_session (session_id, id),
  CONSTRAINT fk_messages_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS steps (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id BIGINT UNSIGNED NOT NULL,
  step_no INT UNSIGNED NOT NULL,
  kind VARCHAR(32) NOT NULL,
  title VARCHAR(80) NOT NULL,
  detail TEXT NULL,
  payload JSON NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_steps_session (session_id, step_no),
  CONSTRAINT fk_steps_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  keyword VARCHAR(80) NOT NULL,
  status VARCHAR(16) NOT NULL,
  source_session_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_tasks_user (user_id, id),
  CONSTRAINT fk_tasks_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_tasks_session FOREIGN KEY (source_session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS hotspots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  task_id BIGINT UNSIGNED NULL,
  topic VARCHAR(40) NOT NULL,
  title VARCHAR(255) NOT NULL,
  summary TEXT NULL,
  url VARCHAR(500) NULL,
  canonical_url VARCHAR(500) NOT NULL DEFAULT '',
  published_at DATETIME NULL,
  source VARCHAR(64) NULL,
  source_kind VARCHAR(16) NOT NULL DEFAULT '',
  publisher VARCHAR(64) NOT NULL DEFAULT '',
  platform VARCHAR(24) NOT NULL DEFAULT '',
  discovered_by VARCHAR(120) NOT NULL DEFAULT '',
  view_count INT NOT NULL DEFAULT 0,
  like_count INT NOT NULL DEFAULT 0,
  favorite_count INT NOT NULL DEFAULT 0,
  comment_count INT NOT NULL DEFAULT 0,
  engagement_score INT NOT NULL DEFAULT 0,
  relevance INT NULL,
  importance VARCHAR(16) NULL,
  is_real TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_hotspots_topic_time (user_id, topic, created_at),
  KEY idx_hotspots_session (session_id),
  KEY idx_hotspots_user_canonical (user_id, canonical_url),
  CONSTRAINT fk_hotspots_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_hotspots_session FOREIGN KEY (session_id) REFERENCES sessions (id),
  CONSTRAINT fk_hotspots_task FOREIGN KEY (task_id) REFERENCES tasks (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NOT NULL,
  topic VARCHAR(40) NOT NULL,
  title VARCHAR(120) NOT NULL,
  summary TEXT NULL,
  suggestion TEXT NULL,
  content TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_reports_topic_time (user_id, topic, created_at),
  CONSTRAINT fk_reports_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_reports_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  topic VARCHAR(40) NULL,
  title VARCHAR(120) NOT NULL,
  summary TEXT NULL,
  suggestion TEXT NULL,
  content TEXT NOT NULL,
  channel VARCHAR(16) NOT NULL,
  status VARCHAR(16) NOT NULL,
  created_at DATETIME NOT NULL,
  read_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_notifications_user_status (user_id, channel, status),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id),
  CONSTRAINT fk_notifications_session FOREIGN KEY (session_id) REFERENCES sessions (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS memories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NULL,
  mem_type VARCHAR(32) NOT NULL,
  content VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_memories_user (user_id, mem_type),
  CONSTRAINT fk_memories_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
