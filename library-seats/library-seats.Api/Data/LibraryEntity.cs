namespace library_seats.Api.Data;

public class LibraryEntity
{
    public string LibraryCode { get; set; } = "";
    public string LibraryDisplayName { get; set; } = "";
    public string LibraryDisplayNameZh { get; set; } = "";
    public string District { get; set; } = "";
    public string DistrictZh { get; set; } = "";
    public string Address { get; set; } = "";
    public string AddressZh { get; set; } = "";
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
}
