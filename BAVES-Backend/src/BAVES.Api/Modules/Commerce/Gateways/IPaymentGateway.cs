using BAVES.Api.Modules.Commerce.Models.DTOs;
using BAVES.Api.Modules.Commerce.Models.Entities;

namespace BAVES.Api.Modules.Commerce.Gateways;

public record PaymentLinkResult(
    string CheckoutUrl,
    string? QrCode,
    string? PaymentLinkId,
    string? AccountNumber = null,
    string? AccountName = null,
    string? BankBin = null,
    string? TransferDescription = null
);

public interface IPaymentGateway
{
    string ProviderName { get; }

    Task<PaymentLinkResult> CreatePaymentLinkAsync(
        Order order,
        string returnUrl,
        string cancelUrl,
        CancellationToken ct = default);

    /// <summary>Tra cứu link trên PayOS. Null khi cổng chưa cấu hình hoặc PayOS không trả dữ liệu.</summary>
    Task<PayOsPaymentLinkData?> GetPaymentLinkAsync(long orderCode, CancellationToken ct = default)
        => Task.FromResult<PayOsPaymentLinkData?>(null);

    bool VerifyWebhookSignature(PayOsWebhookPayload payload, string? rawBody = null);
}
