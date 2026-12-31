// TradeBook NT8 read-only link. Pair once, then matched account fills upload by themselves.
// No broker credentials are read and no order method is called.
// The journal sign-in is kept with Windows DPAPI for the current Windows user.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using NinjaTrader.Cbi;
using NinjaTrader.NinjaScript;
using NinjaTrader.Gui.Tools;

namespace NinjaTrader.Gui.NinjaScript
{
    public class TradeBookLink : AddOnBase
    {
        private NTMenuItem root, item;
        private Window panel;
        private TradeBookPair pair;
        private TradeBookCloud cloud;

        protected override void OnStateChange()
        {
            if (State == State.SetDefaults) { Name = "TradeBook Link"; Description = "Upload read-only executions to your TradeBook journal."; }
            if (State == State.Terminated) { StopPairing(); Replace(null); }
        }
        protected override void OnWindowCreated(Window window)
        {
            var center = window as ControlCenter;
            if (center == null || item != null) return;
            root = center.FindFirst("ControlCenterMenuItemNew") as NTMenuItem;
            if (root == null) return;
            item = new NTMenuItem {Header = "TradeBook", Style = Application.Current.TryFindResource("MainMenuItem") as Style};
            root.Items.Add(item);
            item.Click += ShowPanel;
            if (cloud == null) Replace(TradeBookCloud.Load());
        }
        protected override void OnWindowDestroyed(Window window)
        {
            if (!(window is ControlCenter) || item == null) return;
            item.Click -= ShowPanel;
            root.Items.Remove(item);
            item = null;
            if (panel != null) panel.Close();
            StopPairing();
            Replace(null);
        }
        private void StopPairing()
        {
            var old = Interlocked.Exchange(ref pair, null);
            if (old != null) old.Dispose();
        }
        private void Replace(TradeBookCloud next)
        {
            var old = Interlocked.Exchange(ref cloud, next);
            if (old != null && old != next) old.Dispose();
            if (next != null) next.Start();
        }
        private void ShowPanel(object sender, RoutedEventArgs args)
        {
            if (panel != null) { panel.Activate(); return; }
            var wrap = new StackPanel {Margin = new Thickness(22)};
            panel = new Window {Title = "TradeBook  ·  自动同步", Width = 440, Height = 470, MinWidth = 360, MinHeight = 380,
                WindowStartupLocation = WindowStartupLocation.CenterScreen, Content = wrap};
            var title = new TextBlock {Text = "选择要同步的账户", FontSize = 16, FontWeight = FontWeights.SemiBold};
            var list = new StackPanel();
            var scroll = new ScrollViewer {Content = list, MaxHeight = 170, Margin = new Thickness(0,12,0,12)};
            var boxes = new List<CheckBox>();
            var saved = cloud == null ? null : cloud.Accounts;
            foreach (string name in TradeBookFills.Connected())
            {
                var box = new CheckBox {Content = name, Tag = name, IsChecked = saved == null || saved.Contains(name), Margin = new Thickness(0,4,0,4)};
                boxes.Add(box); list.Children.Add(box);
            }
            var tip = new TextBlock {TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0,0,0,12),
                Text = boxes.Count == 0 ? "没有已连接的账户。请先登录 Lucid 提供的 Tradovate 账号，再重新打开此窗口。"
                    : "只读取成交与持仓，不会下单。首次连接后，每次打开 NinjaTrader 都会自动同步。"};
            var go = new Button {MinHeight = 34};
            var stop = new Button {Content = "停止并忘记此电脑", MinHeight = 30, Margin = new Thickness(0,8,0,0)};
            var state = new TextBlock {TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0,12,0,0)};
            Action refresh = () => {
                var c = cloud;
                bool linked = c != null && !c.Closed;
                go.Content = linked ? "保存账户选择" : "连接 TradeBook";
                go.IsEnabled = boxes.Count > 0;
                stop.IsEnabled = linked;
                if (linked) state.Text = c.Status;
                else if (pair != null) state.Text = "请在打开的网页里确认连接。";
                else if (c != null) state.Text = c.Status;
            };
            go.Click += (s,e) => {
                var chosen = new List<string>();
                foreach (var box in boxes) if (box.IsChecked == true) chosen.Add((string)box.Tag);
                if (chosen.Count == 0) { state.Text = "请至少选择一个账户。"; return; }
                if (cloud != null && !cloud.Closed) { cloud.Select(chosen); refresh(); return; }
                try {
                    StopPairing();
                    var dispatcher = panel.Dispatcher;
                    pair = new TradeBookPair(chosen, next => dispatcher.BeginInvoke(new Action(() => { Replace(next); })));
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(pair.Url) {UseShellExecute = true});
                    refresh();
                } catch { StopPairing(); state.Text = "未能打开网页，请检查默认浏览器。"; }
            };
            stop.Click += (s,e) => { if (cloud != null) cloud.Forget("已停止。日志中的交易已保留。"); refresh(); };
            var timer = new System.Windows.Threading.DispatcherTimer {Interval = TimeSpan.FromSeconds(1)};
            timer.Tick += (s,e) => refresh();
            wrap.Children.Add(title); wrap.Children.Add(scroll); wrap.Children.Add(tip);
            wrap.Children.Add(go); wrap.Children.Add(stop); wrap.Children.Add(state);
            panel.Closed += (s,e) => { timer.Stop(); StopPairing(); panel = null; };
            refresh(); timer.Start(); panel.Show();
        }
    }

    internal sealed class TradeBookFill
    {
        public string Contract, Id, Day; public DateTime Utc; public int Sign, Qty; public double Price, Fee;
        public string Key { get { return "x" + TradeBookText.Hash(Contract + "\n" + Id).Substring(0,32); } }
        public string Value(string boot)
        {
            var inv = CultureInfo.InvariantCulture;
            return string.Join("|", new[] {boot, Utc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ",inv), Sign.ToString(inv), Qty.ToString(inv),
                Price.ToString("R",inv), Fee.ToString("R",inv), Contract, Id});
        }
    }

    internal static class TradeBookFills
    {
        private static TimeZoneInfo chicago;
        public static List<string> Connected()
        {
            var names = new List<string>();
            lock (Account.All) foreach (var a in Account.All)
                if (a.Connection != null && a.Connection.Status == ConnectionStatus.Connected && !Regex.IsMatch(a.Name,"^(Sim|Playback|Backtest)",RegexOptions.IgnoreCase))
                    names.Add(a.Name);
            return names;
        }
        public static Account Find(string name)
        {
            lock (Account.All) foreach (var a in Account.All)
                if (a.Name == name && a.Connection != null && a.Connection.Status == ConnectionStatus.Connected) return a;
            return null;
        }
        // CME trading day: 17:00 Chicago starts the next day.
        public static string TradeDay(DateTime utc)
        {
            if (chicago == null)
                try { chicago = TimeZoneInfo.FindSystemTimeZoneById("Central Standard Time"); }
                catch { chicago = TimeZoneInfo.FindSystemTimeZoneById("America/Chicago"); }
            return TimeZoneInfo.ConvertTimeFromUtc(utc,chicago).AddHours(7).ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);
        }
        private static string Contract(Instrument i)
        {
            return i.MasterInstrument.Name + "FGHJKMNQUVXZ"[i.Expiry.Month-1] + (i.Expiry.Year%100).ToString("00",CultureInfo.InvariantCulture);
        }
        public static List<TradeBookFill> Read(Account account, out string positions)
        {
            var fills = new List<TradeBookFill>();
            var zone = NinjaTrader.Core.Globals.GeneralOptions.TimeZoneInfo;
            lock (account.Executions) foreach (Execution e in account.Executions)
            {
                if (e.Instrument.MasterInstrument.InstrumentType != InstrumentType.Future) continue;
                if (string.IsNullOrWhiteSpace(e.ExecutionId)) throw new InvalidOperationException("成交缺少编号，已暂停。");
                var time = DateTime.SpecifyKind(e.Time,DateTimeKind.Unspecified);
                if (zone.IsAmbiguousTime(time) || zone.IsInvalidTime(time)) throw new InvalidOperationException("成交时间处于夏令时切换时刻，已暂停。");
                bool buy;
                if (e.Order != null) buy = e.Order.OrderAction == OrderAction.Buy || e.Order.OrderAction == OrderAction.BuyToCover;
                else if (e.MarketPosition == MarketPosition.Long || e.MarketPosition == MarketPosition.Short) buy = e.MarketPosition == MarketPosition.Long;
                else throw new InvalidOperationException("成交缺少方向，已暂停。");
                var utc = TimeZoneInfo.ConvertTimeToUtc(time,zone);
                fills.Add(new TradeBookFill {Contract = Contract(e.Instrument), Id = e.ExecutionId, Utc = utc, Day = TradeDay(utc),
                    Sign = buy ? 1 : -1, Qty = e.Quantity, Price = e.Price, Fee = Math.Abs(e.Commission)});
            }
            var open = new List<string>();
            lock (account.Positions) foreach (Position p in account.Positions)
                if (p.Instrument.MasterInstrument.InstrumentType == InstrumentType.Future && p.MarketPosition != MarketPosition.Flat)
                    open.Add("[" + TradeBookText.Json(Contract(p.Instrument)) + "," + (p.MarketPosition == MarketPosition.Long ? p.Quantity : -p.Quantity).ToString(CultureInfo.InvariantCulture) + "]");
            open.Sort(StringComparer.Ordinal);
            positions = "[" + string.Join(",",open) + "]";
            return fills;
        }
    }

    internal static class TradeBookText
    {
        public static string Hash(string s)
        {
            using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(s))).Replace("-","").ToLowerInvariant();
        }
        public static string Random(int size)
        {
            var b = new byte[size];
            using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(b);
            return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();
        }
        public static string Json(string s)
        {
            var b = new StringBuilder("\"");
            foreach (char c in s)
                if (c == '"' || c == '\\') b.Append('\\').Append(c);
                else if (c < 32) b.Append("\\u").Append(((int)c).ToString("x4"));
                else b.Append(c);
            return b.Append('"').ToString();
        }
        // Only used for token-like values, which contain no JSON escapes.
        public static string Pick(string json, string name)
        {
            var m = Regex.Match(json,"\"" + Regex.Escape(name) + "\"\\s*:\\s*\"([^\"\\\\]*)\"");
            return m.Success ? m.Groups[1].Value : "";
        }
    }

    internal sealed class TradeBookCloud : IDisposable
    {
        // Public web identifiers of the journal. Access is limited by the signed-in user's own rules.
        internal static string AuthUrl = "https://securetoken.googleapis.com/v1/token?key=AIzaSyC_1hZJTUXpG_TarigKDCKyXkLIE3TCLNQ";
        internal static string StoreUrl = "https://firestore.googleapis.com/v1/";
        internal static string FilePath;
        internal static int Pace = 15000;
        const string Database = "projects/jp-journal-c7ab9/databases/(default)/documents";
        private readonly string uid, device, boot = DateTime.UtcNow.ToString("yyyyMMddHHmmss",CultureInfo.InvariantCulture);
        private readonly Dictionary<string,string> sent = new Dictionary<string,string>();
        private readonly ManualResetEvent quit = new ManualResetEvent(false);
        private readonly AutoResetEvent wake = new AutoResetEvent(false);
        private readonly object gate = new object();
        private string refresh, access;
        private DateTime accessUntil, checkedAt;
        private List<string> accounts;
        private Thread worker;
        private volatile bool closed;
        private volatile string status = "正在连接…";
        public bool Closed { get { return closed; } }
        public string Status { get { return status; } }
        public List<string> Accounts { get { lock (gate) return new List<string>(accounts); } }

        private sealed class Rejected : Exception { public Rejected(string m) : base(m) {} }

        public TradeBookCloud(string uid, string refresh, string device, IEnumerable<string> names)
        {
            this.uid = uid; this.refresh = refresh; this.device = device; accounts = new List<string>(names);
        }
        private static string Store { get { return FilePath ?? Path.Combine(NinjaTrader.Core.Globals.UserDataDir,"TradeBookLink.dat"); } }
        // Reflection keeps the script free of an extra assembly reference in the NinjaScript compiler.
        private static byte[] Protect(byte[] data, bool on)
        {
            const string lib = ", System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a";
            var type = Type.GetType("System.Security.Cryptography.ProtectedData" + lib,true);
            var scope = Type.GetType("System.Security.Cryptography.DataProtectionScope" + lib,true);
            return (byte[])type.GetMethod(on ? "Protect" : "Unprotect").Invoke(null,new object[] {data,Encoding.UTF8.GetBytes("TradeBookLink"),Enum.Parse(scope,"CurrentUser")});
        }
        public static TradeBookCloud Load()
        {
            try {
                if (!File.Exists(Store)) return null;
                var part = Encoding.UTF8.GetString(Protect(File.ReadAllBytes(Store),false)).Split('\n');
                if (part.Length < 4 || part[0] != "1") return null;
                var names = new List<string>();
                for (int i = 4; i < part.Length; i++) names.Add(Encoding.UTF8.GetString(Convert.FromBase64String(part[i])));
                return new TradeBookCloud(part[1],part[2],part[3],names);
            } catch { return null; }
        }
        public void Save()
        {
            lock (gate) {
                if (closed) return;
                var part = new List<string> {"1",uid,refresh,device};
                foreach (string n in accounts) part.Add(Convert.ToBase64String(Encoding.UTF8.GetBytes(n)));
                string temp = Store + ".tmp";
                File.WriteAllBytes(temp,Protect(Encoding.UTF8.GetBytes(string.Join("\n",part)),true));
                if (File.Exists(Store)) File.Delete(Store);
                File.Move(temp,Store);
            }
        }
        public void Select(List<string> names)
        {
            lock (gate) accounts = new List<string>(names);
            try { Save(); } catch { status = "账户选择未能保存。"; }
            checkedAt = DateTime.MinValue; wake.Set();
        }
        public void Forget(string why)
        {
            lock (gate) { closed = true; try { File.Delete(Store); } catch {} }
            status = why; quit.Set();
        }
        public void Dispose() { closed = true; quit.Set(); }
        public void Start()
        {
            if (worker != null || closed) return;
            worker = new Thread(Run) {IsBackground = true, Name = "TradeBook upload"};
            worker.Start();
        }
        private void Run()
        {
            while (!closed)
            {
                int wait = Pace;
                try { Cycle(); }
                catch (Rejected e) { Forget(e.Message); return; }
                catch (WebException e) {
                    var r = e.Response as HttpWebResponse;
                    status = r != null && r.StatusCode == HttpStatusCode.Forbidden ? "日志拒绝写入，请在网页重新连接。" : "网络暂时不可用，稍后自动重试。";
                    if (r != null) r.Close();
                    wait = Pace*4;
                }
                catch (InvalidOperationException e) { status = e.Message; wait = Pace*4; }
                catch (Exception) { status = "暂时无法读取成交，稍后自动重试。"; wait = Pace*4; }
                if (WaitHandle.WaitAny(new WaitHandle[] {quit,wake},wait) == 0) return;
            }
        }
        private static string Send(string method, string url, string body, string type, string bearer)
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            var q = (HttpWebRequest)WebRequest.Create(url);
            q.Method = method; q.Timeout = 20000; q.ReadWriteTimeout = 20000; q.AllowAutoRedirect = false;
            if (bearer != null) q.Headers["Authorization"] = "Bearer " + bearer;
            if (body != null) {
                var data = Encoding.UTF8.GetBytes(body);
                q.ContentType = type; q.ContentLength = data.Length;
                using (var o = q.GetRequestStream()) o.Write(data,0,data.Length);
            }
            using (var r = q.GetResponse()) using (var s = new StreamReader(r.GetResponseStream(),Encoding.UTF8)) return s.ReadToEnd();
        }
        // Throws Rejected only when the journal sign-in itself is no longer valid.
        public void Login()
        {
            if (access != null && DateTime.UtcNow < accessUntil) return;
            string json;
            try { json = Send("POST",AuthUrl,"grant_type=refresh_token&refresh_token=" + Uri.EscapeDataString(refresh),"application/x-www-form-urlencoded",null); }
            catch (WebException e) {
                var r = e.Response as HttpWebResponse;
                if (r != null && r.StatusCode == HttpStatusCode.BadRequest) { r.Close(); throw new Rejected("日志登录已失效，请重新点「连接 TradeBook」。"); }
                throw;
            }
            string id = TradeBookText.Pick(json,"id_token"), next = TradeBookText.Pick(json,"refresh_token");
            if (id == "" || TradeBookText.Pick(json,"user_id") != uid) throw new Rejected("日志登录与配对账号不一致，请重新连接。");
            access = id; accessUntil = DateTime.UtcNow.AddMinutes(50);
            if (next != "" && next != refresh) { refresh = next; Save(); }
        }
        private string Doc(string id) { return Database + "/users/" + uid + "/data/" + id; }
        private void CheckLink()
        {
            string json;
            try { json = Send("GET",StoreUrl + Doc("tv_link") + "?mask.fieldPaths=device",null,null,access); }
            catch (WebException e) {
                var r = e.Response as HttpWebResponse;
                if (r != null && r.StatusCode == HttpStatusCode.NotFound) { r.Close(); throw new Rejected("网页已断开此电脑。"); }
                throw;
            }
            var m = Regex.Match(json,"\"device\"\\s*:\\s*\\{\\s*\"stringValue\"\\s*:\\s*\"([a-f0-9]+)\"");
            if (!m.Success || m.Groups[1].Value != device) throw new Rejected("网页已断开或已改用另一台电脑。");
        }
        private static string Str(string s) { return "{\"stringValue\":" + TradeBookText.Json(s) + "}"; }
        private static string Now { get { return "{\"timestampValue\":\"" + DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ",CultureInfo.InvariantCulture) + "\"}"; } }
        private void Commit(string doc, string fields, IEnumerable<string> mask)
        {
            var paths = new List<string>();
            foreach (string p in mask) paths.Add(TradeBookText.Json(p));
            Send("POST",StoreUrl + Database + ":commit","{\"writes\":[{\"update\":{\"name\":" + TradeBookText.Json(Doc(doc)) + ",\"fields\":{" + fields +
                "}},\"updateMask\":{\"fieldPaths\":[" + string.Join(",",paths) + "]}}]}","application/json",access);
        }
        private void Upload(string account, string day, List<TradeBookFill> fills, string positions)
        {
            string id = "tv_" + TradeBookText.Hash(account).Substring(0,16) + "_" + day;
            var fresh = new List<TradeBookFill>();
            foreach (var f in fills) { string old; if (!sent.TryGetValue(id + f.Key,out old) || old != f.Value(boot)) fresh.Add(f); }
            string known;
            bool moved = positions != null && (!sent.TryGetValue(id,out known) || known != positions);
            if (fresh.Count == 0 && !moved) return;
            // Positions travel with the last batch, so the journal never pairs a half-uploaded day.
            for (int i = 0; i == 0 || i < fresh.Count; i += 300)
            {
                var part = fresh.GetRange(i,Math.Min(300,fresh.Count-i));
                bool last = i + 300 >= fresh.Count;
                var mask = new List<string> {"account","day","at"};
                var values = new List<string>();
                foreach (var f in part) { mask.Add("fills." + f.Key); values.Add("\"" + f.Key + "\":" + Str(f.Value(boot))); }
                string fields = "\"account\":" + Str(account) + ",\"day\":" + Str(day) + ",\"at\":" + Now;
                if (last && positions != null) { mask.Add("positions"); fields += ",\"positions\":" + Str(positions); }
                if (values.Count > 0) fields += ",\"fills\":{\"mapValue\":{\"fields\":{" + string.Join(",",values) + "}}}";
                Commit(id,fields,mask);
                foreach (var f in part) sent[id + f.Key] = f.Value(boot);
            }
            if (positions != null) sent[id] = positions;
        }
        internal void Cycle()
        {
            Login();
            bool beat = DateTime.UtcNow - checkedAt > TimeSpan.FromMinutes(10);
            if (beat) CheckLink();
            int online = 0; string today = TradeBookFills.TradeDay(DateTime.UtcNow);
            var chosen = Accounts;
            foreach (string name in chosen)
            {
                var account = TradeBookFills.Find(name);
                if (account == null) continue;
                online++;
                string positions;
                var fills = TradeBookFills.Read(account,out positions);
                var days = new SortedDictionary<string,List<TradeBookFill>>(StringComparer.Ordinal);
                foreach (var f in fills) { if (!days.ContainsKey(f.Day)) days[f.Day] = new List<TradeBookFill>(); days[f.Day].Add(f); }
                if ((fills.Count > 0 || positions != "[]") && !days.ContainsKey(today)) days[today] = new List<TradeBookFill>();
                foreach (var d in days) Upload(name,d.Key,d.Value,d.Key == today ? positions : null);
            }
            if (beat) {
                Commit("tv_status","\"at\":" + Now + ",\"device\":" + Str(device) + ",\"online\":{\"integerValue\":\"" + online + "\"}",new[] {"at","device","online"});
                checkedAt = DateTime.UtcNow;
            }
            status = online == 0 ? "已连接日志。所选账户还没有登录 NinjaTrader。"
                : "正在自动同步 " + online + " 个账户 · " + DateTime.Now.ToString("HH:mm:ss",CultureInfo.InvariantCulture);
        }
    }

    // One-time local handshake with the journal page. Listens on 127.0.0.1 only and closes after pairing.
    internal sealed class TradeBookPair : IDisposable
    {
        internal const string Site = "https://0923cjp-cmyk.github.io";
        const string Mirror = "https://tradebook-journal-d5n.pages.dev";
        private readonly TcpListener listener;
        private readonly string host, token;
        private readonly List<string> names;
        private readonly Action<TradeBookCloud> ready;
        private readonly DateTime expiration = DateTime.UtcNow.AddMinutes(15);
        private volatile bool stopped;
        public string Url { get; private set; }
        public TradeBookPair(List<string> names, Action<TradeBookCloud> ready)
        {
            this.names = names; this.ready = ready;
            token = TradeBookText.Random(32);
            listener = new TcpListener(IPAddress.Loopback,0);
            listener.Start(4);
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            host = "127.0.0.1:" + port;
            Url = Site + "/tradebook/?connect=ninjatrader#pair=" + port + "." + token;
            new Thread(Serve) {IsBackground = true, Name = "TradeBook pairing"}.Start();
        }
        public void Dispose() { stopped = true; listener.Stop(); }
        private void Serve()
        {
            try {
                while (!stopped && DateTime.UtcNow < expiration) {
                    if (!listener.Pending()) { Thread.Sleep(80); continue; }
                    try { using (var client = listener.AcceptTcpClient()) {
                        client.ReceiveTimeout = 2500; client.SendTimeout = 4000;
                        Handle(client.GetStream());
                    } } catch (IOException) {} catch (SocketException) {}
                }
            } catch (Exception) { /* Window closed or loopback unavailable. */ }
            finally { Dispose(); }
        }
        private void Handle(NetworkStream stream)
        {
            var buffer = new byte[16384]; int n = 0, split = -1, length = 0;
            Dictionary<string,string> headers = null; string first = "";
            var deadline = DateTime.UtcNow.AddSeconds(4);
            while (n < buffer.Length && DateTime.UtcNow < deadline)
            {
                int size = stream.Read(buffer,n,buffer.Length-n); if (size <= 0) return;
                n += size;
                if (headers == null) {
                    string text = Encoding.ASCII.GetString(buffer,0,n);
                    split = text.IndexOf("\r\n\r\n",StringComparison.Ordinal);
                    if (split < 0) continue;
                    var lines = text.Substring(0,split).Split(new[] {"\r\n"},StringSplitOptions.None);
                    first = lines[0]; headers = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
                    for (int i = 1; i < lines.Length; i++) {
                        int p = lines[i].IndexOf(':'); if (p <= 0) return;
                        string key = lines[i].Substring(0,p); if (headers.ContainsKey(key)) return;
                        headers.Add(key,lines[i].Substring(p+1).Trim());
                    }
                    string len; if (headers.TryGetValue("Content-Length",out len) && (!int.TryParse(len,out length) || length < 0 || length > 9000)) return;
                }
                if (n >= split + 4 + length) break;
            }
            if (headers == null || n < split + 4 + length || stopped) return;
            string h, o, k;
            if (!headers.TryGetValue("Host",out h) || h != host || !headers.TryGetValue("Origin",out o) || (o != Site && o != Mirror)) return;
            bool preflight = first == "OPTIONS /pair HTTP/1.1", post = first == "POST /pair HTTP/1.1";
            if (!preflight && !post && first != "GET /pair HTTP/1.1") return;
            if (!preflight && (!headers.TryGetValue("Authorization",out k) || k != "Bearer " + token)) return;
            string json = ""; TradeBookCloud next = null;
            if (post) {
                string body = Encoding.UTF8.GetString(buffer,split+4,length);
                string uid = TradeBookText.Pick(body,"uid"), refresh = TradeBookText.Pick(body,"refresh"), device = TradeBookText.Pick(body,"device");
                if (!Regex.IsMatch(uid,"^[A-Za-z0-9]{6,128}$") || refresh.Length < 20 || !Regex.IsMatch(device,"^[a-f0-9]{32}$")) json = "{\"error\":\"配对信息不完整。\"}";
                else try {
                    next = new TradeBookCloud(uid,refresh,device,names);
                    next.Login(); next.Save(); json = "{\"ok\":true}";
                } catch (Exception) { next = null; json = "{\"error\":\"电脑未能登录日志，请检查网络后重试。\"}"; }
            }
            else if (!preflight) {
                var list = new List<string>(); foreach (string a in names) list.Add(TradeBookText.Json(a));
                json = "{\"version\":4,\"accounts\":[" + string.Join(",",list) + "]}";
            }
            byte[] data = Encoding.UTF8.GetBytes(json);
            byte[] head = Encoding.ASCII.GetBytes("HTTP/1.1 " + (preflight ? "204 No Content" : "200 OK") +
                "\r\nConnection: close\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nVary: Origin\r\nAccess-Control-Allow-Origin: " + o +
                "\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Private-Network: true\r\n" +
                (preflight ? "" : "Content-Length: " + data.Length + "\r\n") + "\r\n");
            stream.Write(head,0,head.Length); if (data.Length > 0) stream.Write(data,0,data.Length);
            if (next != null) { stopped = true; ready(next); }
        }
    }
}
