from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import pymysql
from pymysql.connections import Connection
from pymysql.cursors import DictCursor

ROOT = Path(__file__).resolve().parent.parent


def load_env_file() -> None:
    path = ROOT / ".env"
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def mysql_config() -> dict[str, Any]:
    load_env_file()
    return {
        "connection_name": os.getenv("MYSQL_CONNECTION_NAME", "0123"),
        "host": os.getenv("MYSQL_HOST", "127.0.0.1"),
        "port": int(os.getenv("MYSQL_PORT", "3306")),
        "user": os.getenv("MYSQL_USER", "root"),
        "password": os.getenv("MYSQL_PASSWORD", ""),
        "database": os.getenv("MYSQL_DATABASE", "hotspot_monitoring_system"),
        "charset": os.getenv("MYSQL_CHARSET", "utf8mb4"),
        "collation": os.getenv("MYSQL_COLLATION", "utf8mb4_general_ci"),
    }


def connect() -> Connection:
    config = mysql_config()
    return pymysql.connect(
        host=config["host"],
        port=config["port"],
        user=config["user"],
        password=config["password"],
        database=config["database"],
        charset=config["charset"],
        collation=config["collation"],
        cursorclass=DictCursor,
        autocommit=False,
    )


def ping() -> dict[str, Any]:
    config = mysql_config()
    conn = connect()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                  DATABASE() AS database_name,
                  @@character_set_database AS charset_name,
                  @@collation_database AS collation_name,
                  VERSION() AS version
                """
            )
            row = cursor.fetchone() or {}
    finally:
        conn.close()
    return {
        "ok": True,
        "connection_name": config["connection_name"],
        "host": config["host"],
        "port": config["port"],
        "user": config["user"],
        "database": row.get("database_name"),
        "charset": row.get("charset_name"),
        "collation": row.get("collation_name"),
        "version": row.get("version"),
    }
