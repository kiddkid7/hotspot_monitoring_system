import unittest
from unittest.mock import AsyncMock, patch

from app.agent import _summarize_hotspots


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

    async def test_drops_hotspots_when_only_title_is_available(self):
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
        self.assertEqual(kept, [])
        self.assertEqual(items, [])
