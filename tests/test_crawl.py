import unittest
from unittest.mock import AsyncMock, patch

from app import crawl


async def _mark_summary(items):
    items[0]["summary"] = "OpenAI 表示研究将推动通用人工智能发展。"
    return items


class SelectActiveUsersTests(unittest.TestCase):
    def test_keeps_requested_active_users_and_reports_missing_ids(self):
        users = [{"id": 1, "username": "admin"}, {"id": 2, "username": "demo"}]
        with patch("app.crawl.store.list_active_users", return_value=users):
            selected, missing = crawl.select_active_users([2, 2, 9, "bad"])

        self.assertEqual([item["id"] for item in selected], [2])
        self.assertEqual(missing, [9])


class RunUserCrawlTests(unittest.IsolatedAsyncioTestCase):
    async def test_summarizes_scheduled_hotspots_before_saving(self):
        item = {
            "title": "OpenAI | Recherche et déploiement",
            "content": "Nous pensons que nos recherches...",
            "url": "https://openai.com/research/",
        }
        report = {
            "title": "AI 热点简报",
            "content": "热点内容",
            "summary": "主题摘要",
            "suggestion": "继续关注",
        }
        with (
            patch("app.crawl.store.get_user_settings", return_value={"schedule_keywords": "AI"}),
            patch("app.crawl.store.create_crawl_job", return_value={"id": 21}),
            patch("app.crawl.store.seen_hotspot_urls", return_value=set()),
            patch("app.crawl.store.create_session", return_value=31),
            patch("app.crawl.store.update_session"),
            patch(
                "app.crawl.crawl_keyword",
                new=AsyncMock(
                    return_value={
                        "items": [item],
                        "used_sources": ["bing"],
                        "failed_sources": [],
                    }
                ),
            ),
            patch(
                "app.crawl._summarize_hotspots",
                new=AsyncMock(side_effect=_mark_summary),
            ) as summarize,
            patch("app.crawl.generate_report", return_value=report),
            patch("app.crawl.store.save_report"),
            patch("app.crawl.store.save_hotspots") as save_hotspots,
            patch("app.crawl.track_trends", new=AsyncMock(return_value=0)),
            patch("app.crawl.notify_hotspots", return_value=None),
            patch("app.crawl.store.finish_crawl_job", return_value={"id": 21, "status": "done"}),
        ):
            result = await crawl.run_user_crawl({"id": 7, "username": "tester"})

        summarize.assert_awaited_once_with([item])
        self.assertTrue(result["ok"])
        self.assertEqual(save_hotspots.call_args.args[1][0]["summary"], "OpenAI 表示研究将推动通用人工智能发展。")
