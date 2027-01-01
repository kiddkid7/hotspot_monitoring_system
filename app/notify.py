from __future__ import annotations

import smtplib
from email.message import EmailMessage
from typing import Any

from . import store
IMPORTANCE_RANK = {"urgent": 0, "high": 1, "medium": 2, "low": 3}


def _enabled(settings: dict[str, str]) -> bool:
    return settings.get("notify_enabled", "false").lower() == "true"


def important_hotspots(items: list[dict[str, Any]], min_importance: str) -> list[dict[str, Any]]:
    threshold = IMPORTANCE_RANK.get(min_importance, 1)
    kept = []
    for item in items:
        rank = IMPORTANCE_RANK.get(item.get("importance", "medium"), 2)
        if rank <= threshold:
            kept.append(item)
    return kept


def build_email_body(
    keyword: str,
    items: list[dict[str, Any]],
    summary: str = "",
    suggestion: str = "",
) -> str:
    lines = [f"监测主题：{keyword}", f"重要热点：{len(items)} 条", ""]
    if summary:
        lines.extend(["总述：", summary, ""])
    for item in items:
        source = item.get("publisher_label") or item.get("publisher") or "未知来源"
        heat = int(item.get("engagement_score") or 0)
        heat_text = f"  热度：{heat}" if heat > 0 else ""
        lines.append(f"- [{item.get('importance', '')}] {item.get('title', '')}")
        lines.append(f"  摘要：{item.get('summary') or item.get('content') or ''}")
        lines.append(f"  来源：{source}{heat_text}  链接：{item.get('url', '')}")
        lines.append("")
    if suggestion:
        lines.extend(["建议：", suggestion])
    return "\n".join(lines)


def parse_emails(raw: str | None) -> list[str]:
    emails: list[str] = []
    for part in (raw or "").replace("，", ",").replace("；", ",").replace(";", ",").split(","):
        email = part.strip()
        if email and email not in emails:
            emails.append(email)
    return emails


def send_email(settings: dict[str, str], subject: str, body: str) -> dict[str, Any]:
    recipients = parse_emails(settings.get("notify_email"))
    host = (settings.get("smtp_host") or "").strip()
    user = (settings.get("smtp_user") or "").strip()
    password = settings.get("smtp_password") or ""
    sender = (settings.get("smtp_from") or user or (recipients[0] if recipients else "")).strip()
    port = int(settings.get("smtp_port") or 465)
    use_ssl = (settings.get("smtp_ssl") or "true").lower() == "true"

    if not recipients:
        return {"ok": False, "status": "skipped", "message": "未配置接收邮箱"}
    if not host or not user or not password:
        return {"ok": False, "status": "skipped", "message": "SMTP 配置不完整，已保留站内通知"}

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = ", ".join(recipients)
    message.set_content(body)

    try:
        if use_ssl:
            with smtplib.SMTP_SSL(host, port, timeout=12) as smtp:
                smtp.login(user, password)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(host, port, timeout=12) as smtp:
                smtp.starttls()
                smtp.login(user, password)
                smtp.send_message(message)
        return {"ok": True, "status": "sent", "message": f"已发送到 {', '.join(recipients)}"}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "status": "failed", "message": str(exc)}


def notify_hotspots(
    keyword: str,
    items: list[dict[str, Any]],
    session_id: int | None = None,
    summary: str = "",
    suggestion: str = "",
    user_id: int | None = None,
) -> dict[str, Any] | None:
    if user_id is None and session_id:
        session = store.query("SELECT user_id FROM sessions WHERE id = ?", (session_id,))
        user_id = session[0]["user_id"] if session else None
    settings = store.mail_send_settings(user_id) if user_id else store.get_settings()
    if not _enabled(settings):
        return None

    targets = important_hotspots(items, settings.get("notify_min_importance", "high"))
    if not targets:
        return None

    title = f"发现 {len(targets)} 条重要热点：{keyword}"
    body = build_email_body(keyword, targets, summary, suggestion)
    inbox = store.create_notification(
        title=title,
        content=body,
        channel="inbox",
        status="unread",
        session_id=session_id,
        topic=keyword,
        summary=summary,
        suggestion=suggestion,
        user_id=user_id,
    )

    recipients = parse_emails(settings.get("notify_email"))
    email_notifications_enabled = settings.get("email_notifications_enabled", "true").lower() == "true"
    if not email_notifications_enabled:
        email_result = {"ok": False, "status": "skipped", "message": "管理员已禁用该用户的邮件通知"}
    elif recipients:
        email_result = send_email(settings, f"【热点通知】{keyword}", body)
    else:
        email_result = {"ok": False, "status": "skipped", "message": "未配置接收邮箱"}
    email_content = email_result["message"]
    if recipients and "收件人：" not in email_content and not email_content.startswith("已发送到 "):
        email_content = f"{email_content}；收件人：{', '.join(recipients)}"
    store.create_notification(
        title=title,
        content=email_content,
        channel="email",
        status=email_result["status"],
        session_id=session_id,
        topic=keyword,
        summary=summary,
        suggestion=suggestion,
        user_id=user_id,
    )

    return {"inbox": inbox, "email": email_result, "count": len(targets)}
