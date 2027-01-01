import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app import main, store


class ClearUserActivityStoreTests(unittest.TestCase):
    class FakeCursor:
        def __init__(self, running_job=None):
            self.running_job = running_job
            self.rowcount = 1
            self.statements = []

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def execute(self, sql, params):
            self.statements.append((sql, params))
            self.sql = sql
            self.params = params

        def fetchone(self):
            return self.running_job if "FOR UPDATE" in self.sql else None

    class FakeConnection:
        def __init__(self, running_job=None):
            self.fake_cursor = ClearUserActivityStoreTests.FakeCursor(running_job)
            self.committed = False
            self.rolled_back = False

        def cursor(self):
            return self.fake_cursor

        def commit(self):
            self.committed = True

        def rollback(self):
            self.rolled_back = True

    def test_preview_counts_only_account_activity_categories(self):
        counts = {
            "hotspots": 2,
            "sessions": 1,
            "messages": 3,
            "steps": 4,
            "tasks": 5,
            "reports": 6,
            "notifications": 7,
            "crawl_jobs": 8,
            "memories": 9,
        }
        with patch("app.store.query", return_value=[counts]) as query:
            result = store.count_user_activity_data(42)

        self.assertEqual(result, counts)
        self.assertEqual(query.call_args.args[1], (42,) * 9)

    def test_clear_deletes_only_account_activity_in_foreign_key_order(self):
        connection = self.FakeConnection()
        with patch("app.store.connect", return_value=connection):
            deleted = store.clear_user_activity_data(42)

        self.assertEqual(set(deleted), set(store._USER_ACTIVITY_COUNT_KEYS))
        self.assertTrue(all(count == 1 for count in deleted.values()))
        cursor = connection.fake_cursor
        self.assertEqual(cursor.statements[0][1], (42, "running"))
        delete_statements = [sql for sql, _ in cursor.statements[1:]]
        expected_tables = [
            "hotspots",
            "reports",
            "notifications",
            "messages",
            "steps",
            "tasks",
            "sessions",
            "crawl_jobs",
            "memories",
        ]
        self.assertEqual([sql.split()[2] for sql in delete_statements], expected_tables)
        self.assertTrue(all(params == (42,) for _, params in cursor.statements[1:]))
        self.assertTrue(connection.committed)
        self.assertFalse(connection.rolled_back)

    def test_startup_marks_interrupted_crawl_jobs_failed(self):
        with patch("app.store.execute") as execute:
            store.fail_interrupted_crawl_jobs()

        sql, params = execute.call_args.args
        self.assertIn("UPDATE crawl_jobs", sql)
        self.assertEqual(params[0], "failed")
        self.assertEqual(params[1], "服务重启，抓取任务已中断")
        self.assertEqual(params[3], "running")

    def test_clear_rolls_back_and_refuses_a_running_user_crawl(self):
        connection = self.FakeConnection(running_job={"id": 17})
        with patch("app.store.connect", return_value=connection):
            with self.assertRaises(store.UserActivityInProgressError):
                store.clear_user_activity_data(42)

        self.assertEqual(len(connection.fake_cursor.statements), 1)
        self.assertFalse(connection.committed)
        self.assertTrue(connection.rolled_back)


class AdminClearUserActivityTests(unittest.TestCase):
    def test_preview_requires_existing_user_and_returns_activity_counts(self):
        request = object()
        counts = {"hotspots": 4, "sessions": 2}
        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value={"id": 42}),
            patch("app.main.store.count_user_activity_data", return_value=counts) as count_data,
        ):
            result = main.admin_user_activity_count(42, request)

        self.assertEqual(result, {"counts": counts})
        count_data.assert_called_once_with(42)

        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value=None),
        ):
            with self.assertRaises(HTTPException) as error:
                main.admin_user_activity_count(42, request)
        self.assertEqual(error.exception.status_code, 404)

    def test_clear_route_returns_deleted_categories_for_requested_user(self):
        request = object()
        deleted = {"hotspots": 4, "sessions": 2}
        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value={"id": 42}),
            patch("app.main.store.clear_user_activity_data", return_value=deleted) as clear_data,
        ):
            result = main.admin_clear_user_activity(42, request)

        self.assertEqual(result, {"ok": True, "deleted": deleted})
        clear_data.assert_called_once_with(42)

    def test_clear_route_rejects_missing_user_without_deleting(self):
        request = object()
        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value=None),
            patch("app.main.store.clear_user_activity_data") as clear_data,
        ):
            with self.assertRaises(HTTPException) as error:
                main.admin_clear_user_activity(42, request)

        self.assertEqual(error.exception.status_code, 404)
        clear_data.assert_not_called()

    def test_clear_route_returns_conflict_for_running_user_crawl(self):
        request = object()
        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value={"id": 42}),
            patch(
                "app.main.store.clear_user_activity_data",
                side_effect=store.UserActivityInProgressError("任务正在运行"),
            ),
        ):
            with self.assertRaises(HTTPException) as error:
                main.admin_clear_user_activity(42, request)

        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(error.exception.detail, "任务正在运行")
