import unittest

from unittest.mock import patch

from app import llm


class SummarizeArticlesTests(unittest.IsolatedAsyncioTestCase):
    async def test_summarizes_source_text_by_item_id(self):
        async def fake_stream_chat(messages):
            self.assertIn("文章正文内容", messages[1]["content"])
            yield '{"summaries":[{"id":2,"summary":"说明了具体事件及其结果。"}]}'

        with patch("app.llm.stream_chat", new=fake_stream_chat):
            result = await llm.summarize_articles(
                [{"id": 2, "title": "发布公告", "content": "文章正文内容"}]
            )

        self.assertEqual(result, {2: "说明了具体事件及其结果。"})

    async def test_rejects_invalid_summary_output(self):
        async def fake_stream_chat(_messages):
            yield "not JSON"

        with patch("app.llm.stream_chat", new=fake_stream_chat):
            with self.assertRaises(llm.LlmError):
                await llm.summarize_articles(
                    [{"id": 0, "title": "公告", "content": "文章正文"}]
                )
