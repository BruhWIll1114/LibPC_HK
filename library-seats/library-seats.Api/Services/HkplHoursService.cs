using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using library_seats.Api.Dtos;

namespace library_seats.Api.Services;

public readonly record struct TimeRange(TimeOnly Open, TimeOnly Close);

/// <summary>
/// Weekly schedule indexed by: 0=Mon, 1=Tue, 2=Wed, 3=Thu, 4=Fri, 5=Sat, 6=Sun, 7=PublicHoliday.
/// </summary>
public sealed class LibrarySchedule(IReadOnlyList<TimeRange>[] days, bool isCentralLibrary)
{
    public IReadOnlyList<TimeRange>[] Days { get; } = days;
    public bool IsCentralLibrary { get; } = isCentralLibrary;

    public IReadOnlyList<TimeRange> GetBlocks(DateOnly date, bool isPublicHoliday)
    {
        if (isPublicHoliday) return Days[7];
        var index = date.DayOfWeek == DayOfWeek.Sunday ? 6 : (int)date.DayOfWeek - 1;
        return Days[index];
    }
}

public sealed partial class HkplHoursService(IHttpClientFactory httpClientFactory, ILogger<HkplHoursService> logger)
{
    private static readonly string[] HoursUrls =
    [
        "https://www.hkpl.gov.hk/en/locations/opening-hours.html",
        "https://www.hkpl.gov.hk/en/locations/opening-hours-02.html",
    ];
    private const string HolidaysUrl = "https://www.1823.gov.hk/common/ical/en.json";
    private static readonly TimeSpan RefreshInterval = TimeSpan.FromHours(12);

    private readonly SemaphoreSlim _lock = new(1, 1);
    private Dictionary<string, LibrarySchedule> _schedules = new(StringComparer.OrdinalIgnoreCase);
    private HashSet<DateOnly> _holidays = [];
    private DateTime _lastRefreshedUtc = DateTime.MinValue;

    public async Task RefreshIfStaleAsync(CancellationToken ct = default)
    {
        if (DateTime.UtcNow - _lastRefreshedUtc < RefreshInterval && _schedules.Count > 0)
        {
            return;
        }

        await _lock.WaitAsync(ct);
        try
        {
            if (DateTime.UtcNow - _lastRefreshedUtc < RefreshInterval && _schedules.Count > 0)
            {
                return;
            }

            var client = httpClientFactory.CreateClient("GovData");
            var merged = new Dictionary<string, LibrarySchedule>(StringComparer.OrdinalIgnoreCase);

            foreach (var url in HoursUrls)
            {
                try
                {
                    var html = await client.GetStringAsync(url, ct);
                    foreach (var (key, schedule) in ParseHoursPage(html))
                    {
                        merged[key] = schedule;
                    }
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                catch (Exception ex)
                {
                    logger.LogWarning(ex, "Failed to fetch HKPL opening hours page {Url}", url);
                }
            }

            var holidays = await FetchHolidaysAsync(client, ct);

            if (merged.Count > 0)
            {
                _schedules = merged;
            }
            if (holidays is not null)
            {
                _holidays = holidays;
            }
            _lastRefreshedUtc = DateTime.UtcNow;
        }
        finally
        {
            _lock.Release();
        }
    }

    public DateTime? GetClosingAtHk(string libraryDisplayName, bool isOpen, DateTime? nowUtc = null)
    {
        if (!isOpen || _schedules.Count == 0)
        {
            return null;
        }

        var key = NormalizeLibraryKey(libraryDisplayName);
        if (!_schedules.TryGetValue(key, out var schedule))
        {
            return null;
        }

        var nowHk = ConvertToHongKongTime(nowUtc ?? DateTime.UtcNow);
        var today = DateOnly.FromDateTime(nowHk);
        var nowTime = TimeOnly.FromDateTime(nowHk);
        var isHoliday = _holidays.Contains(today);
        var blocks = schedule.GetBlocks(today, isHoliday);
        if (blocks.Count == 0)
        {
            return null;
        }

        // Handle fixed-date eves (Dec 24, Dec 31): libraries close at 5:00 pm
        // (except non-HKCL on Sunday/PH, which follow Sunday/PH hours per HKPL notice).
        var isFixedEve = (today.Month == 12 && today.Day == 24) || (today.Month == 12 && today.Day == 31);
        var applyEveCap = isFixedEve && (schedule.IsCentralLibrary || (!isHoliday && today.DayOfWeek != DayOfWeek.Sunday));
        var eveCap = new TimeOnly(17, 0);

        foreach (var block in blocks)
        {
            var effectiveClose = applyEveCap && block.Close > eveCap ? eveCap : block.Close;
            if (effectiveClose <= block.Open) continue;
            if (nowTime < effectiveClose)
            {
                return today.ToDateTime(effectiveClose, DateTimeKind.Unspecified);
            }
        }

        return null;
    }

    private static readonly string[] DayNamesEn =
    [
        "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"
    ];

    private static readonly string[] DayNamesZh =
    [
        "星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"
    ];

    public List<OpeningHourEntryDto> GetOpeningHours(string libraryDisplayName)
    {
        if (_schedules.Count == 0)
        {
            return [];
        }

        var key = NormalizeLibraryKey(libraryDisplayName);
        if (!_schedules.TryGetValue(key, out var schedule))
        {
            return [];
        }

        return FormatOpeningHours(schedule);
    }

    public static List<OpeningHourEntryDto> FormatOpeningHours(LibrarySchedule schedule)
    {
        // Group consecutive weekdays (Mon=0 .. Sun=6) that share identical time blocks
        var runs = new List<(int Start, int End, IReadOnlyList<TimeRange> Blocks)>();
        for (var d = 0; d < 7; d++)
        {
            var blocks = schedule.Days[d];
            if (runs.Count > 0 && SameBlocks(runs[^1].Blocks, blocks))
            {
                var prev = runs[^1];
                runs[^1] = (prev.Start, d, prev.Blocks);
            }
            else
            {
                runs.Add((d, d, blocks));
            }
        }

        var phBlocks = schedule.Days[7];
        var mergedPhIntoSunday = false;
        var entries = new List<OpeningHourEntryDto>();

        for (var i = 0; i < runs.Count; i++)
        {
            var (start, end, blocks) = runs[i];
            var isLastSundayOnly = i == runs.Count - 1 && start == 6 && end == 6;

            string dayEn;
            string dayZh;
            if (isLastSundayOnly && SameBlocks(blocks, phBlocks))
            {
                mergedPhIntoSunday = true;
                dayEn = "Sunday & Public Holidays";
                dayZh = "星期日及公眾假期";
            }
            else if (start == end)
            {
                dayEn = DayNamesEn[start];
                dayZh = DayNamesZh[start];
            }
            else
            {
                dayEn = $"{DayNamesEn[start]} - {DayNamesEn[end]}";
                dayZh = $"{DayNamesZh[start]}至{DayNamesZh[end]}";
            }

            entries.Add(new OpeningHourEntryDto
            {
                DayLabel = dayEn,
                DayLabelZh = dayZh,
                TimeText = FormatBlocksEn(blocks),
                TimeTextZh = FormatBlocksZh(blocks),
            });
        }

        if (!mergedPhIntoSunday)
        {
            entries.Add(new OpeningHourEntryDto
            {
                DayLabel = "Public Holidays",
                DayLabelZh = "公眾假期",
                TimeText = FormatBlocksEn(phBlocks),
                TimeTextZh = FormatBlocksZh(phBlocks),
            });
        }

        return entries;
    }

    private static bool SameBlocks(IReadOnlyList<TimeRange> a, IReadOnlyList<TimeRange> b)
    {
        if (a.Count != b.Count) return false;
        for (var i = 0; i < a.Count; i++)
        {
            if (a[i].Open != b[i].Open || a[i].Close != b[i].Close) return false;
        }
        return true;
    }

    private static string FormatBlocksZh(IReadOnlyList<TimeRange> blocks)
    {
        if (blocks.Count == 0) return "休館";
        return string.Join("、", blocks.Select(b => $"{FormatTimeZh(b.Open)} - {FormatTimeZh(b.Close)}"));
    }

    private static string FormatBlocksEn(IReadOnlyList<TimeRange> blocks)
    {
        if (blocks.Count == 0) return "Closed";
        return string.Join(", ", blocks.Select(b => $"{FormatTimeEn(b.Open)} - {FormatTimeEn(b.Close)}"));
    }

    private static string FormatTimeZh(TimeOnly t)
    {
        if (t.Hour == 12 && t.Minute == 0) return "中午 12:00";
        if (t.Hour < 12) return $"上午 {t.Hour:D2}:{t.Minute:D2}";
        var h12 = t.Hour == 12 ? 12 : t.Hour - 12;
        return $"下午 {h12:D2}:{t.Minute:D2}";
    }

    private static string FormatTimeEn(TimeOnly t)
    {
        if (t.Hour == 12 && t.Minute == 0) return "12:00 noon";
        if (t.Hour == 0) return $"12:{t.Minute:D2} am";
        if (t.Hour < 12) return $"{t.Hour}:{t.Minute:D2} am";
        var h12 = t.Hour == 12 ? 12 : t.Hour - 12;
        return $"{h12}:{t.Minute:D2} pm";
    }

    private async Task<HashSet<DateOnly>?> FetchHolidaysAsync(HttpClient client, CancellationToken ct)
    {
        try
        {
            using var doc = await JsonDocument.ParseAsync(await client.GetStreamAsync(HolidaysUrl, ct), cancellationToken: ct);
            var set = new HashSet<DateOnly>();
            if (!doc.RootElement.TryGetProperty("vcalendar", out var vcals) || vcals.GetArrayLength() == 0)
            {
                return set;
            }

            if (!vcals[0].TryGetProperty("vevent", out var events))
            {
                return set;
            }

            foreach (var ev in events.EnumerateArray())
            {
                if (!ev.TryGetProperty("dtstart", out var dtstart) || dtstart.GetArrayLength() == 0)
                {
                    continue;
                }
                var raw = dtstart[0].GetString();
                if (raw is not null && raw.Length >= 8 &&
                    DateOnly.TryParseExact(raw[..8], "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
                {
                    set.Add(date);
                }
            }
            return set;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to fetch HK public holidays from 1823 API");
            return null;
        }
    }

    public static Dictionary<string, LibrarySchedule> ParseHoursPage(string html)
    {
        var result = new Dictionary<string, LibrarySchedule>(StringComparer.OrdinalIgnoreCase);

        foreach (Match tableMatch in TableRegex().Matches(html))
        {
            var tableHtml = tableMatch.Value;
            if (!tableHtml.Contains("MONDAY", StringComparison.OrdinalIgnoreCase) ||
                !tableHtml.Contains("SUNDAY", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            var grid = new List<(string RawHtml, string Text)?[]>();
            var rowIndex = 0;

            foreach (Match rowMatch in RowRegex().Matches(tableHtml))
            {
                EnsureRow(grid, rowIndex, 9);
                var colIndex = 0;

                foreach (Match cellMatch in CellRegex().Matches(rowMatch.Value))
                {
                    while (colIndex < 9 && grid[rowIndex][colIndex] is not null)
                    {
                        colIndex++;
                    }
                    if (colIndex >= 9) break;

                    var attrs = cellMatch.Groups[1].Value;
                    var raw = cellMatch.Groups[2].Value;
                    var text = CleanText(raw);
                    var colspan = ParseSpan(attrs, ColspanRegex());
                    var rowspan = ParseSpan(attrs, RowspanRegex());

                    for (var r = 0; r < rowspan; r++)
                    {
                        EnsureRow(grid, rowIndex + r, 9);
                        for (var c = 0; c < colspan && colIndex + c < 9; c++)
                        {
                            grid[rowIndex + r][colIndex + c] = (raw, text);
                        }
                    }

                    colIndex += colspan;
                }

                rowIndex++;
            }

            foreach (var row in grid)
            {
                if (row[0] is null || string.IsNullOrWhiteSpace(row[0]!.Value.Text)) continue;
                var headerText = row[0]!.Value.Text;
                if (headerText.Contains("Major", StringComparison.OrdinalIgnoreCase) ||
                    headerText.Contains("Small libraries", StringComparison.OrdinalIgnoreCase) ||
                    headerText.Contains("Self-service Library Stations", StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                var links = LinkRegex().Matches(row[0]!.Value.RawHtml);
                if (links.Count == 0) continue;

                // Skip 24-hour self-service stations
                if (row[1]?.Text.Contains("24 hours", StringComparison.OrdinalIgnoreCase) == true)
                {
                    continue;
                }

                var days = new IReadOnlyList<TimeRange>[8];
                var hasAnyBlock = false;
                for (var d = 0; d < 8; d++)
                {
                    var cellText = row[d + 1]?.Text ?? "";
                    var blocks = ParseTimeRanges(cellText);
                    days[d] = blocks;
                    if (blocks.Count > 0) hasAnyBlock = true;
                }

                if (!hasAnyBlock) continue;

                foreach (Match link in links)
                {
                    var rawName = CleanText(link.Groups[1].Value).Replace("*", "").Trim();
                    var key = NormalizeLibraryKey(rawName);
                    if (string.IsNullOrEmpty(key)) continue;

                    var isCentral = key.Equals("hong kong central", StringComparison.OrdinalIgnoreCase);
                    result[key] = new LibrarySchedule(days, isCentral);
                }
            }
        }

        return result;
    }

    public static string NormalizeLibraryKey(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return "";
        var cleaned = MultiSpaceRegex().Replace(name.Trim(), " ").ToLowerInvariant();
        cleaned = SuffixRegex().Replace(cleaned, "").Trim();
        return cleaned;
    }

    private static List<TimeRange> ParseTimeRanges(string text)
    {
        var list = new List<TimeRange>();
        if (string.IsNullOrWhiteSpace(text) || text.Contains("Closed", StringComparison.OrdinalIgnoreCase))
        {
            return list;
        }

        foreach (Match m in TimeRangeRegex().Matches(text))
        {
            var open = ParseTime(m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value);
            var close = ParseTime(m.Groups[4].Value, m.Groups[5].Value, m.Groups[6].Value);
            if (open is not null && close is not null && close.Value > open.Value)
            {
                list.Add(new TimeRange(open.Value, close.Value));
            }
        }

        list.Sort((a, b) => a.Open.CompareTo(b.Open));
        return list;
    }

    private static TimeOnly? ParseTime(string hourStr, string minStr, string meridiem)
    {
        if (!int.TryParse(hourStr, out var h) || !int.TryParse(minStr, out var m)) return null;
        var mer = meridiem.ToLowerInvariant().Replace(".", "");
        if (mer == "noon")
        {
            h = 12;
        }
        else if (mer == "pm" && h < 12)
        {
            h += 12;
        }
        else if (mer == "am" && h == 12)
        {
            h = 0;
        }
        if (h < 0 || h > 23 || m < 0 || m > 59) return null;
        return new TimeOnly(h, m);
    }

    private static DateTime ConvertToHongKongTime(DateTime utc)
    {
        var normalized = utc.Kind == DateTimeKind.Utc ? utc : DateTime.SpecifyKind(utc, DateTimeKind.Utc);
        return normalized.AddHours(8);
    }

    private static void EnsureRow(List<(string, string)?[]> grid, int rowIndex, int cols)
    {
        while (grid.Count <= rowIndex)
        {
            grid.Add(new (string, string)?[cols]);
        }
    }

    private static int ParseSpan(string attrs, Regex regex)
    {
        var match = regex.Match(attrs);
        return match.Success && int.TryParse(match.Groups[1].Value, out var n) && n > 0 ? n : 1;
    }

    private static string CleanText(string html)
    {
        var noTags = TagRegex().Replace(html, " ");
        var decoded = WebUtility.HtmlDecode(noTags).Replace('\u00A0', ' ');
        return MultiSpaceRegex().Replace(decoded, " ").Trim();
    }

    [GeneratedRegex(@"<table[\s\S]*?</table>", RegexOptions.IgnoreCase)]
    private static partial Regex TableRegex();

    [GeneratedRegex(@"<tr[\s\S]*?</tr>", RegexOptions.IgnoreCase)]
    private static partial Regex RowRegex();

    [GeneratedRegex(@"<t[hd]([^>]*)>([\s\S]*?)</t[hd]>", RegexOptions.IgnoreCase)]
    private static partial Regex CellRegex();

    [GeneratedRegex(@"<a\b[^>]*>([\s\S]*?)</a>", RegexOptions.IgnoreCase)]
    private static partial Regex LinkRegex();

    [GeneratedRegex(@"colspan\s*=\s*[""']?(\d+)", RegexOptions.IgnoreCase)]
    private static partial Regex ColspanRegex();

    [GeneratedRegex(@"rowspan\s*=\s*[""']?(\d+)", RegexOptions.IgnoreCase)]
    private static partial Regex RowspanRegex();

    [GeneratedRegex(@"<[^>]+>")]
    private static partial Regex TagRegex();

    [GeneratedRegex(@"\s+")]
    private static partial Regex MultiSpaceRegex();

    [GeneratedRegex(@"\s*(?:public\s+)?library$", RegexOptions.IgnoreCase)]
    private static partial Regex SuffixRegex();

    [GeneratedRegex(@"(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?|noon)\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(a\.?m\.?|p\.?m\.?|noon)", RegexOptions.IgnoreCase)]
    private static partial Regex TimeRangeRegex();
}
