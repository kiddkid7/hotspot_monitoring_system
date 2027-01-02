from __future__ import annotations

import json
import re
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .db import connect as mysql_connect

SQLITE_PATH = Path(__file__).resolve().parent.parent / "data" / "demo.db"
SCHEMA_PATH = Path(__file__).resolve().parent.parent / "sql" / "schema.sql"
SCHEDULE_MIN_INTERVAL_MINUTES = 5
SCHEDULE_MAX_INTERVAL_MINUTES = 10080
_lock = threading.RLock()
_conn = None


class UserActivityInProgressError(RuntimeError):
    """Raised when account activity cannot be cleared during a running crawl."""


DEFAULT_USER_SETTINGS = {
    "schedule_keywords": "AI,大模型,DeepSeek,Claude,智能体",
    "schedule_enabled": "true",
    "schedule_mode": "interval",
    "schedule_interval_minutes": "30",
    "schedule_daily_time": "09:00",
    "notify_enabled": "true",
    "email_notifications_enabled": "true",
    "notify_email": "",
    "notify_min_importance": "high",
}

DEFAULT_SYSTEM_SETTINGS = {
    "notify_enabled": "true",
    "notify_email": "",
    "notify_min_importance": "high",
    "smtp_host": "",
    "smtp_port": "465",
    "smtp_user": "",
    "smtp_password": "",
    "smtp_from": "",
    "smtp_ssl": "true",
    "schedule_enabled": "true",
    "schedule_mode": "interval",
    "schedule_interval_minutes": "30",
    "schedule_daily_time": "09:00",
    "schedule_keywords": "AI,大模型,DeepSeek,Claude,智能体",
    "schedule_last_run": "",
    "schedule_next_run": "",
    "llm_api_key": "",
    "llm_base_url": "https://openrouter.ai/api/v1",
    "llm_model": "deepseek/deepseek-chat",
}


def _now() -> str:
    return datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M:%S")


def _sql(sql: str) -> str:
    return sql.replace("?", "%s")


def _serialize(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, bytes):
        return value.decode("utf-8")
    return value


def _row(row: dict[str, Any] | None) -> dict[str, Any] | None:
    if row is None:
        return None
    item = {key: _serialize(value) for key, value in row.items()}
    if "avatar_url" in item and "avatar" not in item:
        item["avatar"] = item.get("avatar_url") or ""
    if "notify_enabled" in item:
        item["notify_enabled"] = 1 if item.get("notify_enabled") in (1, True, "1", "true") else 0
    return item


def connect():
    global _conn
    if _conn is None:
        _conn = mysql_connect()
        return _conn
    try:
        _conn.ping(reconnect=True)
    except Exception:
        _conn = mysql_connect()
    return _conn


def execute(sql: str, params: tuple = ()) -> int:
    with _lock:
        conn = connect()
        try:
            with conn.cursor() as cursor:
                cursor.execute(_sql(sql), params)
                last_id = cursor.lastrowid
            conn.commit()
            return int(last_id or 0)
        except Exception:
            conn.rollback()
            raise


def query(sql: str, params: tuple = ()) -> list[dict[str, Any]]:
    with _lock:
        conn = connect()
        with conn.cursor() as cursor:
            cursor.execute(_sql(sql), params)
            rows = cursor.fetchall() or []
        return [_row(row) or {} for row in rows]


def _split_sql(script: str) -> list[str]:
    statements = []
    for chunk in script.split(";"):
        statement = chunk.strip()
        if not statement or statement.upper().startswith("CREATE DATABASE") or statement.upper().startswith("USE "):
            continue
        statements.append(statement)
    return statements


def init_db() -> None:
    with _lock:
        conn = connect()
        try:
            with conn.cursor() as cursor:
                for statement in _split_sql(SCHEMA_PATH.read_text(encoding="utf-8")):
                    cursor.execute(statement)
            conn.commit()
        except Exception:
            conn.rollback()
            raise
    _ensure_user_email_columns()
    _ensure_user_notification_columns()
    _ensure_hotspot_metadata_columns()
    _seed_settings()
    _seed_users()
    _migrate_sqlite_if_needed()
    _ensure_user_schedules()
    fail_interrupted_crawl_jobs()


def _ensure_user_email_columns() -> None:
    columns = {row.get("Field") for row in query("SHOW COLUMNS FROM user_emails")}
    statements = []
    if "remark" not in columns:
        statements.append("ADD COLUMN remark VARCHAR(80) NOT NULL DEFAULT ''")
    if "smtp_host" not in columns:
        statements.append("ADD COLUMN smtp_host VARCHAR(120) NOT NULL DEFAULT ''")
    if "smtp_port" not in columns:
        statements.append("ADD COLUMN smtp_port INT NOT NULL DEFAULT 465")
    if "smtp_user" not in columns:
        statements.append("ADD COLUMN smtp_user VARCHAR(120) NOT NULL DEFAULT ''")
    if "smtp_password" not in columns:
        statements.append("ADD COLUMN smtp_password VARCHAR(200) NOT NULL DEFAULT ''")
    if "smtp_from" not in columns:
        statements.append("ADD COLUMN smtp_from VARCHAR(120) NOT NULL DEFAULT ''")
    if "smtp_ssl" not in columns:
        statements.append("ADD COLUMN smtp_ssl TINYINT(1) NOT NULL DEFAULT 1")
    if statements:
        execute("ALTER TABLE user_emails " + ", ".join(statements))


def _ensure_user_notification_columns() -> None:
    columns = {row.get("Field") for row in query("SHOW COLUMNS FROM users")}
    if "email_notifications_enabled" not in columns:
        execute(
            "ALTER TABLE users ADD COLUMN email_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1"
        )


def _ensure_hotspot_metadata_columns() -> None:
    columns = {row.get("Field") for row in query("SHOW COLUMNS FROM hotspots")}
    statements = []
    if "source_kind" not in columns:
        statements.append("ADD COLUMN source_kind VARCHAR(16) NOT NULL DEFAULT ''")
    if "publisher" not in columns:
        statements.append("ADD COLUMN publisher VARCHAR(64) NOT NULL DEFAULT ''")
    if "platform" not in columns:
        statements.append("ADD COLUMN platform VARCHAR(24) NOT NULL DEFAULT ''")
    if "discovered_by" not in columns:
        statements.append("ADD COLUMN discovered_by VARCHAR(120) NOT NULL DEFAULT ''")
    if "view_count" not in columns:
        statements.append("ADD COLUMN view_count INT NOT NULL DEFAULT 0")
    if "like_count" not in columns:
        statements.append("ADD COLUMN like_count INT NOT NULL DEFAULT 0")
    if "comment_count" not in columns:
        statements.append("ADD COLUMN comment_count INT NOT NULL DEFAULT 0")
    if "favorite_count" not in columns:
        statements.append("ADD COLUMN favorite_count INT NOT NULL DEFAULT 0")
    if "engagement_score" not in columns:
        statements.append("ADD COLUMN engagement_score INT NOT NULL DEFAULT 0")
    if "canonical_url" not in columns:
        statements.append("ADD COLUMN canonical_url VARCHAR(500) NOT NULL DEFAULT ''")
    if "published_at" not in columns:
        statements.append("ADD COLUMN published_at DATETIME NULL")
    if statements:
        execute("ALTER TABLE hotspots " + ", ".join(statements))
    from .tools import _canonical_content_url

    rows = query("SELECT id, url, canonical_url FROM hotspots WHERE url IS NOT NULL AND url != ''")
    for row in rows:
        canonical = _canonical_content_url(str(row.get("url") or ""))[:500]
        if canonical and canonical != str(row.get("canonical_url") or ""):
            execute("UPDATE hotspots SET canonical_url = ? WHERE id = ?", (canonical, row["id"]))
    indexes = {row.get("Key_name") for row in query("SHOW INDEX FROM hotspots")}
    if "uk_hotspots_user_canonical" not in indexes and "idx_hotspots_user_canonical" not in indexes:
        duplicates = query(
            """
            SELECT user_id, canonical_url, COUNT(*) AS total
            FROM hotspots
            GROUP BY user_id, canonical_url
            HAVING total > 1
            """
        )
        if duplicates:
            execute("ALTER TABLE hotspots ADD KEY idx_hotspots_user_canonical (user_id, canonical_url)")
        else:
            try:
                execute("ALTER TABLE hotspots ADD UNIQUE KEY uk_hotspots_user_canonical (user_id, canonical_url)")
            except Exception:
                execute("ALTER TABLE hotspots ADD KEY idx_hotspots_user_canonical (user_id, canonical_url)")


def _seed_settings() -> None:
    now = _now()
    for key, value in DEFAULT_SYSTEM_SETTINGS.items():
        execute(
            """
            INSERT IGNORE INTO system_settings (setting_key, setting_value, updated_at)
            VALUES (?, ?, ?)
            """,
            (key, value, now),
        )


def _ensure_user_schedules() -> None:
    settings = get_settings()
    mode = settings.get("schedule_mode") or "interval"
    if mode not in {"interval", "daily"}:
        mode = "interval"
    try:
        interval = int(settings.get("schedule_interval_minutes") or 30)
    except ValueError:
        interval = 30
    interval = min(SCHEDULE_MAX_INTERVAL_MINUTES, max(SCHEDULE_MIN_INTERVAL_MINUTES, interval))
    daily_time = settings.get("schedule_daily_time") or "09:00"
    try:
        parsed_daily_time = datetime.strptime(daily_time, "%H:%M")
        if parsed_daily_time.strftime("%H:%M") != daily_time:
            daily_time = "09:00"
    except ValueError:
        daily_time = "09:00"

    now = _now()
    for user in query("SELECT id FROM users"):
        execute(
            """
            INSERT IGNORE INTO user_schedules (
              user_id, enabled, mode, interval_minutes, daily_time, next_run, last_run, updated_at
            )
            VALUES (?, 1, ?, ?, ?, NULL, NULL, ?)
            """,
            (user["id"], mode, interval, daily_time, now),
        )


def _parse_topics(raw: str | None) -> list[str]:
    items: list[str] = []
    for part in (raw or "").replace("，", ",").split(","):
        keyword = part.strip()
        if keyword and keyword not in items:
            items.append(keyword)
    return items or ["AI", "大模型", "DeepSeek", "Claude", "智能体"]


def _parse_emails(raw: str | None) -> list[str]:
    items: list[str] = []
    for part in (raw or "").replace("，", ",").replace(";", ",").split(","):
        email = part.strip()
        if email and email not in items:
            items.append(email)
    return items


def _replace_topics(user_id: int, raw: str | None) -> None:
    execute("DELETE FROM user_topics WHERE user_id = ?", (user_id,))
    now = _now()
    for topic in _parse_topics(raw):
        execute(
            "INSERT INTO user_topics (user_id, topic, created_at) VALUES (?, ?, ?)",
            (user_id, topic[:40], now),
        )


def _replace_emails(user_id: int, raw: str | None) -> None:
    wanted = _parse_emails(raw)
    existing = query("SELECT id, email FROM user_emails WHERE user_id = ?", (user_id,))
    existing_map = {row["email"]: row["id"] for row in existing}
    for email, email_id in existing_map.items():
        if email not in wanted:
            execute("DELETE FROM user_emails WHERE id = ? AND user_id = ?", (email_id, user_id))
    now = _now()
    for email in wanted:
        if email not in existing_map:
            execute(
                "INSERT INTO user_emails (user_id, email, created_at) VALUES (?, ?, ?)",
                (user_id, email[:120], now),
            )


def _seed_users() -> None:
    from .auth import hash_password

    now = _now()
    seeds = [
        ("admin", "admin123", "系统管理员", "admin", DEFAULT_USER_SETTINGS),
        (
            "demo",
            "demo123",
            "演示用户",
            "user",
            {**DEFAULT_USER_SETTINGS, "notify_email": "demo@example.com"},
        ),
        (
            "alice",
            "alice123",
            "Alice",
            "user",
            {
                "schedule_keywords": "OpenAI,Cursor",
                "notify_enabled": "true",
                "notify_email": "alice@example.com",
                "notify_min_importance": "high",
            },
        ),
    ]
    for username, password, display_name, role, settings in seeds:
        existing = get_user_by_username(username)
        if existing:
            user_id = existing["id"]
        else:
            user_id = execute(
                """
                INSERT INTO users (
                  username, password_hash, display_name, role, status,
                  notify_enabled, notify_min_importance, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    username,
                    hash_password(password),
                    display_name,
                    role,
                    "active",
                    1 if settings.get("notify_enabled", "true") == "true" else 0,
                    settings.get("notify_min_importance") or "high",
                    now,
                    now,
                ),
            )
        topics = query("SELECT id FROM user_topics WHERE user_id = ?", (user_id,))
        if not topics:
            _replace_topics(user_id, settings.get("schedule_keywords"))
        emails = query("SELECT id FROM user_emails WHERE user_id = ?", (user_id,))
        if not emails and settings.get("notify_email"):
            _replace_emails(user_id, settings.get("notify_email"))


def _sqlite_rows(conn: sqlite3.Connection, sql: str) -> list[dict[str, Any]]:
    conn.row_factory = sqlite3.Row
    return [dict(row) for row in conn.execute(sql).fetchall()]


def _executemany(sql: str, rows: list[tuple]) -> None:
    if not rows:
        return
    with _lock:
        conn = connect()
        try:
            with conn.cursor() as cursor:
                cursor.executemany(_sql(sql), rows)
            conn.commit()
        except Exception:
            conn.rollback()
            raise


def _migrate_sqlite_if_needed() -> None:
    if not SQLITE_PATH.exists():
        return
    existing = query("SELECT COUNT(*) AS c FROM reports")
    if existing and int(existing[0]["c"]) > 0:
        return
    sqlite_conn = sqlite3.connect(SQLITE_PATH)
    try:
        users = _sqlite_rows(sqlite_conn, "SELECT * FROM users")
        user_settings = _sqlite_rows(sqlite_conn, "SELECT * FROM user_settings")
        settings = _sqlite_rows(sqlite_conn, "SELECT key, value FROM settings")
        sessions = _sqlite_rows(sqlite_conn, "SELECT * FROM sessions")
        if not sessions:
            return
        settings_by_user: dict[int, dict[str, str]] = {}
        for row in user_settings:
            settings_by_user.setdefault(int(row["user_id"]), {})[row["key"]] = row["value"]
        username_to_id = {row["username"]: row["id"] for row in query("SELECT id, username FROM users")}
        sqlite_user_map: dict[int, int] = {}
        now = _now()
        for user in users:
            mysql_id = username_to_id.get(user["username"])
            if not mysql_id:
                continue
            sqlite_user_map[int(user["id"])] = int(mysql_id)
            execute(
                "UPDATE users SET avatar_url = COALESCE(?, avatar_url), display_name = ?, updated_at = ? WHERE id = ?",
                (user.get("avatar"), user["display_name"], now, mysql_id),
            )
            personal = settings_by_user.get(int(user["id"]), {})
            if personal.get("schedule_keywords"):
                _replace_topics(int(mysql_id), personal.get("schedule_keywords"))
            if personal.get("notify_email"):
                _replace_emails(int(mysql_id), personal.get("notify_email"))
            execute(
                """
                UPDATE users
                SET notify_enabled = ?, notify_min_importance = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    1 if personal.get("notify_enabled", "true") == "true" else 0,
                    personal.get("notify_min_importance") or "high",
                    now,
                    mysql_id,
                ),
            )
        for row in settings:
            execute(
                """
                INSERT INTO system_settings (setting_key, setting_value, updated_at)
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = VALUES(updated_at)
                """,
                (row["key"], row["value"], now),
            )
        demo_id = username_to_id.get("demo") or next(iter(sqlite_user_map.values()), None)
        execute("DELETE FROM notifications")
        execute("DELETE FROM reports")
        execute("DELETE FROM hotspots")
        execute("DELETE FROM tasks")
        execute("DELETE FROM steps")
        execute("DELETE FROM messages")
        execute("DELETE FROM sessions")
        execute("DELETE FROM crawl_jobs")
        execute("DELETE FROM memories")
        _executemany(
            """
            INSERT INTO crawl_jobs (
              id, user_id, trigger_type, status, keywords, hotspot_count, message, started_at, finished_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    job["id"],
                    sqlite_user_map.get(int(job["user_id"])) if job.get("user_id") else demo_id,
                    job["trigger_type"],
                    job["status"],
                    job.get("keywords"),
                    int(job.get("hotspot_count") or 0),
                    job.get("message"),
                    job["started_at"],
                    job.get("finished_at"),
                )
                for job in _sqlite_rows(sqlite_conn, "SELECT * FROM crawl_jobs")
            ],
        )
        session_rows = []
        session_ids = set()
        for session in sessions:
            user_id = sqlite_user_map.get(int(session["user_id"])) if session.get("user_id") else demo_id
            if not user_id:
                continue
            session_ids.add(int(session["id"]))
            session_rows.append(
                (
                    session["id"],
                    user_id,
                    (session.get("user_goal") or "")[:500],
                    session.get("intent"),
                    session.get("keyword"),
                    session.get("status") or "done",
                    session.get("created_at") or now,
                    session.get("created_at") or now,
                )
            )
        _executemany(
            """
            INSERT INTO sessions (
              id, user_id, user_goal, intent, keyword, status, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            session_rows,
        )
        _executemany(
            "INSERT INTO messages (id, session_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)",
            [
                (
                    message["id"],
                    message["session_id"],
                    message["role"],
                    message["content"],
                    message.get("created_at") or now,
                )
                for message in _sqlite_rows(sqlite_conn, "SELECT * FROM messages")
                if int(message["session_id"]) in session_ids
            ],
        )
        _executemany(
            """
            INSERT INTO steps (id, session_id, step_no, kind, title, detail, payload, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    step["id"],
                    step["session_id"],
                    int(step.get("step_no") or 0),
                    step.get("kind") or "result",
                    (step.get("title") or "")[:80],
                    step.get("detail"),
                    step.get("payload"),
                    step.get("created_at") or now,
                )
                for step in _sqlite_rows(sqlite_conn, "SELECT * FROM steps")
                if int(step["session_id"]) in session_ids
            ],
        )
        task_ids = set()
        task_rows = []
        for task in _sqlite_rows(sqlite_conn, "SELECT * FROM tasks"):
            user_id = sqlite_user_map.get(int(task["user_id"])) if task.get("user_id") else demo_id
            if not user_id:
                continue
            source_session_id = task.get("source_session_id")
            if source_session_id and int(source_session_id) not in session_ids:
                source_session_id = None
            task_ids.add(int(task["id"]))
            task_rows.append(
                (
                    task["id"],
                    user_id,
                    (task.get("keyword") or "")[:80],
                    task.get("status") or "active",
                    source_session_id,
                    task.get("created_at") or now,
                )
            )
        _executemany(
            """
            INSERT INTO tasks (id, user_id, keyword, status, source_session_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            task_rows,
        )
        _executemany(
            """
            INSERT INTO hotspots (
              id, user_id, session_id, task_id, topic, title, summary, url, source,
              relevance, importance, is_real, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    hotspot["id"],
                    sqlite_user_map.get(int(hotspot["user_id"])) if hotspot.get("user_id") else demo_id,
                    hotspot["session_id"] if hotspot.get("session_id") and int(hotspot["session_id"]) in session_ids else None,
                    hotspot["task_id"] if hotspot.get("task_id") and int(hotspot["task_id"]) in task_ids else None,
                    (hotspot.get("topic") or "AI")[:40],
                    (hotspot.get("title") or "")[:255],
                    hotspot.get("summary"),
                    hotspot.get("url"),
                    hotspot.get("source"),
                    hotspot.get("relevance"),
                    hotspot.get("importance"),
                    1 if hotspot.get("is_real", 1) else 0,
                    hotspot.get("created_at") or now,
                )
                for hotspot in _sqlite_rows(sqlite_conn, "SELECT * FROM hotspots")
                if (sqlite_user_map.get(int(hotspot["user_id"])) if hotspot.get("user_id") else demo_id)
            ],
        )
        _executemany(
            """
            INSERT INTO reports (id, user_id, session_id, topic, title, summary, suggestion, content, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    report["id"],
                    sqlite_user_map.get(int(report["user_id"])) if report.get("user_id") else demo_id,
                    report["session_id"],
                    (report.get("topic") or "AI")[:40],
                    (report.get("title") or "热点简报")[:120],
                    report.get("summary"),
                    report.get("suggestion"),
                    report.get("content") or "",
                    report.get("created_at") or now,
                )
                for report in _sqlite_rows(sqlite_conn, "SELECT * FROM reports")
                if int(report["session_id"]) in session_ids
                and (sqlite_user_map.get(int(report["user_id"])) if report.get("user_id") else demo_id)
            ],
        )
        _executemany(
            """
            INSERT INTO notifications (
              id, user_id, session_id, topic, title, summary, suggestion, content, channel, status, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    notice["id"],
                    sqlite_user_map.get(int(notice["user_id"])) if notice.get("user_id") else demo_id,
                    notice["session_id"] if notice.get("session_id") and int(notice["session_id"]) in session_ids else None,
                    notice.get("topic"),
                    (notice.get("title") or "热点通知")[:120],
                    notice.get("summary"),
                    notice.get("suggestion"),
                    notice.get("content") or "",
                    notice.get("channel") or "inbox",
                    notice.get("status") or "unread",
                    notice.get("created_at") or now,
                )
                for notice in _sqlite_rows(sqlite_conn, "SELECT * FROM notifications")
                if (sqlite_user_map.get(int(notice["user_id"])) if notice.get("user_id") else demo_id)
            ],
        )
        _executemany(
            "INSERT INTO memories (id, user_id, mem_type, content, created_at) VALUES (?, ?, ?, ?, ?)",
            [
                (
                    memory["id"],
                    None,
                    memory.get("mem_type") or "topic",
                    (memory.get("content") or "")[:255],
                    memory.get("created_at") or now,
                )
                for memory in _sqlite_rows(sqlite_conn, "SELECT * FROM memories")
            ],
        )
    finally:
        sqlite_conn.close()


def create_session(user_goal: str, user_id: int | None = None, status: str = "running") -> int:
    if not user_id:
        raise ValueError("创建会话需要用户编号")
    now = _now()
    return execute(
        """
        INSERT INTO sessions (user_id, user_goal, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
        """,
        (user_id, user_goal[:500], status, now, now),
    )


def update_session(session_id: int, **fields: Any) -> None:
    if not fields:
        return
    fields = dict(fields)
    fields["updated_at"] = _now()
    assignments = ", ".join(f"{key} = ?" for key in fields)
    values = tuple(fields.values()) + (session_id,)
    execute(f"UPDATE sessions SET {assignments} WHERE id = ?", values)


def save_message(session_id: int, role: str, content: str) -> dict[str, Any]:
    created_at = _now()
    message_id = execute(
        """
        INSERT INTO messages (session_id, role, content, created_at)
        VALUES (?, ?, ?, ?)
        """,
        (session_id, role, content, created_at),
    )
    return {
        "id": message_id,
        "session_id": session_id,
        "role": role,
        "content": content,
        "created_at": created_at,
    }


def list_messages(session_id: int) -> list[dict[str, Any]]:
    return query(
        "SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC",
        (session_id,),
    )


def add_step(session_id: int, step_no: int, kind: str, title: str, detail: str = "", payload: Any = None) -> dict[str, Any]:
    created_at = _now()
    step_id = execute(
        """
        INSERT INTO steps (session_id, step_no, kind, title, detail, payload, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (session_id, step_no, kind, title, detail, json.dumps(payload, ensure_ascii=False) if payload is not None else None, created_at),
    )
    return {
        "id": step_id,
        "session_id": session_id,
        "step_no": step_no,
        "kind": kind,
        "title": title,
        "detail": detail,
        "payload": payload,
        "created_at": created_at,
    }


def save_report(
    session_id: int,
    title: str,
    content: str,
    topic: str = "",
    summary: str = "",
    suggestion: str = "",
    user_id: int | None = None,
) -> int:
    if user_id is None:
        session = query("SELECT user_id FROM sessions WHERE id = ?", (session_id,))
        user_id = session[0]["user_id"] if session else None
    if not user_id:
        raise ValueError("保存简报需要用户编号")
    return execute(
        """
        INSERT INTO reports (session_id, title, content, topic, summary, suggestion, user_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (session_id, title[:120], content, (topic or "AI")[:40], summary, suggestion, user_id, _now()),
    )


def clear_session_hotspots(session_id: int) -> None:
    execute("DELETE FROM hotspots WHERE session_id = ?", (session_id,))


_USER_ACTIVITY_COUNTS_SQL = """
    SELECT
      (SELECT COUNT(*) FROM hotspots WHERE user_id = ?) AS hotspots,
      (SELECT COUNT(*) FROM sessions WHERE user_id = ?) AS sessions,
      (SELECT COUNT(*) FROM messages m JOIN sessions s ON s.id = m.session_id WHERE s.user_id = ?) AS messages,
      (SELECT COUNT(*) FROM steps st JOIN sessions s ON s.id = st.session_id WHERE s.user_id = ?) AS steps,
      (SELECT COUNT(*) FROM tasks WHERE user_id = ?) AS tasks,
      (SELECT COUNT(*) FROM reports WHERE user_id = ?) AS reports,
      (SELECT COUNT(*) FROM notifications WHERE user_id = ?) AS notifications,
      (SELECT COUNT(*) FROM crawl_jobs WHERE user_id = ?) AS crawl_jobs,
      (SELECT COUNT(*) FROM memories WHERE user_id = ?) AS memories
"""
_USER_ACTIVITY_COUNT_KEYS = (
    "hotspots",
    "sessions",
    "messages",
    "steps",
    "tasks",
    "reports",
    "notifications",
    "crawl_jobs",
    "memories",
)
_USER_ACTIVITY_DELETE_SQL = (
    ("hotspots", "DELETE FROM hotspots WHERE user_id = ?"),
    ("reports", "DELETE FROM reports WHERE user_id = ?"),
    ("notifications", "DELETE FROM notifications WHERE user_id = ?"),
    (
        "messages",
        "DELETE FROM messages WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)",
    ),
    (
        "steps",
        "DELETE FROM steps WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)",
    ),
    ("tasks", "DELETE FROM tasks WHERE user_id = ?"),
    ("sessions", "DELETE FROM sessions WHERE user_id = ?"),
    ("crawl_jobs", "DELETE FROM crawl_jobs WHERE user_id = ?"),
    ("memories", "DELETE FROM memories WHERE user_id = ?"),
)


def count_user_activity_data(user_id: int) -> dict[str, int]:
    rows = query(_USER_ACTIVITY_COUNTS_SQL, (user_id,) * len(_USER_ACTIVITY_COUNT_KEYS))
    row = rows[0] if rows else {}
    return {key: int(row.get(key) or 0) for key in _USER_ACTIVITY_COUNT_KEYS}


def clear_user_activity_data(user_id: int) -> dict[str, int]:
    with _lock:
        conn = connect()
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    _sql("SELECT id FROM crawl_jobs WHERE user_id = ? AND status = ? LIMIT 1 FOR UPDATE"),
                    (user_id, "running"),
                )
                if cursor.fetchone():
                    raise UserActivityInProgressError("该账号有抓取任务正在运行，请任务结束后再清空数据")
                deleted = {}
                for key, statement in _USER_ACTIVITY_DELETE_SQL:
                    cursor.execute(_sql(statement), (user_id,))
                    deleted[key] = int(cursor.rowcount or 0)
            conn.commit()
            return deleted
        except Exception:
            conn.rollback()
            raise


def save_hotspots(
    session_id: int,
    items: list[dict[str, Any]],
    task_id: int | None = None,
    topic: str = "",
    user_id: int | None = None,
) -> None:
    from .tools import _canonical_content_url, discovered_by_codes, enrich_publisher_fields, format_published_at

    if user_id is None:
        session = query("SELECT user_id FROM sessions WHERE id = ?", (session_id,))
        user_id = session[0]["user_id"] if session else None
    if not user_id:
        raise ValueError("保存热点需要用户编号")
    seen = seen_hotspot_urls(user_id)
    for item in items:
        enrich_publisher_fields(item)
        canonical = _canonical_content_url(str(item.get("canonical_url") or item.get("url") or ""))[:500]
        if canonical and canonical in seen:
            continue
        publisher = str(item.get("publisher") or "")[:64]
        published_at = format_published_at(item.get("published_at") or item.get("publishedAt") or "") or None
        execute(
            """
            INSERT INTO hotspots (
              session_id, task_id, title, summary, url, canonical_url, published_at, source,
              source_kind, publisher, platform, discovered_by,
              view_count, like_count, favorite_count, comment_count, engagement_score,
              relevance, importance, is_real, topic, user_id, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session_id,
                task_id,
                (item.get("title") or "")[:255],
                item.get("summary", ""),
                item.get("url", ""),
                canonical,
                published_at,
                publisher,
                (item.get("source_kind") or "")[:16],
                publisher,
                (item.get("platform") or "")[:24],
                ",".join(discovered_by_codes(item))[:120],
                int(item.get("view_count") or 0),
                int(item.get("like_count") or 0),
                int(item.get("favorite_count") or 0),
                int(item.get("comment_count") or 0),
                int(item.get("engagement_score") or 0),
                int(item.get("relevance") or 0),
                item.get("importance", "medium"),
                1 if item.get("is_real", True) else 0,
                (item.get("topic") or topic or "AI")[:40],
                user_id,
                _now(),
            ),
        )
        if canonical:
            seen.add(canonical)


def _normalize_hotspot_row(row: dict[str, Any]) -> dict[str, Any]:
    from .tools import normalize_hotspot_record

    return normalize_hotspot_record(row)


def create_task(keyword: str, session_id: int | None = None, user_id: int | None = None) -> dict[str, Any]:
    if user_id is None and session_id:
        session = query("SELECT user_id FROM sessions WHERE id = ?", (session_id,))
        user_id = session[0]["user_id"] if session else None
    if not user_id:
        raise ValueError("创建任务需要用户编号")
    existing = query(
        "SELECT * FROM tasks WHERE keyword = ? AND status = ? AND user_id = ?",
        (keyword, "active", user_id),
    )
    if existing:
        return existing[0]
    task_id = execute(
        "INSERT INTO tasks (keyword, status, source_session_id, user_id, created_at) VALUES (?, ?, ?, ?, ?)",
        (keyword[:80], "active", session_id, user_id, _now()),
    )
    write_memory("topic", keyword, user_id)
    return query("SELECT * FROM tasks WHERE id = ?", (task_id,))[0]


def write_memory(mem_type: str, content: str, user_id: int | None = None) -> None:
    exists = query("SELECT id FROM memories WHERE mem_type = ? AND content = ?", (mem_type, content))
    if exists:
        return
    execute(
        "INSERT INTO memories (user_id, mem_type, content, created_at) VALUES (?, ?, ?, ?)",
        (user_id, mem_type, content[:255], _now()),
    )


def list_sessions(user_id: int | None = None) -> list[dict[str, Any]]:
    sql = """
        SELECT s.*, u.username, u.display_name
        FROM sessions s
        LEFT JOIN users u ON u.id = s.user_id
    """
    if user_id is None:
        return query(sql + " ORDER BY s.id DESC LIMIT 200")
    return query(sql + " WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 100", (user_id,))


def get_session_detail(session_id: int) -> dict[str, Any] | None:
    sessions = query(
        """
        SELECT s.*, u.username, u.display_name
        FROM sessions s
        LEFT JOIN users u ON u.id = s.user_id
        WHERE s.id = ?
        """,
        (session_id,),
    )
    if not sessions:
        return None
    steps = query("SELECT * FROM steps WHERE session_id = ? ORDER BY step_no ASC", (session_id,))
    for step in steps:
        payload = step.get("payload")
        if isinstance(payload, str) and payload:
            step["payload"] = json.loads(payload)
    reports = query("SELECT * FROM reports WHERE session_id = ? ORDER BY id DESC", (session_id,))
    hotspots = _normalize_hotspot_rows(
        query("SELECT * FROM hotspots WHERE session_id = ? ORDER BY relevance DESC", (session_id,))
    )
    messages = list_messages(session_id)
    return {
        "session": sessions[0],
        "steps": steps,
        "reports": reports,
        "hotspots": hotspots,
        "messages": messages,
    }


def delete_session(session_id: int) -> bool:
    rows = query("SELECT id FROM sessions WHERE id = ?", (session_id,))
    if not rows:
        return False
    execute("UPDATE tasks SET source_session_id = NULL WHERE source_session_id = ?", (session_id,))
    execute("DELETE FROM notifications WHERE session_id = ?", (session_id,))
    execute("DELETE FROM reports WHERE session_id = ?", (session_id,))
    execute("DELETE FROM hotspots WHERE session_id = ?", (session_id,))
    execute("DELETE FROM steps WHERE session_id = ?", (session_id,))
    execute("DELETE FROM messages WHERE session_id = ?", (session_id,))
    execute("DELETE FROM sessions WHERE id = ?", (session_id,))
    return True


def list_tasks(user_id: int | None = None) -> list[dict[str, Any]]:
    if user_id is None:
        return query("SELECT * FROM tasks ORDER BY id DESC")
    return query("SELECT * FROM tasks WHERE user_id = ? ORDER BY id DESC", (user_id,))


def list_reports(user_id: int | None = None) -> list[dict[str, Any]]:
    if user_id is None:
        reports = query("SELECT * FROM reports ORDER BY id DESC LIMIT 30")
    else:
        reports = query("SELECT * FROM reports WHERE user_id = ? ORDER BY id DESC LIMIT 30", (user_id,))
    for report in reports:
        report["hotspots"] = _normalize_hotspot_rows(
            query(
                "SELECT * FROM hotspots WHERE session_id = ? ORDER BY relevance DESC",
                (report["session_id"],),
            )
        )
    return reports


def list_memories() -> list[dict[str, Any]]:
    return query("SELECT * FROM memories ORDER BY id DESC")


def trend_rechecks(user_id: int, topics: list[str], observed: set[str]) -> list[dict[str, Any]]:
    # Only revisit recent search hits, never keep a URL alive through rechecks alone.
    rows = query(
        """SELECT url, title, topic, platform FROM hotspot_trends
           WHERE user_id = ? AND last_found_at >= ? ORDER BY last_found_at DESC""",
        (user_id, datetime.now() - timedelta(days=1)),
    )
    return [dict(row, recheck=True) for row in rows
            if row["topic"] in topics and row["url"] not in observed][:3]


def save_trends(user_id: int, job_id: int, samples: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    from .trends import observe

    alerts = []
    with _lock:
        conn = connect()
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    "DELETE FROM hotspot_trends WHERE user_id = %s AND observed_at < %s",
                    (user_id, datetime.now() - timedelta(days=7)),
                )
                for url, item in sorted(samples.items()):
                    cursor.execute(
                        """SELECT history, job_id, last_found_at FROM hotspot_trends
                           WHERE user_id = %s AND url = %s FOR UPDATE""",
                        (user_id, url),
                    )
                    prev = cursor.fetchone()
                    if prev and prev["job_id"] == job_id:
                        continue
                    sample = item["comment_sample"]
                    at = datetime.fromisoformat(sample["time"])
                    history = json.loads(prev["history"]) if prev else []
                    updated = observe(history, at, sample["count"])
                    if updated is history:
                        continue
                    found = prev["last_found_at"] if prev and item.get("recheck") else at
                    cursor.execute(
                        """INSERT INTO hotspot_trends
                           (user_id, url, job_id, topic, title, platform, observed_at, last_found_at, history)
                           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                           ON DUPLICATE KEY UPDATE job_id=VALUES(job_id), topic=VALUES(topic),
                             title=VALUES(title), observed_at=VALUES(observed_at),
                             last_found_at=VALUES(last_found_at), history=VALUES(history)""",
                        (user_id, url, job_id, item["topic"][:80], item["title"][:255],
                         item["platform"], at, found, json.dumps(updated)),
                    )
                    if updated[-1]["status"] == "rising" and history[-1]["status"] != "rising":
                        alerts.append({"title": item["title"], "url": url, **updated[-1]})
            conn.commit()
        except Exception:
            conn.rollback()
            raise
    return alerts


def list_trends(user_id: int) -> list[dict[str, Any]]:
    # Apply the preview limit only to non-alerting observations, never to the leaderboard.
    recent = """SELECT topic, title, url, platform, history FROM hotspot_trends
                WHERE user_id = ? AND observed_at >= ? AND history->>'$[last].status'"""
    params = (user_id, datetime.now() - timedelta(hours=36))
    with _lock:
        rows = query(recent + " = 'rising' ORDER BY observed_at DESC, url", params)
        rows.extend(query(recent + " <> 'rising' ORDER BY observed_at DESC, url LIMIT 30", params))
    for row in rows:
        row["history"] = json.loads(row["history"])
    return rows


def list_hotspots(user_id: int | None = None) -> list[dict[str, Any]]:
    if user_id is None:
        return _normalize_hotspot_rows(query("SELECT * FROM hotspots ORDER BY id DESC LIMIT 50"))
    return _normalize_hotspot_rows(
        query("SELECT * FROM hotspots WHERE user_id = ? ORDER BY id DESC LIMIT 50", (user_id,))
    )


def _normalize_hotspot_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    from .tools import visible_hotspot_record

    return [_normalize_hotspot_row(row) for row in rows if visible_hotspot_record(row)]


def get_settings() -> dict[str, str]:
    rows = query("SELECT setting_key, setting_value FROM system_settings")
    return {row["setting_key"]: row["setting_value"] for row in rows}


def update_settings(values: dict[str, Any]) -> dict[str, str]:
    current = get_settings()
    now = _now()
    for key, value in values.items():
        if value is None:
            continue
        if key == "smtp_password" and str(value) == "":
            continue
        execute(
            """
            INSERT INTO system_settings (setting_key, setting_value, updated_at)
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = VALUES(updated_at)
            """,
            (key, str(value), now),
        )
        current[key] = str(value)
    return get_settings()


def public_settings() -> dict[str, Any]:
    settings = get_settings()
    password_set = bool(settings.get("smtp_password"))
    settings["smtp_password"] = ""
    settings["smtp_password_set"] = password_set
    settings["notify_enabled"] = settings.get("notify_enabled", "false").lower() == "true"
    settings["smtp_ssl"] = settings.get("smtp_ssl", "true").lower() == "true"
    settings["smtp_port"] = int(settings.get("smtp_port") or 465)
    settings["schedule_enabled"] = settings.get("schedule_enabled", "false").lower() == "true"
    settings["schedule_mode"] = settings.get("schedule_mode") or "interval"
    settings["schedule_interval_minutes"] = int(settings.get("schedule_interval_minutes") or 30)
    settings["schedule_daily_time"] = settings.get("schedule_daily_time") or "09:00"
    settings["schedule_keywords"] = settings.get("schedule_keywords") or "AI,大模型,DeepSeek,Claude,智能体"
    settings["schedule_last_run"] = settings.get("schedule_last_run") or ""
    settings["schedule_next_run"] = settings.get("schedule_next_run") or ""
    llm_key_set = bool(settings.get("llm_api_key"))
    settings["llm_api_key"] = ""
    settings["llm_api_key_set"] = llm_key_set
    settings["llm_base_url"] = settings.get("llm_base_url") or "https://openrouter.ai/api/v1"
    settings["llm_model"] = settings.get("llm_model") or "deepseek/deepseek-chat"
    return settings


def create_notification(
    title: str,
    content: str,
    channel: str,
    status: str,
    session_id: int | None = None,
    topic: str = "",
    summary: str = "",
    suggestion: str = "",
    user_id: int | None = None,
) -> dict[str, Any]:
    if user_id is None and session_id:
        session = query("SELECT user_id FROM sessions WHERE id = ?", (session_id,))
        user_id = session[0]["user_id"] if session else None
    if not user_id:
        raise ValueError("创建通知需要用户编号")
    notify_id = execute(
        """
        INSERT INTO notifications (session_id, title, content, channel, status, topic, summary, suggestion, user_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (session_id, title[:120], content, channel, status, topic, summary, suggestion, user_id, _now()),
    )
    return query("SELECT * FROM notifications WHERE id = ?", (notify_id,))[0]


def list_notifications(user_id: int | None = None) -> list[dict[str, Any]]:
    if user_id is None:
        items = query(
            """
            SELECT n.*, u.username, u.display_name
            FROM notifications n
            LEFT JOIN users u ON u.id = n.user_id
            ORDER BY n.id DESC LIMIT 80
            """
        )
    else:
        items = query("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50", (user_id,))
    for item in items:
        if item.get("session_id"):
            item["hotspots"] = _normalize_hotspot_rows(
                query(
                    "SELECT * FROM hotspots WHERE session_id = ? ORDER BY relevance DESC",
                    (item["session_id"],),
                )
            )
            reports = query(
                "SELECT topic, summary, suggestion FROM reports WHERE session_id = ? ORDER BY id DESC LIMIT 1",
                (item["session_id"],),
            )
            if reports:
                item["topic"] = item.get("topic") or reports[0].get("topic") or ""
                item["summary"] = item.get("summary") or reports[0].get("summary") or ""
                item["suggestion"] = item.get("suggestion") or reports[0].get("suggestion") or ""
            if not item.get("summary") or not item.get("suggestion"):
                from .tools import compose_briefing

                topic = item.get("topic") or "AI"
                composed = compose_briefing(topic, item["hotspots"])
                item["topic"] = topic
                item["summary"] = item.get("summary") or composed["summary"]
                item["suggestion"] = item.get("suggestion") or composed["suggestion"]
        else:
            item["hotspots"] = []
    return items


def _hotspot_push_count(item: dict[str, Any]) -> int:
    title = str(item.get("title") or "")
    match = re.search(r"发现\s*(\d+)\s*条", title)
    if match:
        return int(match.group(1))
    content = str(item.get("content") or "")
    match = re.search(r"重要热点：\s*(\d+)\s*条", content)
    if match:
        return int(match.group(1))
    return 0


def _parse_recipients(content: str | None) -> list[str]:
    text = str(content or "").strip()
    raw = ""
    if text.startswith("已发送到 "):
        raw = text[len("已发送到 ") :]
    else:
        match = re.search(r"收件人：\s*(.+)$", text)
        if match:
            raw = match.group(1)
    emails: list[str] = []
    for part in raw.replace("，", ",").replace("；", ",").replace(";", ",").split(","):
        email = part.strip()
        if email and "@" in email and email not in emails:
            emails.append(email)
    return emails


def list_mail_deliveries(user_id: int) -> list[dict[str, Any]]:
    rows = query(
        """
        SELECT n.id, n.session_id, n.topic, n.title, n.content, n.channel, n.status, n.created_at,
               s.keyword, s.intent
        FROM notifications n
        LEFT JOIN sessions s ON s.id = n.session_id
        WHERE n.user_id = ? AND (IFNULL(s.intent, '') = 'schedule' OR n.channel = 'email')
        ORDER BY n.id DESC
        LIMIT 300
        """,
        (user_id,),
    )
    groups: list[dict[str, Any]] = []
    index: dict[Any, dict[str, Any]] = {}
    for row in rows:
        key = row.get("session_id") or f"n-{row['id']}"
        if key not in index:
            group = {
                "session_id": row.get("session_id"),
                "topic": row.get("topic") or row.get("keyword") or "",
                "title": row.get("title") or "",
                "created_at": row.get("created_at") or "",
                "hotspot_count": 0,
                "recipients": [],
                "status": "skipped",
                "message": "未发送邮件",
                "email_id": None,
                "record_ids": [],
            }
            index[key] = group
            groups.append(group)
        group = index[key]
        if row.get("id") and row["id"] not in group["record_ids"]:
            group["record_ids"].append(row["id"])
        if row.get("topic"):
            group["topic"] = row.get("topic")
        elif not group["topic"] and row.get("keyword"):
            group["topic"] = row.get("keyword")
        if row.get("channel") == "inbox":
            group["hotspot_count"] = _hotspot_push_count(row) or group["hotspot_count"]
            group["title"] = row.get("title") or group["title"]
            if row.get("created_at"):
                group["created_at"] = row.get("created_at")
        elif row.get("channel") == "email":
            group["email_id"] = row.get("id")
            group["status"] = row.get("status") or "skipped"
            group["message"] = row.get("content") or ""
            group["recipients"] = _parse_recipients(row.get("content"))
            if not group["hotspot_count"]:
                group["hotspot_count"] = _hotspot_push_count(row)
            if row.get("created_at"):
                group["created_at"] = row.get("created_at")
    return groups


def _public_user_email(row: dict[str, Any], include_secret: bool = False) -> dict[str, Any]:
    item = {
        "id": row.get("id"),
        "email": row.get("email") or "",
        "remark": row.get("remark") or "",
        "smtp_host": row.get("smtp_host") or "",
        "smtp_port": int(row.get("smtp_port") or 465),
        "smtp_user": row.get("smtp_user") or "",
        "smtp_from": row.get("smtp_from") or "",
        "smtp_ssl": row.get("smtp_ssl") in (1, True, "1", "true"),
        "smtp_password_set": bool(row.get("smtp_password")),
        "created_at": row.get("created_at") or "",
    }
    if include_secret:
        item["smtp_password"] = row.get("smtp_password") or ""
    return item


def list_user_emails(user_id: int, include_secret: bool = False) -> list[dict[str, Any]]:
    rows = query("SELECT * FROM user_emails WHERE user_id = ? ORDER BY id ASC", (user_id,))
    return [_public_user_email(row, include_secret) for row in rows]


def get_user_email(user_id: int, email_id: int, include_secret: bool = False) -> dict[str, Any] | None:
    rows = query("SELECT * FROM user_emails WHERE id = ? AND user_id = ?", (email_id, user_id))
    return _public_user_email(rows[0], include_secret) if rows else None


def create_user_email(user_id: int, values: dict[str, Any]) -> dict[str, Any]:
    email = str(values.get("email") or "").strip()
    existing = query("SELECT id FROM user_emails WHERE user_id = ? AND email = ?", (user_id, email))
    if existing:
        raise ValueError("这个邮箱已经添加过了")
    email_id = execute(
        """
        INSERT INTO user_emails (
          user_id, email, remark, smtp_host, smtp_port, smtp_user, smtp_password, smtp_from, smtp_ssl, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            user_id,
            email[:120],
            str(values.get("remark") or "").strip()[:80],
            str(values.get("smtp_host") or "").strip()[:120],
            int(values.get("smtp_port") or 465),
            str(values.get("smtp_user") or "").strip()[:120],
            str(values.get("smtp_password") or ""),
            str(values.get("smtp_from") or email).strip()[:120],
            1 if values.get("smtp_ssl", True) else 0,
            _now(),
        ),
    )
    item = get_user_email(user_id, email_id)
    if not item:
        raise ValueError("邮箱配置保存失败")
    return item


def update_user_email(user_id: int, email_id: int, values: dict[str, Any]) -> dict[str, Any]:
    current = query("SELECT * FROM user_emails WHERE id = ? AND user_id = ?", (email_id, user_id))
    if not current:
        raise ValueError("邮箱配置不存在")
    email = str(values.get("email") or current[0].get("email") or "").strip()
    duplicate = query(
        "SELECT id FROM user_emails WHERE user_id = ? AND email = ? AND id != ?",
        (user_id, email, email_id),
    )
    if duplicate:
        raise ValueError("这个邮箱已经添加过了")
    password = values.get("smtp_password")
    if password is None or str(password) == "":
        password = current[0].get("smtp_password") or ""
    execute(
        """
        UPDATE user_emails
        SET email = ?, remark = ?, smtp_host = ?, smtp_port = ?, smtp_user = ?, smtp_password = ?, smtp_from = ?, smtp_ssl = ?
        WHERE id = ? AND user_id = ?
        """,
        (
            email[:120],
            str(values.get("remark") if values.get("remark") is not None else current[0].get("remark") or "").strip()[:80],
            str(values.get("smtp_host") if values.get("smtp_host") is not None else current[0].get("smtp_host") or "").strip()[:120],
            int(values.get("smtp_port") or current[0].get("smtp_port") or 465),
            str(values.get("smtp_user") if values.get("smtp_user") is not None else current[0].get("smtp_user") or "").strip()[:120],
            str(password),
            str(values.get("smtp_from") if values.get("smtp_from") is not None else current[0].get("smtp_from") or email).strip()[:120],
            1 if values.get("smtp_ssl", current[0].get("smtp_ssl") in (1, True, "1", "true")) else 0,
            email_id,
            user_id,
        ),
    )
    item = get_user_email(user_id, email_id)
    if not item:
        raise ValueError("邮箱配置保存失败")
    return item


def delete_user_emails(user_id: int, email_ids: list[int]) -> int:
    ids = []
    for item in email_ids:
        try:
            email_id = int(item)
        except (TypeError, ValueError):
            continue
        if email_id not in ids:
            ids.append(email_id)
    if not ids:
        return 0
    placeholders = ",".join("?" for _ in ids)
    rows = query(
        f"SELECT id FROM user_emails WHERE user_id = ? AND id IN ({placeholders})",
        (user_id, *ids),
    )
    allowed = [row["id"] for row in rows]
    if not allowed:
        return 0
    delete_placeholders = ",".join("?" for _ in allowed)
    execute(
        f"DELETE FROM user_emails WHERE user_id = ? AND id IN ({delete_placeholders})",
        (user_id, *allowed),
    )
    return len(allowed)


def mail_send_settings(user_id: int) -> dict[str, str]:
    settings = effective_settings(user_id)
    boxes = list_user_emails(user_id, include_secret=True)
    sender = next(
        (
            item
            for item in boxes
            if item.get("smtp_host") and item.get("smtp_user") and item.get("smtp_password")
        ),
        None,
    )
    if sender:
        settings["smtp_host"] = sender.get("smtp_host") or ""
        settings["smtp_port"] = str(sender.get("smtp_port") or 465)
        settings["smtp_user"] = sender.get("smtp_user") or ""
        settings["smtp_password"] = sender.get("smtp_password") or ""
        settings["smtp_from"] = sender.get("smtp_from") or sender.get("email") or ""
        settings["smtp_ssl"] = "true" if sender.get("smtp_ssl") else "false"
    return settings


def delete_mail_records(user_id: int, record_ids: list[int]) -> int:
    ids = []
    for item in record_ids:
        try:
            notify_id = int(item)
        except (TypeError, ValueError):
            continue
        if notify_id not in ids:
            ids.append(notify_id)
    if not ids:
        return 0
    placeholders = ",".join("?" for _ in ids)
    rows = query(
        f"""
        SELECT n.id
        FROM notifications n
        LEFT JOIN sessions s ON s.id = n.session_id
        WHERE n.user_id = ? AND n.id IN ({placeholders})
          AND (IFNULL(s.intent, '') = 'schedule' OR n.channel = 'email')
        """,
        (user_id, *ids),
    )
    allowed = [row["id"] for row in rows]
    if not allowed:
        return 0
    delete_placeholders = ",".join("?" for _ in allowed)
    execute(
        f"DELETE FROM notifications WHERE user_id = ? AND id IN ({delete_placeholders})",
        (user_id, *allowed),
    )
    return len(allowed)


def list_topic_briefings(days: int = 7, user_id: int | None = None) -> list[dict[str, Any]]:
    from .tools import compose_briefing

    settings = get_user_settings(user_id) if user_id else get_settings()
    topics = _parse_topics(settings.get("schedule_keywords"))
    cutoff = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d %H:%M:%S")
    if user_id is None:
        rows = query(
            """
            SELECT h.*, COALESCE(NULLIF(h.topic, ''), s.keyword, 'AI') AS topic_name
            FROM hotspots h
            LEFT JOIN sessions s ON s.id = h.session_id
            WHERE IFNULL(s.intent, '') = 'schedule' AND h.created_at >= ?
            ORDER BY h.relevance DESC, h.id DESC
            """,
            (cutoff,),
        )
    else:
        rows = query(
            """
            SELECT h.*, COALESCE(NULLIF(h.topic, ''), s.keyword, 'AI') AS topic_name
            FROM hotspots h
            LEFT JOIN sessions s ON s.id = h.session_id
            WHERE h.user_id = ? AND IFNULL(s.intent, '') = 'schedule' AND h.created_at >= ?
            ORDER BY h.relevance DESC, h.id DESC
            """,
            (user_id, cutoff),
        )
    from .tools import visible_hotspot_record

    grouped: dict[str, list[dict[str, Any]]] = {topic: [] for topic in topics}
    for row in rows:
        topic = row.get("topic_name") or "AI"
        if topic not in grouped:
            continue
        seen = {item.get("url") or item.get("title") for item in grouped[topic]}
        key = row.get("url") or row.get("title")
        if key in seen:
            continue
        if "未获取到正文内容" in str(row.get("summary") or ""):
            continue
        normalized = _normalize_hotspot_row(row)
        if not visible_hotspot_record(normalized):
            continue
        grouped[topic].append(normalized)

    briefings = []
    for topic in topics:
        items = grouped.get(topic) or []
        if user_id is None:
            latest = query(
                """
                SELECT r.* FROM reports r
                JOIN sessions s ON s.id = r.session_id
                WHERE r.topic = ? AND IFNULL(s.intent, '') = 'schedule'
                ORDER BY r.id DESC LIMIT 1
                """,
                (topic,),
            )
        else:
            latest = query(
                """
                SELECT r.* FROM reports r
                JOIN sessions s ON s.id = r.session_id
                WHERE r.topic = ? AND r.user_id = ? AND IFNULL(s.intent, '') = 'schedule'
                ORDER BY r.id DESC LIMIT 1
                """,
                (topic, user_id),
            )
        composed = compose_briefing(topic, items, days=days)
        briefings.append(
            {
                "topic": topic,
                "days": days,
                "hotspots": items,
                "summary": composed["summary"],
                "suggestion": composed["suggestion"],
                "updated_at": (latest[0]["created_at"] if latest else (items[0]["created_at"] if items else "")),
            }
        )
    return briefings


def mark_notification_read(notify_id: int) -> None:
    execute(
        "UPDATE notifications SET status = ?, read_at = ? WHERE id = ? AND channel = ?",
        ("read", _now(), notify_id, "inbox"),
    )


def create_crawl_job(trigger_type: str, keywords: str, user_id: int | None = None) -> dict[str, Any]:
    job_id = execute(
        """
        INSERT INTO crawl_jobs (trigger_type, status, keywords, hotspot_count, message, user_id, started_at, finished_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (trigger_type, "running", keywords, 0, "正在抓取", user_id, _now(), None),
    )
    return query("SELECT * FROM crawl_jobs WHERE id = ?", (job_id,))[0]


def fail_interrupted_crawl_jobs() -> None:
    execute(
        """
        UPDATE crawl_jobs
        SET status = ?, message = ?, finished_at = ?
        WHERE status = ?
        """,
        ("failed", "服务重启，抓取任务已中断", _now(), "running"),
    )


def finish_crawl_job(job_id: int, status: str, hotspot_count: int, message: str) -> dict[str, Any]:
    execute(
        """
        UPDATE crawl_jobs
        SET status = ?, hotspot_count = ?, message = ?, finished_at = ?
        WHERE id = ?
        """,
        (status, hotspot_count, message, _now(), job_id),
    )
    return query("SELECT * FROM crawl_jobs WHERE id = ?", (job_id,))[0]


def list_crawl_jobs(limit: int = 20, user_id: int | None = None) -> list[dict[str, Any]]:
    if user_id is None:
        return query(
            """
            SELECT j.*, u.username, u.display_name
            FROM crawl_jobs j
            LEFT JOIN users u ON u.id = j.user_id
            ORDER BY j.id DESC LIMIT ?
            """,
            (limit,),
        )
    return query("SELECT * FROM crawl_jobs WHERE user_id = ? ORDER BY id DESC LIMIT ?", (user_id, limit))


def seen_hotspot_urls(user_id: int | None = None) -> set[str]:
    from .tools import _canonical_content_url

    if user_id is None:
        rows = query(
            """
            SELECT url, canonical_url FROM hotspots
            WHERE (canonical_url IS NOT NULL AND canonical_url != '')
               OR (url IS NOT NULL AND url != '')
            """
        )
    else:
        rows = query(
            """
            SELECT url, canonical_url FROM hotspots
            WHERE user_id = ?
              AND (
                (canonical_url IS NOT NULL AND canonical_url != '')
                OR (url IS NOT NULL AND url != '')
              )
            """,
            (user_id,),
        )
    seen: set[str] = set()
    for row in rows:
        canonical = str(row.get("canonical_url") or "").strip() or _canonical_content_url(str(row.get("url") or ""))
        if canonical:
            seen.add(canonical)
    return seen


def recent_hotspot_urls(hours: int = 24, user_id: int | None = None) -> set[str]:
    return seen_hotspot_urls(user_id)


def now_text() -> str:
    return _now()


def get_user_settings(user_id: int) -> dict[str, str]:
    user = get_user(user_id) or {}
    schedule = get_user_schedule(user_id)
    topics = query("SELECT topic FROM user_topics WHERE user_id = ? ORDER BY id ASC", (user_id,))
    emails = query("SELECT email FROM user_emails WHERE user_id = ? ORDER BY id ASC", (user_id,))
    notify_enabled = user.get("notify_enabled")
    email_notifications_enabled = user.get("email_notifications_enabled", True)
    return {
        "schedule_keywords": ",".join(row["topic"] for row in topics) or DEFAULT_USER_SETTINGS["schedule_keywords"],
        "schedule_enabled": "true" if schedule.get("enabled") in (1, True, "1", "true") else "false",
        "schedule_mode": schedule.get("mode") or "interval",
        "schedule_interval_minutes": str(schedule.get("interval_minutes") or 30),
        "schedule_daily_time": schedule.get("daily_time") or "09:00",
        "schedule_next_run": schedule.get("next_run") or "",
        "schedule_last_run": schedule.get("last_run") or "",
        "notify_enabled": "true" if notify_enabled in (1, True, "1", "true") else "false",
        "email_notifications_enabled": "true" if email_notifications_enabled in (1, True, "1", "true") else "false",
        "notify_email": ",".join(row["email"] for row in emails),
        "notify_min_importance": user.get("notify_min_importance") or "high",
    }


def update_user_settings(user_id: int, values: dict[str, Any]) -> dict[str, str]:
    if values.get("schedule_keywords") is not None:
        _replace_topics(user_id, str(values.get("schedule_keywords")))
    if values.get("notify_email") is not None:
        _replace_emails(user_id, str(values.get("notify_email")))
    fields: dict[str, Any] = {}
    if values.get("notify_enabled") is not None:
        fields["notify_enabled"] = 1 if str(values.get("notify_enabled")).lower() == "true" else 0
    if values.get("notify_min_importance") is not None:
        fields["notify_min_importance"] = str(values.get("notify_min_importance"))
    if fields:
        update_user(user_id, **fields)
    schedule_values = {
        key: values[key]
        for key in ("schedule_enabled", "schedule_mode", "schedule_interval_minutes", "schedule_daily_time")
        if values.get(key) is not None
    }
    if schedule_values:
        if "schedule_enabled" in schedule_values:
            schedule_values["schedule_enabled"] = (
                1 if str(schedule_values["schedule_enabled"]).lower() == "true" else 0
            )
        if "schedule_interval_minutes" in schedule_values:
            schedule_values["schedule_interval_minutes"] = int(schedule_values["schedule_interval_minutes"])
        update_user_schedule(user_id, schedule_values)
    return get_user_settings(user_id)


def get_user_schedule(user_id: int) -> dict[str, Any]:
    rows = query(
        """
        SELECT enabled, mode, interval_minutes, daily_time, next_run, last_run
        FROM user_schedules WHERE user_id = ?
        """,
        (user_id,),
    )
    if rows:
        return rows[0]
    return {
        "enabled": DEFAULT_USER_SETTINGS["schedule_enabled"],
        "mode": DEFAULT_USER_SETTINGS["schedule_mode"],
        "interval_minutes": int(DEFAULT_USER_SETTINGS["schedule_interval_minutes"]),
        "daily_time": DEFAULT_USER_SETTINGS["schedule_daily_time"],
        "next_run": None,
        "last_run": None,
    }


def update_user_schedule(user_id: int, values: dict[str, Any]) -> None:
    columns = {
        "schedule_enabled": "enabled",
        "schedule_mode": "mode",
        "schedule_interval_minutes": "interval_minutes",
        "schedule_daily_time": "daily_time",
    }
    updates = {columns[key]: value for key, value in values.items() if key in columns}
    if not updates:
        return
    updates["updated_at"] = _now()
    assignments = ", ".join(f"{key} = ?" for key in updates)
    execute(
        f"UPDATE user_schedules SET {assignments} WHERE user_id = ?",
        tuple(updates.values()) + (user_id,),
    )


def set_user_schedule_times(
    user_id: int,
    next_run: str | None,
    last_run: str | None = None,
) -> None:
    if last_run is None:
        execute(
            "UPDATE user_schedules SET next_run = ?, updated_at = ? WHERE user_id = ?",
            (next_run, _now(), user_id),
        )
    else:
        execute(
            """
            UPDATE user_schedules SET next_run = ?, last_run = ?, updated_at = ?
            WHERE user_id = ?
            """,
            (next_run, last_run, _now(), user_id),
        )


def list_due_scheduled_users(now: str | None = None) -> list[dict[str, Any]]:
    return query(
        """
        SELECT u.*, s.mode AS schedule_mode, s.interval_minutes AS schedule_interval_minutes,
               s.daily_time AS schedule_daily_time, s.next_run AS schedule_next_run
        FROM users u
        JOIN user_schedules s ON s.user_id = u.id
        WHERE u.status = 'active' AND s.enabled = 1
          AND s.next_run IS NOT NULL AND s.next_run <= ?
        ORDER BY s.next_run ASC, u.id ASC
        """,
        (now or _now(),),
    )


def list_active_user_schedules() -> list[dict[str, Any]]:
    return query(
        """
        SELECT u.id AS user_id, u.username, u.display_name, s.enabled, s.mode,
               s.interval_minutes, s.daily_time, s.next_run, s.last_run
        FROM users u
        JOIN user_schedules s ON s.user_id = u.id
        WHERE u.status = 'active'
        ORDER BY s.next_run ASC, u.id ASC
        """
    )


def public_user_settings(user_id: int, include_schedule_policy: bool = True) -> dict[str, Any]:
    settings = get_user_settings(user_id)
    result = {
        "schedule_keywords": settings.get("schedule_keywords") or DEFAULT_USER_SETTINGS["schedule_keywords"],
        "schedule_enabled": settings.get("schedule_enabled", "true").lower() == "true",
        "schedule_mode": settings.get("schedule_mode") or "interval",
        "schedule_interval_minutes": int(settings.get("schedule_interval_minutes") or 30),
        "schedule_daily_time": settings.get("schedule_daily_time") or "09:00",
        "schedule_next_run": settings.get("schedule_next_run") or "",
        "schedule_last_run": settings.get("schedule_last_run") or "",
        "notify_enabled": settings.get("notify_enabled", "false").lower() == "true",
        "email_notifications_enabled": settings.get("email_notifications_enabled", "true").lower() == "true",
        "notify_email": settings.get("notify_email") or "",
        "notify_min_importance": settings.get("notify_min_importance") or "high",
    }
    if include_schedule_policy:
        system = get_settings()
        result.update(
            {
                "schedule_system_enabled": system.get("schedule_enabled", "false").lower() == "true",
                "schedule_min_interval_minutes": SCHEDULE_MIN_INTERVAL_MINUTES,
                "schedule_max_interval_minutes": SCHEDULE_MAX_INTERVAL_MINUTES,
            }
        )
    return result


def effective_settings(user_id: int) -> dict[str, str]:
    settings = get_settings()
    settings.update(get_user_settings(user_id))
    return settings


def get_user(user_id: int) -> dict[str, Any] | None:
    rows = query("SELECT * FROM users WHERE id = ?", (user_id,))
    return rows[0] if rows else None


def get_user_by_username(username: str) -> dict[str, Any] | None:
    rows = query("SELECT * FROM users WHERE username = ?", (username,))
    return rows[0] if rows else None


def get_user_by_token(token: str) -> dict[str, Any] | None:
    rows = query(
        """
        SELECT u.* FROM auth_tokens t
        JOIN users u ON u.id = t.user_id
        WHERE t.token = ? AND t.expires_at >= ?
        """,
        (token, _now()),
    )
    return rows[0] if rows else None


def create_auth_token(user_id: int) -> str:
    import secrets

    token = secrets.token_hex(32)
    created_at = datetime.now()
    expires_at = created_at + timedelta(days=7)
    execute(
        "INSERT INTO auth_tokens (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
        (
            token,
            user_id,
            created_at.strftime("%Y-%m-%d %H:%M:%S"),
            expires_at.strftime("%Y-%m-%d %H:%M:%S"),
        ),
    )
    return token


def delete_auth_token(token: str) -> None:
    execute("DELETE FROM auth_tokens WHERE token = ?", (token,))


def delete_user_tokens(user_id: int) -> None:
    execute("DELETE FROM auth_tokens WHERE user_id = ?", (user_id,))


def list_users() -> list[dict[str, Any]]:
    users = query(
        """
        SELECT id, username, display_name, avatar_url, role, status, created_at
        FROM users
        ORDER BY id ASC
        """
    )
    for user in users:
        user.update(public_user_settings(user["id"], include_schedule_policy=False))
        user["session_count"] = query("SELECT COUNT(*) AS c FROM sessions WHERE user_id = ?", (user["id"],))[0]["c"]
    return users


def list_active_users() -> list[dict[str, Any]]:
    return query("SELECT * FROM users WHERE status = ? ORDER BY id ASC", ("active",))


def create_user(username: str, password_hash: str, display_name: str, role: str = "user") -> dict[str, Any]:
    now = _now()
    user_id = execute(
        """
        INSERT INTO users (
          username, password_hash, display_name, role, status,
          notify_enabled, notify_min_importance, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (username, password_hash, display_name, role, "active", 1, "high", now, now),
    )
    _replace_topics(user_id, DEFAULT_USER_SETTINGS["schedule_keywords"])
    now = _now()
    execute(
        """
        INSERT INTO user_schedules (user_id, enabled, mode, interval_minutes, daily_time, updated_at)
        VALUES (?, 1, 'interval', 30, '09:00', ?)
        """,
        (user_id, now),
    )
    return get_user(user_id) or {}


def delete_user(user_id: int) -> bool:
    target = get_user(user_id)
    if not target:
        return False
    sessions = query("SELECT id FROM sessions WHERE user_id = ?", (user_id,))
    for row in sessions:
        delete_session(int(row["id"]))
    execute("DELETE FROM tasks WHERE user_id = ?", (user_id,))
    execute("DELETE FROM hotspots WHERE user_id = ?", (user_id,))
    execute("DELETE FROM reports WHERE user_id = ?", (user_id,))
    execute("DELETE FROM notifications WHERE user_id = ?", (user_id,))
    execute("DELETE FROM memories WHERE user_id = ?", (user_id,))
    execute("DELETE FROM user_topics WHERE user_id = ?", (user_id,))
    execute("DELETE FROM user_emails WHERE user_id = ?", (user_id,))
    execute("DELETE FROM user_schedules WHERE user_id = ?", (user_id,))
    execute("DELETE FROM auth_tokens WHERE user_id = ?", (user_id,))
    execute("DELETE FROM crawl_jobs WHERE user_id = ?", (user_id,))
    execute("DELETE FROM users WHERE id = ?", (user_id,))
    return True


def update_user(user_id: int, **fields: Any) -> dict[str, Any] | None:
    mapped = dict(fields)
    if "avatar" in mapped:
        mapped["avatar_url"] = mapped.pop("avatar")
    allowed = {
        key: value
        for key, value in mapped.items()
        if key in {
            "display_name",
            "role",
            "status",
            "password_hash",
            "avatar_url",
            "notify_enabled",
            "email_notifications_enabled",
            "notify_min_importance",
        }
        and value is not None
    }
    if allowed:
        allowed["updated_at"] = _now()
        assignments = ", ".join(f"{key} = ?" for key in allowed)
        execute(f"UPDATE users SET {assignments} WHERE id = ?", tuple(allowed.values()) + (user_id,))
    return get_user(user_id)


def get_notification(notify_id: int) -> dict[str, Any] | None:
    rows = query("SELECT * FROM notifications WHERE id = ?", (notify_id,))
    return rows[0] if rows else None
