// Stand-ins for the trading data of ATAS. The plugin reads these by name and is not built against them.
using System; using System.Collections.Generic;
namespace ATAS.DataFeedsCore
{
    public enum OrderDirections { Buy, Sell }
    public enum OrderTypes { Limit, Market, Stop, StopLimit, Unknown }
    public enum OrderStates { None, Active, Done, Failed }
    public class Portfolio { public string AccountID { get; set; } }
    public class Security { public string Code { get; set; } public string SecurityId { get; set; } public string Instrument { get; set; } public decimal TickSize { get; set; } public decimal TickCost { get; set; } public string QuoteCurrency { get; set; } public bool IsInverseFutures { get; set; } }
    public class HistoryMyTrade
    {
        public string AccountID { get; set; } public DateTime OpenTime { get; set; } public decimal OpenPrice { get; set; } public decimal OpenVolume { get; set; } public DateTime CloseTime { get; set; } public decimal ClosePrice { get; set; } public decimal CloseVolume { get; set; }
        public decimal PnL { get; set; } public Security Security { get; set; } public string SecurityId { get; set; } public string SecurityCode { get; set; }
    }
    public class MyTrade
    {
        public string AccountID { get; set; } public string Id { get; set; } public DateTime Time { get; set; } public decimal Price { get; set; } public decimal Volume { get; set; }
        public OrderDirections OrderDirection { get; set; } public decimal? Commission { get; set; } public Security Security { get; set; } public string SecurityId { get; set; } public Portfolio Portfolio { get; set; }
    }
    public class Order
    {
        public string AccountID { get; set; } public string Id { get; set; } public long ExtId { get; set; } public DateTime Time { get; set; } public decimal Price { get; set; } public decimal TriggerPrice { get; set; } public decimal QuantityToFill { get; set; }
        public OrderDirections Direction { get; set; } public OrderTypes Type { get; set; } public OrderStates State { get; set; } public Security Security { get; set; } public string SecurityId { get; set; } public Portfolio Portfolio { get; set; }
    }
    public class Position { public string AccountID { get; set; } public string SecurityId { get; set; } public Security Security { get; set; } public decimal Volume { get; set; } }
}
namespace ATAS.DataFeedsCore.Statistics
{
    public interface ITradingStatistics { IEnumerable<MyTrade> MyTrades { get; } IEnumerable<HistoryMyTrade> HistoryMyTrades { get; } }
    public interface ITradingStatisticsProvider { ITradingStatistics RawStatistics { get; } }
}
