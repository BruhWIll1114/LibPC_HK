using Microsoft.EntityFrameworkCore;

namespace library_seats.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<LibraryEntity> Libraries => Set<LibraryEntity>();
    public DbSet<SeatSnapshot> SeatSnapshots => Set<SeatSnapshot>();
    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<LibraryEntity>().HasKey(r => r.LibraryCode);
        modelBuilder.Entity<SeatSnapshot>().HasIndex(r => new { r.LibraryCode, r.CapturedAt });
    }
}