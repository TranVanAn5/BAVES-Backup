using BAVES.Api.Modules.Content.Models.Enums;

namespace BAVES.Api.Modules.Content.Models.Requests;

public sealed class UpsertIndustryRequest
{
    public string Code { get; set; } = "";

    public string Name { get; set; } = "";

    public string? Description { get; set; }

    public ContentStatus Status { get; set; } = ContentStatus.Active;

    public int DisplayOrder { get; set; }
}

public sealed class UpsertApplicationRequest
{
    public int IndustryId { get; set; }

    public string Code { get; set; } = "";

    public string Name { get; set; } = "";

    public string? Description { get; set; }

    public ContentStatus Status { get; set; } = ContentStatus.Active;

    public int DisplayOrder { get; set; }
}
