using BAVES.Api.Modules.Artifact.Models.DTOs;
using BAVES.Api.Modules.Artifact.Services.Interfaces;

namespace BAVES.Api.Modules.Artifact.Services;

public sealed class DocImageStorageService(IWebHostEnvironment environment) : IDocImageStorageService
{
    public const long MaxBytes = 2_500_000;
    private static readonly HashSet<string> AllowedContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/png",
        "image/jpeg",
        "image/jpg",
        "image/webp",
        "image/gif"
    };

    public async Task<DocImageUploadDto> SaveAsync(
        int sessionId,
        IFormFile file,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(file);
        if (sessionId <= 0)
        {
            throw new ArgumentOutOfRangeException(nameof(sessionId));
        }

        if (file.Length <= 0)
        {
            throw new InvalidOperationException("Tệp ảnh trống.");
        }

        if (file.Length > MaxBytes)
        {
            throw new InvalidOperationException("Ảnh quá lớn (tối đa ~2.5MB). Hãy nén ảnh rồi thử lại.");
        }

        var contentType = (file.ContentType ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(contentType) || !AllowedContentTypes.Contains(contentType))
        {
            throw new InvalidOperationException("Chỉ hỗ trợ tệp ảnh PNG, JPG, WEBP, GIF.");
        }

        var ext = contentType.ToLowerInvariant() switch
        {
            "image/png" => ".png",
            "image/webp" => ".webp",
            "image/gif" => ".gif",
            _ => ".jpg"
        };

        var webRoot = ResolveWebRoot();
        var relativeDir = Path.Combine("uploads", "docs", sessionId.ToString());
        var absoluteDir = Path.Combine(webRoot, relativeDir);
        Directory.CreateDirectory(absoluteDir);

        var storedName = $"{Guid.NewGuid():N}{ext}";
        var absolutePath = Path.Combine(absoluteDir, storedName);

        await using (var stream = new FileStream(
                         absolutePath,
                         FileMode.CreateNew,
                         FileAccess.Write,
                         FileShare.None,
                         64 * 1024,
                         FileOptions.Asynchronous | FileOptions.SequentialScan))
        {
            await file.CopyToAsync(stream, cancellationToken);
        }

        var url = $"/uploads/docs/{sessionId}/{storedName}".Replace('\\', '/');
        var originalName = string.IsNullOrWhiteSpace(file.FileName) ? storedName : Path.GetFileName(file.FileName);

        return new DocImageUploadDto(
            url,
            storedName,
            originalName,
            contentType.Equals("image/jpg", StringComparison.OrdinalIgnoreCase) ? "image/jpeg" : contentType,
            file.Length);
    }

    public bool TryReadBase64(string imageUrlOrPath, out string mimeType, out string base64Data)
    {
        mimeType = "image/png";
        base64Data = string.Empty;

        if (string.IsNullOrWhiteSpace(imageUrlOrPath))
        {
            return false;
        }

        var relative = NormalizeUploadsRelativePath(imageUrlOrPath);
        if (relative is null)
        {
            return false;
        }

        var absolutePath = Path.GetFullPath(Path.Combine(ResolveWebRoot(), relative));
        var webRootFull = Path.GetFullPath(ResolveWebRoot());
        if (!absolutePath.StartsWith(webRootFull, StringComparison.OrdinalIgnoreCase)
            || !File.Exists(absolutePath))
        {
            return false;
        }

        mimeType = Path.GetExtension(absolutePath).ToLowerInvariant() switch
        {
            ".png" => "image/png",
            ".webp" => "image/webp",
            ".gif" => "image/gif",
            ".jpg" or ".jpeg" => "image/jpeg",
            _ => "application/octet-stream"
        };

        var bytes = File.ReadAllBytes(absolutePath);
        if (bytes.Length == 0)
        {
            return false;
        }

        base64Data = Convert.ToBase64String(bytes);
        return true;
    }

    private string ResolveWebRoot()
    {
        if (!string.IsNullOrWhiteSpace(environment.WebRootPath))
        {
            Directory.CreateDirectory(environment.WebRootPath);
            return environment.WebRootPath;
        }

        var fallback = Path.Combine(environment.ContentRootPath, "wwwroot");
        Directory.CreateDirectory(fallback);
        return fallback;
    }

    private static string? NormalizeUploadsRelativePath(string imageUrlOrPath)
    {
        var raw = imageUrlOrPath.Trim();
        if (Uri.TryCreate(raw, UriKind.Absolute, out var absolute))
        {
            raw = absolute.AbsolutePath;
        }

        raw = raw.Replace('\\', '/');
        var marker = "/uploads/";
        var idx = raw.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
        if (idx < 0)
        {
            if (raw.StartsWith("uploads/", StringComparison.OrdinalIgnoreCase))
            {
                return raw.TrimStart('/');
            }

            return null;
        }

        return raw[idx..].TrimStart('/');
    }
}
