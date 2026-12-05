using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using BAVES.Api.Modules.Commerce.Models.DTOs;
using BAVES.Api.Modules.Commerce.Models.Entities;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace BAVES.Api.Modules.Commerce.Gateways;

public class PayOsGateway : IPaymentGateway
{
    private readonly HttpClient _httpClient;
    private readonly IConfiguration _config;
    private readonly ILogger<PayOsGateway> _logger;

    private readonly string _clientId;
    private readonly string _apiKey;
    private readonly string _checksumKey;

    public string ProviderName => "PayOS";

    public PayOsGateway(HttpClient httpClient, IConfiguration config, ILogger<PayOsGateway> logger)
    {
        _httpClient = httpClient;
        _config = config;
        _logger = logger;

        _clientId = _config["PayOS:ClientId"] ?? string.Empty;
        _apiKey = _config["PayOS:ApiKey"] ?? string.Empty;
        _checksumKey = _config["PayOS:ChecksumKey"] ?? string.Empty;
    }

    public async Task<PaymentLinkResult> CreatePaymentLinkAsync(
        Order order,
        string returnUrl,
        string cancelUrl,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(_clientId)
            || string.IsNullOrWhiteSpace(_apiKey)
            || string.IsNullOrWhiteSpace(_checksumKey)
            || IsPlaceholder(_checksumKey))
        {
            throw new InvalidOperationException(
                "Chưa cấu hình PayOS. Điền PAYOS_CLIENT_ID, PAYOS_API_KEY và PAYOS_CHECKSUM_KEY rồi khởi động lại API.");
        }

        var amountInt = (int)order.Amount;
        var description = $"Don hang {order.OrderCode}";
        if (description.Length > 25)
        {
            description = description[..25];
        }

        // Tính chữ ký tạo link: amount={amount}&cancelUrl={cancelUrl}&description={description}&orderCode={orderCode}&returnUrl={returnUrl}
        var rawData = $"amount={amountInt}&cancelUrl={cancelUrl}&description={description}&orderCode={order.OrderCode}&returnUrl={returnUrl}";
        var signature = ComputeHmacSha256(rawData, _checksumKey);

        var requestPayload = new PayOsPaymentLinkRequest
        {
            OrderCode = order.OrderCode,
            Amount = amountInt,
            Description = description,
            CancelUrl = cancelUrl,
            ReturnUrl = returnUrl,
            Signature = signature,
            ExpiredAt = order.ExpiresAt.ToUnixTimeSeconds()
        };

        var requestMessage = new HttpRequestMessage(HttpMethod.Post, "https://api-merchant.payos.vn/v2/payment-requests")
        {
            Content = new StringContent(JsonSerializer.Serialize(requestPayload), Encoding.UTF8, "application/json")
        };

        requestMessage.Headers.Add("x-client-id", _clientId);
        requestMessage.Headers.Add("x-api-key", _apiKey);

        var response = await _httpClient.SendAsync(requestMessage, ct);
        var responseContent = await response.Content.ReadAsStringAsync(ct);

        if (!response.IsSuccessStatusCode)
        {
            _logger.LogError("PayOS CreatePaymentLink failed with status {Status}: {Body}", response.StatusCode, responseContent);
            throw new InvalidOperationException($"Lỗi kết nối cổng thanh toán PayOS: {responseContent}");
        }

        var resObj = JsonSerializer.Deserialize<PayOsPaymentLinkResponse>(responseContent);
        if (resObj?.Code != "00" || resObj.Data == null)
        {
            throw new InvalidOperationException($"PayOS trả mã lỗi: {resObj?.Code} - {resObj?.Desc}");
        }

        var data = resObj.Data;
        if (string.IsNullOrWhiteSpace(data.CheckoutUrl))
        {
            throw new InvalidOperationException("PayOS không trả checkoutUrl.");
        }

        return new PaymentLinkResult(
            data.CheckoutUrl,
            data.QrCode,
            data.PaymentLinkId,
            data.AccountNumber,
            data.AccountName,
            data.Bin,
            data.Description);
    }

    public async Task<PayOsPaymentLinkData?> GetPaymentLinkAsync(long orderCode, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(_clientId) || string.IsNullOrWhiteSpace(_apiKey))
        {
            return null;
        }

        var requestMessage = new HttpRequestMessage(
            HttpMethod.Get,
            $"https://api-merchant.payos.vn/v2/payment-requests/{orderCode}");
        requestMessage.Headers.Add("x-client-id", _clientId);
        requestMessage.Headers.Add("x-api-key", _apiKey);

        var response = await _httpClient.SendAsync(requestMessage, ct);
        var responseContent = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("PayOS GetPaymentLink {OrderCode} failed with status {Status}", orderCode, response.StatusCode);
            return null;
        }

        var resObj = JsonSerializer.Deserialize<PayOsPaymentLinkResponse>(responseContent);
        if (resObj?.Code != "00")
        {
            return null;
        }

        return resObj.Data;
    }

    public bool VerifyWebhookSignature(PayOsWebhookPayload payload, string? rawBody = null)
    {
        if (payload.Data == null || string.IsNullOrWhiteSpace(payload.Signature))
        {
            return false;
        }

        if (string.IsNullOrWhiteSpace(_checksumKey) || IsPlaceholder(_checksumKey))
        {
            _logger.LogWarning("PayOS checksum key is not configured. Webhook rejected.");
            return false;
        }

        var dataToSign = BuildSignatureData(payload, rawBody);
        if (string.IsNullOrEmpty(dataToSign))
        {
            return false;
        }

        var expectedSig = ComputeHmacSha256(dataToSign, _checksumKey);
        return string.Equals(expectedSig, payload.Signature, StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsPlaceholder(string checksumKey) =>
        checksumKey.Contains("CHANGE_ME", StringComparison.OrdinalIgnoreCase)
        || checksumKey.Contains("your-checksum-key", StringComparison.OrdinalIgnoreCase)
        || checksumKey.Contains("mock", StringComparison.OrdinalIgnoreCase);

    private static string BuildSignatureData(PayOsWebhookPayload payload, string? rawBody)
    {
        if (!string.IsNullOrWhiteSpace(rawBody))
        {
            try
            {
                using var doc = JsonDocument.Parse(rawBody);
                if (doc.RootElement.TryGetProperty("data", out var data)
                    && data.ValueKind == JsonValueKind.Object)
                {
                    return QueryFromJsonObject(data);
                }
            }
            catch (JsonException)
            {
                // Fall through to the typed payload.
            }
        }

        var d = payload.Data!;
        var parts = new SortedDictionary<string, string>(StringComparer.Ordinal)
        {
            ["amount"] = d.Amount.ToString(),
            ["code"] = d.Code ?? string.Empty,
            ["desc"] = d.Desc ?? string.Empty,
            ["description"] = d.Description ?? string.Empty,
            ["orderCode"] = d.OrderCode.ToString(),
            ["reference"] = d.Reference ?? string.Empty,
            ["transactionDateTime"] = d.TransactionDateTime ?? string.Empty
        };
        return string.Join("&", parts.Where(p => !string.IsNullOrEmpty(p.Value)).Select(p => $"{p.Key}={p.Value}"));
    }

    private static string QueryFromJsonObject(JsonElement data)
    {
        var parts = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (var prop in data.EnumerateObject())
        {
            if (prop.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
            {
                continue;
            }

            var text = prop.Value.ValueKind switch
            {
                JsonValueKind.String => prop.Value.GetString() ?? string.Empty,
                JsonValueKind.True => "true",
                JsonValueKind.False => "false",
                _ => prop.Value.GetRawText()
            };
            if (string.IsNullOrEmpty(text))
            {
                continue;
            }

            parts[prop.Name] = text;
        }

        return string.Join("&", parts.Select(p => $"{p.Key}={p.Value}"));
    }

    private static string ComputeHmacSha256(string data, string key)
    {
        var keyBytes = Encoding.UTF8.GetBytes(key);
        var dataBytes = Encoding.UTF8.GetBytes(data);
        using var hmac = new HMACSHA256(keyBytes);
        var hash = hmac.ComputeHash(dataBytes);
        return Convert.ToHexStringLower(hash);
    }
}
