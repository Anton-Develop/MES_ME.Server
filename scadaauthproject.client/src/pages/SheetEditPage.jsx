// ═══ src/pages/SheetEditPage.jsx ═══
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    Box, Paper, Grid, Typography, Chip, Button, IconButton, TextField, MenuItem,
    CircularProgress, Alert, Stack, Switch, FormControlLabel, Tooltip, Divider,
    Dialog, DialogTitle, DialogContent, DialogActions, Snackbar, Alert as MuiAlert,
    Checkbox, Skeleton, GlobalStyles, Collapse, InputAdornment,
} from '@mui/material';
import {
    ArrowBack, Save as SaveIcon, Undo as UndoIcon, Delete as DeleteIcon,
    Add as AddIcon, Search as SearchIcon, LocalFireDepartment as FireIcon,
    WaterDrop as QuenchIcon, Thermostat as TemperIcon, Straighten as RulerIcon,
    Layers as CassetteIcon, History as AuditIcon, Warning as WarnIcon,
    CheckCircle as OkIcon, Error as ErrIcon, ExpandMore as ExpandIcon,
    Refresh as RefreshIcon, Badge as IdentityIcon,
} from '@mui/icons-material';
import { sheetEditApi } from '../api/sheetEditApi';

// ---------------------------------------------------------------------------
// Палитра сталеплавильного пульта: жар / закалка / отпуск
// ---------------------------------------------------------------------------
const C = {
    bg: '#0b0f14', surface: '#121821', overlay: '#1a2230', border: '#263140',
    text: '#e6edf3', muted: '#8b949e',
    heat: '#f0883e', quench: '#58a6ff', temper: '#3fb950', acid: '#87eb16',
    amber: '#d29922', danger: '#f85149', violet: '#bc8cff',
};

const GLOBAL_CSS = {
    'body': { backgroundColor: C.bg },
    '*::-webkit-scrollbar': { width: 10, height: 10 },
    '*::-webkit-scrollbar-track': { background: C.bg },
    '*::-webkit-scrollbar-thumb': { background: C.border, borderRadius: 6, border: `2px solid ${C.bg}` },
    '*::-webkit-scrollbar-thumb:hover': { background: C.muted },
    '*': { scrollbarWidth: 'thin', scrollbarColor: `${C.border} ${C.bg}` },
    '@keyframes dirtyPulse': {
        '0%,100%': { boxShadow: `0 0 0 0 rgba(210,153,34,0.55)` },
        '50%': { boxShadow: `0 0 0 5px rgba(210,153,34,0)` },
    },
};

// ---------------------------------------------------------------------------
// Утилиты
// ---------------------------------------------------------------------------
const str = (v) => (v == null ? '' : String(v));
const num = (s) => (s === '' || s == null ? null : Number(s));
const isBadNum = (s) => s !== '' && s != null && Number.isNaN(Number(s));

const toLocalInput = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const toIso = (local) => (local ? new Date(local).toISOString() : null);

const fmtDate = (d) => d
    ? new Date(d).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const mKey = (matId, reheat) => `${matId}|${reheat}`;

const fieldSx = (accent) => ({
    '& .MuiOutlinedInput-root': {
        bgcolor: C.bg, color: C.text, fontSize: '0.85rem', fontFamily: '"JetBrains Mono", monospace',
        '& fieldset': { borderColor: C.border },
        '&:hover fieldset': { borderColor: accent },
        '&.Mui-focused fieldset': { borderColor: accent, borderWidth: 1.5 },
    },
    '& .MuiInputLabel-root': { color: C.muted, fontSize: '0.8rem' },
    '& .MuiInputLabel-root.Mui-focused': { color: accent },
    '& .MuiFormHelperText-root': { color: C.danger, fontSize: '0.68rem' },
    '& input[type="datetime-local"]::-webkit-calendar-picker-indicator': { filter: 'invert(0.7)' },
});

const btnSx = (accent) => ({
    bgcolor: accent, color: '#0b0f14', fontWeight: 700, textTransform: 'none', fontSize: '0.78rem',
    '&:hover': { bgcolor: accent, filter: 'brightness(1.15)' },
    '&.Mui-disabled': { bgcolor: C.border, color: C.muted },
});

// ---------------------------------------------------------------------------
// Поля
// ---------------------------------------------------------------------------
const NumField = ({ label, value, onChange, accent, unit, step = 'any', error, disabled, xs = 6, sm = 4, md = 3 }) => (
    <Grid item xs={xs} sm={sm} md={md}>
        <TextField
            fullWidth size="small" type="number" label={label} value={value} disabled={disabled}
            onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error || ' '}
            inputProps={{ step }} sx={fieldSx(accent)}
            InputProps={unit ? { endAdornment: <InputAdornment position="end"><Typography sx={{ fontSize: '0.7rem', color: C.muted }}>{unit}</Typography></InputAdornment> } : undefined}
        />
    </Grid>
);

const DtField = ({ label, value, onChange, accent, error, xs = 12, sm = 6, md = 4 }) => (
    <Grid item xs={xs} sm={sm} md={md}>
        <TextField
            fullWidth size="small" type="datetime-local" label={label} value={value}
            onChange={(e) => onChange(e.target.value)} error={!!error} helperText={error || ' '}
            InputLabelProps={{ shrink: true }} sx={fieldSx(accent)}
        />
    </Grid>
);

const TxtField = ({ label, value, onChange, accent, xs = 12, sm = 6, md = 4, multiline, rows }) => (
    <Grid item xs={xs} sm={sm} md={md}>
        <TextField
            fullWidth size="small" label={label} value={value} multiline={multiline} rows={rows}
            onChange={(e) => onChange(e.target.value)} helperText=" " sx={fieldSx(accent)}
            InputLabelProps={{ shrink: true }}
        />
    </Grid>
);

const AlarmSwitch = ({ checked, onChange, label }) => (
    <FormControlLabel
        control={<Switch checked={checked} onChange={(e) => onChange(e.target.checked)} size="small"
            sx={{ '& .MuiSwitch-thumb': { bgcolor: checked ? C.danger : C.muted }, '& .MuiSwitch-track': { bgcolor: checked ? 'rgba(248,81,73,0.4)' : C.border } }} />}
        label={<Typography sx={{ fontSize: '0.78rem', color: checked ? C.danger : C.muted }}>{label}</Typography>}
    />
);

// ---------------------------------------------------------------------------
// Карточка раздела
// ---------------------------------------------------------------------------
const SectionCard = ({ id, title, subtitle, icon, accent, dirty, status, onSave, saveDisabled, children }) => (
    <Paper id={id} elevation={0} sx={{
        bgcolor: C.surface, border: `1px solid ${dirty ? C.amber : C.border}`, borderRadius: 2,
        mb: 2.5, overflow: 'hidden', scrollMarginTop: '92px',
        transition: 'border-color .2s',
        boxShadow: dirty ? '0 0 0 1px rgba(210,153,34,0.15), 0 8px 28px rgba(0,0,0,0.35)' : '0 4px 18px rgba(0,0,0,0.25)',
    }}>
        <Stack direction="row" alignItems="center" justifyContent="space-between"
            sx={{ px: 2, py: 1.4, borderBottom: `1px solid ${C.border}`, background: `linear-gradient(90deg, ${accent}14, transparent 55%)` }}>
            <Stack direction="row" spacing={1.2} alignItems="center">
                <Box sx={{ color: accent, display: 'flex' }}>{icon}</Box>
                <Box>
                    <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: C.text }}>{title}</Typography>
                    {subtitle && <Typography sx={{ fontSize: '0.68rem', color: C.muted }}>{subtitle}</Typography>}
                </Box>
                {dirty && (
                    <Chip label="изменено" size="small" sx={{
                        height: 18, fontSize: '0.62rem', bgcolor: 'rgba(210,153,34,0.15)', color: C.amber,
                        border: `1px solid ${C.amber}`, animation: 'dirtyPulse 1.6s infinite',
                    }} />
                )}
                {status === 'ok' && <OkIcon sx={{ fontSize: 16, color: C.temper }} />}
                {status === 'error' && <ErrIcon sx={{ fontSize: 16, color: C.danger }} />}
            </Stack>
            {onSave && (
                <Button size="small" startIcon={status === 'saving' ? <CircularProgress size={12} sx={{ color: '#0b0f14' }} /> : <SaveIcon sx={{ fontSize: 15 }} />}
                    disabled={!dirty || saveDisabled || status === 'saving'} onClick={onSave} sx={btnSx(accent)}>
                    Сохранить раздел
                </Button>
            )}
        </Stack>
        <Box sx={{ p: 2 }}>{children}</Box>
    </Paper>
);

const ReadOnlyChip = ({ label, value, accent = C.muted }) => (
    <Box sx={{ px: 1.2, py: 0.5, border: `1px solid ${C.border}`, borderRadius: 1.5, bgcolor: C.bg }}>
        <Typography sx={{ fontSize: '0.6rem', color: C.muted, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</Typography>
        <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: accent, fontFamily: '"JetBrains Mono", monospace' }}>{value ?? '—'}</Typography>
    </Box>
);

// ---------------------------------------------------------------------------
// Формы: сборка из контекста / payload / валидация
// ---------------------------------------------------------------------------
const buildHeating = (h) => ({
    enteredAt: toLocalInput(h?.entered_at), exitedAt: toLocalInput(h?.exited_at),
    totalMin: str(h?.total_min), f1Min: str(h?.f1_min), f2Min: str(h?.f2_min),
    f3Min: str(h?.f3_min), f4Min: str(h?.f4_min), totHeatTime: str(h?.tot_heat_time),
    loadSpeed: str(h?.load_speed), unloadSpeed: str(h?.unload_speed), tmpSet: str(h?.tmp_set),
    slab: str(h?.slab), alloyCodeText: h?.alloy_code_text ?? '', thickness: str(h?.thickness),
    hadAlarm: !!h?.had_alarm,
});
const buildQuenching = (q) => ({
    totalSec: str(q?.total_sec), pressTopZak: str(q?.press_top_zak),
    pressBotZak: str(q?.press_bot_zak), tempHaccum: str(q?.temp_haccum), hadAlarm: !!q?.had_alarm,
});
const buildTempering = (t) => ({
    furnaceNumber: str(t?.furnace_number ?? '1'), slotNumber: str(t?.slot_number ?? '1'),
    loadedAt: toLocalInput(t?.loaded_at), unloadedAt: toLocalInput(t?.unloaded_at),
    loadedBy: t?.loaded_by ?? '', unloadedBy: t?.unloaded_by ?? '',
    status: t?.status ?? 'Завершена', completedByPlc: !!t?.completed_by_plc,
    notes: t?.notes ?? '', totalTimeMin: str(t?.total_time_min), maxTemp: str(t?.max_temp),
});

const M_FIELDS = ['h1b','h2b','h3b','h4b','h5b','h6b','h7b','h8b','h1a','h2a','h3a','h4a','h5a','h6a','h7a','h8a'];
const buildMeasure = (m) => ({
    h1b: str(m?.h1Before), h2b: str(m?.h2Before), h3b: str(m?.h3Before), h4b: str(m?.h4Before),
    h5b: str(m?.h5Before), h6b: str(m?.h6Before), h7b: str(m?.h7Before), h8b: str(m?.h8Before),
    h1a: str(m?.h1After), h2a: str(m?.h2After), h3a: str(m?.h3After), h4a: str(m?.h4After),
    h5a: str(m?.h5After), h6a: str(m?.h6After), h7a: str(m?.h7After), h8a: str(m?.h8After),
});
const MEASURE_API = {
    h1b:'H1Before', h2b:'H2Before', h3b:'H3Before', h4b:'H4Before', h5b:'H5Before', h6b:'H6Before', h7b:'H7Before', h8b:'H8Before',
    h1a:'H1After', h2a:'H2After', h3a:'H3After', h4a:'H4After', h5a:'H5After', h6a:'H6After', h7a:'H7After', h8a:'H8After',
};

const validateHeating = (f) => {
    const e = {};
    ['totalMin','f1Min','f2Min','f3Min','f4Min','totHeatTime','loadSpeed','unloadSpeed','tmpSet','thickness'].forEach((k) => {
        if (isBadNum(f[k])) e[k] = 'Не число';
        else if (num(f[k]) != null && num(f[k]) < 0) e[k] = '≥ 0';
    });
    if (f.enteredAt && f.exitedAt && new Date(f.enteredAt) > new Date(f.exitedAt)) e.exitedAt = 'Раньше входа';
    return e;
};
const validateQuenching = (f) => {
    const e = {};
    ['totalSec','pressTopZak','pressBotZak','tempHaccum'].forEach((k) => {
        if (isBadNum(f[k])) e[k] = 'Не число';
        else if (num(f[k]) != null && num(f[k]) < 0) e[k] = '≥ 0';
    });
    return e;
};
const validateTempering = (f) => {
    const e = {};
    ['totalTimeMin','maxTemp','slotNumber'].forEach((k) => {
        if (isBadNum(f[k])) e[k] = 'Не число';
        else if (num(f[k]) != null && num(f[k]) < 0) e[k] = '≥ 0';
    });
    if (!f.furnaceNumber) e.furnaceNumber = 'Обязательно';
    if (f.loadedAt && f.unloadedAt && new Date(f.loadedAt) > new Date(f.unloadedAt)) e.unloadedAt = 'Раньше загрузки';
    return e;
};

// ---------------------------------------------------------------------------
// Страница
// ---------------------------------------------------------------------------
const SheetEditPage = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
    const furnaceKey = searchParams.get('furnaceKey') || '';
    const quenchingKey = searchParams.get('quenchingKey') || '';

    const [ctx, setCtx] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(null);

    const [forms, setForms] = useState({ heating: null, quenching: null, tempering: null });
    const [baselines, setBaselines] = useState({ heating: null, quenching: null, tempering: null });
    const [measureForms, setMeasureForms] = useState({});
    const [measureBaselines, setMeasureBaselines] = useState({});
    const [sheets, setSheets] = useState([]);
    const [audit, setAudit] = useState([]);
    const [auditFilter, setAuditFilter] = useState('all');
    const [openMeasure, setOpenMeasure] = useState({});
    const [openAuditDetails, setOpenAuditDetails] = useState({});

    const [reason, setReason] = useState('');
    const reasonRef = useRef(null);
    const [sectionStatus, setSectionStatus] = useState({});
    const [savingAll, setSavingAll] = useState(false);
    const [selection, setSelection] = useState(new Set());

    const [snack, setSnack] = useState(null); // {msg, severity, actionLabel, onAction}
    const [confirm, setConfirm] = useState(null); // {title, text, onConfirm, danger}
    const undoRef = useRef(null);

    const [addOpen, setAddOpen] = useState(false);
    const [searchFilters, setSearchFilters] = useState({ melt: '', batch: '', pack: '', sheet: '', matId: '' });
    const [searchResults, setSearchResults] = useState([]);
    const [searching, setSearching] = useState(false);
    const [addingMat, setAddingMat] = useState(null);

    const temperingId = ctx?.tempering?.id ?? null;
    const cassetteKey = ctx?.cassetteBusinessKey ?? null;
    const meta = ctx?.meta;

    // ── Загрузка контекста ──
    const applyContext = useCallback((data, { resetForms }) => {
        setCtx(data);
        setSheets(data.sheets ?? []);
        setAudit(data.audit ?? []);
        setSelection(new Set());
        if (resetForms) {
            const h = data.heating ? buildHeating(data.heating) : null;
            const q = data.quenching ? buildQuenching(data.quenching) : null;
            const t = data.tempering ? buildTempering(data.tempering) : null;
            setForms({ heating: h, quenching: q, tempering: t });
            setBaselines({ heating: h, quenching: q, tempering: t });
            const mf = {}; const mb = {};
            (data.sheets ?? []).forEach((s) => {
                const k = mKey(s.matId, s.reheatNum);
                mf[k] = buildMeasure(s.measurement);
                mb[k] = buildMeasure(s.measurement);
            });
            setMeasureForms(mf);
            setMeasureBaselines(mb);
        } else {
            // тихое обновление: сохраняем несохранённые правки замеров
            setMeasureForms((prev) => {
                const next = {};
                (data.sheets ?? []).forEach((s) => {
                    const k = mKey(s.matId, s.reheatNum);
                    const fresh = buildMeasure(s.measurement);
                    next[k] = prev[k] && !same(prev[k], fresh) && !same(prev[k], fresh) ? prev[k] : fresh;
                });
                return next;
            });
            setMeasureBaselines(() => {
                const nb = {};
                (data.sheets ?? []).forEach((s) => { nb[mKey(s.matId, s.reheatNum)] = buildMeasure(s.measurement); });
                return nb;
            });
        }
    }, []);

    const load = useCallback(async (opts = { resetForms: true }) => {
        if (opts.resetForms) { setLoading(true); setLoadError(null); }
        try {
            const r = await sheetEditApi.getContext({
                furnaceKey: furnaceKey || undefined,
                quenchingKey: quenchingKey || undefined,
            });
            applyContext(r.data, opts);
        } catch (e) {
            if (opts.resetForms) setLoadError(e.response?.data?.message ?? e.message ?? 'Ошибка загрузки');
        } finally {
            if (opts.resetForms) setLoading(false);
        }
    }, [furnaceKey, quenchingKey, applyContext]);

    useEffect(() => { load({ resetForms: true }); }, [load]);

    // ── Dirty-состояние ──
    const dirty = useMemo(() => ({
        heating: forms.heating && !same(forms.heating, baselines.heating),
        quenching: forms.quenching && !same(forms.quenching, baselines.quenching),
        tempering: forms.tempering && !same(forms.tempering, baselines.tempering),
    }), [forms, baselines]);

    const dirtyMeasures = useMemo(() => {
        const out = {};
        Object.keys(measureForms).forEach((k) => {
            if (!same(measureForms[k], measureBaselines[k])) out[k] = true;
        });
        return out;
    }, [measureForms, measureBaselines]);

    const dirtyCount = (dirty.heating ? 1 : 0) + (dirty.quenching ? 1 : 0) + (dirty.tempering ? 1 : 0) + Object.keys(dirtyMeasures).length;
    const anyDirty = dirtyCount > 0;

    useEffect(() => {
        const h = (e) => { if (anyDirty) { e.preventDefault(); e.returnValue = ''; } };
        window.addEventListener('beforeunload', h);
        return () => window.removeEventListener('beforeunload', h);
    }, [anyDirty]);

    const errors = useMemo(() => ({
        heating: forms.heating ? validateHeating(forms.heating) : {},
        quenching: forms.quenching ? validateQuenching(forms.quenching) : {},
        tempering: forms.tempering ? validateTempering(forms.tempering) : {},
    }), [forms]);

    const setField = (section, key, value) =>
        setForms((p) => ({ ...p, [section]: { ...p[section], [key]: value } }));

    const showSnack = (msg, severity = 'success', actionLabel = null, onAction = null) =>
        setSnack({ msg, severity, actionLabel, onAction });

    const requireReason = () => {
        if (reason.trim().length >= 3) return true;
        showSnack('Укажите причину изменения (минимум 3 символа) — она попадёт в журнал аудита', 'warning');
        reasonRef.current?.focus();
        return false;
    };

    // ── Сохранение разделов ──
    const saveSection = useCallback(async (section) => {
        if (!requireReason()) return false;
        if (Object.keys(errors[section] ?? {}).length) {
            showSnack('Исправьте ошибки в полях раздела', 'error');
            return false;
        }
        setSectionStatus((p) => ({ ...p, [section]: 'saving' }));
        const f = forms[section];
        try {
            if (section === 'heating') {
                await sheetEditApi.updateHeating({
                    businessKey: furnaceKey, reason: reason.trim(),
                    enteredAt: toIso(f.enteredAt), exitedAt: toIso(f.exitedAt),
                    totalMin: num(f.totalMin), f1Min: num(f.f1Min), f2Min: num(f.f2Min),
                    f3Min: num(f.f3Min), f4Min: num(f.f4Min), totHeatTime: num(f.totHeatTime),
                    loadSpeed: num(f.loadSpeed), unloadSpeed: num(f.unloadSpeed), tmpSet: num(f.tmpSet),
                    hadAlarm: f.hadAlarm, slab: num(f.slab), alloyCodeText: f.alloyCodeText || null,
                    thickness: num(f.thickness),
                });
            } else if (section === 'quenching') {
                await sheetEditApi.updateQuenching({
                    businessKey: quenchingKey, reason: reason.trim(),
                    totalSec: num(f.totalSec), pressTopZak: num(f.pressTopZak),
                    pressBotZak: num(f.pressBotZak), tempHaccum: num(f.tempHaccum), hadAlarm: f.hadAlarm,
                });
            } else if (section === 'tempering') {
                await sheetEditApi.updateTempering(temperingId, {
                    furnaceNumber: Number(f.furnaceNumber), slotNumber: num(f.slotNumber),
                    loadedAt: toIso(f.loadedAt), unloadedAt: toIso(f.unloadedAt),
                    loadedBy: f.loadedBy || null, unloadedBy: f.unloadedBy || null,
                    status: f.status, completedByPlc: f.completedByPlc, notes: f.notes || null,
                    totalTimeMin: num(f.totalTimeMin), maxTemp: num(f.maxTemp), reason: reason.trim(),
                });
            }
            setBaselines((p) => ({ ...p, [section]: JSON.parse(JSON.stringify(f)) }));
            setSectionStatus((p) => ({ ...p, [section]: 'ok' }));
            setTimeout(() => setSectionStatus((p) => ({ ...p, [section]: 'idle' })), 2500);
            return true;
        } catch (e) {
            setSectionStatus((p) => ({ ...p, [section]: 'error' }));
            showSnack(e.response?.data?.message ?? `Ошибка сохранения раздела`, 'error');
            return false;
        }
    }, [forms, errors, reason, furnaceKey, quenchingKey, temperingId]);

    const saveMeasure = useCallback(async (k) => {
        if (!requireReason()) return false;
        const [matId, reheat] = k.split('|');
        const f = measureForms[k];
        if (M_FIELDS.some((fld) => isBadNum(f[fld]))) { showSnack('Замеры: некорректное число', 'error'); return false; }
        setSectionStatus((p) => ({ ...p, [`m:${k}`]: 'saving' }));
        try {
            const payload = { reason: reason.trim() };
            M_FIELDS.forEach((fld) => { const v = num(f[fld]); if (v != null) payload[MEASURE_API[fld]] = v; });
            await sheetEditApi.editMeasurement(cassetteKey, matId, Number(reheat), payload);
            setMeasureBaselines((p) => ({ ...p, [k]: JSON.parse(JSON.stringify(f)) }));
            setSectionStatus((p) => ({ ...p, [`m:${k}`]: 'ok' }));
            setTimeout(() => setSectionStatus((p) => ({ ...p, [`m:${k}`]: 'idle' })), 2500);
            return true;
        } catch (e) {
            setSectionStatus((p) => ({ ...p, [`m:${k}`]: 'error' }));
            showSnack(e.response?.data?.message ?? 'Ошибка сохранения замеров', 'error');
            return false;
        }
    }, [measureForms, reason, cassetteKey]);

    const saveAll = async () => {
        if (!requireReason()) return;
        setSavingAll(true);
        let ok = 0, fail = 0;
        for (const s of ['heating', 'quenching', 'tempering']) {
            if (dirty[s]) { (await saveSection(s)) ? ok++ : fail++; }
        }
        for (const k of Object.keys(dirtyMeasures)) {
            (await saveMeasure(k)) ? ok++ : fail++;
        }
        setSavingAll(false);
        await load({ resetForms: false });
        showSnack(
            fail === 0 ? `Сохранено разделов: ${ok}` : `Сохранено: ${ok}, с ошибками: ${fail}`,
            fail === 0 ? 'success' : 'error'
        );
    };

    const resetAll = () => {
        setForms(JSON.parse(JSON.stringify(baselines)));
        setMeasureForms(JSON.parse(JSON.stringify(measureBaselines)));
        showSnack('Все несохранённые правки отменены', 'info');
    };

    // ── Состав кассеты ──
    const doRemoveSheets = async (items) => {
        setSheets((p) => p.filter((s) => !items.some((i) => i.matId === s.matId && i.reheatNum === s.reheatNum)));
        setSelection(new Set());
        undoRef.current = items;
        try {
            for (const it of items) {
                await sheetEditApi.removeSheet(temperingId, it.matId, it.reheatNum, reason.trim() || 'Удаление при редактировании листа');
            }
            showSnack(
                items.length === 1 ? `Лист ${items[0].matId} удалён из кассеты` : `Удалено листов: ${items.length}`,
                'warning', 'Вернуть',
                async () => {
                    try {
                        for (const it of undoRef.current ?? []) {
                            await sheetEditApi.addSheet(temperingId, it.matId, it.reheatNum);
                        }
                        await load({ resetForms: false });
                        showSnack('Удаление отменено — листы возвращены в кассету', 'success');
                    } catch (e) {
                        await load({ resetForms: false });
                        showSnack(e.response?.data?.message ?? 'Не удалось вернуть листы', 'error');
                    }
                }
            );
            await load({ resetForms: false });
        } catch (e) {
            await load({ resetForms: false });
            showSnack(e.response?.data?.message ?? 'Ошибка удаления', 'error');
        }
    };

    const confirmRemove = (items) => setConfirm({
        title: items.length === 1 ? 'Удалить лист из кассеты?' : `Удалить листов: ${items.length}?`,
        text: 'Действие попадёт в журнал аудита. Сразу после удаления будет доступна кнопка «Вернуть».',
        danger: true,
        onConfirm: () => { setConfirm(null); doRemoveSheets(items); },
    });

    // ── Поиск и добавление листа ──
    useEffect(() => {
        if (!addOpen) return;
        const t = setTimeout(async () => {
            setSearching(true);
            try {
                const r = await sheetEditApi.searchSheets({
                    melt: searchFilters.melt || undefined, batch: searchFilters.batch || undefined,
                    pack: searchFilters.pack || undefined, sheet: searchFilters.sheet || undefined,
                    matId: searchFilters.matId || undefined, limit: 50,
                });
                setSearchResults(r.data ?? []);
            } catch { setSearchResults([]); }
            finally { setSearching(false); }
        }, 350);
        return () => clearTimeout(t);
    }, [addOpen, searchFilters]);

    const addSheet = async (row) => {
        if (!requireReason()) { setAddOpen(false); return; }
        setAddingMat(row.matId);
        try {
            await sheetEditApi.addSheet(temperingId, row.matId, null);
            await load({ resetForms: false });
            showSnack(`Лист ${row.matId} добавлен в кассету`, 'success');
        } catch (e) {
            showSnack(e.response?.data?.message ?? 'Ошибка добавления', 'error');
        } finally { setAddingMat(null); }
    };

    // ── Навигация ──
    const goBack = () => {
        const target = `/sheet-report?furnaceKey=${encodeURIComponent(furnaceKey)}&quenchingKey=${encodeURIComponent(quenchingKey)}`;
        if (anyDirty) {
            setConfirm({
                title: 'Есть несохранённые изменения',
                text: `Изменено разделов: ${dirtyCount}. Уйти без сохранения?`,
                danger: true,
                onConfirm: () => { setConfirm(null); navigate(target); },
            });
        } else navigate(target);
    };

    const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

    const navItems = [
        { id: 'sec-heating', label: 'Нагрев', accent: C.heat, dirty: dirty.heating, show: !!forms.heating },
        { id: 'sec-quenching', label: 'Закалка', accent: C.quench, dirty: dirty.quenching, show: !!forms.quenching },
        { id: 'sec-tempering', label: 'Отпуск', accent: C.temper, dirty: dirty.tempering, show: !!forms.tempering },
        { id: 'sec-measure', label: 'Замеры', accent: C.amber, dirty: Object.keys(dirtyMeasures).length > 0, show: sheets.length > 0 },
        { id: 'sec-cassette', label: 'Состав кассеты', accent: C.acid, dirty: false, show: !!cassetteKey },
        { id: 'sec-audit', label: 'Журнал', accent: C.violet, dirty: false, show: true },
    ].filter((n) => n.show);

    const filteredAudit = useMemo(() => audit.filter((a) => {
        if (auditFilter === 'all') return true;
        if (auditFilter === 'sheet') return a.source === 'sheet';
        return a.source === 'cassette';
    }), [audit, auditFilter]);

    const inCassetteSet = useMemo(() => new Set(sheets.map((s) => s.matId)), [sheets]);

    // ── Рендер ──
    if (loading) {
        return (
            <Box sx={{ minHeight: '100vh', bgcolor: C.bg, p: 3 }}>
                <GlobalStyles styles={GLOBAL_CSS} />
                <Skeleton variant="rectangular" height={64} sx={{ bgcolor: C.surface, borderRadius: 2, mb: 2 }} />
                {[1, 2, 3].map((i) => <Skeleton key={i} variant="rectangular" height={220} sx={{ bgcolor: C.surface, borderRadius: 2, mb: 2 }} />)}
            </Box>
        );
    }

    if (loadError) {
        return (
            <Box sx={{ minHeight: '100vh', bgcolor: C.bg, p: 4 }}>
                <GlobalStyles styles={GLOBAL_CSS} />
                <Alert severity="error" sx={{ mb: 2, bgcolor: 'rgba(248,81,73,0.1)', color: C.danger, border: `1px solid ${C.danger}` }}>{loadError}</Alert>
                <Stack direction="row" spacing={1}>
                    <Button startIcon={<ArrowBack />} onClick={() => navigate(-1)} sx={{ color: C.muted, textTransform: 'none' }}>Назад</Button>
                    <Button startIcon={<RefreshIcon />} onClick={() => load({ resetForms: true })} sx={btnSx(C.quench)}>Повторить</Button>
                </Stack>
            </Box>
        );
    }

    return (
        <Box sx={{ minHeight: '100vh', bgcolor: C.bg, color: C.text }}>
            <GlobalStyles styles={GLOBAL_CSS} />

            {/* ══ Фиксированная панель управления ══ */}
            <Box sx={{
                position: 'sticky', top: 0, zIndex: 30,
                bgcolor: 'rgba(11,15,20,0.92)', backdropFilter: 'blur(10px)',
                borderBottom: `1px solid ${C.border}`, px: 2, py: 1.2,
            }}>
                <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
                    <IconButton onClick={goBack} size="small" sx={{ color: C.muted, border: `1px solid ${C.border}`, '&:hover': { color: C.text, borderColor: C.muted } }}>
                        <ArrowBack sx={{ fontSize: 17 }} />
                    </IconButton>
                    <Box>
                        <Typography sx={{ fontSize: '0.95rem', fontWeight: 800, letterSpacing: '0.02em' }}>
                            Редактирование листа №{meta?.sheet ?? '—'}
                        </Typography>
                        <Typography sx={{ fontSize: '0.65rem', color: C.muted, fontFamily: 'monospace' }}>
                            {meta?.matId ?? 'matId не найден'} · плавка {meta?.melt ?? '—'} · партия {meta?.partNo ?? '—'} · пачка {meta?.pack ?? '—'} · нагрев {meta?.reheatNum ?? 0}
                        </Typography>
                    </Box>
                    {anyDirty && <Chip label={`изменено: ${dirtyCount}`} size="small" sx={{ bgcolor: 'rgba(210,153,34,0.15)', color: C.amber, border: `1px solid ${C.amber}`, fontWeight: 700, animation: 'dirtyPulse 1.6s infinite' }} />}
                    <Box sx={{ flex: 1 }} />
                    <TextField
                        inputRef={reasonRef} size="small" placeholder="Причина изменения (для журнала) *"
                        value={reason} onChange={(e) => setReason(e.target.value)}
                        sx={{ ...fieldSx(C.amber), width: { xs: '100%', md: 320 }, '& .MuiOutlinedInput-root': { ...fieldSx(C.amber)['& .MuiOutlinedInput-root'], fontFamily: 'inherit' } }}
                    />
                    <Button size="small" startIcon={<UndoIcon sx={{ fontSize: 15 }} />} disabled={!anyDirty || savingAll} onClick={resetAll}
                        sx={{ color: C.muted, textTransform: 'none', border: `1px solid ${C.border}`, '&:hover': { color: C.text, borderColor: C.muted } }}>
                        Отменить правки
                    </Button>
                    <Button size="small" startIcon={savingAll ? <CircularProgress size={13} sx={{ color: '#0b0f14' }} /> : <SaveIcon sx={{ fontSize: 16 }} />}
                        disabled={!anyDirty || savingAll} onClick={saveAll} sx={btnSx(C.temper)}>
                        Сохранить всё{anyDirty ? ` (${dirtyCount})` : ''}
                    </Button>
                </Stack>
            </Box>

            <Box sx={{ display: 'flex', gap: 2.5, p: 2.5, maxWidth: 1500, mx: 'auto' }}>
                {/* ══ Навигация по разделам ══ */}
                <Box sx={{ width: 215, flexShrink: 0, display: { xs: 'none', lg: 'block' } }}>
                    <Box sx={{ position: 'sticky', top: 88 }}>
                        {navItems.map((n) => (
                            <Box key={n.id} onClick={() => scrollTo(n.id)} sx={{
                                display: 'flex', alignItems: 'center', gap: 1, px: 1.4, py: 1, mb: 0.4,
                                borderRadius: 1.5, cursor: 'pointer', borderLeft: `3px solid ${n.accent}`,
                                bgcolor: 'transparent', '&:hover': { bgcolor: C.surface },
                            }}>
                                <Typography sx={{ fontSize: '0.78rem', color: C.text, flex: 1 }}>{n.label}</Typography>
                                {n.dirty && <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: C.amber, animation: 'dirtyPulse 1.6s infinite' }} />}
                            </Box>
                        ))}
                        <Divider sx={{ my: 1.5, borderColor: C.border }} />
                        <Stack spacing={0.8}>
                            <ReadOnlyChip label="Статус листа" value={meta?.inputStatus} accent={C.quench} />
                            <ReadOnlyChip label="Закалка" value={meta?.quenchStatus} accent={C.temper} />
                            {cassetteKey && <ReadOnlyChip label="Кассета" value={cassetteKey} accent={C.acid} />}
                        </Stack>
                    </Box>
                </Box>

                {/* ══ Контент ══ */}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    {/* Мобильная навигация */}
                    <Stack direction="row" spacing={0.6} sx={{ display: { xs: 'flex', lg: 'none' }, overflowX: 'auto', pb: 1, mb: 1 }}>
                        {navItems.map((n) => (
                            <Chip key={n.id} label={n.label} size="small" onClick={() => scrollTo(n.id)}
                                sx={{ bgcolor: C.surface, color: n.dirty ? C.amber : C.text, border: `1px solid ${n.dirty ? C.amber : C.border}`, flexShrink: 0 }} />
                        ))}
                    </Stack>

                    {/* ── НАГРЕВ + паспорт ── */}
                    {forms.heating && (
                        <SectionCard id="sec-heating" title="Паспорт листа и нагрев" subtitle="plc.heating_sessions · вход/выход, время, скорости, задание"
                            icon={<FireIcon sx={{ fontSize: 19 }} />} accent={C.heat} dirty={dirty.heating}
                            status={sectionStatus.heating} onSave={() => saveSection('heating')} saveDisabled={savingAll}>
                            <Grid container spacing={1.5}>
                                <NumField label="Сляб" value={forms.heating.slab} onChange={(v) => setField('heating', 'slab', v)} accent={C.heat} step="1" />
                                <TxtField label="Марка стали" value={forms.heating.alloyCodeText} onChange={(v) => setField('heating', 'alloyCodeText', v)} accent={C.heat} />
                                <NumField label="Толщина" unit="мм" value={forms.heating.thickness} onChange={(v) => setField('heating', 'thickness', v)} accent={C.heat} error={errors.heating.thickness} />
                                <DtField label="Вход в печь" value={forms.heating.enteredAt} onChange={(v) => setField('heating', 'enteredAt', v)} accent={C.heat} error={errors.heating.enteredAt} />
                                <DtField label="Выход из печи" value={forms.heating.exitedAt} onChange={(v) => setField('heating', 'exitedAt', v)} accent={C.heat} error={errors.heating.exitedAt} />
                                <NumField label="Время нагрева" unit="мин" value={forms.heating.totalMin} onChange={(v) => setField('heating', 'totalMin', v)} accent={C.heat} error={errors.heating.totalMin} />
                                <NumField label="Зона F1" unit="мин" value={forms.heating.f1Min} onChange={(v) => setField('heating', 'f1Min', v)} accent={C.heat} error={errors.heating.f1Min} />
                                <NumField label="Зона F2" unit="мин" value={forms.heating.f2Min} onChange={(v) => setField('heating', 'f2Min', v)} accent={C.heat} error={errors.heating.f2Min} />
                                <NumField label="Зона F3" unit="мин" value={forms.heating.f3Min} onChange={(v) => setField('heating', 'f3Min', v)} accent={C.heat} error={errors.heating.f3Min} />
                                <NumField label="Зона F4" unit="мин" value={forms.heating.f4Min} onChange={(v) => setField('heating', 'f4Min', v)} accent={C.heat} error={errors.heating.f4Min} />
                                <NumField label="Общее время нагрева" unit="мин" value={forms.heating.totHeatTime} onChange={(v) => setField('heating', 'totHeatTime', v)} accent={C.heat} error={errors.heating.totHeatTime} />
                                <NumField label="Скорость загрузки" value={forms.heating.loadSpeed} onChange={(v) => setField('heating', 'loadSpeed', v)} accent={C.heat} error={errors.heating.loadSpeed} />
                                <NumField label="Скорость выгрузки" value={forms.heating.unloadSpeed} onChange={(v) => setField('heating', 'unloadSpeed', v)} accent={C.heat} error={errors.heating.unloadSpeed} />
                                <NumField label="Задание T" unit="°C" value={forms.heating.tmpSet} onChange={(v) => setField('heating', 'tmpSet', v)} accent={C.heat} error={errors.heating.tmpSet} />
                                <Grid item xs={12}><AlarmSwitch checked={forms.heating.hadAlarm} onChange={(v) => setField('heating', 'hadAlarm', v)} label="Была авария при нагреве" /></Grid>
                            </Grid>
                        </SectionCard>
                    )}

                    {/* ── ЗАКАЛКА ── */}
                    {forms.quenching && (
                        <SectionCard id="sec-quenching" title="Закалка" subtitle="plc.quenching_sessions · время, давление, температура жидкости"
                            icon={<QuenchIcon sx={{ fontSize: 19 }} />} accent={C.quench} dirty={dirty.quenching}
                            status={sectionStatus.quenching} onSave={() => saveSection('quenching')} saveDisabled={savingAll}>
                            <Grid container spacing={1.5}>
                                <NumField label="Время закалки" unit="с" value={forms.quenching.totalSec} onChange={(v) => setField('quenching', 'totalSec', v)} accent={C.quench} error={errors.quenching.totalSec} />
                                <NumField label="Давление верх" unit="бар" value={forms.quenching.pressTopZak} onChange={(v) => setField('quenching', 'pressTopZak', v)} accent={C.quench} error={errors.quenching.pressTopZak} />
                                <NumField label="Давление низ" unit="бар" value={forms.quenching.pressBotZak} onChange={(v) => setField('quenching', 'pressBotZak', v)} accent={C.quench} error={errors.quenching.pressBotZak} />
                                <NumField label="T закалочной жидкости" unit="°C" value={forms.quenching.tempHaccum} onChange={(v) => setField('quenching', 'tempHaccum', v)} accent={C.quench} error={errors.quenching.tempHaccum} />
                                <Grid item xs={12} sm={6} md={3}>
                                    <ReadOnlyChip label="Среднее давление" accent={C.quench}
                                        value={num(forms.quenching.pressTopZak) != null && num(forms.quenching.pressBotZak) != null
                                            ? `${((num(forms.quenching.pressTopZak) + num(forms.quenching.pressBotZak)) / 2).toFixed(2)} бар` : '—'} />
                                </Grid>
                                <Grid item xs={12}><AlarmSwitch checked={forms.quenching.hadAlarm} onChange={(v) => setField('quenching', 'hadAlarm', v)} label="Была авария при закалке" /></Grid>
                            </Grid>
                        </SectionCard>
                    )}

                    {/* ── ОТПУСК ── */}
                    {forms.tempering && (
                        <SectionCard id="sec-tempering" title="Отпуск" subtitle={`mes.tempering_sessions_new · сессия #${temperingId} · кассета ${cassetteKey}`}
                            icon={<TemperIcon sx={{ fontSize: 19 }} />} accent={C.temper} dirty={dirty.tempering}
                            status={sectionStatus.tempering} onSave={() => saveSection('tempering')} saveDisabled={savingAll}>
                            <Grid container spacing={1.5}>
                                <Grid item xs={6} sm={4} md={3}>
                                    <TextField select fullWidth size="small" label="Печь" value={forms.tempering.furnaceNumber}
                                        onChange={(e) => setField('tempering', 'furnaceNumber', e.target.value)} sx={fieldSx(C.temper)} helperText=" ">
                                        {[1, 2, 3, 4].map((n) => <MenuItem key={n} value={String(n)} sx={{ fontSize: '0.85rem' }}>Печь №{n}</MenuItem>)}
                                    </TextField>
                                </Grid>
                                <NumField label="Слот" value={forms.tempering.slotNumber} onChange={(v) => setField('tempering', 'slotNumber', v)} accent={C.temper} step="1" error={errors.tempering.slotNumber} />
                                <DtField label="Загрузка" value={forms.tempering.loadedAt} onChange={(v) => setField('tempering', 'loadedAt', v)} accent={C.temper} />
                                <DtField label="Выгрузка" value={forms.tempering.unloadedAt} onChange={(v) => setField('tempering', 'unloadedAt', v)} accent={C.temper} error={errors.tempering.unloadedAt} />
                                <TxtField label="Загрузил" value={forms.tempering.loadedBy} onChange={(v) => setField('tempering', 'loadedBy', v)} accent={C.temper} />
                                <TxtField label="Выгрузил" value={forms.tempering.unloadedBy} onChange={(v) => setField('tempering', 'unloadedBy', v)} accent={C.temper} />
                                <Grid item xs={6} sm={4} md={3}>
                                    <TextField select fullWidth size="small" label="Статус" value={forms.tempering.status}
                                        onChange={(e) => setField('tempering', 'status', e.target.value)} sx={fieldSx(C.temper)} helperText=" ">
                                        {['Загружена', 'В работе', 'Завершена', 'Отменена'].map((s) => <MenuItem key={s} value={s} sx={{ fontSize: '0.85rem' }}>{s}</MenuItem>)}
                                    </TextField>
                                </Grid>
                                <NumField label="Время в печи" unit="мин" value={forms.tempering.totalTimeMin} onChange={(v) => setField('tempering', 'totalTimeMin', v)} accent={C.temper} error={errors.tempering.totalTimeMin} />
                                <NumField label="Макс. температура" unit="°C" value={forms.tempering.maxTemp} onChange={(v) => setField('tempering', 'maxTemp', v)} accent={C.temper} error={errors.tempering.maxTemp} />
                                <TxtField label="Примечание" value={forms.tempering.notes} onChange={(v) => setField('tempering', 'notes', v)} accent={C.temper} xs={12} sm={12} md={9} multiline rows={2} />
                                <Grid item xs={12}>
                                    <FormControlLabel
                                        control={<Switch size="small" checked={forms.tempering.completedByPlc} onChange={(e) => setField('tempering', 'completedByPlc', e.target.checked)}
                                            sx={{ '& .MuiSwitch-thumb': { bgcolor: forms.tempering.completedByPlc ? C.temper : C.muted }, '& .MuiSwitch-track': { bgcolor: forms.tempering.completedByPlc ? 'rgba(63,185,80,0.4)' : C.border } }} />}
                                        label={<Typography sx={{ fontSize: '0.78rem', color: C.muted }}>Завершена автоматически (PLC)</Typography>} />
                                </Grid>
                            </Grid>
                        </SectionCard>
                    )}

                    {!ctx?.tempering && (
                        <Alert severity="info" sx={{ mb: 2.5, bgcolor: 'rgba(88,166,255,0.08)', color: C.quench, border: `1px solid ${C.border}` }}>
                            Лист не найден в кассете отпуска — разделы «Отпуск», «Замеры» и «Состав кассеты» недоступны.
                        </Alert>
                    )}

                    {/* ── ЗАМЕРЫ ПЛАНШЕТНОСТИ ── */}
                    {sheets.length > 0 && (
                        <SectionCard id="sec-measure" title="Замеры планшетности" subtitle="H1–H8 до и после · правка пишется в аудит с указанием причины"
                            icon={<RulerIcon sx={{ fontSize: 19 }} />} accent={C.amber} dirty={Object.keys(dirtyMeasures).length > 0}>
                            <Stack spacing={1.2}>
                                {sheets.map((s) => {
                                    const k = mKey(s.matId, s.reheatNum);
                                    const f = measureForms[k];
                                    if (!f) return null;
                                    const isDirty = !!dirtyMeasures[k];
                                    const st = sectionStatus[`m:${k}`];
                                    const open = !!openMeasure[k];
                                    const hasMeasure = !!s.measurement;
                                    return (
                                        <Box key={k} sx={{ border: `1px solid ${isDirty ? C.amber : C.border}`, borderRadius: 1.5, bgcolor: C.bg, overflow: 'hidden' }}>
                                            <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 1.5, py: 1, cursor: 'pointer' }}
                                                onClick={() => setOpenMeasure((p) => ({ ...p, [k]: !p[k] }))}>
                                                <Stack direction="row" spacing={1} alignItems="center">
                                                    <ExpandIcon sx={{ fontSize: 16, color: C.muted, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
                                                    <Typography sx={{ fontSize: '0.8rem', fontFamily: 'monospace', color: C.text }}>{s.matId}</Typography>
                                                    <Chip label={`нагрев ${s.reheatNum}`} size="small" sx={{ height: 17, fontSize: '0.6rem', bgcolor: C.overlay, color: C.muted }} />
                                                    {!hasMeasure && <Chip label="нет замеров" size="small" sx={{ height: 17, fontSize: '0.6rem', bgcolor: 'rgba(248,81,73,0.12)', color: C.danger }} />}
                                                    {isDirty && <Chip label="изменено" size="small" sx={{ height: 17, fontSize: '0.6rem', bgcolor: 'rgba(210,153,34,0.15)', color: C.amber, border: `1px solid ${C.amber}` }} />}
                                                    {st === 'ok' && <OkIcon sx={{ fontSize: 14, color: C.temper }} />}
                                                </Stack>
                                                <Typography sx={{ fontSize: '0.65rem', color: C.muted }}>
                                                    {s.measurement?.editedBy ? `правил: ${s.measurement.editedBy}` : s.measurement?.measuredBy ? `мерил: ${s.measurement.measuredBy}` : ''}
                                                </Typography>
                                            </Stack>
                                            <Collapse in={open}>
                                                <Box sx={{ px: 1.5, pb: 1.5 }}>
                                                    {hasMeasure ? (
                                                        <>
                                                            {[['До закалки (Before)', 'b', C.quench], ['После закалки (After)', 'a', C.temper]].map(([title, suf, acc]) => (
                                                                <Box key={suf} sx={{ mb: 1 }}>
                                                                    <Typography sx={{ fontSize: '0.65rem', color: acc, textTransform: 'uppercase', letterSpacing: '0.08em', mb: 0.6 }}>{title}</Typography>
                                                                    <Grid container spacing={0.8}>
                                                                        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                                                                            <Grid item xs={3} sm={1.5} key={i}>
                                                                                <TextField fullWidth size="small" type="number" label={`H${i}`} value={f[`h${i}${suf}`]}
                                                                                    onChange={(e) => setMeasureForms((p) => ({ ...p, [k]: { ...p[k], [`h${i}${suf}`]: e.target.value } }))}
                                                                                    InputLabelProps={{ shrink: true }} sx={fieldSx(acc)} inputProps={{ step: '0.1' }} />
                                                                            </Grid>
                                                                        ))}
                                                                    </Grid>
                                                                </Box>
                                                            ))}
                                                            <Stack direction="row" justifyContent="flex-end">
                                                                <Button size="small" startIcon={st === 'saving' ? <CircularProgress size={12} sx={{ color: '#0b0f14' }} /> : <SaveIcon sx={{ fontSize: 14 }} />}
                                                                    disabled={!isDirty || st === 'saving' || savingAll} onClick={() => saveMeasure(k)} sx={btnSx(C.amber)}>
                                                                    Сохранить замеры
                                                                </Button>
                                                            </Stack>
                                                        </>
                                                    ) : (
                                                        <Typography sx={{ fontSize: '0.75rem', color: C.muted, py: 1 }}>
                                                            Замеры для этого листа и нагрева ещё не выполнены — редактировать нечего.
                                                        </Typography>
                                                    )}
                                                </Box>
                                            </Collapse>
                                        </Box>
                                    );
                                })}
                            </Stack>
                        </SectionCard>
                    )}

                    {/* ── СОСТАВ КАССЕТЫ ── */}
                    {cassetteKey && (
                        <SectionCard id="sec-cassette" title="Состав кассеты" subtitle={`${sheets.length} лист(ов) · добавление, удаление с возвратом, массовые операции`}
                            icon={<CassetteIcon sx={{ fontSize: 19 }} />} accent={C.acid}>
                            <Stack direction="row" spacing={1} sx={{ mb: 1.5 }} flexWrap="wrap" useFlexGap>
                                <Button size="small" startIcon={<AddIcon sx={{ fontSize: 15 }} />} onClick={() => setAddOpen(true)} sx={btnSx(C.acid)}>
                                    Добавить лист
                                </Button>
                                <Button size="small" startIcon={<DeleteIcon sx={{ fontSize: 15 }} />} disabled={selection.size === 0}
                                    onClick={() => confirmRemove(sheets.filter((s) => selection.has(mKey(s.matId, s.reheatNum))))}
                                    sx={{ color: C.danger, textTransform: 'none', border: `1px solid ${C.danger}`, '&.Mui-disabled': { color: C.muted, borderColor: C.border } }}>
                                    Удалить выбранные ({selection.size})
                                </Button>
                                <Box sx={{ flex: 1 }} />
                                <Typography sx={{ fontSize: '0.7rem', color: C.muted, alignSelf: 'center' }}>
                                    {selection.size > 0 ? `Выбрано: ${selection.size}` : 'Отметьте листы для массового удаления'}
                                </Typography>
                            </Stack>
                            <Box sx={{ border: `1px solid ${C.border}`, borderRadius: 1.5, overflow: 'hidden' }}>
                                {sheets.map((s, idx) => {
                                    const k = mKey(s.matId, s.reheatNum);
                                    const checked = selection.has(k);
                                    return (
                                        <Stack key={k} direction="row" alignItems="center" spacing={1}
                                            sx={{
                                                px: 1.2, py: 0.8, bgcolor: checked ? 'rgba(135,235,22,0.06)' : idx % 2 ? C.bg : 'transparent',
                                                borderBottom: idx < sheets.length - 1 ? `1px solid ${C.border}` : 'none',
                                                '&:hover': { bgcolor: C.overlay },
                                            }}>
                                            <Checkbox size="small" checked={checked}
                                                onChange={(e) => setSelection((p) => { const n = new Set(p); e.target.checked ? n.add(k) : n.delete(k); return n; })}
                                                sx={{ color: C.muted, '&.Mui-checked': { color: C.acid }, p: 0.4 }} />
                                            <Typography sx={{ fontSize: '0.7rem', color: C.muted, width: 22 }}>{s.sortOrder}</Typography>
                                            <Typography sx={{ fontSize: '0.78rem', fontFamily: 'monospace', color: C.text, width: 120 }}>{s.matId}</Typography>
                                            <Typography sx={{ fontSize: '0.72rem', color: C.muted, flex: 1 }}>
                                                {s.sheet?.meltNumber} / {s.sheet?.batchNumber} / {s.sheet?.packNumber} / {s.sheet?.sheetNumber} · {s.sheet?.steelGrade ?? '—'} · {s.sheet?.sheetDimensions ?? '—'}
                                            </Typography>
                                            <Chip label={`нагрев ${s.reheatNum}`} size="small" sx={{ height: 18, fontSize: '0.62rem', bgcolor: C.overlay, color: C.quench }} />
                                            <Tooltip title="Удалить из кассеты">
                                                <IconButton size="small" onClick={() => confirmRemove([s])} sx={{ color: C.muted, '&:hover': { color: C.danger } }}>
                                                    <DeleteIcon sx={{ fontSize: 15 }} />
                                                </IconButton>
                                            </Tooltip>
                                        </Stack>
                                    );
                                })}
                                {sheets.length === 0 && (
                                    <Typography sx={{ fontSize: '0.78rem', color: C.muted, p: 2, textAlign: 'center' }}>Кассета пуста</Typography>
                                )}
                            </Box>
                        </SectionCard>
                    )}

                    {/* ── ЖУРНАЛ ── */}
                    <SectionCard id="sec-audit" title="Журнал изменений" subtitle="аудит кассеты + правки нагрева/закалки · последние 200 записей"
                        icon={<AuditIcon sx={{ fontSize: 19 }} />} accent={C.violet}>
                        <Stack direction="row" spacing={0.6} sx={{ mb: 1.5 }}>
                            {[['all', 'Все'], ['sheet', 'Нагрев / закалка'], ['cassette', 'Кассета']].map(([id, label]) => (
                                <Chip key={id} label={label} size="small" onClick={() => setAuditFilter(id)}
                                    sx={{
                                        bgcolor: auditFilter === id ? 'rgba(188,140,255,0.15)' : C.bg,
                                        color: auditFilter === id ? C.violet : C.muted,
                                        border: `1px solid ${auditFilter === id ? C.violet : C.border}`,
                                    }} />
                            ))}
                            <Box sx={{ flex: 1 }} />
                            <IconButton size="small" onClick={() => load({ resetForms: false })} sx={{ color: C.muted, '&:hover': { color: C.violet } }}>
                                <RefreshIcon sx={{ fontSize: 15 }} />
                            </IconButton>
                        </Stack>
                        <Stack spacing={0}>
                            {filteredAudit.map((a, i) => {
                                const acc = a.source === 'sheet' ? C.heat : C.acid;
                                let details = null;
                                try { details = a.details ? JSON.parse(a.details) : null; } catch { details = null; }
                                return (
                                    <Box key={i} sx={{ display: 'flex', gap: 1.4, pb: 1.4, position: 'relative' }}>
                                        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                            <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: acc, mt: 0.5, boxShadow: `0 0 8px ${acc}66` }} />
                                            {i < filteredAudit.length - 1 && <Box sx={{ width: 1.5, flex: 1, bgcolor: C.border, mt: 0.4 }} />}
                                        </Box>
                                        <Box sx={{ flex: 1, minWidth: 0 }}>
                                            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                                                <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: acc }}>{a.action}</Typography>
                                                {a.mat_id && <Typography sx={{ fontSize: '0.7rem', fontFamily: 'monospace', color: C.text }}>{a.mat_id}</Typography>}
                                                <Typography sx={{ fontSize: '0.68rem', color: C.muted }}>{a.performed_by} · {fmtDate(a.performed_at)}</Typography>
                                            </Stack>
                                            {a.reason && <Typography sx={{ fontSize: '0.7rem', color: C.amber, mt: 0.2 }}>Причина: {a.reason}</Typography>}
                                            {details && (
                                                <Box>
                                                    <Typography onClick={() => setOpenAuditDetails((p) => ({ ...p, [i]: !p[i] }))}
                                                        sx={{ fontSize: '0.66rem', color: C.quench, cursor: 'pointer', mt: 0.3, '&:hover': { textDecoration: 'underline' } }}>
                                                        {openAuditDetails[i] ? '▾ скрыть детали' : '▸ детали'}
                                                    </Typography>
                                                    <Collapse in={!!openAuditDetails[i]}>
                                                        <Box component="pre" sx={{
                                                            fontSize: '0.64rem', color: C.muted, bgcolor: C.bg, border: `1px solid ${C.border}`,
                                                            borderRadius: 1, p: 1, mt: 0.5, overflow: 'auto', maxHeight: 220, fontFamily: '"JetBrains Mono", monospace',
                                                        }}>
                                                            {JSON.stringify(details, null, 2)}
                                                        </Box>
                                                    </Collapse>
                                                </Box>
                                            )}
                                        </Box>
                                    </Box>
                                );
                            })}
                            {filteredAudit.length === 0 && (
                                <Typography sx={{ fontSize: '0.78rem', color: C.muted, textAlign: 'center', py: 2 }}>Записей нет</Typography>
                            )}
                        </Stack>
                    </SectionCard>
                </Box>
            </Box>

            {/* ══ Диалог добавления листа ══ */}
            <Dialog open={addOpen} onClose={() => setAddOpen(false)} maxWidth="md" fullWidth
                PaperProps={{ sx: { bgcolor: C.surface, border: `1px solid ${C.border}`, backgroundImage: 'none' } }}>
                <DialogTitle sx={{ color: C.text, fontSize: '1rem', fontWeight: 700 }}>
                    <Stack direction="row" spacing={1} alignItems="center"><SearchIcon sx={{ color: C.acid, fontSize: 19 }} /> Добавить лист в кассету {cassetteKey}</Stack>
                </DialogTitle>
                <DialogContent>
                    <Grid container spacing={1} sx={{ mb: 1.5 }}>
                        {[['melt', 'Плавка'], ['batch', 'Партия'], ['pack', 'Пачка'], ['sheet', 'Лист'], ['matId', 'MatId']].map(([k, label]) => (
                            <Grid item xs={6} sm={2.4} key={k}>
                                <TextField fullWidth size="small" label={label} value={searchFilters[k]}
                                    onChange={(e) => setSearchFilters((p) => ({ ...p, [k]: e.target.value }))} sx={fieldSx(C.acid)} />
                            </Grid>
                        ))}
                    </Grid>
                    <Box sx={{ border: `1px solid ${C.border}`, borderRadius: 1.5, maxHeight: 340, overflow: 'auto' }}>
                        {searching ? (
                            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress size={22} sx={{ color: C.acid }} /></Box>
                        ) : searchResults.length === 0 ? (
                            <Typography sx={{ fontSize: '0.78rem', color: C.muted, textAlign: 'center', py: 4 }}>Ничего не найдено — уточните фильтры</Typography>
                        ) : searchResults.map((r, i) => {
                            const already = inCassetteSet.has(r.matId);
                            return (
                                <Stack key={r.matId} direction="row" alignItems="center" spacing={1}
                                    sx={{ px: 1.4, py: 0.8, borderBottom: i < searchResults.length - 1 ? `1px solid ${C.border}` : 'none', '&:hover': { bgcolor: C.overlay } }}>
                                    <Typography sx={{ fontSize: '0.76rem', fontFamily: 'monospace', color: C.text, width: 115 }}>{r.matId}</Typography>
                                    <Typography sx={{ fontSize: '0.7rem', color: C.muted, flex: 1 }}>
                                        {r.meltNumber}/{r.batchNumber}/{r.packNumber}/{r.sheetNumber} · {r.steelGrade ?? '—'} · {r.status ?? '—'}
                                    </Typography>
                                    <Button size="small" disabled={already || addingMat === r.matId}
                                        startIcon={addingMat === r.matId ? <CircularProgress size={11} sx={{ color: '#0b0f14' }} /> : <AddIcon sx={{ fontSize: 13 }} />}
                                        onClick={() => addSheet(r)} sx={already ? { color: C.muted, textTransform: 'none', fontSize: '0.7rem' } : btnSx(C.acid)}>
                                        {already ? 'уже в кассете' : 'Добавить'}
                                    </Button>
                                </Stack>
                            );
                        })}
                    </Box>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setAddOpen(false)} sx={{ color: C.muted, textTransform: 'none' }}>Закрыть</Button>
                </DialogActions>
            </Dialog>

            {/* ══ Подтверждение ══ */}
            <Dialog open={!!confirm} onClose={() => setConfirm(null)}
                PaperProps={{ sx: { bgcolor: C.surface, border: `1px solid ${confirm?.danger ? C.danger : C.border}`, backgroundImage: 'none' } }}>
                <DialogTitle sx={{ color: C.text, fontSize: '0.95rem', fontWeight: 700 }}>
                    <Stack direction="row" spacing={1} alignItems="center">
                        <WarnIcon sx={{ color: confirm?.danger ? C.danger : C.amber, fontSize: 19 }} /> {confirm?.title}
                    </Stack>
                </DialogTitle>
                <DialogContent><Typography sx={{ fontSize: '0.8rem', color: C.muted }}>{confirm?.text}</Typography></DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirm(null)} sx={{ color: C.muted, textTransform: 'none' }}>Отмена</Button>
                    <Button onClick={() => confirm?.onConfirm?.()} sx={btnSx(confirm?.danger ? C.danger : C.temper)}>Подтвердить</Button>
                </DialogActions>
            </Dialog>

            {/* ══ Snackbar с Undo ══ */}
            <Snackbar open={!!snack} autoHideDuration={snack?.actionLabel ? 8000 : 4000}
                onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
                <MuiAlert onClose={() => setSnack(null)} severity={snack?.severity ?? 'success'} variant="filled"
                    sx={{ bgcolor: C.overlay, color: C.text, border: `1px solid ${C.border}`, alignItems: 'center' }}
                    action={snack?.actionLabel ? (
                        <Button size="small" sx={{ color: C.acid, fontWeight: 700, textTransform: 'none' }}
                            onClick={() => { const fn = snack.onAction; setSnack(null); fn?.(); }}>
                            {snack.actionLabel}
                        </Button>
                    ) : undefined}>
                    {snack?.msg}
                </MuiAlert>
            </Snackbar>
        </Box>
    );
};

export default SheetEditPage;