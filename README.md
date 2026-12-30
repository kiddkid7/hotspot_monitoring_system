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

热点发现会直接读取必应、DuckDuckGo 和搜狗的网页搜索结果页，不依赖搜索 API 或 API 密钥，并从结果中提取文章标题、摘要、链接和采集渠道。每轮每个搜索引擎最多请求一次；同一主机两次请求至少间隔 2 秒，失败不自动重试。请求超时或搜索引擎不可用时会记录失败，不会用演示数据伪装成实时热点。搜索引擎可能调整页面结构或限制自动访问，因此单个渠道暂不可用时仍会继续使用其他渠道。

热点卡片、采集渠道筛选和渠道分布显示搜索引擎、媒体监测抓取或可直接识别的社交平台，不展示文章发布站点名称；不在可信名单内或无法识别的平台链接不会显示。热点流可按关键词、采集渠道、重要程度、真实性和近 1/6/24 小时或近 7 天发现时间筛选。原文仍通过“查看原文”链接打开。指定网址抓取尚未配置。

演示账号：

- 管理员：`admin` / `admin123`
- 普通用户：`demo` / `demo123`
