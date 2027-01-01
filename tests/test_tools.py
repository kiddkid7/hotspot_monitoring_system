import asyncio
import unittest
from unittest.mock import AsyncMock, patch
from urllib.parse import quote

from app import store, tools


class ParseSearchResultsTests(unittest.TestCase):
    def test_parses_bing_result_and_uses_publisher_domain(self):
        html = """
        <li class="b_algo">
          <h2><a href="https://deepseek.com/news">DeepSeek 新模型发布</a></h2>
          <div class="b_caption"><p>介绍模型能力与开源计划。</p></div>
        </li>
        <li class="b_algo">
          <h2><a href="https://anthropic.com/news">Claude 新动态</a></h2>
        </li>
        """

        items = tools.parse_search_results("bing", html, ["DeepSeek"])

        self.assertEqual(len(items), 2)
        self.assertEqual(items[0]["source"], "deepseek.com")
        self.assertEqual(items[0]["content"], "介绍模型能力与开源计划。")
        self.assertEqual(items[0]["search_provider"], "bing")
        self.assertEqual(items[0]["source_rank"], 1)
        self.assertEqual(items[1]["source_rank"], 2)
        self.assertTrue(items[0]["live"])

    def test_hotspot_summary_keeps_full_search_snippet(self):
        content = "AI 行业最新进展：" + "这是一段超过四十二个字符的搜索结果摘要。" * 4

        result = tools.analyze_hotspots(
            "AI",
            [{"title": "AI 行业动态", "content": content, "live": True}],
        )

        self.assertEqual(result["items"][0]["summary"], content)

    def test_hotspot_summary_falls_back_to_title_without_snippet(self):
        result = tools.analyze_hotspots(
            "AI",
            [{"title": "AI 行业动态", "content": "", "live": True}],
        )

        self.assertEqual(result["items"][0]["summary"], "AI 行业动态")

    def test_unwraps_duckduckgo_redirect_and_rejects_search_engine_urls(self):
        target = "https://techcrunch.com/ai-news"
        html = f"""
        <div class="result">
          <a class="result__a" href="/l/?uddg={quote(target, safe='')}">AI 行业动态</a>
          <a class="result__snippet">行业观察摘要</a>
        </div>
        <div class="result">
          <a class="result__a" href="https://duckduckgo.com/about">About DuckDuckGo</a>
        </div>
        """

        items = tools.parse_search_results("duckduckgo", html, ["AI"])

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["url"], target)
        self.assertEqual(items[0]["source"], "techcrunch.com")
        self.assertEqual(items[0]["content"], "行业观察摘要")

    def test_parses_sogou_result_and_skips_opaque_redirects(self):
        html = """
        <div class="vrwrap">
          <h3><a href="https://www.bilibili.com/video/BV123">大模型行业观察</a></h3>
          <p class="str_info">来自发布方的搜索结果摘要</p>
        </div>
        <div class="vrwrap">
          <h3><a href="https://www.sogou.com/link?url=opaque">站内跳转</a></h3>
        </div>
        """

        items = tools.parse_search_results("sogou", html, ["大模型"])

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["source"], "bilibili.com")
        self.assertEqual(items[0]["content"], "来自发布方的搜索结果摘要")

    def test_extracts_article_paragraphs_and_description_fallback(self):
        body = "Anthropic 发布了新版本，并说明了这次更新带来的具体变化。" * 2
        article_html = f"<html><body><p>{body}</p></body></html>"
        description_html = '<meta property="og:description" content="文章事件描述">'

        self.assertEqual(tools.extract_article_text(article_html), body)
        self.assertEqual(tools.extract_article_text(description_html), "文章事件描述")

    def test_search_result_without_snippet_does_not_use_title_as_content(self):
        html = """
        <li class="b_algo">
          <h2><a href="https://deepseek.com/news">DeepSeek 新模型发布</a></h2>
        </li>
        """

        items = tools.parse_search_results("bing", html, ["DeepSeek"])

        self.assertEqual(items[0]["content"], "")

    def test_rejects_reserved_example_domains(self):
        html = """
        <li class="b_algo">
          <h2><a href="https://example.com/demo/deepseek">DeepSeek 热点</a></h2>
          <p>演示占位数据</p>
        </li>
        """

        self.assertEqual(tools.parse_search_results("bing", html, ["DeepSeek"]), [])

    def test_parses_bing_news_rss_and_unwraps_publisher_url(self):
        xml_text = """
        <rss version="2.0">
          <channel>
            <item>
              <title>全球AI大模型周调用量榜单出炉</title>
              <link>http://www.bing.com/news/apiclick.aspx?url=https%3a%2f%2fnews.qq.com%2farticle%2fdemo</link>
              <description>腾讯新闻报道了大模型调用量变化。</description>
              <pubDate>Wed, 30 Dec 2026 22:01:42 GMT</pubDate>
            </item>
            <item>
              <title>个人博客观点</title>
              <link>https://theshamblog.com/ai-story</link>
              <description>不应保留</description>
            </item>
          </channel>
        </rss>
        """

        items = tools.parse_bing_news_rss(xml_text, ["大模型"])

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["url"], "https://news.qq.com/article/demo")
        self.assertEqual(items[0]["source"], "news.qq.com")
        self.assertEqual(items[0]["search_provider"], "bing")
        self.assertTrue(items[0]["published_at"])

    def test_rejects_untrusted_personal_blog_domains(self):
        html = """
        <li class="b_algo">
          <h2><a href="https://theshamblog.com/ai-story">AI 行业观点</a></h2>
          <p>个人博客内容</p>
        </li>
        """

        self.assertEqual(tools.parse_search_results("bing", html, ["AI"]), [])

    def test_classify_publisher_and_parse_engagement(self):
        self.assertEqual(tools.classify_publisher("deepseek.com")[0], "official")
        self.assertEqual(tools.classify_publisher("techcrunch.com")[0], "official")
        self.assertEqual(tools.classify_publisher("bilibili.com")[0], "platform")
        metrics = tools.parse_engagement_metrics("大模型解读", "12.4万次播放 · 点赞 3200 · 收藏 800 · 评论 180")
        self.assertEqual(metrics["view_count"], 124000)
        self.assertEqual(metrics["like_count"], 3200)
        self.assertEqual(metrics["favorite_count"], 800)
        self.assertEqual(metrics["comment_count"], 180)
        self.assertEqual(
            tools.compute_engagement_score(metrics, "platform"),
            round(124000 * 0.2 + 3200 + 800 * 1.5 + 180 * 2),
        )

    def test_source_channels_use_crawlers_and_direct_social_platforms(self):
        item = {
            "url": "https://twitter.com/example/status/1",
            "source": "twitter.com",
            "discovered_by": ["bing", "sogou"],
        }
        self.assertEqual(tools.source_channel_codes(item), ["bing", "sogou", "x"])
        self.assertEqual(tools.source_channel_labels(item), ["Bing", "搜狗", "X / Twitter"])
        self.assertEqual(
            tools.source_channel_codes({"url": "https://fly.io/blog/article", "source": "fly.io"}),
            ["media"],
        )
        self.assertEqual(
            tools.source_channel_codes(
                {"url": "https://theshamblog.com/story", "source": "github.com"}
            ),
            [],
        )

    @patch("app.store.seen_hotspot_urls", return_value=set())
    @patch("app.store.execute")
    def test_save_hotspots_persists_channel_codes(self, execute, _seen):
        store.save_hotspots(
            session_id=7,
            user_id=3,
            items=[
                {
                    "title": "Social update",
                    "url": "https://x.com/example/status/1",
                    "source": "x.com",
                    "discovered_by": ["bing", "sogou"],
                }
            ],
        )

        params = execute.call_args.args[1]
        self.assertEqual(params[11], "bing,sogou")
        self.assertEqual(params[8], "platform")
        self.assertEqual(params[9], "x.com")
        self.assertEqual(params[5], "https://x.com/example/status/1")

    def test_briefing_uses_acquisition_channels_instead_of_publisher_domains(self):
        briefing = tools.compose_briefing(
            "AI",
            [
                {
                    "title": "AI news",
                    "url": "https://news.ycombinator.com/item?id=1",
                    "source": "news.ycombinator.com",
                    "importance": "high",
                },
                {
                    "title": "AI update",
                    "url": "https://about.fb.com/news/",
                    "source": "about.fb.com",
                    "importance": "medium",
                },
            ],
        )

        self.assertIn("官网", briefing["summary"])
        self.assertIn("平台", briefing["summary"])
        self.assertNotIn("ycombinator.com", briefing["summary"])
        self.assertNotIn("about.fb.com", briefing["summary"])

    def test_merges_same_article_and_preserves_discovery_providers(self):
        items = tools.merge_search_items(
            [
                {
                    "url": "https://example.com/story",
                    "title": "行业动态",
                    "content": "短摘要",
                    "search_provider": "bing",
                    "discovered_by": ["bing"],
                },
                {
                    "url": "https://example.com/story",
                    "title": "行业动态",
                    "content": "更完整的搜索结果摘要",
                    "search_provider": "sogou",
                    "discovered_by": ["sogou"],
                },
            ]
        )

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["content"], "更完整的搜索结果摘要")
        self.assertEqual(items[0]["discovered_by"], ["bing", "sogou"])

    def test_merge_preserves_best_rank_per_search_provider(self):
        items = tools.merge_search_items(
            [
                {
                    "url": "https://example.com/story",
                    "title": "行业动态",
                    "search_provider": "bing",
                    "source_rank": 5,
                    "discovered_by": ["bing"],
                },
                {
                    "url": "https://example.com/story",
                    "title": "行业动态",
                    "search_provider": "bing",
                    "source_rank": 2,
                    "discovered_by": ["bing"],
                },
                {
                    "url": "https://example.com/story",
                    "title": "行业动态",
                    "search_provider": "sogou",
                    "source_rank": 3,
                    "discovered_by": ["sogou"],
                },
            ]
        )

        self.assertEqual(items[0]["source_ranks"], {"bing": 2, "sogou": 3})

    def test_rank_rewards_cross_source_support_and_search_position(self):
        result = tools.analyze_hotspots(
            "AI",
            [
                {
                    "title": "行业动态",
                    "content": "AI 行业消息",
                    "discovered_by": ["bing"],
                    "source_ranks": {"bing": 10},
                    "live": True,
                },
                {
                    "title": "行业动态",
                    "content": "AI 行业消息",
                    "discovered_by": ["bing", "sogou"],
                    "source_ranks": {"bing": 1, "sogou": 2},
                    "live": True,
                },
            ],
        )

        corroborated, single_source = result["items"]
        self.assertGreater(corroborated["relevance"], single_source["relevance"])
        self.assertEqual(corroborated["corroboration_bonus"], 4)
        self.assertEqual(corroborated["position_bonus"], 6)
        self.assertEqual(single_source["keyword_relevance"], corroborated["keyword_relevance"])

    def test_importance_spreads_across_relevance_and_heat(self):
        medium = tools.analyze_hotspots(
            "智能体",
            [
                {
                    "title": "智能体上手体验",
                    "content": "介绍个人智能体工作站的实际体验。",
                    "live": True,
                    "source_rank": 8,
                    "search_provider": "bilibili",
                    "discovered_by": ["bilibili"],
                }
            ],
        )
        high = tools.analyze_hotspots(
            "智能体",
            [
                {
                    "title": "智能体平台发布重大更新",
                    "content": "智能体平台发布重大更新并开放接口。",
                    "live": True,
                    "engagement_score": 5000,
                    "source_rank": 1,
                    "search_provider": "bilibili",
                    "discovered_by": ["bilibili"],
                }
            ],
        )

        self.assertEqual(medium["items"][0]["importance"], "medium")
        self.assertEqual(high["items"][0]["importance"], "high")

    def test_zhihu_openapi_items_keep_vote_and_comment_counts(self):
        items = tools._zhihu_openapi_items(
            {
                "Data": {
                    "Items": [
                        {
                            "Title": "如何理解智能体",
                            "ContentText": "文章讨论了智能体的定义与工具调用。",
                            "Url": "https://zhuanlan.zhihu.com/p/123?utm_source=openapi",
                            "VoteUpCount": 128,
                            "CommentCount": 15,
                            "EditTime": 1798239190,
                            "CreateTime": 1796130119,
                        }
                    ]
                }
            }
        )

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["url"], "https://zhuanlan.zhihu.com/p/123")
        self.assertEqual(items[0]["like_count"], 128)
        self.assertEqual(items[0]["comment_count"], 15)
        self.assertGreater(items[0]["engagement_score"], 0)
        self.assertTrue(items[0]["published_at"])

    def test_explicit_urgent_language_does_not_require_unavailable_engagement_data(self):
        result = tools.analyze_hotspots(
            "AI",
            [
                {
                    "title": "AI 服务中断：紧急处理进展",
                    "content": "AI 服务中断",
                    "live": True,
                }
            ],
        )

        self.assertEqual(result["items"][0]["importance"], "urgent")

    def test_select_monitor_items_keeps_recent_official_and_hot_platform_items(self):
        items = tools.select_monitor_items(
            [
                {
                    "title": "OpenAI 发布新模型",
                    "content": "官网公布了新模型细节。",
                    "url": "https://openai.com/index/new-model",
                    "source_kind": "official",
                    "source_rank": 1,
                    "search_provider": "bing",
                    "discovered_by": ["bing"],
                    "publishedAt": "2026-12-31 10:00:00",
                },
                {
                    "title": "OpenAI 首页",
                    "content": "OpenAI 官网首页",
                    "url": "https://openai.com/",
                    "source_kind": "official",
                    "source_rank": 1,
                    "search_provider": "bing",
                    "discovered_by": ["bing"],
                },
                {
                    "title": "过期官网新闻",
                    "content": "这是一条旧闻。",
                    "url": "https://openai.com/index/old-news",
                    "source_kind": "official",
                    "source_rank": 1,
                    "search_provider": "bing",
                    "discovered_by": ["bing"],
                    "publishedAt": "2026-12-01 10:00:00",
                },
                {
                    "title": "低热度官网转载",
                    "content": "排名靠后的旧入口。",
                    "url": "https://example.com/low-heat",
                    "source_kind": "official",
                    "source_rank": 10,
                    "search_provider": "bing",
                    "discovered_by": ["bing"],
                },
                {
                    "title": "知乎讨论智能体",
                    "content": "回答讨论了智能体落地。",
                    "url": "https://www.zhihu.com/question/1/answer/2",
                    "source_kind": "platform",
                    "platform": "zhihu",
                    "search_provider": "zhihu",
                    "discovered_by": ["zhihu"],
                    "publishedAt": "2026-12-30 08:00:00",
                    "engagement_score": 40,
                    "like_count": 40,
                },
                {
                    "title": "低热度知乎回答",
                    "content": "几乎没有互动。",
                    "url": "https://www.zhihu.com/question/1/answer/3",
                    "source_kind": "platform",
                    "platform": "zhihu",
                    "search_provider": "zhihu",
                    "discovered_by": ["zhihu"],
                    "publishedAt": "2026-12-30 08:00:00",
                    "engagement_score": 3,
                    "like_count": 3,
                },
                {
                    "title": "热门哔哩哔哩视频",
                    "content": "播放和互动都较高。",
                    "url": "https://www.bilibili.com/video/BV1xx411c7mD",
                    "source_kind": "platform",
                    "platform": "bilibili",
                    "search_provider": "bilibili",
                    "discovered_by": ["bilibili"],
                    "publishedAt": "2026-12-30 08:00:00",
                    "engagement_score": 800,
                    "view_count": 4000,
                },
                {
                    "title": "冷门哔哩哔哩视频",
                    "content": "几乎没有播放。",
                    "url": "https://www.bilibili.com/video/BV1yy411c7mD",
                    "source_kind": "platform",
                    "platform": "bilibili",
                    "search_provider": "bilibili",
                    "discovered_by": ["bilibili"],
                    "publishedAt": "2026-12-30 08:00:00",
                    "engagement_score": 0,
                },
                {
                    "title": "Bing 找到的知乎文章",
                    "content": "这是搜索引擎摘要。",
                    "url": "https://zhuanlan.zhihu.com/p/999",
                    "source_kind": "platform",
                    "platform": "zhihu",
                    "search_provider": "bing",
                    "discovered_by": ["bing"],
                    "publishedAt": "2026-12-30 08:00:00",
                },
            ]
        )

        titles = [item["title"] for item in items]
        self.assertIn("OpenAI 发布新模型", titles)
        self.assertIn("知乎讨论智能体", titles)
        self.assertIn("热门哔哩哔哩视频", titles)
        self.assertNotIn("低热度知乎回答", titles)
        self.assertNotIn("冷门哔哩哔哩视频", titles)
        self.assertNotIn("Bing 找到的知乎文章", titles)
        self.assertNotIn("OpenAI 首页", titles)
        self.assertNotIn("过期官网新闻", titles)
        self.assertNotIn("低热度官网转载", titles)
        official = next(item for item in items if item["title"] == "OpenAI 发布新模型")
        self.assertGreaterEqual(official["engagement_score"], tools.OFFICIAL_HEAT_MIN)

    def test_drop_seen_hotspots_skips_canonical_duplicates(self):
        kept = tools.drop_seen_hotspots(
            [
                {"title": "旧闻", "url": "https://www.bilibili.com/video/BV1xx411c7mD/"},
                {"title": "新闻", "url": "https://openai.com/index/new-model"},
            ],
            {"https://www.bilibili.com/video/BV1xx411c7mD"},
        )
        self.assertEqual([item["title"] for item in kept], ["新闻"])

    def test_report_identifies_unavailable_search_channels(self):
        report = tools.generate_report(
            "AI",
            [],
            ["bing", "duckduckgo"],
            retried=False,
            failed_sources=["sogou"],
        )

        self.assertIn("抓取来源：Bing, DuckDuckGo", report["content"])
        self.assertIn("暂不可用渠道：搜狗", report["content"])


class SearchSourceTests(unittest.IsolatedAsyncioTestCase):
    async def test_fetches_search_html_instead_of_returning_demo_items(self):
        html = """
        <li class="b_algo">
          <h2><a href="https://deepseek.com/news">DeepSeek 新模型发布</a></h2>
          <p>搜索结果摘要</p>
        </li>
        """
        with patch("app.tools._search_bing_news", new_callable=AsyncMock, return_value=[]), patch(
            "app.tools._fetch_search_page", new_callable=AsyncMock, return_value=html
        ) as fetch:
            result = await tools.search_source("bing", ["DeepSeek"])

        fetch.assert_awaited_once_with("bing", "DeepSeek")
        self.assertTrue(result["live"])
        self.assertEqual(result["count"], 1)
        self.assertEqual(result["items"][0]["url"], "https://deepseek.com/news")

    async def test_reports_network_failure_without_fabricating_results(self):
        with patch(
            "app.tools._search_bing_news",
            new_callable=AsyncMock,
            side_effect=tools.httpx.HTTPError("news unavailable"),
        ), patch(
            "app.tools._fetch_search_page",
            new_callable=AsyncMock,
            side_effect=tools.httpx.HTTPError("upstream unavailable"),
        ):
            result = await tools.search_source("bing", ["DeepSeek"])

        self.assertFalse(result["ok"])
        self.assertEqual(result["items"], [])
        self.assertIn("upstream unavailable", result["error"])

    async def test_waits_before_reusing_a_search_engine(self):
        host = "rate-limit-test.example"
        loop = asyncio.get_running_loop()
        tools._rate_limiter_locks.pop(host, None)
        tools._last_search_request[host] = loop.time()

        with patch("app.tools.asyncio.sleep", new_callable=AsyncMock) as sleep:
            await tools._wait_for_search_slot(host)

        sleep.assert_awaited_once()
        self.assertAlmostEqual(
            sleep.await_args.args[0],
            tools.SEARCH_MIN_INTERVAL_SECONDS,
            delta=0.1,
        )
        tools._last_search_request.pop(host, None)
        tools._rate_limiter_locks.pop(host, None)


if __name__ == "__main__":
    unittest.main()
