using System.Globalization;
using System.Text.Json;

public static class HkplFeed
{
    private static readonly HashSet<string> ExcludedLibraryCodes = new(StringComparer.OrdinalIgnoreCase)
    {
        "MOCK",
        "MOCKPL",
        "SIM",
        "SIMPL",
        "TEST",
        "TESTPL",
    };

    /// <summary>
    /// Filters out internal HKPL test/mock entries (e.g. "模擬圖書館" / "Mock Library")
    /// that occasionally appear in the live open-data feed.
    /// </summary>
    public static bool IsExcludedLibrary(string? libraryCode, string? displayName, string? displayNameZh = null)
    {
        var code = libraryCode?.Trim();
        if (!string.IsNullOrEmpty(code) && ExcludedLibraryCodes.Contains(code))
        {
            return true;
        }

        if (!string.IsNullOrWhiteSpace(displayNameZh) &&
            (displayNameZh.Contains("模擬圖書館", StringComparison.Ordinal) ||
             displayNameZh.Contains("模拟图书馆", StringComparison.Ordinal) ||
             displayNameZh.Contains("測試圖書館", StringComparison.Ordinal)))
        {
            return true;
        }

        if (!string.IsNullOrWhiteSpace(displayName) &&
            (displayName.Contains("Mock Library", StringComparison.OrdinalIgnoreCase) ||
             displayName.Contains("Simulated Library", StringComparison.OrdinalIgnoreCase) ||
             displayName.Contains("Test Library", StringComparison.OrdinalIgnoreCase) ||
             displayName.Contains("模擬圖書館", StringComparison.Ordinal)))
        {
            return true;
        }

        return false;
    }

    public static List<Library> LoadSample()
    {
        string path = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "fixtures", "hkpl-sample.json"));
        string json = File.ReadAllText(path);
        return JsonSerializer.Deserialize<List<Library>>(json)
            ?? throw new InvalidOperationException("Sample JSON deserialized to null.");
    }

    public static int SeatAvailability(List<Library> libraries, string libraryCode)
    {
        var library = libraries.Single(r => r.libraryCode == libraryCode);
        if (!library.isOpen || library.sessionList.Count == 0)
        {
            return 0;
        }
        var result = 0;
        var group = library.sessionList[0].workstationGroup;
        foreach (var seat in group)
        {
            result += seat.availableWktNumber;
        }
        return result;
    }

    public static DateTime DateTimeParser(string datetime)
    {
        return DateTime.ParseExact(datetime, "yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture, DateTimeStyles.None);
    }
}