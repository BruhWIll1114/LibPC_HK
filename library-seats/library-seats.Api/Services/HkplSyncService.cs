using library_seats.Api.Data;
using Microsoft.AspNetCore.OutputCaching;
using Microsoft.EntityFrameworkCore;

namespace library_seats.Api.Services;

public class HkplSyncService(
    AppDbContext db,
    HkplClient client,
    HkplHoursService hoursService,
    ILogger<HkplSyncService> logger,
    IOutputCacheStore? outputCacheStore = null)
{
    public const string LibrariesCacheTag = "libraries";
    public async Task SyncAsync(CancellationToken ct = default)
    {
        var enTask = client.FetchLibrariesAsync("en-US", ct);
        var zhTask = FetchZhOrNullAsync(ct);
        var hoursTask = hoursService.RefreshIfStaleAsync(ct);

        await Task.WhenAll(new Task[] { enTask, zhTask, hoursTask });
        await SyncLibrariesAsync(await enTask, await zhTask, ct);
    }

    private async Task<List<Library>?> FetchZhOrNullAsync(CancellationToken ct)
    {
        try
        {
            return await client.FetchLibrariesAsync("zh-HK", ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "HKPL zh-HK feed fetch failed; continuing with en-US and existing Chinese labels.");
            return null;
        }
    }

    public static List<SeatSnapshot> BuildSnapshotCandidates(
        Library dto,
        Library? zhDto,
        DateTime capturedAt)
    {
        var code = (dto.libraryCode ?? "").Trim();
        var zhGroupNames = zhDto?.sessionList
            .SelectMany(s => s.workstationGroup)
            .Where(g => !string.IsNullOrWhiteSpace(g.groupId))
            .GroupBy(g => g.groupId!.Trim())
            .ToDictionary(g => g.Key, g => (g.First().groupName ?? "").Trim());

        var sourceUpdatedAt = HkplFeed.DateTimeParser(dto.lastUpdateDate!);
        var candidates = new List<SeatSnapshot>();
        if (dto.isOpen && dto.sessionList.Count > 0 && dto.sessionList[0].workstationGroup.Count > 0)
        {
            var maxSessions = Math.Min(dto.sessionList.Count, 2);
            for (var sessionIndex = 0; sessionIndex < maxSessions; sessionIndex++)
            {
                var session = dto.sessionList[sessionIndex];
                if (session.workstationGroup.Count == 0) continue;

                var sessionStart = string.IsNullOrWhiteSpace(session.sessionStart)
                    ? (DateTime?)null
                    : HkplFeed.DateTimeParser(session.sessionStart);
                var sessionEnd = string.IsNullOrWhiteSpace(session.sessionEnd)
                    ? (DateTime?)null
                    : HkplFeed.DateTimeParser(session.sessionEnd);

                foreach (var group in session.workstationGroup)
                {
                    var groupId = (group.groupId ?? "").Trim();
                    var groupNameZh = "";
                    zhGroupNames?.TryGetValue(groupId, out groupNameZh);

                    candidates.Add(new SeatSnapshot
                    {
                        LibraryCode = code,
                        CapturedAt = capturedAt,
                        IsOpen = true,
                        SessionIndex = sessionIndex,
                        SessionStart = sessionStart,
                        SessionEnd = sessionEnd,
                        GroupId = groupId,
                        GroupName = (group.groupName ?? "").Trim(),
                        GroupNameZh = groupNameZh ?? "",
                        AvailableCount = group.availableWktNumber,
                        SourceUpdatedAt = sourceUpdatedAt,
                    });
                }
            }
        }
        else
        {
            candidates.Add(new SeatSnapshot
            {
                LibraryCode = code,
                CapturedAt = capturedAt,
                IsOpen = dto.isOpen,
                SessionIndex = 0,
                SessionStart = null,
                SessionEnd = null,
                GroupId = "",
                GroupName = "",
                GroupNameZh = "",
                AvailableCount = 0,
                SourceUpdatedAt = sourceUpdatedAt,
            });
        }

        return candidates;
    }

    public Task SyncLibrariesAsync(List<Library> libraries, CancellationToken ct = default) =>
        SyncLibrariesAsync(libraries, null, ct);

    public async Task SyncLibrariesAsync(
        List<Library> libraries,
        List<Library>? zhLibraries,
        CancellationToken ct = default)
    {
        var capturedAt = DateTime.UtcNow;
        var zhByCode = zhLibraries?
            .Where(l => !string.IsNullOrWhiteSpace(l.libraryCode))
            .GroupBy(l => l.libraryCode!.Trim(), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);

        foreach (var dto in libraries)
        {
            var code = dto.libraryCode?.Trim();
            if (string.IsNullOrWhiteSpace(code)) continue;

            Library? zhDto = null;
            zhByCode?.TryGetValue(code, out zhDto);

            if (HkplFeed.IsExcludedLibrary(code, dto.libraryDisplayName, zhDto?.libraryDisplayName))
            {
                var staleMockLibrary = await db.Libraries.FindAsync([code], ct);
                if (staleMockLibrary is not null)
                {
                    var staleSnapshots = await db.SeatSnapshots
                        .Where(s => s.LibraryCode == code)
                        .ToListAsync(ct);
                    db.SeatSnapshots.RemoveRange(staleSnapshots);
                    db.Libraries.Remove(staleMockLibrary);
                }
                continue;
            }

            await LibrarySyncHelper.UpsertLibraryAsync(db, dto, zhDto);

            if (string.IsNullOrWhiteSpace(dto.lastUpdateDate))
            {
                logger.LogWarning("Skipping {LibraryCode}: missing lastUpdateDate", code);
                continue;
            }

            var candidates = BuildSnapshotCandidates(dto, zhDto, capturedAt);

            var latestTime = await db.SeatSnapshots
                .Where(s => s.LibraryCode == code)
                .MaxAsync(s => (DateTime?)s.CapturedAt, ct);
            var latest = latestTime is null
                ? []
                : await db.SeatSnapshots
                    .Where(s => s.LibraryCode == code && s.CapturedAt == latestTime)
                    .AsNoTracking()
                    .ToListAsync(ct);

            var isUnchanged = latest.Count == candidates.Count &&
                latest[0].SourceUpdatedAt == candidates[0].SourceUpdatedAt &&
                latest[0].IsOpen == candidates[0].IsOpen &&
                latest.OrderBy(s => (s.SessionIndex, s.GroupId))
                    .Select(s => (s.SessionIndex, s.SessionStart, s.SessionEnd, s.GroupId, s.AvailableCount, s.GroupNameZh))
                    .SequenceEqual(candidates.OrderBy(s => (s.SessionIndex, s.GroupId))
                        .Select(s => (s.SessionIndex, s.SessionStart, s.SessionEnd, s.GroupId, s.AvailableCount, s.GroupNameZh)));

            if (!isUnchanged)
            {
                var staleRows = await db.SeatSnapshots
                    .Where(s => s.LibraryCode == code)
                    .ToListAsync(ct);
                if (staleRows.Count > 0)
                {
                    db.SeatSnapshots.RemoveRange(staleRows);
                }
                db.SeatSnapshots.AddRange(candidates);
            }
        }

        var changes = await db.SaveChangesAsync(ct);
        if (changes > 0 && outputCacheStore is not null)
        {
            await outputCacheStore.EvictByTagAsync(LibrariesCacheTag, ct);
        }
    }
}
