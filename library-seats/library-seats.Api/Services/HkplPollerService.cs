using System.Text.Json;
using library_seats.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace library_seats.Api.Services;

public class HkplPollerService(IServiceScopeFactory scopeFactory, ILogger<HkplPollerService> logger)
    : BackgroundService
{
    public static readonly TimeSpan PollInterval = TimeSpan.FromMinutes(10);
    public static readonly TimeSpan ExpiredSessionRetryInterval = TimeSpan.FromMinutes(2);
    private static readonly TimeSpan HourBoundaryPollOffset = TimeSpan.Zero;
    private static readonly TimeSpan MaxSleepChunk = TimeSpan.FromMinutes(1);

    // Hong Kong Public Libraries open at 09:00 HKT at the earliest and close by 21:00 HKT at the latest.
    // Poll 08:30–21:30 HKT normally (landing on full hours), allow a closing grace window until 22:00 HKT if any branch is still open,
    // and pause overnight (22:00–08:30 HKT) once the database is populated.
    public static readonly TimeOnly ActiveWindowStartHk = new(8, 30);
    public static readonly TimeOnly ActiveWindowEndHk = new(21, 30);
    public static readonly TimeOnly ClosingGraceEndHk = new(22, 0);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var didOvernightCloseCheck = false;

        while (!stoppingToken.IsCancellationRequested)
        {
            var utcNow = DateTime.UtcNow;
            if (IsInActiveWindow(utcNow))
            {
                didOvernightCloseCheck = false;
            }

            var (hasLibraries, anyLibraryOpen, hasExpiredCurrentSession) = await GetDatabaseStateAsync(stoppingToken);
            var allowOvernightCloseSync = !didOvernightCloseCheck;
            var decision = EvaluateSchedule(utcNow, hasLibraries, anyLibraryOpen, allowOvernightCloseSync, hasExpiredCurrentSession);

            if (decision.ShouldPollNow)
            {
                if (!IsInActiveWindow(utcNow) && hasLibraries && anyLibraryOpen)
                {
                    didOvernightCloseCheck = true;
                }

                await PollOnceAsync(stoppingToken);

                // Re-evaluate after polling so a cold-start or final closing sync sleeps overnight right away
                var postUtcNow = DateTime.UtcNow;
                var (postHasLibraries, postAnyOpen, postHasExpiredSession) = await GetDatabaseStateAsync(stoppingToken);
                var nextDecision = EvaluateSchedule(
                    postUtcNow,
                    postHasLibraries,
                    postAnyOpen,
                    allowOvernightCloseSync: !didOvernightCloseCheck,
                    hasExpiredCurrentSession: postHasExpiredSession);
                var delay = nextDecision.DelayUntilNextCheck;
                var targetUtc = postUtcNow + delay;

                if (!nextDecision.ShouldPollNow)
                {
                    logger.LogInformation(
                        "Overnight quiet hours (HKT). Pausing HKPL polling for {Delay} until {ResumeHk:yyyy-MM-dd HH:mm} HKT.",
                        delay,
                        ConvertToHongKongTime(targetUtc));
                }

                await DelayUntilUtcAsync(targetUtc, stoppingToken);
            }
            else
            {
                var targetUtc = utcNow + decision.DelayUntilNextCheck;
                logger.LogInformation(
                    "Overnight quiet hours (HKT). Skipping HKPL poll and sleeping {Delay} until {ResumeHk:yyyy-MM-dd HH:mm} HKT.",
                    decision.DelayUntilNextCheck,
                    ConvertToHongKongTime(targetUtc));

                await DelayUntilUtcAsync(targetUtc, stoppingToken);
            }
        }
    }

    public readonly record struct PollScheduleDecision(bool ShouldPollNow, TimeSpan DelayUntilNextCheck);

    public static bool IsInActiveWindow(DateTime utcNow)
    {
        var hkTime = TimeOnly.FromDateTime(ConvertToHongKongTime(utcNow));
        return hkTime >= ActiveWindowStartHk && hkTime < ActiveWindowEndHk;
    }

    public static PollScheduleDecision EvaluateSchedule(
        DateTime utcNow,
        bool hasLibraries,
        bool anyLibraryOpen,
        bool allowOvernightCloseSync = false,
        bool hasExpiredCurrentSession = false)
    {
        var hkNow = ConvertToHongKongTime(utcNow);
        var hkTime = TimeOnly.FromDateTime(hkNow);

        // Normal daytime operating window: 08:30 – 21:30 HKT
        if (hkTime >= ActiveWindowStartHk && hkTime < ActiveWindowEndHk)
        {
            if (hasExpiredCurrentSession)
            {
                return new PollScheduleDecision(true, ExpiredSessionRetryInterval);
            }

            var pollDelay = PollInterval;
            var nextHourTargetHk = new DateTime(
                hkNow.Year, hkNow.Month, hkNow.Day, hkNow.Hour, 0, 0, DateTimeKind.Unspecified)
                .AddHours(1) + HourBoundaryPollOffset;
            var timeUntilHourBoundary = nextHourTargetHk - hkNow;
            if (timeUntilHourBoundary >= TimeSpan.FromSeconds(10) &&
                timeUntilHourBoundary < pollDelay &&
                TimeOnly.FromDateTime(nextHourTargetHk) < ActiveWindowEndHk)
            {
                pollDelay = timeUntilHourBoundary;
            }

            return new PollScheduleDecision(true, pollDelay);
        }

        // Cold-start safeguard: always do one initial sync if the database has no libraries yet
        if (!hasLibraries)
        {
            return new PollScheduleDecision(true, PollInterval);
        }

        // Brief closing grace window (21:30 – 22:00 HKT): keep polling only if any branch is still open
        if (hkTime >= ActiveWindowEndHk && hkTime < ClosingGraceEndHk && anyLibraryOpen)
        {
            return new PollScheduleDecision(true, PollInterval);
        }

        // One-shot safeguard if the server restarted overnight while stale DB rows still show IsOpen = true
        if (anyLibraryOpen && allowOvernightCloseSync)
        {
            return new PollScheduleDecision(true, PollInterval);
        }

        // Otherwise sleep cleanly until the next 08:30 HKT
        var nextWakeDate = hkTime >= ActiveWindowStartHk
            ? DateOnly.FromDateTime(hkNow).AddDays(1)
            : DateOnly.FromDateTime(hkNow);
        var nextWakeHk = nextWakeDate.ToDateTime(ActiveWindowStartHk, DateTimeKind.Unspecified);
        var delay = nextWakeHk - hkNow;
        if (delay < TimeSpan.FromMinutes(1))
        {
            delay = TimeSpan.FromMinutes(1);
        }

        return new PollScheduleDecision(false, delay);
    }

    private static DateTime ConvertToHongKongTime(DateTime utc)
    {
        var normalized = utc.Kind == DateTimeKind.Utc ? utc : DateTime.SpecifyKind(utc, DateTimeKind.Utc);
        return normalized.AddHours(8);
    }

    private async Task<(bool HasLibraries, bool AnyLibraryOpen, bool HasExpiredCurrentSession)> GetDatabaseStateAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

            var hasLibraries = await db.Libraries.AsNoTracking().AnyAsync(ct);
            if (!hasLibraries)
            {
                return (false, false, false);
            }

            var rows = await db.SeatSnapshots
                .AsNoTracking()
                .Where(r => r.SessionIndex == 0 && r.CapturedAt == db.SeatSnapshots
                    .Where(s => s.LibraryCode == r.LibraryCode)
                    .Max(s => s.CapturedAt))
                .Select(r => new { r.IsOpen, r.SessionEnd })
                .ToListAsync(ct);

            var hkNow = ConvertToHongKongTime(DateTime.UtcNow);
            var anyOpen = rows.Any(r => r.IsOpen);
            var hasExpiredCurrentSession = rows.Any(r => r.IsOpen && r.SessionEnd.HasValue && r.SessionEnd.Value <= hkNow);

            return (true, anyOpen, hasExpiredCurrentSession);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Could not inspect database state before poll; defaulting to active poll.");
            return (false, true, false);
        }
    }

    // Sleep in short wall-clock-checked chunks so OS sleep/hibernation never leaves
    // Task.Delay frozen past 08:30 HKT into active library hours.
    private static async Task DelayUntilUtcAsync(DateTime targetUtc, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            var remaining = targetUtc - DateTime.UtcNow;
            if (remaining <= TimeSpan.Zero)
            {
                return;
            }

            var chunk = remaining > MaxSleepChunk ? MaxSleepChunk : remaining;
            try
            {
                await Task.Delay(chunk, ct);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                return;
            }
        }
    }

    private async Task PollOnceAsync(CancellationToken ct)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            var syncService = scope.ServiceProvider.GetRequiredService<HkplSyncService>();
            await syncService.SyncAsync(ct);
            logger.LogInformation("HKPL poll succeeded.");
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // Normal app shutdown — don't treat as an error
        }
        catch (TaskCanceledException ex)
        {
            logger.LogWarning(ex, "HttpClient timeout");
            // Hint: HttpClient timeout (ct was NOT cancelled) -> log warning
        }
        catch (HttpRequestException ex)
        {
            logger.LogError(ex, "HKPL request failed with status {StatusCode}", ex.StatusCode);
            // Hint: non-200 status or network error -> log ex.StatusCode and message
        }
        catch (JsonException ex)
        {
            logger.LogError(ex, "Invalid JSON from upstream");
            // Hint: invalid JSON from upstream -> log error
        }
        catch (Exception ex)
        {
            logger.LogError("{ex}", ex);
            // Hint: catch-all so an unexpected error never kills the BackgroundService
        }
    }
}