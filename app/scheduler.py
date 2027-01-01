from __future__ import annotations

import asyncio
from datetime import datetime, timedelta

from . import store
from .crawl import run_scheduled_crawl, run_user_crawl
from .logutil import get_logger

logger = get_logger()

_task: asyncio.Task | None = None
_lock = asyncio.Lock()
_running = False


def compute_next_run(interval_minutes: int, from_time: datetime | None = None) -> str:
    base = from_time or datetime.now()
    minutes = min(
        store.SCHEDULE_MAX_INTERVAL_MINUTES,
        max(store.SCHEDULE_MIN_INTERVAL_MINUTES, int(interval_minutes or 30)),
    )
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


def compute_next_user_run(
    schedule: dict,
    from_time: datetime | None = None,
) -> str | None:
    if str(schedule.get("enabled", "false")).lower() not in {"true", "1"}:
        return None
    mode = schedule.get("mode") or "interval"
    if mode == "interval":
        return compute_next_run(int(schedule.get("interval_minutes") or 30), from_time)
    if mode == "daily":
        return compute_next_daily_run(schedule.get("daily_time") or "09:00", from_time)
    raise ValueError(f"不支持的定时抓取模式：{mode}")


def refresh_user_next_run(user_id: int, from_time: datetime | None = None) -> str:
    schedule = store.get_user_schedule(user_id)
    next_run = compute_next_user_run(schedule, from_time)
    store.set_user_schedule_times(user_id, next_run)
    return next_run or ""


def refresh_all_user_next_runs(
    from_time: datetime | None = None,
    reset: bool = False,
) -> None:
    base = from_time or datetime.now()
    for schedule in store.list_active_user_schedules():
        if str(schedule.get("enabled", "false")).lower() not in {"true", "1"}:
            continue
        if not reset and schedule.get("next_run"):
            continue
        next_run = compute_next_user_run(schedule, base)
        store.set_user_schedule_times(int(schedule["user_id"]), next_run)


def _record_user_runs(users: list[dict], run_time: str) -> None:
    for user in users:
        schedule = store.get_user_schedule(int(user["id"]))
        next_run = compute_next_user_run(schedule, datetime.now())
        store.set_user_schedule_times(int(user["id"]), next_run, run_time)


async def _run_due_user(user: dict) -> dict:
    global _running
    async with _lock:
        if _running:
            return {"ok": False, "message": "已有抓取任务正在执行"}
        _running = True
    try:
        result = await run_user_crawl(user, "schedule")
        run_time = store.now_text()
        schedule = store.get_user_schedule(int(user["id"]))
        next_run = compute_next_user_run(schedule, datetime.now())
        store.set_user_schedule_times(int(user["id"]), next_run, run_time)
        store.update_settings({"schedule_last_run": run_time})
        return result
    finally:
        _running = False


async def run_once(trigger_type: str = "manual", user_ids: list[int] | None = None) -> dict:
    global _running
    async with _lock:
        if _running:
            return {"ok": False, "message": "已有抓取任务正在执行"}
        _running = True
    try:
        logger.info("[调度] 开始执行抓取  trigger=%s", trigger_type)
        result = await run_scheduled_crawl(trigger_type, user_ids)
        logger.info("[调度] 抓取结束  %s", result.get("message") or "")
        targets = store.list_active_users()
        if user_ids is not None:
            wanted = {int(user_id) for user_id in user_ids}
            targets = [user for user in targets if int(user["id"]) in wanted]
        _record_user_runs(targets, store.now_text())
        return result
    finally:
        _running = False


async def _loop() -> None:
    while True:
        try:
            settings = store.get_settings()
            enabled = str(settings.get("schedule_enabled", "false")).lower() == "true"
            if enabled and not _running:
                due_users = store.list_due_scheduled_users()
                if due_users:
                    await _run_due_user(due_users[0])
        except Exception as exc:  # noqa: BLE001
            logger.info("[调度] 循环异常：%s", exc)
        await asyncio.sleep(15)


def start() -> None:
    global _task
    refresh_all_user_next_runs()
    if _task is None or _task.done():
        _task = asyncio.create_task(_loop())


def stop() -> None:
    global _task
    if _task and not _task.done():
        _task.cancel()
    _task = None


def status() -> dict:
    settings = store.public_settings()
    schedules = store.list_active_user_schedules()
    enabled_schedules = [
        item
        for item in schedules
        if str(item.get("enabled", "false")).lower() in {"true", "1"}
    ]
    next_runs = [item["next_run"] for item in enabled_schedules if item.get("next_run")]
    next_run = min(next_runs) if next_runs and settings.get("schedule_enabled") else ""
    return {
        "enabled": bool(settings.get("schedule_enabled")),
        "min_interval_minutes": store.SCHEDULE_MIN_INTERVAL_MINUTES,
        "max_interval_minutes": store.SCHEDULE_MAX_INTERVAL_MINUTES,
        "last_run": settings.get("schedule_last_run"),
        "next_run": next_run,
        "running": _running,
        "jobs": store.list_crawl_jobs(40),
        "user_count": len(schedules),
        "scheduled_user_count": len(enabled_schedules),
    }
