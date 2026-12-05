using BAVES.Api.Modules.Commerce.Models.DTOs;

namespace BAVES.Api.Modules.Commerce.Services.Interfaces;

public record WebhookProcessResult(
    bool Success,
    string Message
);

public interface IPaymentWebhookService
{
    Task<WebhookProcessResult> ProcessPayOsWebhookAsync(PayOsWebhookPayload payload, string rawBody, CancellationToken ct = default);

    /// <summary>
    /// Ghi nhận đã thu tiền sau khi chính API PayOS (không phải client) báo PAID.
    /// </summary>
    Task<WebhookProcessResult> ConfirmProviderPaymentAsync(
        long orderCode,
        int amount,
        string reference,
        string rawPayload,
        CancellationToken ct = default);
}
