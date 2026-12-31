import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app import main, store


class ClearUserHotspotsStoreTests(unittest.TestCase):
    def test_clear_user_hotspots_deletes_only_the_requested_user(self):
        class FakeCursor:
            rowcount = 4

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return None

            def execute(self, sql, params):
                self.sql = sql
                self.params = params

        class FakeConnection:
            def __init__(self):
                self.fake_cursor = FakeCursor()
                self.committed = False

            def cursor(self):
                return self.fake_cursor

            def commit(self):
                self.committed = True

            def rollback(self):
                raise AssertionError("Unexpected rollback")

        connection = FakeConnection()
        with patch("app.store.connect", return_value=connection):
            deleted = store.clear_user_hotspots(42)

        self.assertEqual(deleted, 4)
        self.assertEqual(connection.fake_cursor.params, (42,))
        self.assertIn("WHERE user_id = %s", connection.fake_cursor.sql)
        self.assertTrue(connection.committed)


class AdminClearUserHotspotsTests(unittest.TestCase):
    def test_preview_requires_existing_user_and_returns_count(self):
        request = object()
        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value={"id": 42}),
            patch("app.main.store.count_user_hotspots", return_value=4) as count_hotspots,
        ):
            result = main.admin_user_hotspot_count(42, request)

        self.assertEqual(result, {"count": 4})
        count_hotspots.assert_called_once_with(42)

        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value=None),
        ):
            with self.assertRaises(HTTPException) as error:
                main.admin_user_hotspot_count(42, request)
        self.assertEqual(error.exception.status_code, 404)

    def test_clear_route_returns_deleted_count_for_requested_user(self):
        request = object()
        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value={"id": 42}),
            patch("app.main.store.clear_user_hotspots", return_value=4) as clear_hotspots,
        ):
            result = main.admin_clear_user_hotspots(42, request)

        self.assertEqual(result, {"ok": True, "deleted": 4})
        clear_hotspots.assert_called_once_with(42)

    def test_clear_route_rejects_missing_user_without_deleting(self):
        request = object()
        with (
            patch("app.main.auth.require_admin", return_value={"id": 1}),
            patch("app.main.store.get_user", return_value=None),
            patch("app.main.store.clear_user_hotspots") as clear_hotspots,
        ):
            with self.assertRaises(HTTPException) as error:
                main.admin_clear_user_hotspots(42, request)

        self.assertEqual(error.exception.status_code, 404)
        clear_hotspots.assert_not_called()
