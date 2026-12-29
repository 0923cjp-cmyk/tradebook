// TradeBook NT8 read-only link. No vendor credentials, order methods, or disk log.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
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
        private LocalBook service;
        protected override void OnStateChange()
        {
            if (State == State.SetDefaults) { Name = "TradeBook Link"; Description = "Read executions from one selected account."; }
            if (State == State.Terminated) StopSharing();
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
        }
        protected override void OnWindowDestroyed(Window window)
        {
            if (!(window is ControlCenter) || item == null) return;
            item.Click -= ShowPanel;
            root.Items.Remove(item);
            item = null;
            if (panel != null) panel.Close();
            StopSharing();
        }
        private void StopSharing()
        {
            var old = Interlocked.Exchange(ref service, null);
            if (old != null) old.Dispose();
        }
        private void ShowPanel(object sender, RoutedEventArgs args)
        {
            if (panel != null) { panel.Activate(); return; }
            var wrap = new StackPanel {Margin = new Thickness(22)};
            panel = new Window {Title="TradeBook  ·  成交同步", Width=416, Height=322, MinWidth=350, MinHeight=300,
                WindowStartupLocation=WindowStartupLocation.CenterScreen,Content=wrap};
            var choices = new ComboBox {MinHeight=30,Margin=new Thickness(0,12,0,14)};
            var list = new List<Account>();
            lock (Account.All)
                foreach (var acc in Account.All)
                    if (acc.Connection != null && acc.Connection.Status == ConnectionStatus.Connected)
                    { list.Add(acc); choices.Items.Add(acc.Name+"   ·   "+acc.Connection.Options.Name); }
            var title = new TextBlock {Text="选择要同步的 Tradovate 账户", FontSize=16, FontWeight=FontWeights.SemiBold};
            var tip = new TextBlock {TextWrapping=TextWrapping.Wrap, Margin=new Thickness(0,0,0,14),
                Text=list.Count==0?"没有已连接的账户，请连接后重新打开。":"仅读取所选账户本次会话的成交与持仓。浏览器可能会请求本地网络权限。关闭此窗口即停止共享。"};
            var start = new Button {Content="连接 TradeBook",MinHeight=34,IsEnabled=false};
            var state = new TextBlock {TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,10,0,0)};
            choices.SelectionChanged += (s,e) => { start.IsEnabled=choices.SelectedIndex>=0; };
            start.Click += (s,e) => {
                if (service != null) {
                    StopSharing(); choices.IsEnabled=true; start.Content="连接 TradeBook"; state.Text="已断开"; return;
                }
                if (choices.SelectedIndex<0) return;
                try {
                    service = new LocalBook(list[choices.SelectedIndex]);
                    System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(service.Url){UseShellExecute=true});
                    choices.IsEnabled=false; start.Content="停止共享"; state.Text="请在打开的日志中确认账户。请勿转发配对链接。";
                } catch {
                    StopSharing(); state.Text="未能打开本机连接，请检查默认浏览器和账户连接。";
                }
            };
            wrap.Children.Add(title); wrap.Children.Add(choices); wrap.Children.Add(tip);
            wrap.Children.Add(start); wrap.Children.Add(state);
            panel.Closed += (s,e)=>{StopSharing(); panel=null;};
            panel.Show();
        }
    }

    internal sealed class LocalBook : IDisposable
    {
        const string Site="https://tradebook-journal-d5n.pages.dev";
        private readonly Account selected;
        private readonly TcpListener listener;
        private readonly string host, token;
        private readonly DateTime expiration = DateTime.UtcNow.AddHours(12);
        private volatile bool stopped;
        public string Url {get; private set;}
        public LocalBook(Account account)
        {
            selected=account;
            var random=new byte[32];
            using(var rng=RandomNumberGenerator.Create()) rng.GetBytes(random);
            token=BitConverter.ToString(random).Replace("-","").ToLowerInvariant();
            listener=new TcpListener(IPAddress.Loopback,0);
            listener.Start(4);
            int port=((IPEndPoint)listener.LocalEndpoint).Port;
            host="127.0.0.1:"+port;
            Url=Site+"/?connect=ninjatrader#nt="+port+"."+token;
            new Thread(Serve){IsBackground=true,Name="TradeBook loopback"}.Start();
        }
        public void Dispose() { stopped=true; listener.Stop(); }
        private void Serve()
        {
            try {
                while (!stopped && DateTime.UtcNow<expiration) {
                    if (!listener.Pending()) { Thread.Sleep(100); continue; }
                    try { using (var client=listener.AcceptTcpClient()) {
                        client.ReceiveTimeout=2500; client.SendTimeout=4000;
                        Handle(client.GetStream());
                    } } catch (IOException) {} catch (SocketException) {}
                }
            } catch (Exception) { /* Window closed or loopback unavailable. */ }
            finally { Dispose(); }
        }
        private void Handle(NetworkStream stream)
        {
            var buffer=new byte[8192]; int n=0;
            var deadline=DateTime.UtcNow.AddSeconds(4);
            while(n<buffer.Length && DateTime.UtcNow<deadline) {
                int size=stream.Read(buffer,n,buffer.Length-n); if(size<=0)return;
                n+=size;
                if(n>=4 && buffer[n-4]==13 && buffer[n-3]==10 && buffer[n-2]==13 && buffer[n-1]==10)break;
            }
            string[] lines=Encoding.ASCII.GetString(buffer,0,n).Split(new[]{"\r\n"},StringSplitOptions.None);
            if (lines.Length<3 || stopped || !lines[lines.Length-1].Equals("") || !lines[lines.Length-2].Equals("")) return;
            bool preflight=lines[0]=="OPTIONS /executions HTTP/1.1";
            if (!preflight && lines[0]!="GET /executions HTTP/1.1")return;
            var headers=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
            foreach(string line in lines){
                int p=line.IndexOf(':');
                if(p>0) { string key=line.Substring(0,p); if(headers.ContainsKey(key))return; headers.Add(key,line.Substring(p+1).Trim()); }
            }
            string h,o,k;
            if(!headers.TryGetValue("Host",out h)||h!=host||!headers.TryGetValue("Origin",out o)||o!=Site)return;
            if(!preflight && (!headers.TryGetValue("Authorization",out k)||k!="Bearer "+token))return;
            string json="";
            if(!preflight){
                try{json=Snapshot();}catch{json="{\"error\":true}";}
            }
            if(stopped||DateTime.UtcNow>=expiration)return;
            byte[] body=Encoding.UTF8.GetBytes(json);
            byte[] head=Encoding.ASCII.GetBytes("HTTP/1.1 "+(preflight?"204 No Content":"200 OK")+
                "\r\nConnection: close\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: "+Site+
                "\r\nAccess-Control-Allow-Headers: Authorization\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nAccess-Control-Allow-Private-Network: true\r\n"+
                (preflight?"":"Content-Length: "+body.Length+"\r\n")+"\r\n");
            stream.Write(head,0,head.Length); if(body.Length>0)stream.Write(body,0,body.Length);
        }
        private static string Text(string s){return "\""+Convert.ToBase64String(Encoding.UTF8.GetBytes(s))+"\"";}
        private static string Contract(Instrument i)
        {
            return i.MasterInstrument.Name+"FGHJKMNQUVXZ"[i.Expiry.Month-1]+(i.Expiry.Year%100).ToString("00",CultureInfo.InvariantCulture);
        }
        private string Snapshot()
        {
            if (selected.Connection==null||selected.Connection.Status!=ConnectionStatus.Connected)throw new InvalidOperationException();
            var inv=CultureInfo.InvariantCulture;
            var fills=new List<string>();
            var positions=new List<string>();
            var zone=NinjaTrader.Core.Globals.GeneralOptions.TimeZoneInfo;
            lock(selected.Executions) foreach(Execution e in selected.Executions){
                if(e.Instrument.MasterInstrument.InstrumentType!=InstrumentType.Future)continue;
                if(string.IsNullOrWhiteSpace(e.ExecutionId))throw new InvalidOperationException();
                var time=DateTime.SpecifyKind(e.Time,DateTimeKind.Unspecified);
                if(zone.IsAmbiguousTime(time)||zone.IsInvalidTime(time))throw new InvalidOperationException();
                var utc=TimeZoneInfo.ConvertTimeToUtc(time,zone);
                bool buy;
                if(e.Order!=null)buy=e.Order.OrderAction==OrderAction.Buy||e.Order.OrderAction==OrderAction.BuyToCover;
                else if(e.MarketPosition==MarketPosition.Long||e.MarketPosition==MarketPosition.Short)buy=e.MarketPosition==MarketPosition.Long;
                else throw new InvalidOperationException();
                fills.Add("["+Text(Contract(e.Instrument))+","+Text(e.ExecutionId)+",\""+utc.ToString("yyyy-MM-ddTHH:mm:ss.fffZ",inv)+"\","+
                    (buy?"1":"-1")+","+e.Quantity+","+e.Price.ToString("R",inv)+","+Math.Abs(e.Commission).ToString("R",inv)+"]");
            }
            lock(selected.Positions) foreach(Position p in selected.Positions)
                if(p.Instrument.MasterInstrument.InstrumentType==InstrumentType.Future && p.MarketPosition!=MarketPosition.Flat)
                    positions.Add("["+Text(Contract(p.Instrument))+","+(p.MarketPosition==MarketPosition.Long?p.Quantity:-p.Quantity)+"]");
            return "{\"account\":"+Text(selected.Name)+",\"fills\":["+string.Join(",",fills)+"],\"positions\":["+string.Join(",",positions)+"]}";
        }
    }
}
