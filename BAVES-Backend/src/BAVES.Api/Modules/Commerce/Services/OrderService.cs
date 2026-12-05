using System.Text.Json;
using BAVES.Api.Modules.Commerce.Gateways;
using BAVES.Api.Modules.Commerce.Models.DTOs;
using BAVES.Api.Modules.Commerce.Models.Entities;
using BAVES.Api.Modules.Commerce.Models.Enums;
using BAVES.Api.Modules.Commerce.Repositories.Interfaces;
using BAVES.Api.Modules.Commerce.Services.Interfaces;
using BAVES.Api.Modules.Identity.Services.Interfaces;
using Microsoft.Extensions.Logging;

namespace BAVES.Api.Modules.Commerce.Services;

public class OrderService : IOrderService
{
    private readonly IOrderRepository _orderRepository;
    private readonly IPlanRepository _planRepository;
    private readonly IEntitlementRepository _entitlementRepository;
    private readonly IPaymentGateway _paymentGateway;
    private readonly ILogger<OrderService> _logger;
    private readonly ICreditLedgerRepository? _creditLedgerRepository;
    private readonly IUserService? _userService;
    private readonly IPaymentWebhookService? _paymentWebhookService;

    public OrderService(
        IOrderRepository orderRepository,
        IPlanRepository planRepository,
        IEntitlementRepository entitlementRepository,
        IPaymentGateway paymentGateway,
        ILogger<OrderService> logger,
        ICreditLedgerRepository? creditLedgerRepository = null,
        IUserService? userService = null,
        IPaymentWebhookService? paymentWebhookService = null)
    {
        _orderRepository = orderRepository;
        _planRepository = planRepository;
        _entitlementRepository = entitlementRepository;
        _paymentGateway = paymentGateway;
        _logger = logger;
        _creditLedgerRepository = creditLedgerRepository;
        _userService = userService;
        _paymentWebhookService = paymentWebhookService;
    }

    public async Task<OrderDto> CreateOrderAsync(int userId, CreateOrderRequest request, string? idempotencyKey, CancellationToken ct = default)
    {
        // 1. Kiểm tra idempotency nếu có
        if (!string.IsNullOrWhiteSpace(idempotencyKey))
        {
            var existingOrder = await _orderRepository.GetByIdempotencyKeyAsync(userId, idempotencyKey, ct);
            if (existingOrder != null)
            {
                return MapToDto(existingOrder);
            }
        }

        // 2. Tìm gói cước từ PlanRepository
        var plan = await _planRepository.GetByIdWithScopesAsync(request.PlanId, ct)
            ?? throw new KeyNotFoundException($"Không tìm thấy gói cước ID: {request.PlanId}");

        if (plan.Status != PlanStatus.Published)
        {
            throw new InvalidOperationException("Gói cước này hiện không còn mở bán.");
        }

        // 3. Tạo mã OrderCode ngẫu nhiên duy nhất cho PayOS
        var orderCode = NewOrderCode();
        var now = DateTimeOffset.UtcNow;
        var expiresAt = now.AddMinutes(15);

        var snapshotJson = JsonSerializer.Serialize(new
        {
            plan.Id,
            plan.Code,
            plan.Name,
            plan.Price,
            plan.DurationDays,
            plan.SessionQuota,
            plan.ReviewCredits,
            plan.ConsultationCredits,
            targetScopeId = request.TargetScopeId
        });

        var returnUrl = request.ReturnUrl ?? "http://localhost:5173/#/payment";
        var cancelUrl = request.CancelUrl ?? "http://localhost:5173/#/payment";

        var order = new Order
        {
            OrderCode = orderCode,
            UserId = userId,
            PlanId = plan.Id,
            Plan = plan,
            Amount = plan.Price,
            Currency = plan.Currency,
            PlanSnapshotJson = snapshotJson,
            Status = OrderStatus.Pending,
            IdempotencyKey = idempotencyKey,
            CreatedAt = now,
            ExpiresAt = expiresAt
        };
        order.Lines.Add(new OrderLine
        {
            PlanId = plan.Id,
            Plan = plan,
            TargetScopeId = request.TargetScopeId,
            UnitPrice = plan.Price,
            Currency = plan.Currency,
            PlanCode = plan.Code,
            PlanName = plan.Name,
            DisplayOrder = 0,
            LineSnapshotJson = snapshotJson
        });

        // Gói Scenario/Application/Industry với ScopeId null bắt buộc có TargetScopeId
        foreach (var scope in plan.Scopes)
        {
            if (RequiresTargetScope(scope) && ResolveScopeId(scope, request.TargetScopeId) is null)
            {
                throw new InvalidOperationException(
                    "Gói này cần chọn kịch bản / Application / Industry cụ thể trước khi thanh toán.");
            }
        }

        // Nếu là gói miễn phí (Price == 0), tự động hoàn tất luôn
        if (plan.Price == 0)
        {
            order.Status = OrderStatus.Paid;
            order.PaidAt = now;
            order.CheckoutUrl = returnUrl;

            await _orderRepository.AddAsync(order, ct);
            await _orderRepository.SaveChangesAsync(ct);

            IEnumerable<PlanScope> scopes = plan.Scopes.Count > 0
                ? plan.Scopes
                : new[] { new PlanScope { ScopeType = ScopeType.Scenario } };
            foreach (var scope in scopes)
            {
                var resolvedScopeId = ResolveScopeId(scope, request.TargetScopeId);
                if (RequiresTargetScope(scope) && resolvedScopeId is null)
                {
                    throw new InvalidOperationException(
                        "Gói này cần chọn kịch bản / Application / Industry cụ thể trước khi thanh toán.");
                }

                await _entitlementRepository.AddAsync(new Entitlement
                {
                    UserId = userId,
                    SourceType = EntitlementSourceType.Free,
                    SourceOrderId = order.Id,
                    ScopeType = scope.ScopeType,
                    ScopeId = resolvedScopeId,
                    StartsAt = now,
                    EndsAt = plan.DurationDays.HasValue ? now.AddDays(plan.DurationDays.Value) : null,
                    SessionQuota = plan.SessionQuota,
                    SessionsUsed = 0,
                    Status = EntitlementStatus.Active,
                    CreatedAt = now
                }, ct);
            }

            await GrantPlanCreditsAsync(userId, order.Id, plan, now, ct);
            await _entitlementRepository.SaveChangesAsync(ct);

            return MapToDto(order);
        }

        // 4. Gọi cổng thanh toán sinh payment link
        var linkResult = await _paymentGateway.CreatePaymentLinkAsync(order, returnUrl, cancelUrl, ct);
        ApplyPaymentLink(order, linkResult);

        await _orderRepository.AddAsync(order, ct);
        await _orderRepository.SaveChangesAsync(ct);

        return WithPaymentLink(MapToDto(order), linkResult);
    }

    public async Task<OrderDto?> GetOrderByIdAsync(int orderId, int userId, CancellationToken ct = default)
    {
        var order = await _orderRepository.GetByIdAsync(orderId, userId, ct);
        if (order == null) return null;

        // Tự động chuyển Expired nếu đã quá hạn mà vẫn Pending
        if (order.Status == OrderStatus.Pending && DateTimeOffset.UtcNow > order.ExpiresAt)
        {
            order.Status = OrderStatus.Expired;
            await _orderRepository.UpdateAsync(order, ct);
            await _orderRepository.SaveChangesAsync(ct);
        }

        return await SyncPendingPaymentAsync(order, ct);
    }

    public async Task<List<OrderDto>> GetUserOrdersAsync(int userId, CancellationToken ct = default)
    {
        var orders = await _orderRepository.GetByUserIdAsync(userId, ct);
        return orders.Select(MapToDto).ToList();
    }

    public async Task<AdminPaymentListDto> ListForAdminAsync(
        string? search,
        string? status,
        int page,
        int pageSize,
        CancellationToken ct = default)
    {
        var orders = await _orderRepository.GetAllAsync(ct);
        var names = new Dictionary<int, (string? Name, string? Email)>();
        if (_userService is not null)
        {
            var users = await _userService.GetUsersAsync(null, null, null, ct);
            foreach (var user in users)
            {
                names[user.Id] = (user.FullName, user.Email);
            }
        }

        var mapped = orders.Select(order =>
        {
            names.TryGetValue(order.UserId, out var person);
            var latestTx = order.Transactions
                .OrderByDescending(tx => tx.ReceivedAt)
                .FirstOrDefault();
            var lineNames = order.Lines
                .OrderBy(line => line.DisplayOrder)
                .Select(line => line.PlanName)
                .Where(name => !string.IsNullOrWhiteSpace(name))
                .ToList();
            var planName = order.Plan?.Name
                ?? (lineNames.Count > 0 ? lineNames[0] : "Gói mô phỏng");
            return new AdminPaymentOrderDto(
                order.Id,
                order.OrderCode,
                order.UserId,
                person.Name,
                person.Email,
                planName,
                lineNames.Count > 1 ? string.Join(", ", lineNames) : null,
                order.Amount,
                order.Currency,
                order.Status,
                latestTx?.Provider,
                latestTx?.Status.ToString(),
                order.CreatedAt,
                order.ExpiresAt,
                order.PaidAt);
        }).ToList();

        var summary = new AdminPaymentSummaryDto(
            mapped.Where(o => o.Status == OrderStatus.Paid).Sum(o => o.Amount),
            mapped.Count(o => o.Status == OrderStatus.Paid),
            mapped.Where(o => o.Status == OrderStatus.Pending).Sum(o => o.Amount),
            mapped.Count(o => o.Status == OrderStatus.Pending),
            mapped.Count(o => o.Status is OrderStatus.Failed or OrderStatus.Expired),
            mapped.Count(o => o.Status == OrderStatus.Cancelled),
            mapped.Count(o => o.Status == OrderStatus.Refunded));

        IEnumerable<AdminPaymentOrderDto> filtered = mapped;
        if (!string.IsNullOrWhiteSpace(status) && !status.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            if (status.Equals("problem", StringComparison.OrdinalIgnoreCase))
            {
                filtered = filtered.Where(o => o.Status is OrderStatus.Failed or OrderStatus.Expired);
            }
            else if (Enum.TryParse<OrderStatus>(status, true, out var parsed))
            {
                filtered = filtered.Where(o => o.Status == parsed);
            }
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            filtered = filtered.Where(o =>
                o.OrderCode.ToString().Contains(term, StringComparison.OrdinalIgnoreCase) ||
                o.PlanName.Contains(term, StringComparison.OrdinalIgnoreCase) ||
                (o.LineSummary?.Contains(term, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (o.LearnerName?.Contains(term, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (o.LearnerEmail?.Contains(term, StringComparison.OrdinalIgnoreCase) ?? false));
        }

        var list = filtered.ToList();
        var safePage = page < 1 ? 1 : page;
        var safeSize = Math.Clamp(pageSize, 1, 50);
        var total = list.Count;
        var totalPages = total == 0 ? 1 : (int)Math.Ceiling(total / (double)safeSize);
        if (safePage > totalPages) safePage = totalPages;
        var items = list.Skip((safePage - 1) * safeSize).Take(safeSize).ToList();
        return new AdminPaymentListDto(summary, items, safePage, safeSize, total, totalPages);
    }

    public async Task<bool> CancelOrderAsync(int orderId, int userId, CancellationToken ct = default)
    {
        var order = await _orderRepository.GetByIdAsync(orderId, userId, ct);
        if (order == null || order.Status != OrderStatus.Pending)
        {
            return false;
        }

        order.Status = OrderStatus.Cancelled;
        order.CancelledAt = DateTimeOffset.UtcNow;
        await _orderRepository.UpdateAsync(order, ct);
        await _orderRepository.SaveChangesAsync(ct);
        return true;
    }

    private async Task GrantPlanCreditsAsync(int userId, int orderId, Plan plan, DateTimeOffset now, CancellationToken ct)
    {
        if (_creditLedgerRepository is null)
        {
            return;
        }

        if (plan.ReviewCredits > 0)
        {
            await _creditLedgerRepository.AddAsync(new CreditLedger
            {
                UserId = userId,
                Delta = plan.ReviewCredits,
                CreditType = "Review",
                Reason = CreditReason.Purchase,
                OrderId = orderId,
                Note = $"Cộng {plan.ReviewCredits} lượt chấm bài từ đơn #{orderId}",
                CreatedAt = now
            }, ct);
        }

        if (plan.ConsultationCredits > 0)
        {
            await _creditLedgerRepository.AddAsync(new CreditLedger
            {
                UserId = userId,
                Delta = plan.ConsultationCredits,
                CreditType = "Consultation",
                Reason = CreditReason.Purchase,
                OrderId = orderId,
                Note = $"Cộng {plan.ConsultationCredits} buổi tư vấn từ đơn #{orderId}",
                CreatedAt = now
            }, ct);
        }
    }

    internal static long NewOrderCode()
    {
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var randomSuffix = Random.Shared.Next(100, 999);
        return timestamp * 1000 + randomSuffix;
    }

    internal static bool RequiresTargetScope(PlanScope scope) =>
        scope.ScopeId is null
        && scope.ScopeType is ScopeType.Scenario or ScopeType.Application or ScopeType.Industry;

    internal static int? ResolveScopeId(PlanScope scope, int? targetScopeId) =>
        scope.ScopeId ?? targetScopeId;

    internal static OrderDto WithPaymentLink(OrderDto order, PaymentLinkResult link) =>
        order with
        {
            CheckoutUrl = link.CheckoutUrl ?? order.CheckoutUrl,
            QrCode = link.QrCode ?? order.QrCode,
            PaymentAccountNumber = link.AccountNumber,
            PaymentAccountName = link.AccountName,
            PaymentBankBin = link.BankBin,
            PaymentDescription = link.TransferDescription
        };

    private async Task<OrderDto> SyncPendingPaymentAsync(Order order, CancellationToken ct)
    {
        var dto = MapToDto(order);
        if (order.Status != OrderStatus.Pending)
        {
            return dto;
        }

        PayOsPaymentLinkData? info;
        try
        {
            info = await _paymentGateway.GetPaymentLinkAsync(order.OrderCode, ct);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not refresh PayOS status for order {OrderCode}", order.OrderCode);
            return dto;
        }

        if (info == null)
        {
            return dto;
        }

        if (string.Equals(info.Status, "PAID", StringComparison.OrdinalIgnoreCase)
            && _paymentWebhookService is not null)
        {
            var amount = info.Amount > 0 ? info.Amount : (int)order.Amount;
            var reference = info.PaymentLinkId ?? $"payos-{order.OrderCode}";
            var confirm = await _paymentWebhookService.ConfirmProviderPaymentAsync(
                order.OrderCode,
                amount,
                reference,
                JsonSerializer.Serialize(info),
                ct);
            if (confirm.Success)
            {
                order = await _orderRepository.GetByIdAsync(order.Id, order.UserId, ct) ?? order;
                dto = MapToDto(order);
            }
        }

        return dto with
        {
            CheckoutUrl = FirstNonEmpty(dto.CheckoutUrl, info.CheckoutUrl),
            QrCode = FirstNonEmpty(dto.QrCode, info.QrCode),
            PaymentAccountNumber = FirstNonEmpty(info.AccountNumber, dto.PaymentAccountNumber),
            PaymentAccountName = FirstNonEmpty(info.AccountName, dto.PaymentAccountName),
            PaymentBankBin = FirstNonEmpty(info.Bin, dto.PaymentBankBin),
            PaymentDescription = FirstNonEmpty(info.Description, dto.PaymentDescription)
        };
    }

    private static string? FirstNonEmpty(string? preferred, string? fallback) =>
        string.IsNullOrWhiteSpace(preferred) ? fallback : preferred;

    private static void ApplyPaymentLink(Order order, PaymentLinkResult link)
    {
        order.CheckoutUrl = link.CheckoutUrl;
        order.QrCode = link.QrCode;
        order.PaymentBankBin = link.BankBin;
        order.PaymentAccountNumber = link.AccountNumber;
        order.PaymentAccountName = link.AccountName;
        order.PaymentDescription = link.TransferDescription;
    }

    internal static OrderDto MapOrderDto(Order o) =>
        new(
            o.Id,
            o.OrderCode,
            o.UserId,
            o.PlanId,
            o.Plan?.Name ?? (o.Lines.Count > 1 ? $"Giỏ hàng ({o.Lines.Count} mục)" : "Gói mô phỏng"),
            o.Amount,
            o.Currency,
            o.Status,
            o.CheckoutUrl,
            o.QrCode,
            o.CreatedAt,
            o.ExpiresAt,
            o.PaidAt,
            o.Lines
                .OrderBy(l => l.DisplayOrder)
                .Select(l => new OrderLineDto(
                    l.Id,
                    l.PlanId,
                    l.PlanCode,
                    l.PlanName,
                    l.UnitPrice,
                    l.Currency,
                    l.TargetScopeId,
                    l.TargetLabel,
                    l.DisplayOrder))
                .ToList(),
            o.PaymentAccountNumber,
            o.PaymentAccountName,
            o.PaymentBankBin,
            o.PaymentDescription);

    private static OrderDto MapToDto(Order o) => MapOrderDto(o);

}
