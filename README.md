# hotspot_monitoring_system

热点监测系统。用户登录后可以和智能体对话、检索主题热点；系统按个人监测主题定时抓取，生成简报，并发送站内通知和邮件。

## 技术栈

- 后端：FastAPI
- 前端：React + Vite
- 数据库：MySQL 8
- 模型：OpenRouter DeepSeek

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

演示账号：

- 管理员：`admin` / `admin123`
- 普通用户：`demo` / `demo123`
