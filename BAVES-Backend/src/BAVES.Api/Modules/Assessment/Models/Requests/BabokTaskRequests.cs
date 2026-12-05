using System.ComponentModel.DataAnnotations;

namespace BAVES.Api.Modules.Assessment.Models.Requests;

public sealed class UpsertBabokTaskRequest
{
    [Required(ErrorMessage = "Mã vùng tri thức là bắt buộc.")]
    [StringLength(80, MinimumLength = 1)]
    public string KnowledgeAreaCode { get; set; } = null!;

    [Required(ErrorMessage = "Tên vùng tri thức là bắt buộc.")]
    [StringLength(200, MinimumLength = 1)]
    public string KnowledgeAreaName { get; set; } = null!;

    [Required(ErrorMessage = "Mã tác vụ là bắt buộc.")]
    [StringLength(80, MinimumLength = 1)]
    public string Code { get; set; } = null!;

    [Required(ErrorMessage = "Tên tác vụ là bắt buộc.")]
    [StringLength(200, MinimumLength = 1)]
    public string Name { get; set; } = null!;

    [StringLength(2000)]
    public string? Purpose { get; set; }

    [StringLength(4000)]
    public string? Description { get; set; }

    [StringLength(50)]
    public string? BabokVersion { get; set; }

    [Range(0, 10000, ErrorMessage = "Thứ tự hiển thị phải từ 0 đến 10000.")]
    public int DisplayOrder { get; set; }
}
