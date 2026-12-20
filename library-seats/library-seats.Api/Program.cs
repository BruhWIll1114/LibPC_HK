using System.IO.Compression;
using System.Net;
using System.Net.Security;
using System.Security.Authentication;
using System.Threading.RateLimiting;
using library_seats.Api.Data;
using library_seats.Api.Dtos;
using library_seats.Api.Services;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.OutputCaching;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

var databaseProvider = builder.Configuration["Database:Provider"] ?? "SqlServer";
var useSqlite = databaseProvider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase);

builder.Services.AddDbContext<AppDbContext>(options =>
{
    var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
    if (useSqlite)
    {
        var sqliteConnection = string.IsNullOrWhiteSpace(connectionString)
            ? "Data Source=/tmp/library-seats.db"
            : connectionString;
        options.UseSqlite(sqliteConnection);
    }
    else
    {
        options.UseSqlServer(connectionString);
    }
});

static SocketsHttpHandler CreateGovHttpHandler() => new()
{
    AutomaticDecompression = DecompressionMethods.All,
    PooledConnectionLifetime = TimeSpan.FromMinutes(2),
    SslOptions = new SslClientAuthenticationOptions
    {
        EnabledSslProtocols = SslProtocols.Tls12
    }
};

builder.Services.AddHttpClient<HkplClient>(client =>
{
    client.BaseAddress = new Uri("https://sls.hkpl.gov.hk/");
    client.DefaultRequestHeaders.UserAgent.ParseAdd("HKLibPC-StudyApp/1.0");
    client.DefaultRequestHeaders.Accept.ParseAdd("application/json");
    client.DefaultRequestVersion = HttpVersion.Version11;
    client.DefaultVersionPolicy = HttpVersionPolicy.RequestVersionExact;
    client.Timeout = TimeSpan.FromSeconds(30);
})
.ConfigurePrimaryHttpMessageHandler(CreateGovHttpHandler);

builder.Services.AddHttpClient("GovData", client =>
{
    client.DefaultRequestHeaders.UserAgent.ParseAdd("HKLibPC-StudyApp/1.0");
    client.Timeout = TimeSpan.FromSeconds(30);
})
.ConfigurePrimaryHttpMessageHandler(CreateGovHttpHandler);

// Output caching with stampede protection, bounded memory limit, and tag-based eviction on sync
builder.Services.AddOutputCache(options =>
{
    options.SizeLimit = 32 * 1024 * 1024; // 32 MB total cache cap to prevent cache-busting memory exhaustion
    options.MaximumBodySize = 2 * 1024 * 1024; // 2 MB max single response

    options.AddPolicy("LibrariesList", policy => policy
        .Expire(TimeSpan.FromMinutes(1))
        .SetVaryByQuery("district")
        .Tag(HkplSyncService.LibrariesCacheTag));
});

// Brotli + Gzip compression cuts JSON payload size by ~85% under heavy traffic
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
});
builder.Services.Configure<BrotliCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});
builder.Services.Configure<GzipCompressionProviderOptions>(options =>
{
    options.Level = CompressionLevel.Fastest;
});

// Per-IP rate limiter protects origin from scrapers/abuse while allowing generous normal usage
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (context, ct) =>
    {
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
        {
            context.HttpContext.Response.Headers.RetryAfter =
                Math.Ceiling(retryAfter.TotalSeconds).ToString();
        }
        await context.HttpContext.Response.WriteAsync("Too many requests. Please retry shortly.", ct);
    };
    options.AddPolicy("api", httpContext =>
    {
        var ip = httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        return RateLimitPartition.GetFixedWindowLimiter(ip, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 60,
            Window = TimeSpan.FromMinutes(1),
            QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
            QueueLimit = 5
        });
    });
});

// Trust reverse-proxy forwarded headers (only from loopback by default, plus optional Security:TrustedProxies or Security:TrustProxyHeaders)
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    if (builder.Configuration.GetValue<bool>("Security:TrustProxyHeaders"))
    {
        options.ForwardLimit = 2;
        options.KnownProxies.Clear();
        options.KnownIPNetworks.Clear();
    }
    else
    {
        options.ForwardLimit = 1;
        var trustedProxies = builder.Configuration.GetSection("Security:TrustedProxies").Get<string[]>();
        if (trustedProxies is not null)
        {
            foreach (var proxy in trustedProxies)
            {
                if (IPAddress.TryParse(proxy, out var ip))
                {
                    options.KnownProxies.Add(ip);
                }
            }
        }
    }
});

builder.Services.AddSingleton<HkplHoursService>();
builder.Services.AddScoped<HkplSyncService>();
builder.Services.AddHostedService<HkplPollerService>();

var app = builder.Build();

if (useSqlite)
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    db.Database.EnsureCreated();
    db.Database.ExecuteSqlRaw("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
}

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler(exceptionApp =>
    {
        exceptionApp.Run(async context =>
        {
            context.Response.StatusCode = StatusCodes.Status500InternalServerError;
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsJsonAsync(new { error = "An unexpected error occurred." });
        });
    });
    app.UseHsts();
}

app.UseForwardedHeaders();

// Baseline HTTP security headers on all responses
app.Use(async (context, next) =>
{
    var headers = context.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["X-Frame-Options"] = "DENY";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Permissions-Policy"] = "camera=(), microphone=(), payment=(), usb=(), geolocation=(self)";
    if (context.Request.Path.StartsWithSegments("/api") || context.Request.Path.StartsWithSegments("/health"))
    {
        headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";
    }
    await next();
});

app.UseResponseCompression();
app.UseRateLimiter();
app.UseOutputCache();

app.MapGet("/health", () => Results.Ok(new { status = "ok", utcNow = DateTime.UtcNow }));

app.MapGet("/api/libraries", async (HttpContext http, AppDbContext db, HkplHoursService hoursService, string? district, CancellationToken ct) =>
{
    if (district is not null && district.Length > 64)
    {
        return Results.BadRequest("District filter is too long.");
    }

    await hoursService.RefreshIfStaleAsync(ct);

    var query = db.Libraries.AsNoTracking().AsQueryable();
    if (!string.IsNullOrWhiteSpace(district))
    {
        var trimmedDistrict = district.Trim();
        query = query.Where(r => r.District == trimmedDistrict);
    }

    var libraries = (await query
        .OrderBy(r => r.LibraryDisplayName)
        .ToListAsync(ct))
        .Where(r => !HkplFeed.IsExcludedLibrary(r.LibraryCode, r.LibraryDisplayName, r.LibraryDisplayNameZh))
        .ToList();

    // Short browser/CDN cache without stale-while-revalidate so 2-min auto-refreshes always get fresh data
    http.Response.Headers.CacheControl = "public, max-age=30";

    if (libraries.Count == 0)
    {
        return Results.Ok(Array.Empty<LibrarySummaryDto>());
    }

    var codes = libraries.Select(r => r.LibraryCode).ToList();
    var latestSnapshots = await db.SeatSnapshots
        .AsNoTracking()
        .Where(r => codes.Contains(r.LibraryCode) &&
                    r.CapturedAt == db.SeatSnapshots
                        .Where(s => s.LibraryCode == r.LibraryCode)
                        .Max(s => s.CapturedAt))
        .ToListAsync(ct);

    var snapshotsByCode = latestSnapshots.ToLookup(s => s.LibraryCode);
    var hkNow = DateTime.SpecifyKind(DateTime.UtcNow.AddHours(8), DateTimeKind.Unspecified);
    var result = libraries.Select(lib =>
    {
        var rows = snapshotsByCode[lib.LibraryCode].ToList();
        var currentRows = rows.Where(s => s.SessionIndex == 0).ToList();
        var nextRows = rows.Where(s => s.SessionIndex == 1).ToList();
        var first = currentRows.FirstOrDefault() ?? rows.FirstOrDefault();
        var groups = currentRows.Where(s => !string.IsNullOrEmpty(s.GroupId))
                        .Select(s => new WorkstationGroupSummaryDto
                        {
                            GroupId = s.GroupId,
                            GroupName = s.GroupName,
                            GroupNameZh = s.GroupNameZh,
                            AvailableCount = s.AvailableCount
                        }).ToList();
        var nextGroups = nextRows.Where(s => !string.IsNullOrEmpty(s.GroupId))
                        .Select(s => new WorkstationGroupSummaryDto
                        {
                            GroupId = s.GroupId,
                            GroupName = s.GroupName,
                            GroupNameZh = s.GroupNameZh,
                            AvailableCount = s.AvailableCount
                        }).ToList();
        var isOpen = first?.IsOpen ?? false;
        var currentStart = first?.SessionStart;
        var currentEnd = first?.SessionEnd;
        var nextFirst = nextRows.FirstOrDefault();
        var nextStart = nextFirst?.SessionStart;
        var nextEnd = nextFirst?.SessionEnd;

        PeriodSummaryDto? nextPeriod = null;
        if (isOpen && nextGroups.Count > 0)
        {
            if (currentEnd.HasValue && currentEnd.Value <= hkNow &&
                (!nextEnd.HasValue || nextEnd.Value > hkNow))
            {
                // Current period has ended; promote nextPeriod to be the active period immediately
                groups = nextGroups;
                currentStart = nextStart;
                currentEnd = nextEnd;
                nextPeriod = null;
            }
            else
            {
                nextPeriod = new PeriodSummaryDto
                {
                    SessionStart = nextStart,
                    SessionEnd = nextEnd,
                    TotalFreeSeats = nextGroups.Sum(t => t.AvailableCount),
                    Groups = nextGroups
                };
            }
        }

        return new LibrarySummaryDto
        {
            LibraryCode = lib.LibraryCode,
            LibraryDisplayName = lib.LibraryDisplayName,
            LibraryDisplayNameZh = lib.LibraryDisplayNameZh,
            District = lib.District,
            DistrictZh = lib.DistrictZh,
            Address = lib.Address,
            AddressZh = lib.AddressZh,
            IsOpen = isOpen,
            TotalFreeSeats = groups.Sum(t => t.AvailableCount),
            Groups = groups,
            SessionStart = isOpen ? currentStart : null,
            SessionEnd = isOpen ? currentEnd : null,
            NextPeriod = nextPeriod,
            SourceUpdatedAt = first?.SourceUpdatedAt,
            CapturedAt = first?.CapturedAt,
            Latitude = lib.Latitude,
            Longitude = lib.Longitude,
            ClosingAt = hoursService.GetClosingAtHk(lib.LibraryDisplayName, isOpen),
            OpeningHours = hoursService.GetOpeningHours(lib.LibraryDisplayName)
        };
    }).ToList();
    return Results.Ok(result);
})
.RequireRateLimiting("api")
.CacheOutput("LibrariesList");

// Keep manual write endpoint restricted to Development so public deploys never expose unauthenticated writes
if (app.Environment.IsDevelopment())
{
    app.MapPost("/api/update", async (AppDbContext db, IOutputCacheStore outputCacheStore, Library library, CancellationToken ct) =>
    {
        await LibrarySyncHelper.UpsertLibraryAsync(db, library);
        await db.SaveChangesAsync(ct);
        await outputCacheStore.EvictByTagAsync(HkplSyncService.LibrariesCacheTag, ct);
        return Results.Ok();
    });
}

app.Run();
