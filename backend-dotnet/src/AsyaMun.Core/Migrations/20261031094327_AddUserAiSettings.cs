using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AsyaMun.Core.Migrations
{
    /// <inheritdoc />
    public partial class AddUserAiSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "user_ai_settings",
                columns: table => new
                {
                    user_id = table.Column<Guid>(type: "uuid", nullable: false),
                    base_url = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    model = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    api_key_ciphertext = table.Column<string>(type: "text", nullable: false),
                    api_key_last4 = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    enabled = table.Column<bool>(type: "boolean", nullable: false, defaultValue: true),
                    created_at = table.Column<DateTime>(type: "timestamp(6) without time zone", nullable: false),
                    updated_at = table.Column<DateTime>(type: "timestamp(6) without time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("user_ai_settings_pkey", x => x.user_id);
                    table.CheckConstraint("chk_user_ai_settings_base_url_not_blank", "btrim(base_url) <> ''");
                    table.CheckConstraint("chk_user_ai_settings_key_not_blank", "btrim(api_key_ciphertext) <> ''");
                    table.CheckConstraint("chk_user_ai_settings_model_not_blank", "btrim(model) <> ''");
                    table.ForeignKey(
                        name: "fk_user_ai_settings_user",
                        column: x => x.user_id,
                        principalTable: "users",
                        principalColumn: "uuid",
                        onDelete: ReferentialAction.Cascade);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "user_ai_settings");
        }
    }
}
