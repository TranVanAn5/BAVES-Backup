namespace BAVES.Api.Modules.Artifact.Models.DTOs;

public sealed record DocImageUploadDto(
    string Url,
    string FileName,
    string OriginalFileName,
    string MimeType,
    long SizeBytes
);
