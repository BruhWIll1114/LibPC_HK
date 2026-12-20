using System.Net.Http.Json;

namespace library_seats.Api.Services;

public class HkplClient(HttpClient http)
{
    public Task<List<Library>> FetchLibrariesAsync(CancellationToken ct = default) =>
        FetchLibrariesAsync("en-US", ct);

    public async Task<List<Library>> FetchLibrariesAsync(string language, CancellationToken ct = default)
    {
        var encodedLang = Uri.EscapeDataString(language);
        var path = $"api/cfm-admin-service/open-api/library/selectLibraryPageInfoForPSI?language={encodedLang}&reqPage=1&sizePerPage=9999";
        return await http.GetFromJsonAsync<List<Library>>(path, ct)
            ?? throw new InvalidOperationException($"HKPL feed ({language}) returned null.");
    }
}
