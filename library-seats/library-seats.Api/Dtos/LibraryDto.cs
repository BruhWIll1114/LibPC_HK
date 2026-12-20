public class Library
{
    public string? libraryCode { get; set; }
    public string? libraryDisplayName { get; set; }
    public string? district { get; set; }
    public string? address { get; set; }
    public bool isOpen { get; set; }
    public string? lastUpdateDate { get; set; }
    public List<Session> sessionList { get; set; } = [];
}

public class Session
{
    public string? sessionStart { get; set; }
    public string? sessionEnd { get; set; }
    public List<WorkstationGroup> workstationGroup { get; set; } = [];
}

public class WorkstationGroup
{
    public string? groupId { get; set; }
    public string? groupName { get; set; }
    public int availableWktNumber { get; set; }
}