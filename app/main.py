from __future__ import annotations

import json
import time
from datetime import datetime
from pathlib import Path

from contextlib import asynccontextmanager

from fastapi import FastAPI, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import auth, scheduler, store, trends
from .agent import run_session
from .logutil import get_logger, setup_logging
from .notify import send_email

ROOT = Path(__file__).resolve().parent.parent
STATIC = ROOT / "static"
WEB_DIST = ROOT / "web" / "dist"
FRONTEND = WEB_DIST if (WEB_DIST / "index.html").exists() else STATIC
ASSET_DIR = WEB_DIST / "assets" if FRONTEND == WEB_DIST else STATIC
AVATAR_DIR = ROOT / "data" / "avatars"
AVATAR_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
AVATAR_EXTS = {".jpg": ".jpg", ".jpeg": ".jpg", ".png": ".png", ".webp": ".webp"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    setup_logging()
    store.init_db()
    AVATAR_DIR.mkdir(parents=True, exist_ok=True)
    scheduler.start()
    get_logger().info("服务已启动  http://127.0.0.1:8000/")
    yield
    scheduler.stop()


app = FastAPI(title="智讯雷达 - AI 热点信息监测系统", lifespan=lifespan)
app.mount("/assets", StaticFiles(directory=ASSET_DIR), name="assets")
AVATAR_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/avatars", StaticFiles(directory=AVATAR_DIR), name="avatars")


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    session_id: int | None = None


class SessionCreateRequest(BaseModel):
    user_goal: str = Field(default="新会话", min_length=1, max_length=500)
    keyword: str | None = Field(default=None, max_length=80)
    user_id: int | None = None


class SessionUpdateRequest(BaseModel):
    user_goal: str | None = Field(default=None, max_length=500)
    keyword: str | None = Field(default=None, max_length=80)
    status: str | None = None


class TaskRequest(BaseModel):
    keyword: str = Field(min_length=1, max_length=80)
    session_id: int | None = None


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=40)
    password: str = Field(min_length=1, max_length=80)


class UserSettingsRequest(BaseModel):
    display_name: str | None = None
    schedule_keywords: str | None = None
    schedule_enabled: bool | None = None
    schedule_mode: str | None = None
    schedule_interval_minutes: int | None = None
    schedule_daily_time: str | None = None
    notify_enabled: bool | None = None
    notify_email: str | None = None
    notify_min_importance: str | None = None


class MailRecordDeleteRequest(BaseModel):
    record_ids: list[int] = Field(default_factory=list)


class MailEmailRequest(BaseModel):
    email: str = Field(min_length=3, max_length=120)
    remark: str | None = Field(default="", max_length=80)
    smtp_host: str = Field(min_length=1, max_length=120)
    smtp_port: int = Field(default=465, ge=1, le=65535)
    smtp_user: str = Field(min_length=1, max_length=120)
    smtp_password: str | None = Field(default="", max_length=200)
    smtp_from: str | None = Field(default="", max_length=120)
    smtp_ssl: bool = True


class MailEmailDeleteRequest(BaseModel):
    ids: list[int] = Field(default_factory=list)


class SettingsRequest(BaseModel):
    smtp_host: str | None = None
    smtp_port: int | None = None
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None
    smtp_ssl: bool | None = None
    notify_email: str | None = None


class ScheduleRequest(BaseModel):
    schedule_enabled: bool | None = None


class ScheduleRunRequest(BaseModel):
    user_ids: list[int] = Field(default_factory=list)


class UserCreateRequest(BaseModel):
    username: str = Field(min_length=2, max_length=40)
    password: str = Field(min_length=4, max_length=80)
    display_name: str = Field(min_length=1, max_length=40)
    role: str = "user"


class UserUpdateRequest(BaseModel):
    display_name: str | None = None
    role: str | None = None
    status: str | None = None
    password: str | None = None
    schedule_keywords: str | None = None
    notify_email: str | None = None
    notify_enabled: bool | None = None
    email_notifications_enabled: bool | None = None
    notify_min_importance: str | None = None


def _normalize_emails(raw: str | None) -> str:
    emails: list[str] = []
    for part in (raw or "").replace("，", ",").replace("；", ",").replace(";", ",").split(","):
        email = part.strip()
        if not email:
            continue
        if "@" not in email or "." not in email.split("@")[-1]:
            raise HTTPException(status_code=400, detail=f"邮箱格式无效：{email}")
        if email not in emails:
            emails.append(email)
    joined = ",".join(emails)
    if len(joined) > 300:
        raise HTTPException(status_code=400, detail="接收邮箱总长度过长")
    return joined


def _normalize_keywords(raw: str | None) -> str:
    keywords = ",".join(
        part.strip()
        for part in (raw or "").replace("，", ",").split(",")
        if part.strip()
    )
    if len(keywords) > 200:
        raise HTTPException(status_code=400, detail="主题总长度过长")
    return keywords or store.DEFAULT_USER_SETTINGS["schedule_keywords"]


def _page_user(request: Request) -> dict | None:
    user = auth.get_current_user(request)
    if not user or user.get("status") != "active":
        return None
    return user


@app.get("/login")
def login_page(request: Request):
    user = _page_user(request)
    if user:
        return RedirectResponse("/admin" if user.get("role") == "admin" else "/")
    return FileResponse(FRONTEND / "login.html", headers={"Cache-Control": "no-store"})


@app.get("/")
def index(request: Request):
    if not _page_user(request):
        return RedirectResponse("/login")
    return FileResponse(FRONTEND / "index.html", headers={"Cache-Control": "no-store"})


@app.get("/admin")
def admin(request: Request):
    user = _page_user(request)
    if not user:
        return RedirectResponse("/login")
    if user.get("role") != "admin":
        return RedirectResponse("/")
    return FileResponse(FRONTEND / "admin.html", headers={"Cache-Control": "no-store"})


@app.post("/api/login")
def login(body: LoginRequest, response: Response) -> dict:
    user = store.get_user_by_username(body.username.strip())
    if not user or not auth.verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="用户名或密码错误")
    if user.get("status") != "active":
        raise HTTPException(status_code=403, detail="账号已停用")
    token = store.create_auth_token(user["id"])
    auth.set_login_cookie(response, token)
    return {"user": auth.public_user(user)}


@app.post("/api/logout")
def logout(request: Request, response: Response) -> dict:
    token = request.cookies.get(auth.COOKIE_NAME)
    if token:
        store.delete_auth_token(token)
    auth.clear_login_cookie(response)
    return {"ok": True}


@app.get("/api/me")
def me(request: Request) -> dict:
    user = auth.require_user(request)
    return {"user": auth.public_user(user), "settings": store.public_user_settings(user["id"])}


@app.post("/api/me/avatar")
async def upload_avatar(request: Request, file: UploadFile = File(...)) -> dict:
    user = auth.require_user(request)
    ext = AVATAR_TYPES.get(file.content_type or "")
    if not ext:
        suffix = Path(file.filename or "").suffix.lower()
        ext = AVATAR_EXTS.get(suffix)
    if not ext:
        raise HTTPException(status_code=400, detail="头像仅支持 JPG / PNG / WEBP")
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="头像文件为空")
    if len(content) > 1024 * 1024:
        raise HTTPException(status_code=400, detail="头像大小不能超过 1MB")
    AVATAR_DIR.mkdir(parents=True, exist_ok=True)
    for old in AVATAR_DIR.glob(f"{user['id']}.*"):
        old.unlink(missing_ok=True)
    filename = f"{user['id']}{ext}"
    (AVATAR_DIR / filename).write_bytes(content)
    avatar = f"/avatars/{filename}?v={int(time.time())}"
    store.update_user(user["id"], avatar=avatar)
    updated = store.get_user(user["id"]) or user
    return {"user": auth.public_user(updated)}


@app.put("/api/me/settings")
def put_my_settings(body: UserSettingsRequest, request: Request) -> dict:
    user = auth.require_user(request)
    payload = body.model_dump()
    if payload.get("notify_enabled") is not None:
        payload["notify_enabled"] = "true" if payload["notify_enabled"] else "false"
    if payload.get("schedule_keywords") is not None:
        payload["schedule_keywords"] = _normalize_keywords(payload["schedule_keywords"])
    schedule_fields = {
        "schedule_enabled",
        "schedule_mode",
        "schedule_interval_minutes",
        "schedule_daily_time",
    }
    if any(payload.get(key) is not None for key in schedule_fields):
        current = store.get_user_schedule(user["id"])
        mode = payload.get("schedule_mode") or current.get("mode") or "interval"
        if mode not in {"interval", "daily"}:
            raise HTTPException(status_code=400, detail="抓取模式仅支持固定间隔或每日定时")
        interval = payload.get("schedule_interval_minutes")
        if interval is None:
            interval = int(current.get("interval_minutes") or 30)
        if not store.SCHEDULE_MIN_INTERVAL_MINUTES <= interval <= store.SCHEDULE_MAX_INTERVAL_MINUTES:
            raise HTTPException(
                status_code=400,
                detail=(
                    "抓取间隔必须在 "
                    f"{store.SCHEDULE_MIN_INTERVAL_MINUTES} 到 "
                    f"{store.SCHEDULE_MAX_INTERVAL_MINUTES} 分钟之间"
                ),
            )
        daily_time = payload.get("schedule_daily_time") or current.get("daily_time") or "09:00"
        try:
            parsed_time = datetime.strptime(daily_time, "%H:%M")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="每日抓取时间必须使用 HH:MM 格式") from exc
        if parsed_time.strftime("%H:%M") != daily_time:
            raise HTTPException(status_code=400, detail="每日抓取时间必须使用 HH:MM 格式")
        if payload.get("schedule_enabled") is not None:
            payload["schedule_enabled"] = "true" if payload["schedule_enabled"] else "false"
        if payload.get("schedule_mode") is not None:
            payload["schedule_mode"] = mode
        if payload.get("schedule_interval_minutes") is not None:
            payload["schedule_interval_minutes"] = interval
        if payload.get("schedule_daily_time") is not None:
            payload["schedule_daily_time"] = daily_time
    if payload.get("notify_min_importance") and payload["notify_min_importance"] not in {"urgent", "high", "medium"}:
        raise HTTPException(status_code=400, detail="通知门槛无效")
    if payload.get("notify_email") is not None:
        payload["notify_email"] = _normalize_emails(payload["notify_email"])
    display_name = (payload.pop("display_name", None) or "").strip()
    if display_name:
        store.update_user(user["id"], display_name=display_name)
    store.update_user_settings(user["id"], payload)
    if any(payload.get(key) is not None for key in schedule_fields):
        scheduler.refresh_user_next_run(user["id"])
    return store.public_user_settings(user["id"])


@app.get("/api/trends")
def recent_trends(request: Request) -> dict:
    user = auth.require_user(request)
    items = store.list_trends(user["id"])
    return {
        "items": trends.ranked_alerts(items),
        "observations": [item for item in items if item["history"][-1]["status"] != "rising"],
        "rules": trends.rules(),
        "examples": trends.ranked_alerts(trends.examples()),
    }


@app.get("/api/overview")
def overview(request: Request) -> dict:
    user = auth.require_user(request)
    user_id = user["id"]
    return {
        "user": auth.public_user(user),
        "sessions": store.list_sessions(user_id),
        "tasks": store.list_tasks(user_id),
        "reports": store.list_reports(user_id),
        "briefings": store.list_topic_briefings(7, user_id),
        "memories": store.list_memories(),
        "hotspots": store.list_hotspots(user_id),
        "notifications": store.list_notifications(user_id),
        "mail_deliveries": store.list_mail_deliveries(user_id),
        "mail_emails": store.list_user_emails(user_id),
        "settings": store.public_user_settings(user_id),
    }


@app.post("/api/me/mail-deliveries/delete")
def delete_my_mail_deliveries(body: MailRecordDeleteRequest, request: Request) -> dict:
    user = auth.require_user(request)
    deleted = store.delete_mail_records(user["id"], body.record_ids)
    return {"ok": True, "deleted": deleted}


def _normalize_mail_email(body: MailEmailRequest, require_password: bool) -> dict:
    email = _normalize_emails(body.email)
    if not email or "," in email:
        raise HTTPException(status_code=400, detail="请填写一个有效邮箱")
    password = (body.smtp_password or "").strip()
    if require_password and not password:
        raise HTTPException(status_code=400, detail="请填写邮箱授权码")
    return {
        "email": email,
        "remark": (body.remark or "").strip(),
        "smtp_host": body.smtp_host.strip(),
        "smtp_port": body.smtp_port,
        "smtp_user": body.smtp_user.strip(),
        "smtp_password": password,
        "smtp_from": (body.smtp_from or email).strip(),
        "smtp_ssl": body.smtp_ssl,
    }


@app.post("/api/me/mail-emails")
def create_my_mail_email(body: MailEmailRequest, request: Request) -> dict:
    user = auth.require_user(request)
    try:
        return store.create_user_email(user["id"], _normalize_mail_email(body, True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.put("/api/me/mail-emails/{email_id}")
def update_my_mail_email(email_id: int, body: MailEmailRequest, request: Request) -> dict:
    user = auth.require_user(request)
    if not store.get_user_email(user["id"], email_id):
        raise HTTPException(status_code=404, detail="邮箱配置不存在")
    try:
        return store.update_user_email(user["id"], email_id, _normalize_mail_email(body, False))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/me/mail-emails/delete")
def delete_my_mail_emails(body: MailEmailDeleteRequest, request: Request) -> dict:
    user = auth.require_user(request)
    deleted = store.delete_user_emails(user["id"], body.ids)
    return {"ok": True, "deleted": deleted}


@app.post("/api/me/mail-emails/{email_id}/test")
def test_my_mail_email(email_id: int, request: Request) -> dict:
    user = auth.require_user(request)
    item = store.get_user_email(user["id"], email_id, include_secret=True)
    if not item:
        raise HTTPException(status_code=404, detail="邮箱配置不存在")
    settings = {
        "notify_email": item.get("email") or "",
        "smtp_host": item.get("smtp_host") or "",
        "smtp_port": str(item.get("smtp_port") or 465),
        "smtp_user": item.get("smtp_user") or "",
        "smtp_password": item.get("smtp_password") or "",
        "smtp_from": item.get("smtp_from") or item.get("email") or "",
        "smtp_ssl": "true" if item.get("smtp_ssl") else "false",
    }
    result = send_email(settings, "【热点通知】测试邮件", "这是一封测试邮件。如果你收到了，说明该邮箱已成功链接。")
    store.create_notification(
        title="测试邮件",
        content=result["message"] if result.get("ok") else f"{result['message']}；收件人：{item.get('email')}",
        channel="email",
        status=result["status"],
        user_id=user["id"],
        topic="测试邮件",
    )
    return result


def _apply_session_update(session_id: int, body: SessionUpdateRequest) -> dict:
    fields = {}
    if body.user_goal is not None:
        goal = body.user_goal.strip()
        if not goal:
            raise HTTPException(status_code=400, detail="会话标题不能为空")
        fields["user_goal"] = goal
    if body.keyword is not None:
        fields["keyword"] = body.keyword.strip() or None
    if body.status is not None:
        if body.status not in {"running", "done", "failed"}:
            raise HTTPException(status_code=400, detail="会话状态无效")
        fields["status"] = body.status
    if fields:
        store.update_session(session_id, **fields)
    return {"session": store.get_session_detail(session_id)}


def _require_session_access(session_id: int, user: dict) -> dict:
    detail = store.get_session_detail(session_id)
    if not detail:
        raise HTTPException(status_code=404, detail="会话不存在")
    owner_id = detail["session"].get("user_id")
    if user.get("role") != "admin" and owner_id != user["id"]:
        raise HTTPException(status_code=403, detail="无权操作该会话")
    return detail


@app.get("/api/sessions")
def list_my_sessions(request: Request) -> dict:
    user = auth.require_user(request)
    if user.get("role") == "admin":
        return {"sessions": store.list_sessions()}
    return {"sessions": store.list_sessions(user["id"])}


@app.post("/api/sessions")
def create_my_session(body: SessionCreateRequest, request: Request) -> dict:
    user = auth.require_user(request)
    owner_id = user["id"]
    if body.user_id and user.get("role") == "admin":
        target = store.get_user(body.user_id)
        if not target:
            raise HTTPException(status_code=404, detail="用户不存在")
        owner_id = body.user_id
    session_id = store.create_session(body.user_goal.strip() or "新会话", owner_id, status="done")
    if body.keyword:
        store.update_session(session_id, keyword=body.keyword.strip())
    return {"session": store.get_session_detail(session_id)}


@app.get("/api/sessions/{session_id}")
def session_detail(session_id: int, request: Request) -> dict:
    user = auth.require_user(request)
    return _require_session_access(session_id, user)


@app.put("/api/sessions/{session_id}")
def update_my_session(session_id: int, body: SessionUpdateRequest, request: Request) -> dict:
    user = auth.require_user(request)
    _require_session_access(session_id, user)
    return _apply_session_update(session_id, body)


@app.delete("/api/sessions/{session_id}")
def delete_my_session(session_id: int, request: Request) -> dict:
    user = auth.require_user(request)
    _require_session_access(session_id, user)
    store.delete_session(session_id)
    return {"ok": True}


@app.post("/api/tasks")
def create_task(body: TaskRequest, request: Request) -> dict:
    user = auth.require_user(request)
    return store.create_task(body.keyword.strip(), body.session_id, user["id"])


@app.post("/api/notifications/{notify_id}/read")
def read_notification(notify_id: int, request: Request) -> dict:
    user = auth.require_user(request)
    item = store.get_notification(notify_id)
    if not item:
        raise HTTPException(status_code=404, detail="通知不存在")
    if user.get("role") != "admin" and item.get("user_id") != user["id"]:
        raise HTTPException(status_code=403, detail="无权操作该通知")
    store.mark_notification_read(notify_id)
    return {"ok": True}


@app.post("/api/chat")
async def chat(body: ChatRequest, request: Request) -> StreamingResponse:
    user = auth.require_user(request)
    message = body.message.strip()
    if body.session_id:
        detail = store.get_session_detail(body.session_id)
        if not detail:
            raise HTTPException(status_code=404, detail="会话不存在")
        if detail["session"].get("user_id") != user["id"]:
            raise HTTPException(status_code=403, detail="无权继续该会话")
        session_id = body.session_id
        store.update_session(session_id, status="running")
    else:
        session_id = store.create_session(message, user["id"])

    async def event_stream():
        yield f"data: {json.dumps({'type': 'session', 'session_id': session_id}, ensure_ascii=False)}\n\n"
        async for event in run_session(session_id, message):
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/admin/overview")
def admin_overview(request: Request) -> dict:
    auth.require_admin(request)
    return {
        "users": store.list_users(),
        "sessions": store.list_sessions(),
        "notifications": store.list_notifications(),
        "settings": store.public_settings(),
        "schedule": scheduler.status(),
    }


@app.get("/api/settings")
def get_settings(request: Request) -> dict:
    auth.require_admin(request)
    return store.public_settings()


@app.put("/api/settings")
def put_settings(body: SettingsRequest, request: Request) -> dict:
    auth.require_admin(request)
    payload = body.model_dump()
    if payload.get("smtp_ssl") is not None:
        payload["smtp_ssl"] = "true" if payload["smtp_ssl"] else "false"
    store.update_settings(payload)
    return store.public_settings()


@app.post("/api/settings/test-email")
def test_email(request: Request) -> dict:
    admin_user = auth.require_admin(request)
    settings = store.get_settings()
    if not (settings.get("notify_email") or "").strip():
        settings["notify_email"] = store.get_user_settings(admin_user["id"]).get("notify_email") or ""
    result = send_email(
        settings,
        "【热点通知】测试邮件",
        "这是一封测试邮件。如果你收到了，说明通知邮箱配置可用。",
    )
    store.create_notification(
        title="测试邮件",
        content=result["message"],
        channel="email",
        status=result["status"],
        user_id=admin_user["id"],
    )
    return result


@app.get("/api/schedule")
def get_schedule(request: Request) -> dict:
    auth.require_admin(request)
    return scheduler.status()


@app.put("/api/schedule")
def put_schedule(body: ScheduleRequest, request: Request) -> dict:
    auth.require_admin(request)
    payload = body.model_dump()
    if payload.get("schedule_enabled") is not None:
        payload["schedule_enabled"] = "true" if payload["schedule_enabled"] else "false"
    store.update_settings(payload)
    if payload.get("schedule_enabled") == "true":
        scheduler.refresh_all_user_next_runs(reset=True)
    return scheduler.status()


@app.post("/api/schedule/run")
async def run_schedule(body: ScheduleRunRequest, request: Request) -> dict:
    auth.require_admin(request)
    user_ids = []
    for raw in body.user_ids:
        try:
            user_id = int(raw)
        except (TypeError, ValueError):
            continue
        if user_id not in user_ids:
            user_ids.append(user_id)
    if not user_ids:
        raise HTTPException(status_code=400, detail="请选择要抓取的用户")
    result = await scheduler.run_once("manual", user_ids)
    if not result.get("ok") and result.get("message") == "已有抓取任务正在执行":
        raise HTTPException(status_code=409, detail=result["message"])
    if not result.get("ok") and result.get("message") == "没有可抓取的启用用户":
        raise HTTPException(status_code=400, detail="所选用户未启用或不存在")
    return {**result, "schedule": scheduler.status()}


@app.get("/api/admin/users")
def admin_users(request: Request) -> dict:
    auth.require_admin(request)
    return {"users": store.list_users()}


@app.get("/api/admin/users/{user_id}")
def admin_user_detail(user_id: int, request: Request) -> dict:
    auth.require_admin(request)
    target = store.get_user(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="用户不存在")
    public = auth.public_user(target)
    public.update(store.public_user_settings(user_id))
    public["session_count"] = len(store.list_sessions(user_id))
    return {"user": public}


@app.get("/api/admin/users/{user_id}/data/count")
def admin_user_activity_count(user_id: int, request: Request) -> dict:
    auth.require_admin(request)
    if not store.get_user(user_id):
        raise HTTPException(status_code=404, detail="用户不存在")
    return {"counts": store.count_user_activity_data(user_id)}


@app.delete("/api/admin/users/{user_id}/data")
def admin_clear_user_activity(user_id: int, request: Request) -> dict:
    auth.require_admin(request)
    if not store.get_user(user_id):
        raise HTTPException(status_code=404, detail="用户不存在")
    try:
        deleted = store.clear_user_activity_data(user_id)
    except store.UserActivityInProgressError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"ok": True, "deleted": deleted}


@app.post("/api/admin/users")
def admin_create_user(body: UserCreateRequest, request: Request) -> dict:
    auth.require_admin(request)
    username = body.username.strip()
    if store.get_user_by_username(username):
        raise HTTPException(status_code=400, detail="用户名已存在")
    role = body.role if body.role in {"admin", "user"} else "user"
    user = store.create_user(username, auth.hash_password(body.password), body.display_name.strip(), role)
    return {"user": auth.public_user(user)}


@app.put("/api/admin/users/{user_id}")
def admin_update_user(user_id: int, body: UserUpdateRequest, request: Request) -> dict:
    current = auth.require_admin(request)
    target = store.get_user(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="用户不存在")
    if body.role and body.role not in {"admin", "user"}:
        raise HTTPException(status_code=400, detail="角色无效")
    if body.status and body.status not in {"active", "disabled"}:
        raise HTTPException(status_code=400, detail="状态无效")
    if user_id == current["id"] and body.status == "disabled":
        raise HTTPException(status_code=400, detail="不能停用当前登录的管理员")
    fields = {
        "display_name": body.display_name.strip() if body.display_name else None,
        "role": body.role,
        "status": body.status,
        "password_hash": auth.hash_password(body.password) if body.password else None,
        "email_notifications_enabled": (
            1 if body.email_notifications_enabled else 0
        ) if body.email_notifications_enabled is not None else None,
    }
    store.update_user(user_id, **fields)
    if body.status == "disabled":
        store.delete_user_tokens(user_id)
    settings_payload = {}
    if body.schedule_keywords is not None:
        settings_payload["schedule_keywords"] = _normalize_keywords(body.schedule_keywords)
    if body.notify_email is not None:
        settings_payload["notify_email"] = _normalize_emails(body.notify_email)
    if body.notify_enabled is not None:
        settings_payload["notify_enabled"] = "true" if body.notify_enabled else "false"
    if body.notify_min_importance is not None:
        settings_payload["notify_min_importance"] = body.notify_min_importance
    if settings_payload:
        store.update_user_settings(user_id, settings_payload)
    user = store.get_user(user_id) or target
    public = auth.public_user(user)
    public.update(store.public_user_settings(user_id))
    public["session_count"] = len(store.list_sessions(user_id))
    return {"user": public}


@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(user_id: int, request: Request) -> dict:
    current = auth.require_admin(request)
    target = store.get_user(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="用户不存在")
    if user_id == current["id"]:
        raise HTTPException(status_code=400, detail="不能删除当前登录的管理员")
    store.delete_user(user_id)
    return {"ok": True}


@app.get("/api/admin/sessions")
def admin_sessions(request: Request, user_id: int | None = None) -> dict:
    auth.require_admin(request)
    return {"sessions": store.list_sessions(user_id)}


@app.post("/api/admin/sessions")
def admin_create_session(body: SessionCreateRequest, request: Request) -> dict:
    auth.require_admin(request)
    if not body.user_id:
        raise HTTPException(status_code=400, detail="请选择会话所属用户")
    target = store.get_user(body.user_id)
    if not target:
        raise HTTPException(status_code=404, detail="用户不存在")
    session_id = store.create_session(body.user_goal.strip() or "新会话", body.user_id, status="done")
    if body.keyword:
        store.update_session(session_id, keyword=body.keyword.strip())
    return {"session": store.get_session_detail(session_id)}


@app.get("/api/admin/sessions/{session_id}")
def admin_session_detail(session_id: int, request: Request) -> dict:
    auth.require_admin(request)
    detail = store.get_session_detail(session_id)
    if not detail:
        raise HTTPException(status_code=404, detail="会话不存在")
    return detail


@app.put("/api/admin/sessions/{session_id}")
def admin_update_session(session_id: int, body: SessionUpdateRequest, request: Request) -> dict:
    auth.require_admin(request)
    if not store.get_session_detail(session_id):
        raise HTTPException(status_code=404, detail="会话不存在")
    return _apply_session_update(session_id, body)


@app.delete("/api/admin/sessions/{session_id}")
def admin_delete_session(session_id: int, request: Request) -> dict:
    auth.require_admin(request)
    if not store.delete_session(session_id):
        raise HTTPException(status_code=404, detail="会话不存在")
    return {"ok": True}
