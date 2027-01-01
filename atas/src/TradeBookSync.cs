// TradeBook for ATAS and ATAS X. Put it on any one chart: it reads the account's own fills, which ATAS keeps for
// every account and instrument, and uploads them to your TradeBook journal. Read only: no order method is called
// and no broker password is read.
//
// Only the indicator base class is bound at build time. Trading data is read by property name, so one file works
// across ATAS versions and a changed API shows a message on the chart instead of stopping the platform.
using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.ComponentModel;
using System.ComponentModel.DataAnnotations;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using ATAS.Indicators;
using OFT.Rendering.Context;
using OFT.Rendering.Tools;

namespace TradeBook.Atas
{
    [DisplayName("TradeBook 自动同步")]
    [Category("TradeBook")]
    public class TradeBookSync : Indicator
    {
        private static readonly RenderFont Font = new(OperatingSystem.IsMacOS() ? "PingFang SC" : "Microsoft YaHei UI", 9f);
        private bool _attached;

        [Display(Name = "在图表上显示同步状态", GroupName = "TradeBook", Order = 1)]
        public bool ShowStatus { get; set; } = true;

        // Works like a button: ticking it opens the journal page, and the box clears itself.
        [Display(Name = "连接 / 重新连接日志（勾选后打开网页）", GroupName = "TradeBook", Order = 2)]
        public bool Connect { get => false; set { if (value) Hub.Connect(); } }

        public TradeBookSync() : base(true)
        {
            Api.Set(this, "DenyToChangePanel", true);
            Api.Set(this, "EnableCustomDrawing", true);
            Api.Call(this, "SubscribeToDrawingEvents", "Final");
            if (Api.Get(this, "DataSeries") is IList { Count: > 0 } series && series[0] is { } first)
            {
                Api.Set(first, "IsHidden", true);
                Api.Set(first, "VisualType", "Hide");
            }
        }

        protected override void OnInitialize() => Attach();
        protected override void OnCalculate(int bar, decimal value) { if (!_attached) Attach(); }
        protected override void OnDispose() => Hub.Leave(this);
        private void Attach() { _attached = true; Hub.Join(this); }

        protected override void OnRender(RenderContext context, DrawingLayouts layout)
        {
            if (!ShowStatus) return;
            var (text, state) = Hub.Status;
            text = "TradeBook  " + text;
            var size = context.MeasureString(text, Font);
            var area = Api.Get(this, "ChartArea") is Rectangle r ? r : new Rectangle(0, 0, 0, 0);
            var box = new Rectangle(area.X + 10, Math.Max(area.Y + 10, area.Bottom - size.Height - 24), size.Width + 34, size.Height + 12);
            context.FillRectangle(Color.FromArgb(214, 28, 28, 32), box, 9);
            var dot = state switch { Light.On => Color.FromArgb(48, 209, 88), Light.Busy => Color.FromArgb(10, 132, 255), Light.Bad => Color.FromArgb(255, 159, 10), _ => Color.FromArgb(142, 142, 147) };
            context.FillEllipse(dot, new Rectangle(box.X + 11, box.Y + box.Height / 2 - 4, 8, 8));
            context.DrawString(text, Font, Color.FromArgb(235, 235, 245), box.X + 25, box.Y + 6);
        }

        internal void Repaint() { try { if (ShowStatus) Api.Call(this, "RedrawChart"); } catch { } }
    }

    internal enum Light { Off, Busy, On, Bad }

    /* ---------------- reading ATAS by name ---------------- */

    internal static class Api
    {
        private static readonly ConcurrentDictionary<(Type, string), PropertyInfo> Known = new();
        private const BindingFlags Any = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.FlattenHierarchy;

        private static PropertyInfo Find(Type type, string name) => Known.GetOrAdd((type, name), key =>
        {
            for (var t = key.Item1; t != null; t = t.BaseType)
                if (t.GetProperty(key.Item2, Any | BindingFlags.DeclaredOnly) is { } own && own.GetIndexParameters().Length == 0) return own;
            return key.Item1.GetInterfaces().Select(i => i.GetProperty(key.Item2)).FirstOrDefault(p => p != null);
        });
        public static object Get(object from, string name) => from == null ? null : Find(from.GetType(), name)?.GetValue(from);
        public static bool Has(object from, string name) => from != null && Find(from.GetType(), name) != null;
        public static string Text(object from, string name) => Get(from, name)?.ToString()?.Trim() ?? "";
        public static decimal? Number(object from, string name) => Get(from, name) switch { decimal d => d, double d => (decimal)d, int i => i, long l => l, _ => null };
        public static void Set(object on, string name, object value)
        {
            var p = Find(on.GetType(), name);
            if (p?.GetSetMethod(true) == null) return;
            if (p.PropertyType.IsEnum) { if (!Enum.TryParse(p.PropertyType, (string)value, out value)) return; }
            p.SetValue(on, value);
        }
        // Calls a method with no more than one argument. An enum argument is given by its name; optional ones are left out.
        public static void Call(object on, string name, string value = null)
        {
            for (var t = on.GetType(); t != null; t = t.BaseType)
                foreach (var m in t.GetMethods(Any | BindingFlags.DeclaredOnly))
                {
                    if (m.Name != name) continue;
                    var p = m.GetParameters();
                    if (value != null && p.Length == 1 && p[0].ParameterType.IsEnum && Enum.TryParse(p[0].ParameterType, value, out var given)) { m.Invoke(on, new[] { given }); return; }
                    if (value == null && p.All(a => a.IsOptional)) { m.Invoke(on, p.Select(a => a.HasDefaultValue ? a.DefaultValue : null).ToArray()); return; }
                }
        }
        // ATAS adds to its lists on other threads. A copy that was disturbed is taken again.
        public static List<object> Copy(object list)
        {
            for (var attempt = 0; ; attempt++)
                try { return (list as IEnumerable)?.Cast<object>().Where(x => x != null).ToList() ?? new List<object>(); }
                catch (Exception e) when (attempt < 5 && e is InvalidOperationException or ArgumentException or IndexOutOfRangeException or NullReferenceException) { Thread.Sleep(15 << attempt); }
        }
    }

    internal sealed class Fill
    {
        public string Account, Contract, Id, Day; public DateTime Utc; public int Sign, Qty; public decimal Price, Fee;
        public string Key => "x" + Words.Hash(Contract + "\n" + Id)[..32];
        // atas|time|sign|qty|price|fee|contract|id. Times are UTC, the sign is 1 for a buy and -1 for a sell.
        public string Value => string.Join("|", "atas", Words.Time(Utc), Words.Of(Sign), Words.Of(Qty), Words.Of(Price), Words.Of(Fee), Contract, Id);
    }

    internal sealed class Stop
    {
        public string Account, Contract, Key, Day; public DateTime Utc; public int Sign; public decimal Qty, Price; public bool Sent;
        public string Value => string.Join("|", Words.Time(Utc), Words.Of(Sign), Words.Of(Qty), Words.Of(Price), Contract);
    }

    // What ATAS itself counts as closed on a day. The journal compares its own result with it.
    internal sealed class Closed { public string Account, Contract, Day; public decimal Lots, Points; }
    internal sealed class Unit { public decimal Tick, Cost; public string Currency; }

    // The journal's servers also tell the time, so a computer clock that is off does not move a trade to another day.
    internal static class Clock
    {
        private static TimeSpan _skew;
        public static DateTime Now => DateTime.UtcNow + _skew;
        public static void Learn(DateTimeOffset? server) { if (server is { } at) { var d = at.UtcDateTime - DateTime.UtcNow; _skew = d.Duration() > TimeSpan.FromSeconds(3) ? d : TimeSpan.Zero; } }
    }

    internal static class Words
    {
        private static readonly CultureInfo Plain = CultureInfo.InvariantCulture;
        private static TimeZoneInfo _chicago;
        public static string Of(decimal v) => v.ToString("0.############", Plain);
        public static string Of(int v) => v.ToString(Plain);
        public static string Time(DateTime utc) => utc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", Plain);
        public static string Hash(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
        // CME trading day: 17:00 in Chicago starts the next one.
        public static string TradeDay(DateTime utc)
        {
            if (_chicago == null)
                try { _chicago = TimeZoneInfo.FindSystemTimeZoneById("America/Chicago"); }
                catch { _chicago = TimeZoneInfo.FindSystemTimeZoneById("Central Standard Time"); }
            return TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), _chicago).AddHours(7).ToString("yyyy-MM-dd", Plain);
        }
    }

    // JSON without a serializer, so nothing depends on how the platform configures one.
    internal static class Json
    {
        public static Dictionary<string, object> Of(params (string, object)[] rows) => rows.ToDictionary(r => r.Item1, r => r.Item2);
        public static string Text(object v) => Encoding.UTF8.GetString(Bytes(v));
        public static byte[] Bytes(object v)
        {
            using var m = new MemoryStream();
            using (var w = new Utf8JsonWriter(m, new JsonWriterOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping })) Write(w, v);
            return m.ToArray();
        }
        private static void Write(Utf8JsonWriter w, object v)
        {
            switch (v)
            {
                case null: w.WriteNullValue(); break;
                case string s: w.WriteStringValue(s); break;
                case bool b: w.WriteBooleanValue(b); break;
                case int i: w.WriteNumberValue(i); break;
                case decimal d: w.WriteRawValue(Words.Of(d)); break;
                case Dictionary<string, object> o: w.WriteStartObject(); foreach (var p in o) { w.WritePropertyName(p.Key); Write(w, p.Value); } w.WriteEndObject(); break;
                case IEnumerable a: w.WriteStartArray(); foreach (var x in a) Write(w, x); w.WriteEndArray(); break;
                default: throw new NotSupportedException();
            }
        }
        public static string Field(JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : "";
        public static List<string> List(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Array
            ? v.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()).ToList() : new List<string>();
    }

    internal static class Reader
    {
        private static readonly Regex Future = new("^[A-Z0-9]{1,6}[FGHJKMNQUVXZ][0-9]{1,4}$", RegexOptions.Compiled);
        // ATAS keeps trade times in UTC without marking them. A fill from the future means this connection uses local time.
        public static bool LocalTimes;

        public static string Contract(object item)
        {
            var security = Api.Get(item, "Security");
            foreach (var raw in new[] { Api.Text(item, "SecurityId"), Api.Text(item, "SecurityCode"), Api.Text(security, "Code"), Api.Text(security, "SecurityId"), Api.Text(security, "Instrument") })
            {
                var code = raw.Split('@')[0].Trim().ToUpperInvariant();
                if (Future.IsMatch(code)) return code;
            }
            return null;
        }
        public static string Account(object item)
        {
            var id = Api.Text(item, "AccountID");
            return id != "" ? id : Api.Text(Api.Get(item, "Portfolio"), "AccountID");
        }
        private static bool Practice(string account) => account == "" || account.StartsWith("Replay", StringComparison.OrdinalIgnoreCase);
        private static DateTime Utc(DateTime t) => t.Kind == DateTimeKind.Local || (LocalTimes && t.Kind != DateTimeKind.Utc)
            ? TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(t, DateTimeKind.Unspecified), TimeZoneInfo.Local) : DateTime.SpecifyKind(t, DateTimeKind.Utc);

        // Every stored fill of every account. RawStatistics is the unfiltered source; older versions only have Realtime.
        public static object Source(object provider) => Api.Get(provider, "RawStatistics") ?? Api.Get(provider, "Realtime");

        public static List<Fill> Fills(object source, DateTime now)
        {
            var rows = Api.Copy(Api.Get(source, "MyTrades"));
            if (!LocalTimes && rows.Any(t => Api.Get(t, "Time") is DateTime { Kind: DateTimeKind.Unspecified } at && at > now.AddMinutes(45) && at < now.AddHours(15))) LocalTimes = true;
            var fills = new List<Fill>(); var unnamed = new Dictionary<string, int>();
            foreach (var t in rows)
            {
                var account = Account(t); var contract = Contract(t);
                if (Practice(account) || contract == null || Api.Get(t, "Time") is not DateTime at || at.Year < 2000) continue;
                var qty = Math.Abs(Api.Number(t, "Volume") ?? 0); var price = Api.Number(t, "Price") ?? 0;
                var side = Api.Text(t, "OrderDirection");
                if (qty <= 0 || qty != Math.Floor(qty) || qty > 1000000 || price <= 0 || (side != "Buy" && side != "Sell")) continue;
                var fee = Math.Abs(Api.Number(t, "Commission") ?? 0);
                if (fee == 0) fee = Math.Abs(Api.Number(t, "BrokerCommission") ?? 0);
                var fill = new Fill { Account = account, Contract = contract, Id = Api.Text(t, "Id"), Utc = Utc(at), Sign = side == "Buy" ? 1 : -1, Qty = (int)qty, Price = price, Fee = fee };
                if (fill.Id == "" || fill.Id.Length > 200)
                {
                    var what = fill.Value; unnamed.TryGetValue(what, out var n); unnamed[what] = n + 1;
                    fill.Id = "u" + Words.Hash(what)[..24] + "-" + n;
                }
                fill.Day = Words.TradeDay(fill.Utc);
                fills.Add(fill);
            }
            // One number may stand for several executions of an order. They only count as the same fill when everything else is equal too.
            var unique = new List<Fill>(fills.Count);
            foreach (var same in fills.GroupBy(f => (f.Account, f.Contract, f.Id)))
            {
                var parts = same.GroupBy(f => (f.Utc, f.Sign, f.Qty, f.Price)).Select(g => g.OrderByDescending(f => f.Fee).First()).OrderBy(f => f.Utc).ThenBy(f => f.Price).ThenBy(f => f.Qty).ToList();
                for (var i = 1; i < parts.Count; i++) parts[i].Id += "~" + i;
                unique.AddRange(parts);
            }
            return unique;
        }
        // Round trips as ATAS matched them. A trade whose beginning or end ATAS does not know is left out.
        public static List<Closed> Trips(object source)
        {
            var list = new List<Closed>();
            foreach (var t in Api.Copy(Api.Get(source, "HistoryMyTrades")))
            {
                var account = Account(t); var contract = Contract(t);
                decimal open = Api.Number(t, "OpenPrice") ?? 0, close = Api.Number(t, "ClosePrice") ?? 0, lots = Api.Number(t, "OpenVolume") ?? 0;
                if (Practice(account) || contract == null || open <= 0 || close <= 0 || lots == 0 || Api.Get(t, "CloseTime") is not DateTime at || at.Year < 2000) continue;
                list.Add(new Closed { Account = account, Contract = contract, Day = Words.TradeDay(Utc(at)), Lots = Math.Abs(lots), Points = (close - open) * lots });
            }
            return list;
        }
        // The value of one tick, so the journal can price a contract that is not in its own table.
        public static Dictionary<string, Unit> Units(IEnumerable<object> items)
        {
            var units = new Dictionary<string, Unit>();
            foreach (var item in items)
            {
                var security = Api.Get(item, "Security"); if (security == null) continue;
                var contract = Contract(item); if (contract == null || units.ContainsKey(contract)) continue;
                decimal tick = Api.Number(security, "TickSize") ?? 0, cost = Api.Number(security, "TickCost") ?? 0;
                if (tick > 0 && cost > 0 && Api.Get(security, "IsInverseFutures") is not true) units[contract] = new Unit { Tick = tick, Cost = cost, Currency = Api.Text(security, "QuoteCurrency").ToUpperInvariant() };
            }
            return units;
        }
        // The stop that protected a position, as it was first placed. Later moves are not taken, so R keeps the planned risk.
        public static IEnumerable<Stop> Stops(IEnumerable<object> orders, DateTime now)
        {
            foreach (var o in orders)
            {
                if (!Api.Text(o, "Type").Contains("Stop", StringComparison.OrdinalIgnoreCase) || Api.Text(o, "State") != "Active") continue;
                var account = Account(o); var contract = Contract(o); var side = Api.Text(o, "Direction");
                var price = Api.Number(o, "TriggerPrice") ?? 0; if (price <= 0) price = Api.Number(o, "Price") ?? 0;
                var id = Api.Text(o, "Id"); if (id == "") id = Api.Text(o, "ExtId");
                if (Practice(account) || contract == null || price <= 0 || id == "" || (side != "Buy" && side != "Sell")) continue;
                yield return new Stop { Account = account, Contract = contract, Key = "s" + Words.Hash(contract + "\n" + id)[..20], Utc = now, Day = Words.TradeDay(now),
                    Sign = side == "Buy" ? 1 : -1, Qty = Api.Number(o, "QuantityToFill") ?? 0, Price = price };
            }
        }
    }

    /* ---------------- one worker for all charts ---------------- */

    internal static class Hub
    {
        internal static string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "TradeBook");
        // Looks every second. Fills that arrive in a burst are taken once the list is quiet; right after the start ATAS may still be loading, so that takes longer.
        internal static int Pace = 1000, Calm = 2000, Warm = 8000, Burst = 15000;
        internal static Action<string> Browse = url => Process.Start(new ProcessStartInfo(url) { UseShellExecute = true })?.Dispose();
        private static readonly object Gate = new();
        private static readonly List<TradeBookSync> Charts = new();
        private static readonly AutoResetEvent Wake = new(false);
        private static Thread _worker;
        private static DateTime _alone;
        private static bool _offered;
        private static Pairing _pairing;
        private static volatile Cloud _cloud;
        private static FileStream _turn;
        private static (string, Light) _status = ("正在启动", Light.Off);
        public static (string, Light) Status { get { lock (Gate) return _status; } }

        internal static void Say(string text, Light light)
        {
            List<TradeBookSync> charts;
            lock (Gate) { if (_status == (text, light)) return; _status = (text, light); charts = Charts.ToList(); }
            foreach (var c in charts) c.Repaint();
        }
        public static void Join(TradeBookSync chart)
        {
            lock (Gate)
            {
                if (!Charts.Contains(chart)) Charts.Add(chart);
                if (_worker is { IsAlive: true }) { Wake.Set(); return; }
                _worker = new Thread(Run) { IsBackground = true, Name = "TradeBook" };
                _worker.Start();
            }
        }
        public static void Leave(TradeBookSync chart) { lock (Gate) { Charts.Remove(chart); if (Charts.Count == 0) _alone = DateTime.UtcNow; } Wake.Set(); }
        internal static List<TradeBookSync> Open() { lock (Gate) return Charts.ToList(); }

        // Opens the journal page that confirms this computer. The page talks back over 127.0.0.1 only.
        public static void Connect() => ThreadPool.QueueUserWorkItem(_ =>
        {
            try
            {
                lock (Gate)
                {
                    _offered = true; _pairing?.Dispose();
                    _pairing = new Pairing(() => Accounts(), next => { _cloud = next; Say("连接成功，正在读取成交", Light.Busy); Wake.Set(); });
                }
                Say("请在打开的网页里点「确认连接」", Light.Busy);
                Browse(_pairing.Url);
            }
            catch (Exception e) { Log(e); Say("没能打开网页，请检查默认浏览器", Light.Bad); }
        });

        private static List<(string Name, int Fills, string Last)> Accounts()
        {
            var fills = Reader.Fills(Source() ?? throw new InvalidOperationException("ATAS 还没有准备好成交数据。"), Clock.Now);
            var list = fills.GroupBy(f => f.Account).Select(g => (g.Key, g.Count(), g.Max(f => f.Day))).OrderByDescending(a => a.Item3, StringComparer.Ordinal).ToList();
            foreach (var chart in Open())
            {
                var name = Api.Text(Api.Get(Api.Get(chart, "TradingManager"), "Portfolio"), "AccountID");
                if (name != "" && !name.StartsWith("Replay", StringComparison.OrdinalIgnoreCase) && list.All(a => a.Item1 != name)) list.Insert(0, (name, 0, ""));
            }
            return list;
        }
        // ATAS and ATAS X, or two windows of them, must not write the same record in turn. The first one holds this file while it runs.
        private static bool MyTurn()
        {
            if (_turn != null) return true;
            try { Directory.CreateDirectory(Folder); _turn = new FileStream(Path.Combine(Folder, "atas.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); return true; }
            catch (IOException) { return false; }
        }
        internal static object Source() => Open().Select(c => Reader.Source(Api.Get(c, "TradingStatisticsProvider"))).FirstOrDefault(s => s != null);

        private static void Run()
        {
            while (true)
            {
                lock (Gate)
                    // Reloading a chart removes the indicator and adds it again, so the worker waits before it leaves.
                    if (Charts.Count == 0 && DateTime.UtcNow - _alone > TimeSpan.FromSeconds(60)) { _pairing?.Dispose(); _turn?.Dispose(); _turn = null; _worker = null; return; }
                var wait = Pace; var cloud = _cloud;
                try
                {
                    if (!MyTurn()) { Say("另一个 ATAS 正在同步，这里待命", Light.Busy); wait = Pace * 5; }
                    else if (cloud == null && Cloud.Load() is { } saved) { _offered = true; lock (Gate) _cloud ??= saved; wait = 0; }
                    else if (cloud == null)
                    {
                        if (!_offered && Source() != null) Connect();
                        else if (_pairing is { Done: true } && Status.Item2 == Light.Busy) Say("未连接，可在指标设置里勾选「连接」", Light.Off);
                    }
                    else if (Open().Count > 0) cloud.Cycle();
                }
                catch (Rejected e) { cloud.Forget(); lock (Gate) if (_cloud == cloud) _cloud = null; Say(e.Message, Light.Bad); }
                catch (HttpRequestException e) { Log(e); wait = Pace * 20; Say(e is Reply { Code: "PERMISSION_DENIED" } ? "日志拒绝写入，请重新连接" : "网络不通，稍后自动重试", Light.Bad); }
                catch (OperationCanceledException) { wait = Pace * 20; Say("网络太慢，稍后自动重试", Light.Bad); }
                catch (Exception e) { Log(e); wait = Pace * 10; Say("读取成交出错，正在重试", Light.Bad); }
                Wake.WaitOne(wait);
            }
        }
        // A short local log, for support. It holds no account numbers, prices or sign-in details.
        internal static void Log(Exception e)
        {
            try
            {
                Directory.CreateDirectory(Folder);
                var file = Path.Combine(Folder, "atas.log");
                if (File.Exists(file) && new FileInfo(file).Length > 200000) File.Delete(file);
                File.AppendAllText(file, DateTime.UtcNow.ToString("u") + " " + e.GetType().Name + " " + e.Message + "\n" + e.StackTrace + "\n");
            }
            catch { }
        }
    }

    internal sealed class Rejected : Exception { public Rejected(string m) : base(m) { } }
    // An answer that is not a success. Code is only set when it really came from the journal's server, not from a proxy or a hotel login page.
    internal sealed class Reply : HttpRequestException
    {
        public string Code { get; }
        public Reply(HttpStatusCode status, string code) : base("HTTP " + (int)status + " " + code, null, status) { Code = code; }
    }

    /* ---------------- the journal ---------------- */

    internal sealed class Cloud
    {
        // Public web identifiers of the journal. Access is limited by the signed-in user's own rules.
        internal static string AuthUrl = "https://securetoken.googleapis.com/v1/token?key=AIzaSyC_1hZJTUXpG_TarigKDCKyXkLIE3TCLNQ";
        internal static string StoreUrl = "https://firestore.googleapis.com/v1/";
        private const string Database = "projects/jp-journal-c7ab9/databases/(default)/documents";
        private static readonly HttpClient Http = new(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(25) };
        private readonly string _uid, _device, _from;
        private readonly HashSet<string> _skip;
        private string _refresh, _access;
        private DateTime _accessUntil, _checked, _full, _moved, _first;
        private (int, int) _seen = (-1, -1);
        private bool _left, _warm;
        private List<Fill> _fills = new();
        private Dictionary<(string, string, string), (decimal Lots, decimal Points, int Trips)> _trips = new();
        private Dictionary<string, Unit> _units = new();
        private readonly Dictionary<string, (string Mark, int Count)> _sent = new();
        private readonly Dictionary<string, string> _refused = new();
        private readonly Dictionary<string, Stop> _stops = new();
        private readonly Dictionary<string, int> _odd = new();

        public Cloud(string uid, string refresh, string device, IEnumerable<string> skip, string from)
        {
            _uid = uid; _refresh = refresh; _device = device; _skip = new HashSet<string>(skip); _from = from ?? "";
            try
            {
                var lines = File.ReadAllLines(Ledger);
                if (lines.Length > 0 && lines[0] == device) foreach (var l in lines.Skip(1)) { var p = l.Split('\t'); if (p.Length >= 2) _sent[p[0]] = (p[1], p.Length > 2 && int.TryParse(p[2], out var n) ? n : 0); }
            }
            catch { }
        }
        private static string Secret => Path.Combine(Hub.Folder, "atas-link.dat");
        private static string Ledger => Path.Combine(Hub.Folder, "atas-sent.txt");

        public static Cloud Load()
        {
            try
            {
                if (!File.Exists(Secret)) return null;
                using var d = JsonDocument.Parse(Vault.Open(File.ReadAllBytes(Secret)));
                var s = d.RootElement;
                if (Json.Field(s, "uid") == "" || Json.Field(s, "refresh") == "") return null;
                Reader.LocalTimes = Json.Field(s, "times") == "local";
                return new Cloud(Json.Field(s, "uid"), Json.Field(s, "refresh"), Json.Field(s, "device"), Json.List(s, "skip"), Json.Field(s, "from"));
            }
            catch (Exception e) { Hub.Log(e); return null; }
        }
        public void Save()
        {
            Directory.CreateDirectory(Hub.Folder);
            Replace(Secret, Vault.Close(Json.Bytes(Json.Of(("uid", _uid), ("refresh", _refresh), ("device", _device), ("from", _from), ("times", Reader.LocalTimes ? "local" : "utc"), ("skip", _skip.ToList())))));
        }
        private void SaveLedger() { try { Replace(Ledger, Encoding.UTF8.GetBytes(_device + "\n" + string.Join("\n", _sent.Select(p => p.Key + "\t" + p.Value.Mark + "\t" + Words.Of(p.Value.Count))))); } catch (Exception e) { Hub.Log(e); } }
        private static void Replace(string file, byte[] data)
        {
            var temp = file + ".tmp";
            File.WriteAllBytes(temp, data);
            if (!OperatingSystem.IsWindows()) File.SetUnixFileMode(temp, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            File.Move(temp, file, true);
        }
        // Another window may have connected anew in the meantime. Its sign-in is not touched.
        public void Forget() { try { if (Load() is { } now && now._device != _device) return; File.Delete(Secret); File.Delete(Ledger); } catch { } }

        private static string Send(HttpMethod method, string url, HttpContent body, string bearer)
        {
            HttpRequestMessage Ask() { var q = new HttpRequestMessage(method, url) { Content = body }; if (bearer != null) q.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer); return q; }
            HttpResponseMessage answer;
            try { answer = Http.Send(Ask()); }
            catch (HttpRequestException e) when (e.StatusCode == null) { Thread.Sleep(400); answer = Http.Send(Ask()); } // dropped: writes only ever replace the same values
            using var r = answer;
            using var s = new StreamReader(r.Content.ReadAsStream(), Encoding.UTF8);
            var text = s.ReadToEnd();
            if (r.IsSuccessStatusCode) { Clock.Learn(r.Headers.Date); return text; }
            var code = "";
            try { using var d = JsonDocument.Parse(text); if (d.RootElement.TryGetProperty("error", out var e)) code = Json.Field(e, "status") is { Length: > 0 } status && url.StartsWith(StoreUrl) ? status : Json.Field(e, "message"); } catch (JsonException) { }
            throw new Reply(r.StatusCode, code);
        }
        // Rejected only when the journal sign-in itself is no longer valid.
        public void Login()
        {
            if (_access != null && DateTime.UtcNow < _accessUntil) return;
            string json;
            try { json = Send(HttpMethod.Post, AuthUrl, new FormUrlEncodedContent(new Dictionary<string, string> { ["grant_type"] = "refresh_token", ["refresh_token"] = _refresh }), null); }
            catch (Reply e) when (e.Code is "TOKEN_EXPIRED" or "INVALID_REFRESH_TOKEN" or "USER_DISABLED" or "USER_NOT_FOUND") { throw new Rejected("日志登录已失效，请在指标设置里重新连接"); }
            using var d = JsonDocument.Parse(json);
            string Field(string n) => Json.Field(d.RootElement, n);
            if (Field("id_token") == "" || Field("user_id") != _uid) throw new Rejected("日志账号不一致，请在指标设置里重新连接");
            _access = Field("id_token"); _accessUntil = DateTime.UtcNow.AddMinutes(50);
            if (Field("refresh_token") is { Length: > 0 } next && next != _refresh) { _refresh = next; Save(); }
        }
        private string Doc(string id) => Database + "/users/" + _uid + "/data/" + id;
        private void CheckLink()
        {
            string json;
            try { json = Send(HttpMethod.Get, StoreUrl + Doc("tv_link") + "?mask.fieldPaths=device", null, _access); }
            catch (Reply e) when (e.Code == "NOT_FOUND") { throw new Rejected("网页已断开这台电脑"); }
            using var d = JsonDocument.Parse(json);
            var device = d.RootElement.TryGetProperty("fields", out var f) && f.TryGetProperty("device", out var v) ? Json.Field(v, "stringValue") : "";
            if (device != _device) throw new Rejected("网页已断开，或改用了另一台电脑");
        }
        private static object Str(string s) => Json.Of(("stringValue", s));
        private static object Int(int n) => Json.Of(("integerValue", Words.Of(n)));
        private static object Map(IEnumerable<KeyValuePair<string, string>> rows) => Json.Of(("mapValue", Json.Of(("fields", rows.ToDictionary(p => p.Key, p => Str(p.Value))))));
        private void Commit(string doc, Dictionary<string, object> fields, IEnumerable<string> mask)
        {
            fields["at"] = Json.Of(("timestampValue", Words.Time(Clock.Now)));
            var body = Json.Text(Json.Of(("writes", new[] { Json.Of(("update", Json.Of(("name", Doc(doc)), ("fields", fields))), ("updateMask", Json.Of(("fieldPaths", mask.Append("at").ToList())))) })));
            try { Send(HttpMethod.Post, StoreUrl + Database + ":commit", new StringContent(body, Encoding.UTF8, "application/json"), _access); }
            catch (Reply e) when (e.StatusCode == HttpStatusCode.Unauthorized) { _access = null; throw; }
        }

        // The position ATAS reports for the instrument and account of each chart that carries the indicator.
        private static Dictionary<(string, string), decimal> Positions()
        {
            var known = new Dictionary<(string, string), decimal>();
            foreach (var chart in Hub.Open())
            {
                var p = Api.Get(Api.Get(chart, "TradingManager"), "Position");
                if (p == null || Reader.Contract(p) is not { } contract || Api.Number(p, "Volume") is not { } volume) continue;
                known[(Reader.Account(p), contract)] = volume;
            }
            return known;
        }

        internal void Cycle()
        {
            var source = Hub.Source();
            if (source == null) { Hub.Say("等待 ATAS 连接账户", Light.Busy); return; }
            if (!Api.Has(source, "MyTrades")) { Hub.Say("这个 ATAS 版本读不到成交，请更新 ATAS", Light.Bad); return; }
            DateTime now = Clock.Now, tick = DateTime.UtcNow;
            foreach (var chart in Hub.Open())
                foreach (var s in Reader.Stops(Api.Copy(Api.Get(Api.Get(chart, "TradingManager"), "Orders")), now))
                    _stops.TryAdd(s.Account + "\n" + s.Key, s);
            var beat = tick - _checked > TimeSpan.FromMinutes(10);
            if (beat) { Login(); CheckLink(); }

            // A half-loaded list would show trades that never happened, so it is only read once it has stopped growing.
            var trades = Api.Copy(Api.Get(source, "MyTrades")); var seen = (trades.Count, Api.Copy(Api.Get(source, "HistoryMyTrades")).Count);
            var calm = TimeSpan.FromMilliseconds(_warm ? Hub.Calm : Hub.Warm);
            var changed = seen != _seen;
            if (changed) { if (tick - _moved >= calm) _first = tick; _seen = seen; _moved = tick; _left = true; }
            if (tick - _moved < calm && !(_warm && tick - _first > TimeSpan.FromMilliseconds(Hub.Burst))) { if (!_warm) Hub.Say("正在读取成交", Light.Busy); return; }
            // The fills are read again once a minute even when none is new: a commission can arrive late.
            var fresh = _left || tick - _full > TimeSpan.FromMinutes(1);
            if (fresh)
            {
                var local = Reader.LocalTimes;
                _fills = Reader.Fills(source, now).Where(f => !_skip.Contains(f.Account) && string.CompareOrdinal(f.Day, _from) >= 0).ToList();
                _trips = Reader.Trips(source).GroupBy(t => (t.Account, t.Day, t.Contract)).ToDictionary(g => g.Key, g => (g.Sum(t => t.Lots), g.Sum(t => t.Points), g.Count()));
                _units = Reader.Units(trades.Concat(Hub.Open().Select(c => Api.Get(Api.Get(c, "TradingManager"), "Position")).Where(p => p != null)));
                if (local != Reader.LocalTimes) Save();
                _full = tick;
            }
            var today = Words.TradeDay(now); var real = Positions();
            var accounts = _fills.Select(f => f.Account).Distinct().ToList();
            var days = _fills.GroupBy(f => (f.Account, f.Day)).OrderBy(g => g.Key.Day, StringComparer.Ordinal).ToList();
            var due = new List<(string Id, string Mark, string Account, string Day, List<Fill> Fills, string Held, string Units, string Check, List<Stop> Stops)>();
            foreach (var day in fresh ? days : days.Where(d => d.Key.Day == today))
            {
                var fills = day.GroupBy(f => f.Key).Select(g => g.First()).OrderBy(f => f.Utc).ThenBy(f => f.Id, StringComparer.Ordinal).ToList();
                var held = "";
                if (day.Key.Day == today)
                {
                    var list = new List<string>();
                    foreach (var c in fills.GroupBy(f => f.Contract).OrderBy(c => c.Key, StringComparer.Ordinal))
                    {
                        if (!real.TryGetValue((day.Key.Account, c.Key), out var volume)) continue;
                        // A fill and its position arrive a moment apart. Only a difference that lasts is reported.
                        var name = day.Key.Account + "\n" + c.Key;
                        _odd[name] = volume == c.Sum(f => f.Sign * f.Qty) ? 0 : _odd.GetValueOrDefault(name) + 1;
                        if (_odd[name] is 0 or > 5) list.Add(Json.Text(new object[] { c.Key, volume }));
                    }
                    held = "[" + string.Join(",", list) + "]";
                }
                var stops = _stops.Values.Where(s => !s.Sent && s.Account == day.Key.Account && s.Day == day.Key.Day).ToList();
                var id = "tv_" + Words.Hash("atas\n" + day.Key.Account)[..16] + "_" + day.Key.Day; // never shares a record with the NinjaTrader add-on
                var contracts = fills.Select(f => f.Contract).Distinct().OrderBy(c => c, StringComparer.Ordinal).ToList();
                var units = "[" + string.Join(",", contracts.Where(_units.ContainsKey).Select(c => Json.Text(new object[] { c, _units[c].Tick, _units[c].Cost, _units[c].Currency }))) + "]";
                var check = "[" + string.Join(",", contracts.Where(c => _trips.ContainsKey((day.Key.Account, day.Key.Day, c))).Select(c => { var t = _trips[(day.Key.Account, day.Key.Day, c)]; return Json.Text(new object[] { c, t.Lots, t.Points, t.Trips }); })) + "]";
                var mark = Words.Hash(string.Join("\n", fills.Select(f => f.Value)) + "\n" + held + "\n" + units + "\n" + check)[..24];
                _sent.TryGetValue(id, out var old);
                // What the journal already holds is never replaced by less, for example while ATAS is still loading or after its statistics were cleared.
                if (fills.Count < old.Count || _refused.GetValueOrDefault(id) == mark) continue;
                if (stops.Count > 0 || old.Mark != mark) due.Add((id, mark, day.Key.Account, day.Key.Day, fills, held, units, check, stops));
            }
            _left = due.Count > 0; // stays set when the connection drops half way, so the rest follows at once
            if (due.Count > 0) Login();
            for (var i = 0; i < due.Count; i++)
            {
                var d = due[i];
                if (due.Count > 3) Hub.Say($"正在上传历史成交 {i + 1}/{due.Count} 天", Light.Busy);
                // The record of one account and one trading day. See atas/FORMAT.md.
                var fields = new Dictionary<string, object> { ["account"] = Str(d.Account), ["day"] = Str(d.Day), ["platform"] = Str("atas"), ["format"] = Int(2), ["count"] = Int(d.Fills.Count),
                    ["units"] = Str(d.Units), ["check"] = Str(d.Check), ["fills"] = Map(d.Fills.Select(f => KeyValuePair.Create(f.Key, f.Value))) };
                var mask = fields.Keys.ToList();
                if (d.Held != "") { fields["positions"] = Str(d.Held); mask.Add("positions"); }
                if (d.Stops.Count > 0) { fields["stops"] = Map(d.Stops.Select(s => KeyValuePair.Create(s.Key, s.Value))); mask.AddRange(d.Stops.Select(s => "stops." + s.Key)); }
                try { Commit(d.Id, fields, mask); }
                catch (Reply e) when (e.Code is "INVALID_ARGUMENT" or "OUT_OF_RANGE") { Hub.Log(e); _refused[d.Id] = d.Mark; continue; } // one bad day does not hold up the others
                _refused.Remove(d.Id);
                foreach (var s in d.Stops) s.Sent = true;
                _sent[d.Id] = (d.Mark, d.Fills.Count);
                if (i % 20 == 19) SaveLedger();
            }
            // The page normally reads the last weeks only. Older days that arrive late ask it to look at everything once.
            if (due.Any(d => string.CompareOrdinal(d.Day, Words.TradeDay(now.AddDays(-10))) < 0)) Commit("tv_link", Json.Of(("cursor", Json.Of(("nullValue", null)))), new[] { "cursor" });
            _left = false; _warm = true;
            if (due.Count > 0) SaveLedger();
            if (beat)
            {
                Commit("tv_status", Json.Of(("device", Str(_device)), ("platform", Str("atas")), ("online", Int(accounts.Count)), ("fills", Int(_fills.Count)), ("version", Str(Version))), new[] { "device", "platform", "online", "fills", "version" });
                _checked = tick;
            }
            foreach (var old in _stops.Where(s => s.Value.Sent && now - s.Value.Utc > TimeSpan.FromDays(3)).Select(s => s.Key).ToList()) _stops.Remove(old);
            Hub.Say(_refused.Count > 0 ? $"有 {_refused.Count} 天的成交没能上传" : accounts.Count == 0 ? "已连接，有成交后自动上传" : $"已同步 {accounts.Count} 个账户 · {DateTime.Now:HH:mm}", _refused.Count > 0 ? Light.Bad : Light.On);
        }
        private static string Version => typeof(Cloud).Assembly.GetName().Version + " / ATAS " + typeof(Indicator).Assembly.GetName().Version;
    }

    // The journal sign-in is kept for the current user only: Windows data protection, or a private file elsewhere.
    internal static class Vault
    {
        [StructLayout(LayoutKind.Sequential)] private struct Blob { public int Size; public IntPtr Data; }
        [DllImport("crypt32.dll", SetLastError = true)] private static extern bool CryptProtectData(ref Blob data, IntPtr about, ref Blob salt, IntPtr a, IntPtr b, int flags, out Blob result);
        [DllImport("crypt32.dll", SetLastError = true)] private static extern bool CryptUnprotectData(ref Blob data, IntPtr about, ref Blob salt, IntPtr a, IntPtr b, int flags, out Blob result);
        [DllImport("kernel32.dll")] private static extern IntPtr LocalFree(IntPtr memory);
        private static readonly byte[] Salt = Encoding.UTF8.GetBytes("TradeBookATAS");

        private static byte[] Turn(byte[] data, bool close)
        {
            if (!OperatingSystem.IsWindows()) return data;
            var a = GCHandle.Alloc(data, GCHandleType.Pinned); var b = GCHandle.Alloc(Salt, GCHandleType.Pinned);
            try
            {
                Blob from = new() { Size = data.Length, Data = a.AddrOfPinnedObject() }, salt = new() { Size = Salt.Length, Data = b.AddrOfPinnedObject() };
                if (!(close ? CryptProtectData(ref from, IntPtr.Zero, ref salt, IntPtr.Zero, IntPtr.Zero, 1, out var to) : CryptUnprotectData(ref from, IntPtr.Zero, ref salt, IntPtr.Zero, IntPtr.Zero, 1, out to)))
                    throw new CryptographicException(Marshal.GetLastWin32Error());
                try { var result = new byte[to.Size]; Marshal.Copy(to.Data, result, 0, to.Size); return result; } finally { LocalFree(to.Data); }
            }
            finally { a.Free(); b.Free(); }
        }
        public static byte[] Close(byte[] data) => Turn(data, true);
        public static byte[] Open(byte[] data) => Turn(data, false);
    }

    // A one-time handshake with the journal page. It listens on 127.0.0.1 only and closes after the connection.
    internal sealed class Pairing : IDisposable
    {
        internal const string Site = "https://0923cjp-cmyk.github.io", Mirror = "https://tradebook-journal-d5n.pages.dev";
        private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
        private readonly string _host, _token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        private readonly Func<List<(string Name, int Fills, string Last)>> _accounts;
        private readonly Action<Cloud> _ready;
        private readonly DateTime _end = DateTime.UtcNow.AddMinutes(15);
        private volatile bool _stopped;
        public string Url { get; }
        public bool Done => _stopped;

        public Pairing(Func<List<(string, int, string)>> accounts, Action<Cloud> ready)
        {
            _accounts = accounts; _ready = ready;
            _listener.Start(4);
            var port = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _host = "127.0.0.1:" + port;
            Url = Site + "/tradebook/?connect=atas#pair=" + port + "." + _token;
            new Thread(Serve) { IsBackground = true, Name = "TradeBook pairing" }.Start();
        }
        public void Dispose() { _stopped = true; try { _listener.Stop(); } catch { } }
        private void Serve()
        {
            try
            {
                while (!_stopped && DateTime.UtcNow < _end)
                {
                    if (!_listener.Pending()) { Thread.Sleep(60); continue; }
                    try
                    {
                        using var client = _listener.AcceptTcpClient();
                        client.ReceiveTimeout = 2500; client.SendTimeout = 4000;
                        Handle(client.GetStream());
                    }
                    catch (Exception e) when (e is IOException or SocketException) { }
                }
            }
            catch (Exception e) when (e is ObjectDisposedException or InvalidOperationException or SocketException) { }
            finally { Dispose(); }
        }
        private void Handle(NetworkStream stream)
        {
            var buffer = new byte[65536]; int n = 0, split = -1, length = 0; var first = "";
            Dictionary<string, string> headers = null; var deadline = DateTime.UtcNow.AddSeconds(4);
            while (n < buffer.Length && DateTime.UtcNow < deadline)
            {
                var size = stream.Read(buffer, n, buffer.Length - n); if (size <= 0) return;
                n += size;
                if (headers == null)
                {
                    var text = Encoding.ASCII.GetString(buffer, 0, n);
                    split = text.IndexOf("\r\n\r\n", StringComparison.Ordinal);
                    if (split < 0) continue;
                    var lines = text[..split].Split("\r\n");
                    first = lines[0]; headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    foreach (var line in lines.Skip(1))
                    {
                        var p = line.IndexOf(':'); if (p <= 0 || !headers.TryAdd(line[..p], line[(p + 1)..].Trim())) return;
                    }
                    if (headers.TryGetValue("Content-Length", out var len) && (!int.TryParse(len, out length) || length < 0 || length > 50000)) return;
                }
                if (n >= split + 4 + length) break;
            }
            if (headers == null || n < split + 4 + length || _stopped) return;
            if (!headers.TryGetValue("Host", out var h) || h != _host || !headers.TryGetValue("Origin", out var o) || (o != Site && o != Mirror)) return;
            bool preflight = first == "OPTIONS /pair HTTP/1.1", post = first == "POST /pair HTTP/1.1";
            if (!preflight && !post && first != "GET /pair HTTP/1.1") return;
            if (!preflight && (!headers.TryGetValue("Authorization", out var k) || k != "Bearer " + _token)) return;
            object answer = null; Cloud next = null;
            if (post)
                try
                {
                    using var d = JsonDocument.Parse(buffer.AsMemory(split + 4, length));
                    string Field(string name) => Json.Field(d.RootElement, name);
                    string uid = Field("uid"), refresh = Field("refresh"), device = Field("device"), from = Field("from");
                    if (!Regex.IsMatch(uid, "^[A-Za-z0-9]{6,128}$") || refresh.Length < 20 || !Regex.IsMatch(device, "^[a-f0-9]{32}$") || !Regex.IsMatch(from, @"^(\d{4}-\d\d-\d\d)?$")) answer = Json.Of(("error", "配对信息不完整。"));
                    else
                    {
                        next = new Cloud(uid, refresh, device, Json.List(d.RootElement, "skip"), from);
                        next.Login(); next.Save(); answer = Json.Of(("ok", true));
                    }
                }
                catch (Exception e) { Hub.Log(e); next = null; answer = Json.Of(("error", "ATAS 没能登录日志，请检查网络或代理后重试。")); }
            else if (!preflight)
                try { answer = Json.Of(("version", 5), ("platform", "atas"), ("accounts", _accounts().Select(a => Json.Of(("name", a.Name), ("fills", a.Fills), ("last", a.Last))).ToList())); }
                catch (Exception e) { Hub.Log(e); answer = Json.Of(("error", e is InvalidOperationException ? e.Message : "读取 ATAS 账户出错，请重试。")); }
            var data = answer == null ? Array.Empty<byte>() : Json.Bytes(answer);
            var head = Encoding.ASCII.GetBytes("HTTP/1.1 " + (preflight ? "204 No Content" : "200 OK") +
                "\r\nConnection: close\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nVary: Origin\r\nAccess-Control-Allow-Origin: " + o +
                "\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Private-Network: true\r\n" +
                (preflight ? "" : "Content-Length: " + data.Length + "\r\n") + "\r\n");
            stream.Write(head, 0, head.Length); stream.Write(data, 0, data.Length); stream.Flush();
            if (next != null) { _stopped = true; _ready(next); }
        }
    }
}
