using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace library_seats.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddTraditionalChineseFields : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "GroupNameZh",
                table: "SeatSnapshots",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "AddressZh",
                table: "Libraries",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "DistrictZh",
                table: "Libraries",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "LibraryDisplayNameZh",
                table: "Libraries",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "GroupNameZh",
                table: "SeatSnapshots");

            migrationBuilder.DropColumn(
                name: "AddressZh",
                table: "Libraries");

            migrationBuilder.DropColumn(
                name: "DistrictZh",
                table: "Libraries");

            migrationBuilder.DropColumn(
                name: "LibraryDisplayNameZh",
                table: "Libraries");
        }
    }
}
