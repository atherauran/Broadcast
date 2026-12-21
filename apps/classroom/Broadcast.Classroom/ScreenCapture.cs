using System.Runtime.InteropServices;
using SkiaSharp;

namespace Broadcast.Classroom;

internal static class ScreenCapture
{
    // Scale the primary desktop in GDI before copying pixels into managed process memory.
    public static byte[] Jpeg()
    {
        var width = GetSystemMetrics(0);
        var height = GetSystemMetrics(1);
        if (width <= 0 || height <= 0) throw new IOException("屏幕尺寸无效");
        var scale = Math.Min(768d / width, 432d / height);
        var w = (int)Math.Round(width * scale);
        var h = (int)Math.Round(height * scale);
        var screen = GetDC(0);
        if (screen == 0) throw new IOException("无法读取屏幕");
        var dc = CreateCompatibleDC(screen);
        var bitmap = CreateCompatibleBitmap(screen, w, h);
        try
        {
            if (dc == 0 || bitmap == 0) throw new IOException("无法创建预览图");
            var old = SelectObject(dc, bitmap);
            if (old == 0) throw new IOException("无法选择位图");
            SetStretchBltMode(dc, 4); // HALFTONE
            var copied = StretchBlt(dc, 0, 0, w, h, screen, 0, 0, width, height, 0x40CC0020);
            SelectObject(dc, old);
            using var pixels = new SKBitmap(w, h, SKColorType.Bgra8888, SKAlphaType.Opaque);
            var header = new BitmapHeader { Size = 40, Width = w, Height = -h, Planes = 1, Bits = 32 };
            if (!copied || GetDIBits(dc, bitmap, 0, h, pixels.GetPixels(), ref header, 0) != h)
                throw new IOException("屏幕截图失败");
            // Keep even unusually detailed screens within the preview budget.
            for (var quality = 52; quality >= 2; quality -= 10)
            {
                using var data = pixels.Encode(SKEncodedImageFormat.Jpeg, quality);
                if (data.Size <= 128 * 1024) return data.ToArray();
            }
            throw new IOException("屏幕预览图过大");
        }
        finally
        {
            DeleteObject(bitmap);
            DeleteDC(dc);
            ReleaseDC(0, screen);
        }
    }

    [StructLayout(LayoutKind.Sequential, Size = 40)]
    private struct BitmapHeader
    {
        public int Size, Width, Height;
        public short Planes, Bits;
    }

    [DllImport("user32")] private static extern int GetSystemMetrics(int index);
    [DllImport("user32")] private static extern nint GetDC(nint window);
    [DllImport("user32")] private static extern int ReleaseDC(nint window, nint dc);
    [DllImport("gdi32")] private static extern nint CreateCompatibleDC(nint dc);
    [DllImport("gdi32")] private static extern nint CreateCompatibleBitmap(nint dc, int width, int height);
    [DllImport("gdi32")] private static extern nint SelectObject(nint dc, nint obj);
    [DllImport("gdi32")] private static extern int SetStretchBltMode(nint dc, int mode);
    [DllImport("gdi32")] private static extern bool StretchBlt(nint dc, int x, int y, int w, int h, nint source, int sx, int sy, int sw, int sh, int operation);
    [DllImport("gdi32")] private static extern int GetDIBits(nint dc, nint bitmap, int start, int lines, nint bits, ref BitmapHeader info, int usage);
    [DllImport("gdi32")] private static extern bool DeleteObject(nint obj);
    [DllImport("gdi32")] private static extern bool DeleteDC(nint dc);
}
