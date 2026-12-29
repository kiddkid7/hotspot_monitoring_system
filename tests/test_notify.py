import unittest
from unittest.mock import patch

from app import notify


class NotifyHotspotsTests(unittest.TestCase):
    @patch("app.notify.store.create_notification", side_effect=[{"id": 1}, {"id": 2}])
    @patch("app.notify.store.mail_send_settings")
    @patch("app.notify.send_email")
    @patch("app.notify.important_hotspots", return_value=[{"title": "test", "importance": "high"}])
    def test_disabling_email_keeps_inbox_notification(
        self,
        important_hotspots,
        send_email,
        mail_send_settings,
        create_notification,
    ):
        mail_send_settings.return_value = {
            "notify_enabled": "true",
            "email_notifications_enabled": "false",
            "notify_email": "user@example.com",
            "notify_min_importance": "high",
        }

        result = notify.notify_hotspots("AI", [], user_id=7)

        self.assertEqual(create_notification.call_count, 2)
        self.assertEqual(create_notification.call_args_list[0].kwargs["channel"], "inbox")
        self.assertEqual(create_notification.call_args_list[1].kwargs["channel"], "email")
        self.assertEqual(create_notification.call_args_list[1].kwargs["status"], "skipped")
        self.assertEqual(result["email"]["status"], "skipped")
        send_email.assert_not_called()

    @patch("app.notify.store.create_notification", side_effect=[{"id": 1}, {"id": 2}])
    @patch("app.notify.store.mail_send_settings")
    @patch("app.notify.send_email", return_value={"ok": True, "status": "sent", "message": "sent"})
    @patch("app.notify.important_hotspots", return_value=[{"title": "test", "importance": "high"}])
    def test_legacy_settings_default_to_email_enabled(
        self,
        important_hotspots,
        send_email,
        mail_send_settings,
        create_notification,
    ):
        mail_send_settings.return_value = {
            "notify_enabled": "true",
            "notify_email": "user@example.com",
            "notify_min_importance": "high",
        }

        result = notify.notify_hotspots("AI", [], user_id=7)

        send_email.assert_called_once()
        self.assertEqual(result["email"]["status"], "sent")


if __name__ == "__main__":
    unittest.main()
