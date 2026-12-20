using library_seats.Api.Data;

public static class LibrarySyncHelper
{
    public static async Task UpsertLibraryAsync(
        AppDbContext db,
        Library dto,
        Library? zhDto = null,
        LibraryCoordinate? coord = null)
    {
        var code = dto.libraryCode?.Trim();
        if (string.IsNullOrWhiteSpace(code)) return;

        coord ??= LibraryCoordinatesStore.GetByCode(code);

        var existing = await db.Libraries.FindAsync(code);
        var nameEn = (dto.libraryDisplayName ?? "").Trim();
        var districtEn = (dto.district ?? "").Trim();
        var addressEn = (dto.address ?? "").Trim();
        var nameZh = (zhDto?.libraryDisplayName ?? "").Trim();
        var districtZh = (zhDto?.district ?? "").Trim();
        var addressZh = (zhDto?.address ?? "").Trim();

        if (existing is null)
        {
            db.Libraries.Add(new LibraryEntity
            {
                LibraryCode = code,
                LibraryDisplayName = nameEn,
                LibraryDisplayNameZh = nameZh,
                District = districtEn,
                DistrictZh = districtZh,
                Address = addressEn,
                AddressZh = addressZh,
                Latitude = coord?.Latitude,
                Longitude = coord?.Longitude,
            });
        }
        else
        {
            existing.LibraryDisplayName = nameEn;
            existing.District = districtEn;
            existing.Address = addressEn;
            if (!string.IsNullOrEmpty(nameZh)) existing.LibraryDisplayNameZh = nameZh;
            if (!string.IsNullOrEmpty(districtZh)) existing.DistrictZh = districtZh;
            if (!string.IsNullOrEmpty(addressZh)) existing.AddressZh = addressZh;
            if (coord is not null)
            {
                existing.Latitude = coord.Latitude;
                existing.Longitude = coord.Longitude;
            }
        }
    }
}
