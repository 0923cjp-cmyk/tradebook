// Minimal doubles of the NinjaTrader and WPF types used by the add-on. Test only, never shipped.
using System; using System.Collections; using System.Collections.Generic;
namespace NinjaTrader.Core { public static class Globals { public static Opt GeneralOptions=new Opt(); public static string UserDataDir="."; public class Opt { public TimeZoneInfo TimeZoneInfo=TimeZoneInfo.Utc; } } }
namespace NinjaTrader.Cbi {
 public enum ConnectionStatus {Connected,Disconnected} public enum InstrumentType {Future,Stock} public enum MarketPosition {Flat,Long,Short} public enum OrderAction {Buy,BuyToCover,Sell,SellShort}
 public class Options { public string Name=""; } public class Connection { public ConnectionStatus Status; public Options Options=new Options(); }
 public class MasterInstrument { public string Name; public InstrumentType InstrumentType; } public class Instrument { public MasterInstrument MasterInstrument; public DateTime Expiry; }
 public class Order { public OrderAction OrderAction; }
 public class Execution { public Instrument Instrument; public string ExecutionId; public DateTime Time; public Order Order; public MarketPosition MarketPosition; public int Quantity; public double Price, Commission; }
 public class Position { public Instrument Instrument; public MarketPosition MarketPosition; public int Quantity; }
 public class Account { public static List<Account> All=new List<Account>(); public string Name; public Connection Connection; public List<Execution> Executions=new List<Execution>(); public List<Position> Positions=new List<Position>(); }
}
namespace NinjaTrader.NinjaScript { public enum State {SetDefaults,Terminated} public class AddOnBase { public State State; public string Name, Description; protected virtual void OnStateChange(){} protected virtual void OnWindowCreated(System.Windows.Window w){} protected virtual void OnWindowDestroyed(System.Windows.Window w){} } }
namespace NinjaTrader.Gui.Tools { public class NTMenuItem { public object Header; public System.Windows.Style Style; public ArrayList Items=new ArrayList(); public event System.Windows.RoutedEventHandler Click; public void Fire(){Click(null,null);} } }
namespace NinjaTrader.Gui { public class ControlCenter:System.Windows.Window { public object FindFirst(string s){return null;} } }
namespace System.Windows.Threading { public class Dispatcher { public object BeginInvoke(Delegate d,params object[] a){return d.DynamicInvoke(a);} } public class DispatcherTimer { public TimeSpan Interval; public event EventHandler Tick; public void Start(){} public void Stop(){} public void Fire(){Tick(null,null);} } }
namespace System.Windows {
 public class RoutedEventArgs:EventArgs {} public delegate void RoutedEventHandler(object s,RoutedEventArgs e); public class Style {}
 public struct Thickness { public Thickness(double a){} public Thickness(double a,double b,double c,double d){} } public enum TextWrapping {Wrap} public enum WindowStartupLocation {CenterScreen} public struct FontWeight {} public static class FontWeights { public static FontWeight SemiBold; }
 public class Application { public static Application Current=new Application(); public object TryFindResource(object o){return null;} }
 public class FrameworkElement { public Thickness Margin; public double MinHeight,MaxHeight,Width,Height,MinWidth; public bool IsEnabled; public object Tag; public Threading.Dispatcher Dispatcher=new Threading.Dispatcher(); }
 public class Window:FrameworkElement { public string Title; public object Content; public WindowStartupLocation WindowStartupLocation; public event EventHandler Closed; public bool Activate(){return true;} public void Show(){} public void Close(){Closed(null,null);} }
}
namespace System.Windows.Controls {
 public class StackPanel:FrameworkElement { public ArrayList Children=new ArrayList(); } public class ScrollViewer:FrameworkElement { public object Content; }
 public class TextBlock:FrameworkElement { public string Text; public double FontSize; public FontWeight FontWeight; public TextWrapping TextWrapping; }
 public class Button:FrameworkElement { public object Content; public event RoutedEventHandler Click; public void Fire(){Click(null,null);} } public class CheckBox:FrameworkElement { public object Content; public bool? IsChecked; }
}
