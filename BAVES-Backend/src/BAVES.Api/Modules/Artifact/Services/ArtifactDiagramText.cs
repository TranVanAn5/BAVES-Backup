using System.Text.Json;
using System.Text.RegularExpressions;

namespace BAVES.Api.Modules.Artifact.Services;

/// <summary>
/// Pull Doc images (base64 legacy + /uploads/... files) + alt text out of TipTap structured JSON
/// so Sprint Review / Assessor can grade diagrams, not only plain text.
/// </summary>
public static partial class ArtifactDiagramText
{
    public const int DefaultMaxImages = 40;
    public const int DefaultMaxVisionCalls = 15;

    private static readonly Regex DataImageRegex = DataImageRegexFactory();
    private static readonly Regex UrlImageRegex = UrlImageRegexFactory();
    private static readonly HashSet<string> WeakAlts = new(StringComparer.OrdinalIgnoreCase)
    {
        "image", "img", "diagram", "untitled", "hình", "anh", "ảnh", "figure", "pic", "photo"
    };

    public sealed record EmbeddedImage(
        string ImageId,
        string MimeType,
        string Base64Data,
        string? AltText,
        string? SourceUrl = null);

    public static string? TryExtractHtml(string? structuredContentJson)
    {
        if (string.IsNullOrWhiteSpace(structuredContentJson))
        {
            return null;
        }

        try
        {
            using var doc = JsonDocument.Parse(structuredContentJson);
            if (doc.RootElement.ValueKind == JsonValueKind.Object
                && doc.RootElement.TryGetProperty("html", out var htmlEl)
                && htmlEl.ValueKind == JsonValueKind.String)
            {
                return htmlEl.GetString();
            }
        }
        catch (JsonException)
        {
            // ignore
        }

        return null;
    }

    public static bool HasUsableAlt(string? alt)
    {
        var text = (alt ?? string.Empty).Trim();
        if (text.Length < 12)
        {
            return false;
        }

        return !WeakAlts.Contains(text);
    }

    public static IReadOnlyList<EmbeddedImage> ExtractEmbeddedImages(
        string? structuredContentJson,
        int maxImages = DefaultMaxImages,
        Interfaces.IDocImageStorageService? imageStorage = null)
    {
        var html = TryExtractHtml(structuredContentJson);
        if (string.IsNullOrWhiteSpace(html))
        {
            return [];
        }

        var results = new List<EmbeddedImage>();
        var index = 0;
        var limit = Math.Max(1, maxImages);

        void AddImage(string mime, string b64, string? alt, string? sourceUrl)
        {
            if (results.Count >= limit)
            {
                return;
            }

            if (string.IsNullOrWhiteSpace(b64) && string.IsNullOrWhiteSpace(sourceUrl))
            {
                return;
            }

            index++;
            results.Add(new EmbeddedImage(
                $"img-{index}",
                string.IsNullOrWhiteSpace(mime) ? "image/png" : mime,
                b64 ?? string.Empty,
                string.IsNullOrWhiteSpace(alt) ? null : alt,
                sourceUrl));
        }

        foreach (Match match in DataImageRegex.Matches(html))
        {
            if (results.Count >= limit)
            {
                break;
            }

            var mime = match.Groups["mime"].Value;
            var b64 = Regex.Replace(match.Groups["data"].Value, @"\s+", string.Empty);
            if (string.IsNullOrWhiteSpace(b64))
            {
                continue;
            }

            AddImage(mime, b64, ReadAltNear(html, match.Index), null);
        }

        foreach (Match match in UrlImageRegex.Matches(html))
        {
            if (results.Count >= limit)
            {
                break;
            }

            var src = match.Groups["src"].Value.Trim();
            if (string.IsNullOrWhiteSpace(src)
                || src.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            // Chỉ nhận ảnh Docs trên /uploads/ (tránh URL ngoài).
            if (src.IndexOf("/uploads/", StringComparison.OrdinalIgnoreCase) < 0
                && !src.StartsWith("uploads/", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            string mime = "image/png";
            string b64 = string.Empty;
            if (imageStorage is not null
                && imageStorage.TryReadBase64(src, out var resolvedMime, out var resolvedB64))
            {
                mime = resolvedMime;
                b64 = resolvedB64;
            }

            AddImage(mime, b64, ReadAltNear(html, match.Index), src);
        }

        return results;
    }

    public static string AppendDiagramCaptions(string plainText, IEnumerable<string> captions, int maxCaptions = DefaultMaxImages)
    {
        var list = captions
            .Select(c => (c ?? string.Empty).Trim())
            .Where(c => c.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(Math.Max(1, maxCaptions))
            .ToList();
        if (list.Count == 0)
        {
            return plainText;
        }

        var block = new System.Text.StringBuilder();
        block.AppendLine();
        block.AppendLine();
        block.AppendLine("=== DIAGRAM / HÌNH ẢNH TRONG TÀI LIỆU (chú thích learner + AI Vision nếu thiếu) ===");
        for (var i = 0; i < list.Count; i++)
        {
            block.AppendLine($"[Diagram {i + 1}] {list[i]}");
        }

        return (plainText ?? string.Empty).TrimEnd() + block;
    }

    private static string? ReadAltNear(string html, int matchIndex)
    {
        var tagStart = html.LastIndexOf("<img", matchIndex, StringComparison.OrdinalIgnoreCase);
        if (tagStart < 0)
        {
            return null;
        }

        var tagEnd = html.IndexOf('>', tagStart);
        if (tagEnd <= tagStart)
        {
            return null;
        }

        var tag = html[tagStart..(tagEnd + 1)];
        var altMatch = AltRegex().Match(tag);
        if (!altMatch.Success)
        {
            return null;
        }

        var alt = System.Net.WebUtility.HtmlDecode(altMatch.Groups[1].Value).Trim();
        return string.IsNullOrWhiteSpace(alt) ? null : alt;
    }

    [GeneratedRegex(
        """<img[^>]*src=["']data:(?<mime>image\/[a-zA-Z0-9.+-]+);base64,(?<data>[A-Za-z0-9+/=\s]+)["'][^>]*>""",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex DataImageRegexFactory();

    [GeneratedRegex(
        """<img[^>]*src=["'](?<src>[^"']+)["'][^>]*>""",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex UrlImageRegexFactory();

    [GeneratedRegex("""alt=["']([^"']*)["']""", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex AltRegex();
}
