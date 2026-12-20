using library_seats.Api.Data;
using library_seats.Api.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit.Abstractions;

namespace library_seats.Tests;

public class Unit_Test(ITestOutputHelper output)
{
    [Fact]
    public void LoadSample_ContainsExpectedSeats()
    {
        var libraries = HkplFeed.LoadSample();
        var seatAvailables = HkplFeed.SeatAvailability(libraries, "LCKPL");
        output.WriteLine($"Total Availables: {seatAvailables}");
        Assert.Equal(10, seatAvailables);
    }

    // Test a closed library and an empty `sessionList`. Both must become `0` seats, not an exception.
    [Fact]
    public void LoadSample_ClosedOrEmpty()
    {
        var libraries = HkplFeed.LoadSample();
        var library_NotOpen = HkplFeed.SeatAvailability(libraries, "ABEPL");
        var library_EmptySession = HkplFeed.SeatAvailability(libraries, "BEPL");

        Assert.Equal(0, library_NotOpen);
        Assert.Equal(0, library_EmptySession);
    }

    // Test a date string in the feed's format and assert the clock does not shift by 8 hours.
    [Fact]
    public void DateTimeParse()
    {
        var sample = "2026-12-02 17:01:03";
        var result = HkplFeed.DateTimeParser(sample);
        output.WriteLine($"Parsed DateTime: {result}");

        Assert.Equal(new DateTime(2026, 12, 2, 17, 1, 3), result);
        Assert.Equal(DateTimeKind.Unspecified, result.Kind);
    }

    [Fact]
    public void PollerSchedule_PollsDuringDaytimeHours()
    {
        // 14:00 HKT = 06:00 UTC
        var utc = new DateTime(2026, 12, 19, 6, 0, 0, DateTimeKind.Utc);
        var decision = HkplPollerService.EvaluateSchedule(utc, hasLibraries: true, anyLibraryOpen: true);

        Assert.True(decision.ShouldPollNow);
        Assert.Equal(HkplPollerService.PollInterval, decision.DelayUntilNextCheck);
    }

    [Fact]
    public void PollerSchedule_SleepsUntilMorningBeforeMidnight()
    {
        // 23:30 HKT = 15:30 UTC -> should sleep 9h until 08:30 HKT next day
        var utc = new DateTime(2026, 12, 19, 15, 30, 0, DateTimeKind.Utc);
        var decision = HkplPollerService.EvaluateSchedule(utc, hasLibraries: true, anyLibraryOpen: false);

        Assert.False(decision.ShouldPollNow);
        Assert.Equal(TimeSpan.FromHours(9), decision.DelayUntilNextCheck);
    }

    [Fact]
    public void PollerSchedule_SleepsUntilMorningAfterMidnight()
    {
        // 03:15 HKT = 19:15 UTC previous day -> should sleep 5h 15m until 08:30 HKT same day
        var utc = new DateTime(2026, 12, 19, 19, 15, 0, DateTimeKind.Utc);
        var decision = HkplPollerService.EvaluateSchedule(utc, hasLibraries: true, anyLibraryOpen: false);

        Assert.False(decision.ShouldPollNow);
        Assert.Equal(TimeSpan.FromHours(5) + TimeSpan.FromMinutes(15), decision.DelayUntilNextCheck);
    }

    [Fact]
    public void PollerSchedule_ColdStartPollsEvenOvernightWhenDbEmpty()
    {
        // 23:30 HKT with empty database -> must poll once to populate
        var utc = new DateTime(2026, 12, 19, 15, 30, 0, DateTimeKind.Utc);
        var decision = HkplPollerService.EvaluateSchedule(utc, hasLibraries: false, anyLibraryOpen: false);

        Assert.True(decision.ShouldPollNow);
    }

    [Fact]
    public void PollerSchedule_ClosingGracePollsOnlyIfBranchStillOpen()
    {
        // 21:40 HKT = 13:40 UTC (inside 21:30-22:00 closing grace window)
        var utc = new DateTime(2026, 12, 19, 13, 40, 0, DateTimeKind.Utc);

        var stillOpen = HkplPollerService.EvaluateSchedule(utc, hasLibraries: true, anyLibraryOpen: true);
        var allClosed = HkplPollerService.EvaluateSchedule(utc, hasLibraries: true, anyLibraryOpen: false);

        Assert.True(stillOpen.ShouldPollNow);
        Assert.False(allClosed.ShouldPollNow);
        Assert.Equal(TimeSpan.FromHours(10) + TimeSpan.FromMinutes(50), allClosed.DelayUntilNextCheck);
    }

    [Fact]
    public void PollerSchedule_OvernightStaleOpenDoesSingleCleanupThenSleeps()
    {
        // 23:30 HKT = 15:30 UTC
        var utc = new DateTime(2026, 12, 19, 15, 30, 0, DateTimeKind.Utc);

        var firstCheck = HkplPollerService.EvaluateSchedule(
            utc, hasLibraries: true, anyLibraryOpen: true, allowOvernightCloseSync: true);
        var afterCleanup = HkplPollerService.EvaluateSchedule(
            utc, hasLibraries: true, anyLibraryOpen: true, allowOvernightCloseSync: false);

        Assert.True(firstCheck.ShouldPollNow);
        Assert.False(afterCleanup.ShouldPollNow);
        Assert.Equal(TimeSpan.FromHours(9), afterCleanup.DelayUntilNextCheck);
    }

    [Theory]
    [InlineData("SIMPL", "Mock Library", "模擬圖書館", true)]
    [InlineData("WCHTEST", "Simulated Library", "模擬圖書館", true)]
    [InlineData("MOCK", "Some Branch", "", true)]
    [InlineData("HKC", "Hong Kong Central Library", "香港中央圖書館", false)]
    [InlineData("LCKPL", "Lai Chi Kok Public Library", "荔枝角公共圖書館", false)]
    public void ExcludedLibrary_FiltersMockAndKeepsRealLibraries(
        string code,
        string nameEn,
        string nameZh,
        bool expectedExcluded)
    {
        Assert.Equal(expectedExcluded, HkplFeed.IsExcludedLibrary(code, nameEn, nameZh));
    }

    [Fact]
    public void BuildSnapshotCandidates_PersistsCurrentAndNextPeriodSeparately()
    {
        var libraries = HkplFeed.LoadSample();
        var lckpl = libraries.Single(r => r.libraryCode == "LCKPL");
        var capturedAt = new DateTime(2026, 12, 2, 9, 1, 3, DateTimeKind.Utc);

        var candidates = HkplSyncService.BuildSnapshotCandidates(lckpl, null, capturedAt);
        var current = candidates.Where(s => s.SessionIndex == 0).ToList();
        var next = candidates.Where(s => s.SessionIndex == 1).ToList();

        Assert.Equal(3, current.Count);
        Assert.Equal(10, current.Sum(s => s.AvailableCount));
        Assert.Equal(new DateTime(2026, 12, 2, 17, 0, 0), current[0].SessionStart);
        Assert.Equal(new DateTime(2026, 12, 2, 18, 0, 0), current[0].SessionEnd);

        Assert.Equal(3, next.Count);
        Assert.Equal(10, next.Sum(s => s.AvailableCount));
        Assert.Equal(new DateTime(2026, 12, 2, 18, 0, 0), next[0].SessionStart);
        Assert.Equal(new DateTime(2026, 12, 2, 19, 0, 0), next[0].SessionEnd);

        // Current-hour availability helper must still not double-count the next session
        Assert.Equal(10, HkplFeed.SeatAvailability(libraries, "LCKPL"));
    }

    [Fact]
    public void BuildSnapshotCandidates_ClosedOrEmptyProducesSinglePlaceholderRow()
    {
        var libraries = HkplFeed.LoadSample();
        var capturedAt = new DateTime(2026, 12, 4, 1, 51, 0, DateTimeKind.Utc);

        var abepl = HkplSyncService.BuildSnapshotCandidates(
            libraries.Single(r => r.libraryCode == "ABEPL"), null, capturedAt);
        var bepl = HkplSyncService.BuildSnapshotCandidates(
            libraries.Single(r => r.libraryCode == "BEPL"), null, capturedAt);

        var closedRow = Assert.Single(abepl);
        Assert.Equal(0, closedRow.SessionIndex);
        Assert.False(closedRow.IsOpen);
        Assert.Equal(0, closedRow.AvailableCount);
        Assert.Null(closedRow.SessionStart);
        Assert.Null(closedRow.SessionEnd);

        var emptyRow = Assert.Single(bepl);
        Assert.Equal(0, emptyRow.SessionIndex);
        Assert.True(emptyRow.IsOpen);
        Assert.Equal(0, emptyRow.AvailableCount);
        Assert.Null(emptyRow.SessionStart);
        Assert.Null(emptyRow.SessionEnd);
    }

    [Fact]
    public void BuildSnapshotCandidates_SingleSessionProducesOnlyCurrentPeriod()
    {
        var library = new Library
        {
            libraryCode = "ONEPL",
            libraryDisplayName = "One Session Library",
            isOpen = true,
            lastUpdateDate = "2026-12-20 13:05:00",
            sessionList =
            [
                new Session
                {
                    sessionStart = "2026-12-20 13:00:00",
                    sessionEnd = "2026-12-20 14:00:00",
                    workstationGroup =
                    [
                        new WorkstationGroup { groupId = "1", groupName = "Adult Library", availableWktNumber = 5 }
                    ]
                }
            ]
        };
        var capturedAt = new DateTime(2026, 12, 20, 5, 5, 0, DateTimeKind.Utc);

        var candidates = HkplSyncService.BuildSnapshotCandidates(library, null, capturedAt);

        var single = Assert.Single(candidates);
        Assert.Equal(0, single.SessionIndex);
        Assert.Equal(5, single.AvailableCount);
        Assert.DoesNotContain(candidates, s => s.SessionIndex == 1);
    }

    [Fact]
    public void PollerSchedule_AlignsNextPollToFullHour()
    {
        // 15:55 HKT = 07:55 UTC -> should wake at 16:00 HKT (5 minutes) instead of 10 minutes
        var utc = new DateTime(2026, 12, 20, 7, 55, 0, DateTimeKind.Utc);
        var decision = HkplPollerService.EvaluateSchedule(utc, hasLibraries: true, anyLibraryOpen: true);

        Assert.True(decision.ShouldPollNow);
        Assert.Equal(TimeSpan.FromMinutes(5), decision.DelayUntilNextCheck);
    }

    [Fact]
    public void PollerSchedule_UsesShortRetryWhenCurrentSessionExpired()
    {
        // 16:01 HKT = 08:01 UTC with an expired session -> retry in 2 minutes
        var utc = new DateTime(2026, 12, 20, 8, 1, 0, DateTimeKind.Utc);
        var decision = HkplPollerService.EvaluateSchedule(
            utc, hasLibraries: true, anyLibraryOpen: true, hasExpiredCurrentSession: true);

        Assert.True(decision.ShouldPollNow);
        Assert.Equal(HkplPollerService.ExpiredSessionRetryInterval, decision.DelayUntilNextCheck);
    }

    [Fact]
    public void LibraryCoordinatesStore_LoadsAllStaticHongKongCoordinates()
    {
        Assert.True(LibraryCoordinatesStore.All.Count >= 72);

        Assert.NotNull(LibraryCoordinatesStore.GetByCode("HKCL"));
        Assert.NotNull(LibraryCoordinatesStore.GetByCode("LCKPL"));
        Assert.NotNull(LibraryCoordinatesStore.GetByCode("SWHPL"));

        foreach (var (code, coord) in LibraryCoordinatesStore.All)
        {
            Assert.InRange(coord.Latitude, 22.1, 22.6);
            Assert.InRange(coord.Longitude, 113.8, 114.5);
            Assert.False(string.IsNullOrWhiteSpace(code));
        }
    }

    [Fact]
    public async Task SqliteProvider_EnsureCreatedAndSyncsSampleLibraries()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();

        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite(connection)
            .Options;

        await using var db = new AppDbContext(options);
        await db.Database.EnsureCreatedAsync();

        var sample = HkplFeed.LoadSample();
        var capturedAt = new DateTime(2026, 12, 20, 12, 0, 0, DateTimeKind.Utc);
        foreach (var dto in sample)
        {
            await LibrarySyncHelper.UpsertLibraryAsync(db, dto);
            var candidates = HkplSyncService.BuildSnapshotCandidates(dto, null, capturedAt);
            db.SeatSnapshots.AddRange(candidates);
        }
        await db.SaveChangesAsync();

        var lckpl = await db.Libraries.FindAsync("LCKPL");
        Assert.NotNull(lckpl);
        Assert.NotNull(lckpl.Latitude);
        Assert.NotNull(lckpl.Longitude);

        var snapshots = await db.SeatSnapshots
            .Where(s => s.LibraryCode == "LCKPL")
            .ToListAsync();
        Assert.Contains(snapshots, s => s.SessionIndex == 0);
        Assert.Contains(snapshots, s => s.SessionIndex == 1);
    }
}
