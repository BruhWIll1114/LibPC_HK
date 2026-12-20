using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace library_seats.Api.Migrations
{
    /// <inheritdoc />
    public partial class UpdateLibraryColumns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Name",
                table: "Libraries");

            migrationBuilder.RenameColumn(
                name: "Phone",
                table: "Libraries",
                newName: "LibraryDisplayName");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameColumn(
                name: "LibraryDisplayName",
                table: "Libraries",
                newName: "Phone");

            migrationBuilder.AddColumn<string>(
                name: "Name",
                table: "Libraries",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "");
        }
    }
}
