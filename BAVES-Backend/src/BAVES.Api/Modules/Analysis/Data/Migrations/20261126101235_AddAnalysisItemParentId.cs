using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace BAVES.Api.Modules.Analysis.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddAnalysisItemParentId : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "ParentAnalysisItemId",
                schema: "analysis",
                table: "AnalysisItems",
                type: "int",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_AnalysisItems_ParentAnalysisItemId",
                schema: "analysis",
                table: "AnalysisItems",
                column: "ParentAnalysisItemId");

            migrationBuilder.AddCheckConstraint(
                name: "CK_AnalysisItems_NoSelfParent",
                schema: "analysis",
                table: "AnalysisItems",
                sql: "[ParentAnalysisItemId] IS NULL OR [ParentAnalysisItemId] <> [Id]");

            migrationBuilder.AddForeignKey(
                name: "FK_AnalysisItems_AnalysisItems_ParentAnalysisItemId",
                schema: "analysis",
                table: "AnalysisItems",
                column: "ParentAnalysisItemId",
                principalSchema: "analysis",
                principalTable: "AnalysisItems",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_AnalysisItems_AnalysisItems_ParentAnalysisItemId",
                schema: "analysis",
                table: "AnalysisItems");

            migrationBuilder.DropIndex(
                name: "IX_AnalysisItems_ParentAnalysisItemId",
                schema: "analysis",
                table: "AnalysisItems");

            migrationBuilder.DropCheckConstraint(
                name: "CK_AnalysisItems_NoSelfParent",
                schema: "analysis",
                table: "AnalysisItems");

            migrationBuilder.DropColumn(
                name: "ParentAnalysisItemId",
                schema: "analysis",
                table: "AnalysisItems");
        }
    }
}
