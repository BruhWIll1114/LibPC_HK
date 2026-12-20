namespace library_seats.Api.Data;

public class SeatSnapshot
{
    public int Id { get; set; }
    public string LibraryCode { get; set; } = "";
    public DateTime CapturedAt { get; set; }        // UTC
    public DateTime SourceUpdatedAt { get; set; }   // Hong Kong local time
    public bool IsOpen { get; set; }
    public int SessionIndex { get; set; } = 0;      // 0 = current period, 1 = next period
    public DateTime? SessionStart { get; set; }     // nullable for closed/empty sessions
    public DateTime? SessionEnd { get; set; }
    public string GroupId { get; set; } = "";
    public string GroupName { get; set; } = "";
    public string GroupNameZh { get; set; } = "";
    public int AvailableCount { get; set; }
}
