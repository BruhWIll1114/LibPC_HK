using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace library_seats.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddLibraryCoordinates : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<double>(
                name: "Latitude",
                table: "Libraries",
                type: "float",
                nullable: true);

            migrationBuilder.AddColumn<double>(
                name: "Longitude",
                table: "Libraries",
                type: "float",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Latitude",
                table: "Libraries");

            migrationBuilder.DropColumn(
                name: "Longitude",
                table: "Libraries");
        }
    }
}
