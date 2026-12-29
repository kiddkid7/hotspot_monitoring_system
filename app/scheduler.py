from __future__ import annotations

import asyncio
from datetime import datetime, timedelta

from . import store
from .crawl import run_scheduled_crawl
from .logutil import get_logger

logger = get_logger()

_task: asyncio.Task | None = None
_lock = asyncio.Lock()
_running = False


def _parse_time(value: str) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None


def compute_next_run(interval_minutes: int, from_time: datetime | None = None) -> str:
    base = from_time or datetime.now()
    minutes = max(5, int(interval_minutes or 30))
    return (base + timedelta(minutes=minutes)).strftime("%Y-%m-%d %H:%M:%S")


def compute_next_daily_run(daily_time: str, from_time: datetime | None = None) -> str:
    try:
        scheduled = datetime.strptime(daily_time, "%H:%M")
    except (TypeError, ValueError) as exc:
        raise ValueError("每日抓取时间必须使用 HH:MM 格式") from exc
    if scheduled.strftime("%H:%M") != daily_time:
        raise ValueError("每日抓取时间必须使用 HH:MM 格式")

    base = from_time or datetime.now()
    next_run = base.replace(hour=scheduled.hour, minute=scheduled.minute, second=0, microsecond=0)
    if next_run <= base:
        next_run += timedelta(days=1)
    return next_run.strftime("%Y-%m-%d %H:%M:%S")


def refresh_next_run(settings: dict | None = None) -> str:
    current = settings or store.get_settings()
    enabled = str(current.get("schedule_enabled", "false")).lower() == "true"
    if not enabled:
        store.update_settings({"schedule_next_run": ""})
        return ""
    mode = current.get("schedule_mode") or "interval"
    if mode == "interval":
        interval = int(current.get("schedule_interval_minutes") or 30)
        next_run = compute_next_run(interval)
    elif mode == "daily":
        next_run = compute_next_daily_run(current.get("schedule_daily_time") or "09:00")
    else:
        raise ValueError(f"不支持的定时抓取模式：{mode}")
    store.update_settings({"schedule_next_run": next_run})
    return next_run


async def run_once(trigger_type: str = "manual") -> dict:
    global _running
    async with _lock:
        if _running:
            return {"ok": False, "message": "已有抓取任务正在执行"}
        _running = True
    try:
        logger.info("[调度] 开始执行抓取  trigger=%s", trigger_type)
        result = await run_scheduled_crawl(trigger_type)
        logger.info("[调度] 抓取结束  %s", result.get("message") or "")
        settings = store.get_settings()
        if str(settings.get("schedule_enabled", "false")).lower() == "true":
            refresh_next_run(settings)
        return result
    finally:
        _running = False


async def _loop() -> None:
    while True:
        try:
            settings = store.get_settings()
            enabled = str(settings.get("schedule_enabled", "false")).lower() == "true"
            if enabled:
                next_run = _parse_time(settings.get("schedule_next_run") or "")
                if next_run is None:
                    refresh_next_run(settings)
                elif datetime.now() >= next_run and not _running:
                    await run_once("schedule")
        except Exception as exc:  # noqa: BLE001
            logger.info("[调度] 循环异常：%s", exc)
        await asyncio.sleep(15)


def start() -> None:
    global _task
    settings = store.get_settings()
    if str(settings.get("schedule_enabled", "false")).lower() == "true" and not settings.get("schedule_next_run"):
        refresh_next_run(settings)
    if _task is None or _task.done():
        _task = asyncio.create_task(_loop())


def stop() -> None:
    global _task
    if _task and not _task.done():
        _task.cancel()
    _task = None


def status() -> dict:
    settings = store.public_settings()
    return {
        "enabled": settings.get("schedule_enabled"),
        "mode": settings.get("schedule_mode"),
        "interval_minutes": settings.get("schedule_interval_minutes"),
        "daily_time": settings.get("schedule_daily_time"),
        "keywords": settings.get("schedule_keywords"),
        "last_run": settings.get("schedule_last_run"),
        "next_run": settings.get("schedule_next_run"),
        "running": _running,
        "jobs": store.list_crawl_jobs(40),
        "user_count": len(store.list_active_users()),
    }
