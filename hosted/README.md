# TradeBook 云端同步联调版

本分支交付独立的 HTTPS 服务。服务从仓库首页加载交易日志，把本机配对入口替换为“连接交易账户”。客户使用 Google 登录日志，进入 /broker，选择平台并确认账户、费用和空仓起点。浏览器关闭后，服务器继续读取成交。只发布 GitHub Pages 不会启动后台。

## 部署条件

单实例、常驻的 Python 3.12 容器，使用持久磁盘。不能休眠、同时运行多个副本或使用临时磁盘保存数据库。镜像仅开放内部 8080。用 HTTPS 反向代理转发整个站点，保留原始 Host，禁用请求体、Cookie、Authorization 及 OAuth 查询串日志。限制认证端点请求速率。在 Firebase Authentication 添加服务域名，检查 Firestore 规则只允许当前 UID 访问自己的数据。服务器服务身份需要读取 Firebase Auth 用户及读写目标 Firestore 的必要权限。服务身份不应交给浏览器。

从仓库根目录构建镜像。容器以 UID 10001 运行，持久目录 /data 必须可写。将配置通过托管平台的机密管理功能注入，禁止提交密钥或把它们加入镜像。部署前使用独立 Firebase 测试项目、与之匹配的前端配置、测试账户和测试域名。当前首页沿用原有 Firebase 项目，启动前会核对项目 ID。

```sh
docker build -f hosted/Dockerfile -t tradebook-hosted .
python -m unittest hosted.test_hosted -v
```

| 变量 | 用途 |
| --- | --- |
| PUBLIC_ORIGIN | 新站 HTTPS 根地址，不带子路径 |
| FIREBASE_PROJECT_ID | 与首页 Firebase 配置一致 |
| GOOGLE_APPLICATION_CREDENTIALS | 非托管身份时填只读挂载的服务身份文件路径，优先使用云平台工作负载身份 |
| VAULT_KEY | 密钥管理服务生成并保存的 32 字节随机值，标准 Base64。与数据库分开备份，重启时保持相同 |
| DB_PATH | 默认 /data/links.sqlite |
| RITHMIC_APP_NAME、RITHMIC_APP_VERSION | 授权应用名称及版本 |
| RITHMIC_GATEWAY | 平台确认的官方 Rithmic 网关，使用主机名及端口 |
| RITHMIC_SYSTEMS | 获准的系统名，多个用竖线分隔，大小写准确 |
| TV_CLIENT_ID、TV_CLIENT_SECRET | 商业 OAuth 客户端凭据，Secret 只放服务器 |
| TV_REDIRECT_URI | 必须与 Tradovate 已登记的回调 URL 完全一致，使用本站独立路径 |
| TV_TOKEN_URL | 依据实际授权文档配置的 Tradovate 授权码交换地址 |

## 验收和限制

- 使用两个独立客户验证 UID 隔离，确认授权被拒、撤销、令牌到期和重启恢复。Tradovate 按官方示例提交授权码表单，需核对获批客户端的 scope、state 回传、交换格式、Demo 和 Live 访问范围及续期规则。当前按访问令牌续期，失败暂停，不假定可永久续期。
- Rithmic 直接登录需要获准在服务端代客户连接和保存凭据。凭据在连接时会在进程内解密，使用 AES-GCM 加密落盘。没有下单接口，但不保证上游凭据本身只有只读权限。先核对商业授权条款、隐私告知、数据保存与删除时限、密钥轮换及审计流程。断开会删除当前数据库连接行，已写入日志和备份中的数据需要单独管理。
- 初次同步需要近 24 小时内确认空仓的时间。按完整合约 FIFO 配对，单边费率由客户提供。平台可能仅返回部分历史。缺失成交、修订、跨日及人工重复录入需对账。关闭网页后用另一台设备下单，验证成交出现在同一个 UID 下，核对时间和费用。首次真实接入、真实 Firebase 写入及 Docker 运行均需要在目标环境验收。
- 当前采用原站单文档交易结构、单进程任务和加密 SQLite，适合小范围联调。出现异常会暂停，需核对后断开重连。大规模收费运营前需要完成容量测试、历史分页、凭据撤销策略、告警和人工对账流程。浏览器重新打开或刷新后读取最新日志。
- 停止容器可停止后台任务。回滚时先停止新版本，保留持久卷与密钥，再启动上一个已验证版本。原 GitHub Pages 可继续使用本机模式，请勿同时对同一账户启用两种同步。
