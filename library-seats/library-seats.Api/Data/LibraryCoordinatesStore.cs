using System.Text.Json;

namespace library_seats.Api.Data;

public record LibraryCoordinate(double Latitude, double Longitude);

public static class LibraryCoordinatesStore
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly Lazy<IReadOnlyDictionary<string, LibraryCoordinate>> Coordinates = new(Load);

    public static IReadOnlyDictionary<string, LibraryCoordinate> All => Coordinates.Value;

    public static LibraryCoordinate? GetByCode(string? libraryCode)
    {
        var code = libraryCode?.Trim();
        if (string.IsNullOrWhiteSpace(code))
        {
            return null;
        }

        return Coordinates.Value.TryGetValue(code, out var coord) ? coord : null;
    }

    private static Dictionary<string, LibraryCoordinate> Load()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Data", "library-coordinates.json");
        var json = File.ReadAllText(path);
        var parsed = JsonSerializer.Deserialize<Dictionary<string, LibraryCoordinate>>(json, JsonOptions)
            ?? throw new InvalidOperationException("Static library coordinates JSON deserialized to null.");

        return new Dictionary<string, LibraryCoordinate>(parsed, StringComparer.OrdinalIgnoreCase);
    }
}
