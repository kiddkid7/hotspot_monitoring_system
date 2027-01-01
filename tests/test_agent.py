import unittest
from unittest.mock import AsyncMock, patch

from app.agent import _summarize_hotspots
from app.llm import LlmError


class SummarizeHotspotsTests(unittest.IsolatedAsyncioTestCase):
    async def test_uses_article_body_for_event_summary(self):
        items = [{"title": "发布公告", "content": "", "url": "https://example.com/news"}]
        with (
            patch(
                "app.agent.tools.fetch_article_text",
                new_callable=AsyncMock,
                return_value=("事件正文说明了更新内容和影响。", None),
            ),
            patch(
                "app.agent.llm.summarize_articles",
                new_callable=AsyncMock,
                return_value={0: "事件正文说明了更新内容和影响。"},
            ) as summarize,
        ):
            kept = await _summarize_hotspots(items)

        self.assertEqual(kept[0]["summary"], "事件正文说明了更新内容和影响。")
        self.assertEqual(summarize.await_args.args[0][0]["content"], "事件正文说明了更新内容和影响。")

    async def test_falls_back_to_title_when_only_title_is_available(self):
        items = [{"title": "发布公告", "content": "发布公告", "url": "https://example.com/news"}]
        with (
            patch(
                "app.agent.tools.fetch_article_text",
                new_callable=AsyncMock,
                return_value=("", "网页未提取到正文或摘要"),
            ),
            patch("app.agent.llm.summarize_articles", new_callable=AsyncMock) as summarize,
        ):
            kept = await _summarize_hotspots(items)

        summarize.assert_not_awaited()
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0]["summary"], "发布公告")

    async def test_summarizes_items_beyond_first_batch(self):
        items = [
            {"title": f"热点 {index}", "content": f"正文 {index} 说明了事件经过。", "url": f"https://example.com/{index}"}
            for index in range(10)
        ]

        async def fake_fetch(url):
            return (f"原文 {url}", None)

        async def fake_summarize(sources):
            return {item["id"]: f"摘要 {item['title']}" for item in sources}

        with (
            patch("app.agent.tools.fetch_article_text", new=AsyncMock(side_effect=fake_fetch)),
            patch("app.agent.llm.summarize_articles", new=AsyncMock(side_effect=fake_summarize)) as summarize,
        ):
            kept = await _summarize_hotspots(items)

        self.assertEqual(summarize.await_count, 2)
        self.assertEqual([item["summary"] for item in kept], [f"摘要 热点 {index}" for index in range(10)])

    async def test_uses_title_when_summary_generation_fails(self):
        items = [{"title": "B站视频标题", "content": "视频简介说明了事件。", "url": "https://www.bilibili.com/video/BV1xx"}]
        with (
            patch(
                "app.agent.tools.fetch_article_text",
                new_callable=AsyncMock,
                return_value=("视频简介说明了事件。", None),
            ),
            patch(
                "app.agent.llm.summarize_articles",
                new_callable=AsyncMock,
                side_effect=LlmError("失败"),
            ),
        ):
            kept = await _summarize_hotspots(items)

        self.assertEqual(kept[0]["summary"], "视频简介说明了事件。")
