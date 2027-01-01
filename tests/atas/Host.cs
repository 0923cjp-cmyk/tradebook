// Plays the platform for the shipped DLL: loads it the way ATAS loads an extension and takes commands from the test.
using System; using System.Collections.Generic; using System.Drawing; using System.Globalization; using System.IO; using System.Linq; using System.Reflection; using System.Runtime.Loader; using System.Security.Cryptography; using System.Threading;
using ATAS.DataFeedsCore; using ATAS.DataFeedsCore.Statistics; using ATAS.Indicators; using OFT.Rendering.Context; using OFT.Rendering.Tools;

sealed class Statistics : ITradingStatistics { public readonly List<MyTrade> Rows = new(); IEnumerable<MyTrade> ITradingStatistics.MyTrades => Rows; }
sealed class Provider : ITradingStatisticsProvider { public Statistics Live = new(); ITradingStatistics ITradingStatisticsProvider.RawStatistics => Live; }
sealed class Manager : ITradingManager { public Portfolio Portfolio { get; set; } public Position Position { get; set; } public List<Order> Book = new(); public IEnumerable<Order> Orders => Book; }
sealed class Canvas : RenderContext
{
    public string Text = ""; public Rectangle Box; public Color Dot;
    public override int DrawString(string s, RenderFont f, Color c, int x, int y) { Text = s; return 0; }
    public override int FillRectangle(Color c, Rectangle r, int radius) { Box = r; return 0; }
    public override int FillEllipse(Color c, Rectangle r) { Dot = c; return 0; }
    public override Size MeasureString(string t, RenderFont f) => new(t.Length * 7, 14);
}
static class Host
{
    static readonly Provider Data = new(); static readonly Manager Desk = new();
    static Type Find(Assembly a, string n) => a.GetType("TradeBook.Atas." + n, true);
    static void Put(Type t, string n, object v) => t.GetField(n, BindingFlags.Static | BindingFlags.NonPublic).SetValue(null, v);
    static object Get(Type t, string n) => t.GetProperty(n, BindingFlags.Static | BindingFlags.Public).GetValue(null);
    static int Main(string[] args)
    {
        // A strong name as the real assemblies have one: the plugin must bind to it although it was built without.
        if (args[0] == "key") { using var r = new RSACryptoServiceProvider(1024); File.WriteAllBytes(args[1], r.ExportCspBlob(true)); return 0; }
        var (dll, server, folder) = (args[0], args[1], args[2]);
        var plugin = new AssemblyLoadContext("extensions", true).LoadFromStream(new MemoryStream(File.ReadAllBytes(dll)));
        var type = plugin.GetExportedTypes().Single(t => !t.IsAbstract && typeof(Indicator).IsAssignableFrom(t));
        Type hub = Find(plugin, "Hub"), cloud = Find(plugin, "Cloud"); var opened = new List<string>();
        Put(hub, "Folder", folder); Put(hub, "Pace", 60); Put(hub, "Browse", (Action<string>)(u => { lock (opened) opened.Add(u); }));
        Put(cloud, "AuthUrl", server + "/token"); Put(cloud, "StoreUrl", server + "/v1/");
        var charts = new List<Indicator>(); var say = Console.Out;
        Security Sec(string c) => new() { Code = c, SecurityId = c + "@CME", Instrument = c[..^2] };
        for (string line; (line = Console.In.ReadLine()) != null;)
        {
            var p = line.Split(' '); decimal N(int i) => decimal.Parse(p[i], CultureInfo.InvariantCulture);
            string Or(int i, string d) => p.Length > i ? p[i] : d;
            switch (p[0])
            {
                case "chart": var c = (Indicator)Activator.CreateInstance(type); c.Manager = Desk; c.Provider = Data; Desk.Portfolio = new() { AccountID = p[1] }; c.Start(); charts.Add(c); say.WriteLine($"{c.DenyToChangePanel} {c.EnableCustomDrawing} {c.Layouts} {c.DataSeries[0].IsHidden} {((ValueDataSeries)c.DataSeries[0]).VisualType}"); break;
                case "close": charts[^1].End(); charts.RemoveAt(charts.Count - 1); say.WriteLine("ok"); break;
                // order id buy|sell type trigger state account · fill id time buy|sell qty price fee contract account
                case "fill": var s = Sec(Or(7, "MNQH7")); var at = DateTime.SpecifyKind(DateTime.Parse(p[2], CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal), DateTimeKind.Unspecified);
                    Data.Live.Rows.Add(new MyTrade { AccountID = Or(8, "LTE-01"), Id = p[1] == "-" ? "" : p[1], Time = at, OrderDirection = p[3] == "buy" ? OrderDirections.Buy : OrderDirections.Sell, Volume = N(4), Price = N(5), Commission = p[6] == "-" ? null : N(6), Security = Or(9, "") == "bare" ? null : s, SecurityId = s.SecurityId }); say.WriteLine("ok"); break;
                case "position": var q = Sec(Or(2, "MNQH7")); Desk.Position = new() { AccountID = Or(3, "LTE-01"), Security = q, SecurityId = q.SecurityId, Volume = N(1) }; say.WriteLine("ok"); break;
                case "order": var found = Desk.Book.FirstOrDefault(o => o.Id == p[1]); if (found == null) Desk.Book.Add(found = new Order { Id = p[1], AccountID = Or(6, "LTE-01"), Security = Sec("MNQH7"), SecurityId = "MNQH7@CME", QuantityToFill = 2 });
                    found.Direction = p[2] == "buy" ? OrderDirections.Buy : OrderDirections.Sell; found.Type = Enum.Parse<OrderTypes>(p[3]); found.TriggerPrice = N(4); found.State = Enum.Parse<OrderStates>(p[5]); say.WriteLine("ok"); break;
                case "replay": Data.Live = new(); say.WriteLine("ok"); break;
                case "status": say.WriteLine(Get(hub, "Status").ToString()); break;
                case "url": lock (opened) say.WriteLine(opened.Count + " " + opened.LastOrDefault()); break;
                case "connect": type.GetProperty("Connect").SetValue(charts[0], true); say.WriteLine(type.GetProperty("Connect").GetValue(charts[0])); break;
                case "paint": var v = new Canvas(); charts[0].Paint(v); say.WriteLine($"{v.Text}|{v.Box}|{v.Dot.Name}"); break;
                // flood n: fills arrive while the worker reads
                case "flood": var n = int.Parse(p[1]); var from = DateTime.Parse(p[2], CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal); for (var i = 0; i < n; i++) { Data.Live.Rows.Add(new MyTrade { AccountID = "FLOOD", Id = "f" + i, Time = DateTime.SpecifyKind(from.AddMinutes(i * 9), DateTimeKind.Unspecified), OrderDirection = i % 2 == 0 ? OrderDirections.Buy : OrderDirections.Sell, Volume = 1, Price = 21000 + i % 7, SecurityId = "NQH7@CME" }); if (i % 50 == 0) Thread.Sleep(1); } say.WriteLine("ok"); break;
                case "day": say.WriteLine(Find(plugin, "Words").GetMethod("TradeDay").Invoke(null, new object[] { DateTime.Parse(p[1], CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal) })); break;
                default: say.WriteLine("?"); break;
            }
        }
        return 0;
    }
}
