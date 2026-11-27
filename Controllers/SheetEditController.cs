// ═══ Server/Controllers/SheetEditController.cs ═══
using Dapper;
using MES_ME.Server.Data;
using MES_ME.Server.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using System.Text.Json;

namespace MES_ME.Server.Controllers
{
    [Route("api/sheet-edit")]
    [ApiController]
    public class SheetEditController : ControllerBase
    {
        private readonly AppDbContext _context;
        private readonly NpgsqlDataSource _dataSource;
        private readonly ILogger<SheetEditController> _logger;

        public SheetEditController(AppDbContext context, NpgsqlDataSource dataSource, ILogger<SheetEditController> logger)
        {
            _context = context;
            _dataSource = dataSource;
            _logger = logger;
        }

        private string GetUserName() => User.Identity?.Name ?? "UNKNOWN";

        private static DateTime? ToUtc(DateTime? dt) => dt == null ? null : dt.Value.Kind switch
        {
            DateTimeKind.Utc => dt,
            DateTimeKind.Local => dt.Value.ToUniversalTime(),
            _ => DateTime.SpecifyKind(dt.Value, DateTimeKind.Utc)
        };

        private static bool TryParseHeatingKey(string key, out int melt, out int part, out int pack, out int sheet, out int reheat)
        {
            melt = part = pack = sheet = reheat = 0;
            var p = (key ?? "").Split('-');
            return p.Length == 5
                && int.TryParse(p[0], out melt) && int.TryParse(p[1], out part)
                && int.TryParse(p[2], out pack) && int.TryParse(p[3], out sheet)
                && int.TryParse(p[4], out reheat);
        }

        // ── GET api/sheet-edit/context?furnaceKey=...&quenchingKey=... ──
        // Лёгкий контекст БЕЗ температурных рядов — открывается мгновенно.
        [HttpGet("context")]
        public async Task<IActionResult> GetContext([FromQuery] string? furnaceKey, [FromQuery] string? quenchingKey, CancellationToken ct)
        {
            await using var con = await _dataSource.OpenConnectionAsync(ct);

            object? heating = null;
            object? quenching = null;
            int melt = 0, part = 0, pack = 0, sheet = 0, reheat = 0;
            bool haveIdentity = false;

            if (!string.IsNullOrWhiteSpace(furnaceKey) && TryParseHeatingKey(furnaceKey, out melt, out part, out pack, out sheet, out reheat))
            {
                heating = await con.QueryFirstOrDefaultAsync(
                    @"SELECT melt, part_no, pack, sheet, reheat_num, slab, alloy_code, alloy_code_text,
                             thickness, zones_path, entered_at, exited_at, total_min,
                             f1_min, f2_min, f3_min, f4_min, tot_heat_time,
                             load_speed, unload_speed, tmp_set, had_alarm
                        FROM plc.heating_sessions
                       WHERE melt=@Melt AND part_no=@Part AND pack=@Pack AND sheet=@Sheet AND reheat_num=@Reheat
                       ORDER BY entered_at DESC NULLS LAST LIMIT 1",
                    new { Melt = melt, Part = part, Pack = pack, Sheet = sheet, Reheat = reheat });
                haveIdentity = heating != null;
            }

            if (!string.IsNullOrWhiteSpace(quenchingKey))
            {
                quenching = await con.QueryFirstOrDefaultAsync(
                    @"SELECT business_key, total_sec, press_top_zak, press_bot_zak, temp_haccum, had_alarm
                        FROM plc.quenching_sessions
                       WHERE business_key = @Key LIMIT 1",
                    new { Key = Uri.UnescapeDataString(quenchingKey) });
            }

            if (!haveIdentity && quenching == null)
                return NotFound(new { message = "Не удалось найти данные листа по переданным ключам" });

            string? matId = null;
            string? steelGrade = null, dimensions = null, inputStatus = null, quenchStatus = null;
            string? cassetteKey = null;
            object? tempering = null;
            var sheets = new List<object>();

            if (haveIdentity)
            {
                var m = melt.ToString(); var b = part.ToString(); var k = pack.ToString(); var s = sheet.ToString();
                var input = await _context.InputData.AsNoTracking()
                    .FirstOrDefaultAsync(x => x.MeltNumber == m && x.BatchNumber == b && x.PackNumber == k && x.SheetNumber == s, ct);
                matId = input?.MatId;
                steelGrade = input?.SteelGrade;
                dimensions = input?.SheetDimensions;
                inputStatus = input?.Status;
                quenchStatus = input?.QuenchingStatus;

                if (matId != null)
                {
                    cassetteKey = await con.QueryFirstOrDefaultAsync<string?>(
                        @"SELECT cassette_business_key FROM mes.cassette_sheets
                           WHERE mat_id=@MatId AND reheat_num=@Reheat
                           ORDER BY added_at DESC LIMIT 1",
                        new { MatId = matId, Reheat = reheat });

                    if (cassetteKey != null)
                    {
                        tempering = await con.QueryFirstOrDefaultAsync(
                            @"SELECT id, furnace_number, business_key, cassette_number,
                                     loaded_at, loaded_by, unloaded_at, unloaded_by,
                                     status, completed_by_plc, notes, slot_number, total_time_min, max_temp
                                FROM mes.tempering_sessions_new
                               WHERE business_key=@Key
                               ORDER BY loaded_at DESC LIMIT 1",
                            new { Key = cassetteKey });

                        sheets = (await _context.Set<CassetteSheet>().AsNoTracking()
                            .Where(cs => cs.CassetteBusinessKey == cassetteKey)
                            .OrderBy(cs => cs.SortOrder)
                            .Select(cs => new
                            {
                                cs.Id, cs.MatId, cs.ReheatNum, cs.AddedAt, cs.AddedBy, cs.SortOrder,
                                Sheet = new
                                {
                                    cs.Sheet!.MeltNumber, cs.Sheet.BatchNumber, cs.Sheet.PackNumber,
                                    cs.Sheet.SheetNumber, cs.Sheet.SteelGrade, cs.Sheet.SheetDimensions,
                                    cs.Sheet.Status, cs.Sheet.QuenchingStatus,
                                },
                                Measurement = _context.Set<SheetMeasurement>()
                                    .Where(mm => mm.MatId == cs.MatId && mm.ReheatNum == cs.ReheatNum && mm.MeasuredAt != null)
                                    .OrderByDescending(mm => mm.MeasuredAt)
                                    .Select(mm => new
                                    {
                                        mm.Id, mm.ReheatNum,
                                        mm.H1Before, mm.H2Before, mm.H3Before, mm.H4Before,
                                        mm.H5Before, mm.H6Before, mm.H7Before, mm.H8Before,
                                        mm.H1After, mm.H2After, mm.H3After, mm.H4After,
                                        mm.H5After, mm.H6After, mm.H7After, mm.H8After,
                                        mm.MeasuredAt, mm.MeasuredBy, mm.EditedAt, mm.EditedBy
                                    })
                                    .FirstOrDefault()
                            }).ToListAsync(ct)).Cast<object>().ToList();
                    }
                }
            }

            var keys = new[] { furnaceKey ?? "", quenchingKey ?? "", cassetteKey ?? "" };
            var audit = await con.QueryAsync(
                @"SELECT * FROM (
                    SELECT 'cassette' AS source, action, mat_id, NULL::text AS reason,
                           details::text AS details, performed_by, performed_at
                      FROM mes.cassette_audit_log
                     WHERE cassette_business_key = @CassetteKey
                    UNION ALL
                    SELECT 'sheet' AS source, action, mat_id, reason,
                           details::text AS details, performed_by, performed_at
                      FROM mes.sheet_edit_audit
                     WHERE (@MatId IS NOT NULL AND mat_id = @MatId) OR business_key = ANY(@Keys)
                 ) a ORDER BY performed_at DESC LIMIT 200",
                new { CassetteKey = cassetteKey ?? "", MatId = matId, Keys = keys });

            return Ok(new
            {
                meta = new
                {
                    matId, melt, partNo = part, pack, sheet, reheatNum = reheat,
                    steelGrade, dimensions, inputStatus, quenchStatus
                },
                heating,
                quenching,
                tempering,
                cassetteBusinessKey = cassetteKey,
                sheets,
                audit
            });
        }

        // ── PUT api/sheet-edit/heating ──
        [HttpPut("heating")]
        public async Task<IActionResult> UpdateHeating([FromBody] HeatingEditRequest req, CancellationToken ct)
        {
            if (string.IsNullOrWhiteSpace(req.Reason) || req.Reason.Trim().Length < 3)
                return BadRequest(new { message = "Укажите причину изменения (минимум 3 символа)" });
            if (!TryParseHeatingKey(req.BusinessKey, out var melt, out var part, out var pack, out var sheet, out var reheat))
                return BadRequest(new { message = "Некорректный ключ сессии нагрева" });
            if (req.EnteredAt.HasValue && req.ExitedAt.HasValue && req.EnteredAt > req.ExitedAt)
                return BadRequest(new { message = "Вход в печь не может быть позже выхода" });

            var userName = GetUserName();
            await using var con = await _dataSource.OpenConnectionAsync(ct);
            var keyArgs = new { Melt = melt, Part = part, Pack = pack, Sheet = sheet, Reheat = reheat };

            var old = await con.QueryFirstOrDefaultAsync(
                @"SELECT entered_at, exited_at, total_min, f1_min, f2_min, f3_min, f4_min,
                         tot_heat_time, load_speed, unload_speed, tmp_set, had_alarm,
                         slab, alloy_code_text, thickness
                    FROM plc.heating_sessions
                   WHERE melt=@Melt AND part_no=@Part AND pack=@Pack AND sheet=@Sheet AND reheat_num=@Reheat
                   ORDER BY entered_at DESC NULLS LAST LIMIT 1", keyArgs);
            if (old == null) return NotFound(new { message = "Сессия нагрева не найдена" });

            var rows = await con.ExecuteAsync(
                @"UPDATE plc.heating_sessions SET
                    entered_at      = @EnteredAt,
                    exited_at       = @ExitedAt,
                    total_min       = @TotalMin,
                    f1_min          = @F1Min,
                    f2_min          = @F2Min,
                    f3_min          = @F3Min,
                    f4_min          = @F4Min,
                    tot_heat_time   = @TotHeatTime,
                    load_speed      = @LoadSpeed,
                    unload_speed    = @UnloadSpeed,
                    tmp_set         = @TmpSet,
                    had_alarm       = @HadAlarm,
                    slab            = @Slab,
                    alloy_code_text = @AlloyCodeText,
                    thickness       = @Thickness
                  WHERE melt=@Melt AND part_no=@Part AND pack=@Pack AND sheet=@Sheet AND reheat_num=@Reheat",
                new
                {
                    EnteredAt = ToUtc(req.EnteredAt),
                    ExitedAt = ToUtc(req.ExitedAt),
                    req.TotalMin, req.F1Min, req.F2Min, req.F3Min, req.F4Min,
                    req.TotHeatTime, req.LoadSpeed, req.UnloadSpeed, req.TmpSet,
                    HadAlarm = req.HadAlarm ?? false,
                    req.Slab, req.AlloyCodeText, req.Thickness,
                    keyArgs.Melt, keyArgs.Part, keyArgs.Pack, keyArgs.Sheet, keyArgs.Reheat
                });

            await WriteAudit(con, "heating", req.BusinessKey, null, "edit_heating", userName, req.Reason,
                new { oldValues = old, newValues = req });
            _logger.LogWarning("✏️ Нагрев {Key} изменён пользователем {User}. Причина: {Reason}", req.BusinessKey, userName, req.Reason);
            return Ok(new { message = "Данные нагрева сохранены", rows });
        }

        // ── PUT api/sheet-edit/quenching ──
        [HttpPut("quenching")]
        public async Task<IActionResult> UpdateQuenching([FromBody] QuenchingEditRequest req, CancellationToken ct)
        {
            if (string.IsNullOrWhiteSpace(req.Reason) || req.Reason.Trim().Length < 3)
                return BadRequest(new { message = "Укажите причину изменения (минимум 3 символа)" });
            if (string.IsNullOrWhiteSpace(req.BusinessKey))
                return BadRequest(new { message = "Не передан ключ сессии закалки" });

            var userName = GetUserName();
            var key = Uri.UnescapeDataString(req.BusinessKey);
            await using var con = await _dataSource.OpenConnectionAsync(ct);

            var old = await con.QueryFirstOrDefaultAsync(
                @"SELECT total_sec, press_top_zak, press_bot_zak, temp_haccum, had_alarm
                    FROM plc.quenching_sessions WHERE business_key=@Key LIMIT 1", new { Key = key });
            if (old == null) return NotFound(new { message = "Сессия закалки не найдена" });

            var rows = await con.ExecuteAsync(
                @"UPDATE plc.quenching_sessions SET
                    total_sec     = @TotalSec,
                    press_top_zak = @PressTopZak,
                    press_bot_zak = @PressBotZak,
                    temp_haccum   = @TempHaccum,
                    had_alarm     = @HadAlarm
                  WHERE business_key = @Key",
                new { req.TotalSec, req.PressTopZak, req.PressBotZak, req.TempHaccum, HadAlarm = req.HadAlarm ?? false, Key = key });

            await WriteAudit(con, "quenching", key, null, "edit_quenching", userName, req.Reason,
                new { oldValues = old, newValues = req });
            _logger.LogWarning("✏️ Закалка {Key} изменена пользователем {User}. Причина: {Reason}", key, userName, req.Reason);
            return Ok(new { message = "Данные закалки сохранены", rows });
        }

        private static async Task WriteAudit(NpgsqlConnection con, string entity, string businessKey,
            string? matId, string action, string user, string? reason, object details)
        {
            await con.ExecuteAsync(
                @"INSERT INTO mes.sheet_edit_audit (entity, business_key, mat_id, action, reason, details, performed_by)
                  VALUES (@Entity, @Key, @MatId, @Action, @Reason, @Details::jsonb, @User)",
                new
                {
                    Entity = entity, Key = businessKey, MatId = matId, Action = action,
                    Reason = reason, Details = JsonSerializer.Serialize(details), User = user
                });
        }
    }

    public class HeatingEditRequest
    {
        public string BusinessKey { get; set; } = "";
        public string? Reason { get; set; }
        public DateTime? EnteredAt { get; set; }
        public DateTime? ExitedAt { get; set; }
        public decimal? TotalMin { get; set; }
        public decimal? F1Min { get; set; }
        public decimal? F2Min { get; set; }
        public decimal? F3Min { get; set; }
        public decimal? F4Min { get; set; }
        public decimal? TotHeatTime { get; set; }
        public decimal? LoadSpeed { get; set; }
        public decimal? UnloadSpeed { get; set; }
        public decimal? TmpSet { get; set; }
        public bool? HadAlarm { get; set; }
        public int? Slab { get; set; }
        public string? AlloyCodeText { get; set; }
        public decimal? Thickness { get; set; }
    }

    public class QuenchingEditRequest
    {
        public string BusinessKey { get; set; } = "";
        public string? Reason { get; set; }
        public decimal? TotalSec { get; set; }
        public decimal? PressTopZak { get; set; }
        public decimal? PressBotZak { get; set; }
        public decimal? TempHaccum { get; set; }
        public bool? HadAlarm { get; set; }
    }
}