namespace library_seats.Api.Dtos;

public class WorkstationGroupSummaryDto
{
    public string GroupId { get; set; } = "";
    public string GroupName { get; set; } = "";
    public string GroupNameZh { get; set; } = "";
    public int AvailableCount { get; set; }
}

public class OpeningHourEntryDto
{
    public string DayLabel { get; set; } = "";
    public string DayLabelZh { get; set; } = "";
    public string TimeText { get; set; } = "";
    public string TimeTextZh { get; set; } = "";
}

public class PeriodSummaryDto
{
    public DateTime? SessionStart { get; set; }
    public DateTime? SessionEnd { get; set; }
    public int TotalFreeSeats { get; set; }
    public List<WorkstationGroupSummaryDto> Groups { get; set; } = [];
}

public class LibrarySummaryDto
{
    public string LibraryCode { get; set; } = "";
    public string LibraryDisplayName { get; set; } = "";
    public string LibraryDisplayNameZh { get; set; } = "";
    public string District { get; set; } = "";
    public string DistrictZh { get; set; } = "";
    public string Address { get; set; } = "";
    public string AddressZh { get; set; } = "";
    public bool IsOpen { get; set; }
    public int TotalFreeSeats { get; set; }
    public List<WorkstationGroupSummaryDto> Groups { get; set; } = [];
    public DateTime? SessionStart { get; set; }
    public DateTime? SessionEnd { get; set; }
    public PeriodSummaryDto? NextPeriod { get; set; }
    public DateTime? SourceUpdatedAt { get; set; }
    public DateTime? CapturedAt { get; set; }
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public DateTime? ClosingAt { get; set; }
    public List<OpeningHourEntryDto> OpeningHours { get; set; } = [];
}
