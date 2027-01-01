// Stand-ins for the few drawing members the plugin is bound to. Signatures follow docs.atas.net/api.
using System.Drawing;
namespace OFT.Rendering.Tools { public class RenderFont { public string FamilyName; public float Size; public RenderFont(string familyName, float emSize) { FamilyName = familyName; Size = emSize; } } }
namespace OFT.Rendering.Context
{
    using OFT.Rendering.Tools;
    public abstract class RenderContext
    {
        public abstract int DrawString(string s, RenderFont font, Color brush, int x, int y);
        public abstract int FillRectangle(Color brush, Rectangle rect, int radius);
        public abstract int FillEllipse(Color brush, Rectangle rect);
        public abstract Size MeasureString(string text, RenderFont font);
    }
}
