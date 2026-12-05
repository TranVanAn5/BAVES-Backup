using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using BAVES.Api.Modules.Commerce.Gateways;
using BAVES.Api.Modules.Commerce.Models.DTOs;
using BAVES.Api.Modules.Commerce.Models.Entities;
using BAVES.Api.Modules.Commerce.Models.Enums;
using BAVES.Api.Modules.Commerce.Repositories.Interfaces;
using BAVES.Api.Modules.Commerce.Services.Interfaces;
using BAVES.Api.Modules.Notifications.Models.Enums;
using BAVES.Api.Modules.Notifications.Services.Interfaces;
using Microsoft.Extensions.Logging;

namespace BAVES.Api.Modules.Commerce.Services;

public class PaymentWebhookService : IPaymentWebhookService
{
    private readonly IOrderRepository _orderRepository;
    private readonly IPaymentWebhookRepository _webhookRepository;
    private readonly IEntitlementRepository _entitlementRepository;
    private readonly ICreditLedgerRepository _creditLedgerRepository;
    private readonly IPaymentGateway _paymentGateway;
    private readonly INotificationPublisher? _notificationPublisher;
    private readonly ILogger<PaymentWebhookService> _logger;

    public PaymentWebhookService(
        IOrderRepository orderRepository,
        IPaymentWebhookRepository webhookRepository,
        IEntitlementRepository entitlementRepository,
        ICreditLedgerRepository creditLedgerRepository,
        IPaymentGateway paymentGateway,
        ILogger<PaymentWebhookService> logger,
        INotificationPublisher? notificationPublisher = null)
    {
        _orderRepository = orderRepository;
        _webhookRepository = webhookRepository;
        _entitlementRepository = entitlementRepository;
        _creditLedgerRepository = creditLedgerRepository;
        _paymentGateway = paymentGateway;
        _notificationPublisher = notificationPublisher;
        _logger = logger;
    }

    public async Task<WebhookProcessResult> ProcessPayOsWebhookAsync(PayOsWebhookPayload payload, string rawBody, CancellationToken ct = default)
    {
        // 1. Kiểm tra chữ ký bảo mật
        if (!_paymentGateway.VerifyWebhookSignature(payload, rawBody))
        {
            _logger.LogWarning("PayOS webhook verification failed. Invalid signature.");
            return new WebhookProcessResult(false, "Chữ ký webhook không hợp lệ.");
        }

        if (payload.Data == null)
        {
            return new WebhookProcessResult(false, "Dữ liệu webhook rỗng.");
        }

        if (!string.Equals(payload.Code, "00", StringComparison.Ordinal))
        {
            return new WebhookProcessResult(false, "PayOS báo giao dịch không thành công.");
        }

        var orderCode = payload.Data.OrderCode;
        var eventId = payload.Data.Reference ?? $"{orderCode}_{payload.Data.TransactionDateTime}";

        // 2. Chống xử lý trùng lặp (Idempotency) qua Repository
        var isDuplicate = await _webhookRepository.HasEventProcessedAsync("PayOS", eventId, ct);
        if (isDuplicate)
        {
            _logger.LogInformation("PayOS webhook {EventId} already processed successfully.", eventId);
            return new WebhookProcessResult(true, "Webhook đã được xử lý trước đó.");
        }

        // 3. Tra cứu đơn hàng qua OrderRepository
        var order = await _orderRepository.GetByOrderCodeAsync(orderCode, ct);
        if (order == null)
        {
            _logger.LogError("PayOS webhook received for unknown OrderCode: {OrderCode}", orderCode);
            return new WebhookProcessResult(false, $"Không tìm thấy đơn hàng với mã {orderCode}.");
        }

        if (order.Status == OrderStatus.Paid)
        {
            return new WebhookProcessResult(true, "Đơn hàng đã ở trạng thái Paid.");
        }

        // 4. Đối chiếu số tiền thanh toán
        if (payload.Data.Amount < (int)order.Amount)
        {
            _logger.LogError("Amount mismatch for order {OrderCode}: expected {Expected}, got {Actual}",
                orderCode, order.Amount, payload.Data.Amount);
            if (_notificationPublisher is not null)
            {
                await _notificationPublisher.TryNotifyAsync(
                    order.UserId,
                    NotificationType.PaymentFailed,
                    "Thanh toán không thành công",
                    $"Đơn #{orderCode} thất bại vì số tiền không khớp. Vui lòng thử lại.",
                    "/payment",
                    ct);
            }
            return new WebhookProcessResult(false, "Số tiền thanh toán không khớp với giá trị đơn hàng.");
        }

        return await ConfirmProviderPaymentAsync(orderCode, payload.Data.Amount, eventId, rawBody, ct);
    }

    public Task<WebhookProcessResult> ConfirmProviderPaymentAsync(
        long orderCode,
        int amount,
        string reference,
        string rawPayload,
        CancellationToken ct = default)
    {
        var eventId = string.IsNullOrWhiteSpace(reference) ? $"payos-{orderCode}" : reference;
        return ConfirmPaidCoreAsync(orderCode, amount, eventId, rawPayload, ct);
    }

    private async Task<WebhookProcessResult> ConfirmPaidCoreAsync(
        long orderCode,
        int amount,
        string eventId,
        string rawPayload,
        CancellationToken ct)
    {
        var payloadHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(rawPayload)));
        var isDuplicate = await _webhookRepository.HasEventProcessedAsync("PayOS", eventId, ct);
        if (isDuplicate)
        {
            return new WebhookProcessResult(true, "Webhook đã được xử lý trước đó.");
        }

        var order = await _orderRepository.GetByOrderCodeAsync(orderCode, ct);
        if (order == null)
        {
            _logger.LogError("PayOS payment received for unknown OrderCode: {OrderCode}", orderCode);
            return new WebhookProcessResult(false, $"Không tìm thấy đơn hàng với mã {orderCode}.");
        }

        if (order.Status == OrderStatus.Paid)
        {
            return new WebhookProcessResult(true, "Đơn hàng đã ở trạng thái Paid.");
        }

        if (amount < (int)order.Amount)
        {
            _logger.LogError("Amount mismatch for order {OrderCode}: expected {Expected}, got {Actual}",
                orderCode, order.Amount, amount);
            return new WebhookProcessResult(false, "Số tiền thanh toán không khớp với giá trị đơn hàng.");
        }

        try
        {
            await _orderRepository.ExecuteInTransactionAsync(async innerCt =>
            {
                var now = DateTimeOffset.UtcNow;
                order.Status = OrderStatus.Paid;
                order.PaidAt = now;
                await _orderRepository.UpdateAsync(order, innerCt);

                var paymentTx = new PaymentTransaction
                {
                    OrderId = order.Id,
                    Provider = "PayOS",
                    ProviderTransactionId = eventId,
                    Amount = amount,
                    Status = PaymentTransactionStatus.Success,
                    SignatureValid = true,
                    RawPayloadJson = rawPayload,
                    ReceivedAt = now
                };
                await _webhookRepository.AddTransactionAsync(paymentTx, innerCt);

                if (order.Lines.Count > 0)
                {
                    foreach (var line in order.Lines.OrderBy(l => l.DisplayOrder))
                    {
                        var linePlan = line.Plan ?? order.Plan;
                        var targetScopeId = line.TargetScopeId ?? TryReadTargetScopeId(line.LineSnapshotJson);
                        await EntitlementGrantHelper.GrantPlanAsync(
                            order.UserId,
                            order.Id,
                            linePlan,
                            targetScopeId,
                            now,
                            _entitlementRepository,
                            _creditLedgerRepository,
                            innerCt);
                    }
                }
                else
                {
                    var plan = order.Plan;
                    var targetScopeId = TryReadTargetScopeId(order.PlanSnapshotJson);
                    await EntitlementGrantHelper.GrantPlanAsync(
                        order.UserId,
                        order.Id,
                        plan,
                        targetScopeId,
                        now,
                        _entitlementRepository,
                        _creditLedgerRepository,
                        innerCt);
                }

                var webhookEvent = new PaymentWebhookEvent
                {
                    Provider = "PayOS",
                    EventId = eventId,
                    PayloadHash = payloadHash,
                    ReceivedAt = now,
                    ProcessedAt = now,
                    Result = "Success"
                };
                await _webhookRepository.AddEventAsync(webhookEvent, innerCt);

                await _orderRepository.SaveChangesAsync(innerCt);
            }, ct);

            _logger.LogInformation("Successfully processed PayOS payment for order {OrderCode}. Entitlements granted.", orderCode);

            if (_notificationPublisher is not null)
            {
                await _notificationPublisher.TryNotifyAsync(
                    order.UserId,
                    NotificationType.PaymentSucceeded,
                    "Thanh toán thành công",
                    $"Đơn #{orderCode} đã thanh toán. Quyền truy cập / credit đã được mở.",
                    "/payment",
                    ct);
            }

            return new WebhookProcessResult(true, "Xác nhận thanh toán và cấp quyền thành công.");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Transaction failed while processing PayOS webhook for order {OrderCode}", orderCode);
            if (_notificationPublisher is not null)
            {
                await _notificationPublisher.TryNotifyAsync(
                    order.UserId,
                    NotificationType.PaymentFailed,
                    "Thanh toán gặp lỗi xử lý",
                    $"Đơn #{orderCode} chưa cấp quyền được. Vui lòng liên hệ hỗ trợ hoặc thử lại.",
                    "/payment",
                    ct);
            }
            throw;
        }
    }

    private static int? TryReadTargetScopeId(string? planSnapshotJson)
    {
        if (string.IsNullOrWhiteSpace(planSnapshotJson)) return null;
        try
        {
            using var doc = JsonDocument.Parse(planSnapshotJson);
            if (doc.RootElement.TryGetProperty("targetScopeId", out var prop)
                && prop.ValueKind == JsonValueKind.Number
                && prop.TryGetInt32(out var id))
            {
                return id;
            }
        }
        catch (JsonException)
        {
            // Snapshot cũ không có targetScopeId — dùng ScopeId trên plan.
        }

        return null;
    }
}
