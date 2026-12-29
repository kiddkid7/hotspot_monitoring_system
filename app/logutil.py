from __future__ import annotations

import logging
import sys
from pathlib import Path
from typing import Any

LOGGER_NAME = "hotspot"
ROOT = Path(__file__).resolve().parent.parent
LOG_PATH = ROOT / "data" / "runtime.log"


def get_logger() -> logging.Logger:
    return logging.getLogger(LOGGER_NAME)


def setup_logging() -> None:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass
    logger = get_logger()
    logger.setLevel(logging.INFO)
    logger.propagate = False
    if logger.handlers:
        return
    formatter = logging.Formatter("%(asctime)s  %(message)s", datefmt="%H:%M:%S")
    console = logging.StreamHandler(sys.stdout)
    console.setLevel(logging.INFO)
    console.setFormatter(formatter)
    logger.addHandler(console)
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    file_handler = logging.FileHandler(LOG_PATH, encoding="utf-8")
    file_handler.setLevel(logging.INFO)
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)
    logger.info("运行日志已开启，同步写入 %s", LOG_PATH)


def log_items(title: str, items: list[dict[str, Any]], limit: int = 8) -> None:
    logger = get_logger()
    logger.info("%s  共 %s 条", title, len(items))
    for index, item in enumerate(items[:limit], start=1):
        live = "实时" if item.get("live") else "演示"
        logger.info(
            "  %s. [%s/%s] %s",
            index,
            item.get("source") or "-",
            live,
            item.get("title") or "(无标题)",
        )
        url = item.get("url")
        if url:
            logger.info("     %s", url)
        summary = (item.get("summary") or item.get("content") or "").strip()
        if summary:
            logger.info("     %s", summary[:80])
    leftover = len(items) - limit
    if leftover > 0:
        logger.info("  … 还有 %s 条未展开", leftover)
