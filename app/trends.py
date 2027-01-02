"""Comment velocities, in comments per hour. Replay uses the same detector as crawls."""
from datetime import datetime, timedelta
from typing import Any

ALPHA = 0.3
MIN_HISTORY = 3
MIN_GAIN = 5
MIN_RATE = 5
FACTOR = 2
HISTORY_SIZE = 12


def observe(history: list[dict[str, Any]], at: datetime, count: int) -> list[dict[str, Any]]:
    """Compare to the *previous* EWMA, then update it for the next observation."""
    point = {
        "time": at.isoformat(timespec="seconds"), "count": count, "rate": None,
        "baseline": None, "ewma": None, "gain": None, "status": "pending",
    }
    if not history:
        return [point]
    last = history[-1]
    gap = at - datetime.fromisoformat(last["time"])
    if gap < timedelta(minutes=1):
        return history
    if gap > timedelta(hours=36) or count < last["count"]:
        # A counter reset or a long gap is not a period of zero growth.
        return [point]

    gain = count - last["count"]
    rate = gain * 3600 / gap.total_seconds()
    baseline = last["ewma"]
    point.update(
        rate=rate, gain=gain, baseline=baseline,
        ewma=rate if baseline is None else ALPHA * rate + (1 - ALPHA) * baseline,
    )
    if len(history) >= MIN_HISTORY + 1:
        rising = gain >= MIN_GAIN and rate >= max(MIN_RATE, FACTOR * baseline)
        point["status"] = "rising" if rising else "steady"
    return [*history, point][-HISTORY_SIZE:]


def ranked_alerts(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    alerts = []
    for item in items:
        last = item["history"][-1]
        if last["status"] != "rising":
            continue
        ratio = last["rate"] / last["baseline"] if last["baseline"] else None
        alerts.append({**item, "ratio": ratio})
    # A zero baseline has no meaningful multiplier. Rank those by rate, after comparable items.
    return sorted(alerts, key=lambda a: (a["ratio"] or 0, a["history"][-1]["rate"]), reverse=True)


def examples() -> list[dict[str, Any]]:
    scenarios = [
        ("新一代开源大模型发布，社区讨论加速", "hackernews", [20, 30, 42, 53, 63, 76, 126]),
        ("多模态模型实时语音交互实测", "bilibili", [15, 21, 25, 32, 39, 47, 89]),
        ("编程智能体完成跨文件重构", "hackernews", [12, 20, 30, 35, 43, 55, 90]),
        ("端侧模型在手机上的推理速度对比", "bilibili", [32, 42, 57, 68, 83, 95, 132]),
        ("长上下文检索能力评测", "bilibili", [21, 27, 36, 48, 55, 62, 84]),
        ("低成本训练方法开源", "hackernews", [10, 17, 25, 33, 42, 54, 76]),
        ("机器人学习新动作的演示视频", "bilibili", [11, 25, 37, 55, 64, 79, 108]),
    ]
    result = []
    for title, platform, counts in scenarios:
        history = []
        for hour, count in enumerate(counts):
            history = observe(history, datetime(2026, 1, 1, 8 + hour), count)
        result.append({"title": title, "platform": platform, "history": history})
    return result


def rules() -> dict[str, Any]:
    return {
        "alpha": ALPHA, "factor": FACTOR, "min_gain": MIN_GAIN,
        "min_rate": MIN_RATE, "min_samples": MIN_HISTORY + 2,
    }
