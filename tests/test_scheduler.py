import unittest
from datetime import datetime
from unittest.mock import AsyncMock, patch

from app import scheduler


class ComputeNextRunTests(unittest.TestCase):
    def test_computes_interval_from_user_schedule(self):
        now = datetime(2026, 12, 29, 8, 15, 30)

        self.assertEqual(
            scheduler.compute_next_user_run(
                {"enabled": 1, "mode": "interval", "interval_minutes": 45},
                now,
            ),
            "2026-12-29 09:00:30",
        )

    def test_clamps_interval_to_global_guardrails(self):
        now = datetime(2026, 12, 29, 8, 15)

        self.assertEqual(
            scheduler.compute_next_run(1, now),
            "2026-12-29 08:20:00",
        )
        self.assertEqual(
            scheduler.compute_next_run(20000, now),
            "2027-01-05 08:15:00",
        )

    def test_disabled_user_schedule_has_no_next_run(self):
        self.assertIsNone(
            scheduler.compute_next_user_run(
                {"enabled": 0, "mode": "interval", "interval_minutes": 30}
            )
        )


class ComputeNextDailyRunTests(unittest.TestCase):
    def test_schedules_today_when_time_is_still_ahead(self):
        now = datetime(2026, 12, 29, 8, 15, 30)

        self.assertEqual(
            scheduler.compute_next_daily_run("09:00", now),
            "2026-12-29 09:00:00",
        )

    def test_schedules_tomorrow_when_time_has_passed(self):
        now = datetime(2026, 12, 29, 9, 0, 1)

        self.assertEqual(
            scheduler.compute_next_daily_run("09:00", now),
            "2026-12-30 09:00:00",
        )

    def test_schedules_tomorrow_when_time_is_exactly_now(self):
        now = datetime(2026, 12, 29, 9, 0)

        self.assertEqual(
            scheduler.compute_next_daily_run("09:00", now),
            "2026-12-30 09:00:00",
        )

    def test_rejects_non_padded_or_invalid_times(self):
        for daily_time in ("9:00", "24:00", "12:60"):
            with self.subTest(daily_time=daily_time):
                with self.assertRaises(ValueError):
                    scheduler.compute_next_daily_run(daily_time)

    def test_user_schedule_uses_daily_mode(self):
        now = datetime(2026, 12, 29, 8, 15)

        self.assertEqual(
            scheduler.compute_next_user_run(
                {"enabled": 1, "mode": "daily", "daily_time": "09:00"},
                now,
            ),
            "2026-12-29 09:00:00",
        )

    @patch("app.scheduler.store.set_user_schedule_times")
    @patch(
        "app.scheduler.store.get_user_schedule",
        return_value={"enabled": 1, "mode": "interval", "interval_minutes": 60},
    )
    def test_refresh_updates_only_requested_user_schedule(self, get_user_schedule, set_user_schedule_times):
        from_time = datetime(2026, 12, 29, 8, 15)

        result = scheduler.refresh_user_next_run(17, from_time)

        self.assertEqual(result, "2026-12-29 09:15:00")
        get_user_schedule.assert_called_once_with(17)
        set_user_schedule_times.assert_called_once_with(17, result)


class DueUserRunTests(unittest.IsolatedAsyncioTestCase):
    async def test_runs_and_reschedules_only_due_user(self):
        user = {"id": 17, "username": "alice"}
        schedule = {"enabled": 1, "mode": "interval", "interval_minutes": 5}
        run_time = "2026-12-29 08:15:00"

        with (
            patch(
                "app.scheduler.run_user_crawl",
                new_callable=AsyncMock,
                return_value={"ok": True},
            ) as run_user_crawl,
            patch("app.scheduler.store.now_text", return_value=run_time),
            patch("app.scheduler.store.get_user_schedule", return_value=schedule) as get_schedule,
            patch("app.scheduler.store.set_user_schedule_times") as set_schedule_times,
            patch("app.scheduler.store.update_settings") as update_settings,
        ):
            result = await scheduler._run_due_user(user)

        self.assertEqual(result, {"ok": True})
        run_user_crawl.assert_awaited_once_with(user, "schedule")
        get_schedule.assert_called_once_with(user["id"])
        self.assertEqual(set_schedule_times.call_args.args[0], user["id"])
        self.assertEqual(set_schedule_times.call_args.args[2], run_time)
        update_settings.assert_called_once_with({"schedule_last_run": run_time})


if __name__ == "__main__":
    unittest.main()
