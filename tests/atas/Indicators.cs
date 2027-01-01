// Stand-ins for the indicator base classes. Member names and signatures follow docs.atas.net/api and the public
// AtasPlatform/Indicators sources. The hierarchy is as in ATAS, so inherited members are found the same way.
using System; using System.Collections.Generic; using System.Drawing;
using ATAS.DataFeedsCore; using ATAS.DataFeedsCore.Statistics; using OFT.Rendering.Context;
namespace ATAS.Indicators
{
    [Flags] public enum DrawingLayouts { None = 0, Historical = 1, LatestBar = 2, Final = 4 }
    public enum VisualMode { Line, Hide }
    public class RedrawArg { }
    public interface IDataSeries { bool IsHidden { get; set; } }
    public class ValueDataSeries : IDataSeries { public bool IsHidden { get; set; } public VisualMode VisualType { get; set; } }
    public interface ITradingManager { Portfolio Portfolio { get; } Position Position { get; } IEnumerable<Order> Orders { get; } }
    public abstract class BaseIndicator
    {
        protected BaseIndicator(bool useCandles = false) { }
        public List<IDataSeries> DataSeries { get; } = new() { new ValueDataSeries() };
        protected abstract void OnCalculate(int bar, decimal value);
        protected virtual void OnInitialize() { }
        protected virtual void OnDispose() { }
    }
    public abstract class ExtendedIndicator : BaseIndicator
    {
        protected ExtendedIndicator(bool useCandles = false) : base(useCandles) { }
        public bool DenyToChangePanel { get; set; }
        public bool EnableCustomDrawing { get; protected set; }
        public DrawingLayouts Layouts; public int Redraws;
        protected void SubscribeToDrawingEvents(DrawingLayouts flags) => Layouts = flags;
        protected void RedrawChart(RedrawArg redrawArg = null) => Redraws++;
        protected virtual void OnRender(RenderContext context, DrawingLayouts layout) { }
    }
    public abstract class Indicator : ExtendedIndicator
    {
        protected Indicator(bool useCandles = false) : base(useCandles) { }
        // What the platform does around an indicator, driven by the tests.
        public ITradingManager Manager; public ITradingStatisticsProvider Provider;
        protected ITradingManager TradingManager => Manager;
        public ITradingStatisticsProvider TradingStatisticsProvider => Provider;
        public Rectangle ChartArea => new(0, 20, 800, 500);
        public void Start() { OnInitialize(); OnCalculate(0, 1); }
        public void Paint(RenderContext c) => OnRender(c, DrawingLayouts.Final);
        public void End() => OnDispose();
    }
}
