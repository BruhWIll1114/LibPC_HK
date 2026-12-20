using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace library_seats.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddSessionIndexToSeatSnapshot : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "SessionIndex",
                table: "SeatSnapshots",
                type: "int",
                nullable: false,
                defaultValue: 0);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SessionIndex",
                table: "SeatSnapshots");
        }
    }
}
