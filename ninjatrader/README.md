# 在 Windows 电脑连接 Tradovate

1. 启动 **NinjaTrader 8 桌面版**，在启动窗口输入 Tradovate 用户名、密码并点 **Log In**。如果没有安装，先去 [NinjaTrader 官方下载页](https://account.ninjatrader.com/download)。选择能看到目标账户的环境，在控制中心的 Accounts 核对账户。请勿用本地 Sim101 代替考核账户。
2. 下载 [TradeBookLink.zip](https://tradebook-journal-d5n.pages.dev/ninjatrader/TradeBookLink.zip)，保留压缩包。在 NinjaTrader Control Center 选择 **Tools → Import → NinjaScript Add-On**，选中 ZIP。若出现覆盖其他脚本的提示，请取消。若没有新菜单，请重启软件。
3. **New → TradeBook**，选定一个账户，点「连接 TradeBook」。使用默认浏览器打开的正式日志，按需用 Google 登录 TradeBook，允许访问本地网络。检查账户名、费用后点「绑定并同步」。浏览器中的日志不会要求填写交易密码。
4. 保持插件打开。电脑日志页在前台时每分钟读取一次，也可点「立即同步」。手机上用相同的 Google 账号登录 TradeBook，刷新即可查看已写入的记录。
5. 要断开，点「断开连接」并在插件窗口点「停止共享」或关闭窗口。关闭窗口不会清空交易。刷新电脑上的日志或 12 小时后，请从插件重新连接。

## 范围与核对

- 仅取所选账户在当前桌面会话可见的期货成交及持仓。用先进先出配对，部分平仓可以生成多条记录。未平仓数量单独列出。导入不会发出订单。首次使用建议用模拟账户对照平台成交。
- 优先使用执行记录中的佣金。配对两端费用合计为零时，按绑定时填写的每手往返费用估算。平台提供的佣金可能未含交易所费用。
- 本次会话之前的历史记录请通过平台报表导入。遇到隔夜仓造成的数量差异、未知合约或数据冲突会暂停。断开后平台若有更正，请手动核对已入账记录。请避免用不同来源交叉导入同一天的成交。
- 插件仅监听电脑本机的随机端口。配对链接有效期间可读取所选账户的成交，请勿转发。只有确认绑定后才会向所登录的日志写入新记录。

## 安装排查

若 ZIP 无法导入，可先检查 NinjaScript Editor 是否已有编译错误。也可在未安装过本插件的前提下，把 [TradeBookLink.cs](AddOns/TradeBookLink.cs) 放入系统「文档」目录下的 `NinjaTrader 8\bin\Custom\AddOns`。打开 **New → NinjaScript Editor**，按 F5 编译，通过后重启。请勿重复安装同一脚本。

[Tradovate 登录说明](https://ninjatrader.com/tradovate-to-ninjatrader-login/) · [考核账户登录说明](https://prop.ninjatrader.com/tradovate-prop-to-ninjatrader-login/) · [TradeBook 成交同步](https://tradebook-journal-d5n.pages.dev/?connect=tradovate)
