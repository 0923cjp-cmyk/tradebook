# Tradovate 自动同步（考核、资金与个人账户）

入口：日志左侧「成交同步」→ 选择公司 → 用 NinjaTrader 8 自动同步。

只需设置一次。之后每次打开 NinjaTrader，所选账户的成交会自动上传到 TradeBook，电脑和手机都能看到，日志网页不必开着。

1. 在 Windows 电脑启动 **NinjaTrader 8**，用 Tradovate 用户名和密码登录（Lucid、Apex 等考核账户使用公司发的那组），在 Accounts 里核对账户。没有安装可从 [NinjaTrader 官方下载页](https://account.ninjatrader.com/download) 下载。
2. 下载 [TradeBookLink.zip](https://0923cjp-cmyk.github.io/tradebook/ninjatrader/TradeBookLink.zip)，不用解压。在 Control Center 选择 **Tools → Import → NinjaScript Add-On**，选中 ZIP。从旧版升级时，允许覆盖 TradeBookLink；若提示覆盖其他脚本，请取消。
3. 打开 **New → TradeBook**，勾选账户，点「连接 TradeBook」。在打开的网页用 Google 登录日志，允许访问本地网络，点「确认连接」。

断开：在网页「成交同步」里点「断开这台电脑」，或在插件窗口点「停止并忘记此电脑」。已有交易都会保留。

## 工作方式

- 插件约每 15 秒检查一次，只上传新增或变化的成交。断网或重启后会补传 NinjaTrader 仍能看到的成交。整天没打开 NinjaTrader 的日子，请导入当天报表补齐。
- 按先进先出配对，部分平仓会生成多条记录。成交与持仓对不上时，该合约当天不写入，并在网页提示。
- 已有记录不会被改动，笔记和截图保留。手工录入或报表导入过的同一笔不会重复添加。删除的同步记录不会再次出现。
- 优先使用平台佣金，没有时按连接时填写的每手往返费用计算。平台佣金可能未含交易所费用。

## 安全

- 不读取券商密码，不调用任何下单方法。
- 配对只在本机 127.0.0.1 进行，配对链接 15 分钟内有效且只能使用一次，请勿转发。
- 插件用 Windows DPAPI 加密保存日志的登录状态，只有当前 Windows 用户能解密。它具有与您登录网页相同的日志权限，请只在自己的电脑上使用。

## 测试

`node --test tests/*.cjs`。装有 mono 时，会编译实际发布的插件代码，在模拟的 NinjaTrader 和云端上跑完整流程。尚未在真实 NinjaTrader 和真实账户上验证，首次使用请对照平台成交核对。

若 ZIP 无法导入，先检查 NinjaScript Editor 是否已有编译错误，或把 [TradeBookLink.cs](AddOns/TradeBookLink.cs) 放入「文档」下的 `NinjaTrader 8\bin\Custom\AddOns`，在 **New → NinjaScript Editor** 按 F5 编译。
