# 智讯雷达

基于大语言模型智能体的人工智能领域热点信息监测系统。用户登录后可以和智能体对话、检索主题热点；系统按个人监测主题定时抓取，生成简报，并发送站内通知和邮件。

## 技术栈

- 后端：FastAPI
- 前端：React + Vite
- 数据库：MySQL 8
- 模型：OpenRouter DeepSeek

开发环境配置、模块说明、API 速查和测试方法见[开发文档](docs/开发文档.md)。

## 本地运行

1. 创建虚拟环境并安装依赖：

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

2. 在项目根目录创建 `.env`，填写模型密钥和 MySQL 连接。可参考 `docs/项目设计.md`。

3. 安装并构建前端：

```powershell
cd web
npm install
npm run build
cd ..
```

4. 启动服务：

```powershell
$env:PYTHONUNBUFFERED=1
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

浏览器访问 `http://127.0.0.1:8000/`。对话检索、定时抓取和筛出的热点标题会打印在这个终端里，同时写入 `data/runtime.log`。如果服务是在后台启动的，可在终端执行：

```powershell
Get-Content -Path .\data\runtime.log -Wait -Tail 80 -Encoding utf8
```

## 网页热点来源

热点发现固定抓取 Bing、搜狗、知乎和哔哩哔哩，不随机切换来源。Bing 与搜狗读取网页搜索结果；哔哩哔哩读取公开搜索结果中的播放、点赞、收藏和评论；知乎优先走数据开放平台搜索接口，用返回的赞同数和评论数计算热度，接口不可用时再回退到站内检索或 Bing 的知乎站点结果。每轮每个来源最多请求一次；同一主机两次请求至少间隔 2 秒，失败不自动重试。请求超时或来源不可用时会记录失败，不会用演示数据伪装成实时热点。知乎开放平台密钥写在 `.env` 的 `ZHIHU_ACCESS_SECRET`。

热点卡片只标注官网或平台及具体来源名称，不再重复展示 Bing 等检索渠道。平台热度按「播放/阅读 × 0.2 + 点赞 × 1 + 收藏 × 1.5 + 评论 × 2」计算。读取原文时会跟随跳转；仍然读不到正文、也没有可用摘要的条目会被过滤。重要程度按相关性和平台热度分成紧急、重要、一般、较低。热点流可按关键词、来源类型、来源、重要程度、真实性和近 1/6/24 小时或近 7 天发现时间筛选。原文仍通过“查看原文”链接打开。指定网址抓取尚未配置。

演示账号：

- 管理员：`admin` / `admin123`
- 普通用户：`demo` / `demo123`
