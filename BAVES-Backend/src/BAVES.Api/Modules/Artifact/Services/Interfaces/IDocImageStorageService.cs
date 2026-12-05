using BAVES.Api.Modules.Artifact.Models.DTOs;
using Microsoft.AspNetCore.Http;

namespace BAVES.Api.Modules.Artifact.Services.Interfaces;

public interface IDocImageStorageService
{
    Task<DocImageUploadDto> SaveAsync(
        int sessionId,
        IFormFile file,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Đọc file từ relative URL kiểu /uploads/docs/... thành base64 (cho Vision).
    /// </summary>
    bool TryReadBase64(string imageUrlOrPath, out string mimeType, out string base64Data);
}
