using BAVES.Api.Shared.Exceptions;
using BAVES.Api.Modules;
using BAVES.Api.Modules.Identity;
using Microsoft.OpenApi.Models;

var builder = WebApplication.CreateBuilder(args);
BindPayOsCredentials(builder);

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.Converters.Add(
            new System.Text.Json.Serialization.JsonStringEnumConverter());
    });
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "BA-VES API",
        Version = "v1",
        Description = "Backend modular monolith for the BA-VES platform."
    });

    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Type = SecuritySchemeType.Http, Scheme = "bearer", BearerFormat = "JWT",
        Description = "Enter the access token returned by register, login or refresh."
    });
    options.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        [new OpenApiSecurityScheme
        {
            Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" }
        }] = []
    });

    var xmlFile = $"{typeof(Program).Assembly.GetName().Name}.xml";
    options.IncludeXmlComments(Path.Combine(AppContext.BaseDirectory, xmlFile));
});

builder.Services.AddCors(options =>
{
    var allowedOrigins = builder.Configuration
        .GetSection("Cors:AllowedOrigins")
        .Get<string[]>() ?? [];

    options.AddPolicy("DesktopAndWebClients", policy =>
    {
        // Cho phép browser đọc metadata phân trang từ response header.
        string[] paginationHeaders =
        [
            "X-Total-Count",
            "X-Page",
            "X-Page-Size",
            "X-Total-Pages"
        ];

        if (allowedOrigins.Length == 0)
        {
            // Dev fallback: SignalR cần AllowCredentials → không dùng AllowAnyOrigin.
            policy.SetIsOriginAllowed(_ => true)
                .AllowAnyHeader()
                .AllowAnyMethod()
                .AllowCredentials()
                .WithExposedHeaders(paginationHeaders);
            return;
        }

        policy.WithOrigins(allowedOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials()
            .WithExposedHeaders(paginationHeaders);
    });
});

builder.Services.AddBavesModules(builder.Configuration);
builder.Services.AddIdentityAuthentication(builder.Configuration);
builder.Services.AddSignalR();
builder.Services.AddSingleton<BAVES.Api.Modules.Realtime.IRealtimePublisher,
    BAVES.Api.Modules.Realtime.RealtimePublisher>();

var app = builder.Build();

app.UseExceptionHandler();
app.UseSwagger();
app.UseSwaggerUI(options =>
{
    options.SwaggerEndpoint("/swagger/v1/swagger.json", "BA-VES API v1");
    options.RoutePrefix = "swagger";
});

app.UseRouting();
app.UseCors("DesktopAndWebClients");
app.UseRateLimiter();

// Ảnh Docs lưu trong wwwroot/uploads/... — TipTap chỉ giữ URL.
var webRoot = Path.Combine(app.Environment.ContentRootPath, "wwwroot");
Directory.CreateDirectory(Path.Combine(webRoot, "uploads", "docs"));
Directory.CreateDirectory(Path.Combine(webRoot, "uploads", "avatars"));
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(webRoot),
    RequestPath = ""
});

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHub<BAVES.Api.Modules.Realtime.AppRealtimeHub>("/hubs/realtime");
app.MapGet("/health", () => Results.Ok(new { status = "healthy" }))
    .WithTags("System")
    .WithName("HealthCheck");

static void BindPayOsCredentials(WebApplicationBuilder builder)
{
    var envPath = Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, "..", "..", ".env"));
    var fileValues = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    if (File.Exists(envPath))
    {
        foreach (var raw in File.ReadAllLines(envPath))
        {
            var line = raw.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            var eq = line.IndexOf('=');
            if (eq <= 0) continue;
            fileValues[line[..eq].Trim()] = line[(eq + 1)..].Trim().Trim('"');
        }
    }

    void bind(string configKey, string envKey)
    {
        var fromProcess = Environment.GetEnvironmentVariable(envKey);
        var value = !string.IsNullOrWhiteSpace(fromProcess)
            ? fromProcess
            : fileValues.GetValueOrDefault(envKey);
        if (!string.IsNullOrWhiteSpace(value))
        {
            builder.Configuration[configKey] = value;
        }
    }

    bind("PayOS:ClientId", "PAYOS_CLIENT_ID");
    bind("PayOS:ApiKey", "PAYOS_API_KEY");
    bind("PayOS:ChecksumKey", "PAYOS_CHECKSUM_KEY");
}

if (builder.Configuration.GetValue<bool>("Database:EnsureCreated"))
{
    throw new InvalidOperationException(
        "Database:EnsureCreated is unsupported with module-owned schemas. " +
        "Use per-module migrations or the reviewed initial schema script.");
}

app.Run();

public partial class Program;
