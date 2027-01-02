import json
import unittest
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

from app import crawl, main, store, tools, trends


class TrendTests(unittest.TestCase):
    def test_replay_compares_before_updating(self):
        history = trends.examples()[0]["history"]
        self.assertEqual([p["status"] for p in history], ["pending"] * 4 + ["steady"] * 2 + ["rising"])
        self.assertAlmostEqual(history[-1]["baseline"], 11.2528)
        self.assertAlmostEqual(history[-1]["ewma"], 22.87696)
        self.assertEqual(history[-1]["rate"], 50)

    def test_actual_interval_low_counts_and_missing_samples(self):
        start = datetime(2026, 1, 1)
        history = []
        for i in range(4):
            history = trends.observe(history, start + timedelta(hours=i), 10)
        last = start + timedelta(hours=3)
        self.assertIs(trends.observe(history, last, 55), history)
        self.assertEqual(trends.observe(history, last + timedelta(minutes=5), 11)[-1]["status"], "steady")
        self.assertEqual(trends.observe(history, last + timedelta(hours=2), 15)[-1]["status"], "steady")
        point = trends.observe(history, last + timedelta(minutes=30), 15)[-1]
        self.assertEqual((point["rate"], point["status"]), (10, "rising"))
        self.assertEqual(len(trends.observe(history, last + timedelta(hours=40), 105)), 1)
        self.assertEqual(len(trends.observe(history, last + timedelta(hours=1), 9)), 1)

    def test_only_observed_comments_can_enter_before_heat_filter(self):
        videos = tools._bilibili_search_items([
            {"title": "AI 视频", "bvid": "BV1a23456789", "review": 0},
            {"title": "AI 99 条评论", "bvid": "BV2a23456789"},
        ])
        posts = tools._hackernews_search_items([
            {"title": "AI research", "objectID": "42", "num_comments": 1},
            {"title": "AI news", "objectID": "43", "num_comments": None},
            {"title": "Airstrikes", "objectID": "44", "num_comments": 200},
        ])
        candidates = crawl.trend_candidates("AI", tools.merge_search_items(videos + posts))
        self.assertEqual(sorted(i["comment_sample"]["count"] for i in candidates), [0, 1])
        self.assertEqual(tools.select_monitor_items(candidates), [])

    def test_alert_on_transition_only_and_scoped_to_user(self):
        conn = MagicMock()
        cursor = conn.cursor.return_value.__enter__.return_value
        history = trends.examples()[0]["history"]
        url = "https://news.ycombinator.com/item?id=42"
        item = {"topic": "AI", "title": "AI news", "platform": "hackernews",
                "comment_sample": {"count": 126, "time": history[-1]["time"]}}
        cursor.fetchone.side_effect = [
            {"job_id": 5, "history": json.dumps(history[:-1])},
            {"job_id": 6, "history": json.dumps(history)},
            {"job_id": 6, "history": json.dumps(history)},
        ]
        with patch.object(store, "connect", return_value=conn):
            alerts = store.save_trends(10, 6, {url: item})
            self.assertEqual(alerts[0]["rate"], 50)
            self.assertEqual(cursor.execute.call_args.args[1][:3], (10, url, 6))
            self.assertEqual(store.save_trends(10, 6, {url: item}), [])
            item["comment_sample"] = {"count": 220, "time": "2026-01-01T15:00:00"}
            self.assertEqual(store.save_trends(10, 7, {url: item}), [])

    def test_demo_is_separate_from_real_observations(self):
        with (patch.object(main.auth, "require_user", return_value={"id": 7}),
              patch.object(store, "list_trends", return_value=[]) as read):
            result = main.recent_trends(MagicMock())
        read.assert_called_once_with(7)
        self.assertEqual(result["items"], [])
        self.assertEqual(result["observations"], [])
        self.assertEqual(len(result["examples"]), 7)
        self.assertTrue(all(item["history"][-1]["status"] == "rising" for item in result["examples"]))

    def test_ranking_uses_latest_multiplier_only_and_handles_zero_baseline(self):
        def item(rate, baseline, status="rising"):
            return {"history": [{"status": "rising"}, {"status": status, "rate": rate, "baseline": baseline}]}

        records = [item(20, 10), item(500, 0), item(15, 3), item(8, 0), item(7, 5, "steady"),
                   item(90, 10, "pending"), item(30, 6)]
        with (patch.object(main.auth, "require_user", return_value={"id": 7}),
              patch.object(store, "list_trends", return_value=records)):
            result = main.recent_trends(MagicMock())
        self.assertEqual([r["ratio"] for r in result["items"]], [5, 5, 2, None, None])
        self.assertEqual([r["history"][-1]["rate"] for r in result["items"]], [30, 15, 20, 500, 8])
        self.assertEqual(result["observations"], records[4:6])


class CrawlTrendTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_recheck_is_not_zero_and_respects_notification_settings(self):
        alert = {"title": "AI news", "rate": 50, "baseline": 11, "url": "https://news.ycombinator.com/item?id=42"}
        with (
            patch.object(store, "trend_rechecks", return_value=[{"url": alert["url"]}]),
            patch.object(crawl, "enrich_hotspot_engagement"),
            patch.object(store, "save_trends", return_value=[alert]) as save,
            patch.object(store, "create_notification") as inbox,
        ):
            await crawl.track_trends(7, 3, ["AI"], {}, {"notify_enabled": "false"})
            save.assert_called_once_with(7, 3, {})
            inbox.assert_not_called()
            await crawl.track_trends(7, 4, ["AI"], {}, {"notify_enabled": "true"})
            self.assertEqual(inbox.call_args.kwargs["channel"], "inbox")
            self.assertEqual(inbox.call_args.kwargs["user_id"], 7)
