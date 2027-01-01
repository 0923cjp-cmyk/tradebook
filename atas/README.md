# TradeBook for ATAS

A read-only ATAS indicator that sends your own fills to your TradeBook journal. It has no order code.

## Install

1. Download `TradeBookATAS.dll` from the journal: 成交同步 → ATAS / ATAS X.
2. In ATAS open the indicator window of any chart, press **Add custom indicator** in the lower left corner and choose the file.
   Or copy it to `%AppData%\ATAS X\Indicators` (classic ATAS: `%AppData%\ATAS\Indicators`).
3. Add **TradeBook 自动同步** from the **Custom** group to the chart. The journal opens by itself: pick the accounts and confirm.

Custom indicators need an ATAS plan that allows them (Plus or higher), and some prop firm accounts may restrict them.

## What it does

- Reads `TradingStatisticsProvider.RawStatistics.MyTrades`: every fill of every account, including stored history. Replay and unnamed accounts are left out.
- Reads the open position and active stop orders of the instrument of the chart it is on.
- Uploads per account and trading day (17:00 Chicago) to `users/{uid}/data/tv_*`. Unchanged days are not sent again. The fields are listed in `FORMAT.md`.
- Waits until ATAS has finished loading its list of fills, and never replaces a day with fewer fills than it already sent.
- Only one ATAS window per computer uploads. A second one waits and takes over when the first one closes.
- Pairs over `127.0.0.1` with a one-time token that is valid for 15 minutes.
- Keeps the journal sign-in in `%AppData%\TradeBook\atas-link.dat`, encrypted for the Windows user. On a Mac it is a file only the user can read.
- Writes errors to `%AppData%\TradeBook\atas.log`, without account numbers, prices or sign-in details.

## Build

`atas/build.sh` needs the .NET SDK with the .NET 8 reference pack. It compiles against the small stand-ins in `tests/atas/`, which hold only the members that are used.
With ATAS installed, `atas/src/TradeBookATAS.csproj` builds against the real assemblies.

Test: `node --test tests/atas.cjs` runs the shipped DLL in a stand-in platform with a stand-in cloud.
