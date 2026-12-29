import unittest
from datetime import datetime
from unittest.mock import patch

from app import scheduler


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

    @patch("app.scheduler.store.update_settings")
    @patch("app.scheduler.compute_next_daily_run", return_value="2026-12-30 09:00:00")
    def test_refresh_uses_daily_mode(self, compute_next_daily_run, update_settings):
        settings = {
            "schedule_enabled": "true",
            "schedule_mode": "daily",
            "schedule_daily_time": "09:00",
        }

        result = scheduler.refresh_next_run(settings)

        self.assertEqual(result, "2026-12-30 09:00:00")
        compute_next_daily_run.assert_called_once_with("09:00")
        update_settings.assert_called_once_with({"schedule_next_run": result})


if __name__ == "__main__":
    unittest.main()
