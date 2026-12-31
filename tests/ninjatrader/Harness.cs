// Drives the shipped add-on code against a local fake cloud. Commands arrive on stdin.
using System; using System.Collections.Generic; using System.IO; using NinjaTrader.Cbi; using NinjaTrader.Gui.NinjaScript;
static class Harness {
 static Instrument Mnq=new Instrument{MasterInstrument=new MasterInstrument{Name="MNQ",InstrumentType=InstrumentType.Future},Expiry=new DateTime(2027,3,1)};
 static Account Add(string n){var a=new Account{Name=n,Connection=new Connection{Status=ConnectionStatus.Connected}};Account.All.Add(a);return a;}
 static void Main(string[] v){
  TradeBookCloud.AuthUrl=v[0]+"/token";TradeBookCloud.StoreUrl=v[0]+"/v1/";TradeBookCloud.FilePath=v[1];TradeBookCloud.Pace=150;
  var a=Add("LFE050-\"甲\"");Add("Sim101");Add("LFE050-B");TradeBookCloud cloud=null;string line;
  while((line=Console.ReadLine())!=null){var c=line.Split(' ');
   if(c[0]=="pair"){var p=new TradeBookPair(TradeBookFills.Connected(),x=>{cloud=x;x.Start();});Console.WriteLine(p.Url);}
   if(c[0]=="load"){if(cloud!=null)cloud.Dispose();cloud=TradeBookCloud.Load();if(cloud!=null)cloud.Start();Console.WriteLine(cloud==null?"none":"loaded "+cloud.Accounts.Count);}
   if(c[0]=="fill"){lock(a.Executions){a.Executions.Add(new Execution{Instrument=Mnq,ExecutionId=c[1],Time=DateTime.Parse(c[2]),Order=new Order{OrderAction=c[3]=="1"?OrderAction.Buy:OrderAction.Sell},Quantity=int.Parse(c[4]),Price=double.Parse(c[5]),Commission=.5});
     a.Positions.Clear();int q=int.Parse(c[6]);if(q!=0)a.Positions.Add(new Position{Instrument=Mnq,MarketPosition=q>0?MarketPosition.Long:MarketPosition.Short,Quantity=Math.Abs(q)});}Console.WriteLine("ok");}
   if(c[0]=="status")Console.WriteLine(cloud==null?"none":(cloud.Closed?"closed ":"open ")+cloud.Status);
   if(c[0]=="day")Console.WriteLine(TradeBookFills.TradeDay(DateTime.Parse(c[1]).ToUniversalTime()));
   Console.Out.Flush();}
 }}
