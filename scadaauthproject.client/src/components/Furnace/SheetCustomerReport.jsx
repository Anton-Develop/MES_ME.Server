// src/components/Reports/SheetCustomerReport.jsx
import React, { useState, useEffect, useMemo, useRef, memo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Box, Paper, Grid, Typography, Chip, Divider, Button,
  CircularProgress, Alert, Stack,
} from '@mui/material';
import { Print, ArrowBack, Edit as EditIcon } from '@mui/icons-material';
import Highcharts from 'highcharts';
import HighchartsReact from 'highcharts-react-official';
import Exporting from 'highcharts/modules/exporting';
import ExportData from 'highcharts/modules/export-data';
import PrintStyles from '../PrintStyles';
import { furnaceApi } from '../../api/furnaceApi';
import { quenchingApi } from '../../api/quenchingApi';
import api from '../../api';
import { generateSheetPdf } from '../../pdf/SheetPdfGenerator';

if (typeof Exporting === 'function') Exporting(Highcharts);
if (typeof ExportData === 'function') ExportData(Highcharts);

// ---------------------------------------------------------------------------
// Утилиты
// ---------------------------------------------------------------------------
const fmtDate = (d) => d
  ? new Date(d).toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
  : '—';

const fmtMin  = (v) => v != null ? `${Number(v).toFixed(1)} мин` : '—';
const fmtTemp = (v) => v != null ? `${Number(v).toFixed(1)} °C`  : '—';
const fmtVal  = (v, dec = 2, unit = '') =>
  v != null ? `${Number(v).toFixed(dec)}${unit ? ' ' + unit : ''}` : null;

// Разница во времени → «1ч 23м 45с» / «23м 45с» / «45с»
const fmtElapsed = (ms) => {
  if (ms == null || ms < 0) return null;
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n) => String(n).padStart(2, '0');
  if (h > 0) return `${h}ч ${p(m)}м ${p(s)}с`;
  if (m > 0) return `${m}м ${p(s)}с`;
  return `${s}с`;
};

// Фабрика formatter'а тултипа. startTs — timestamp загрузки листа в печь (мс).
const makeTooltipFormatter = (startTs) => function () {
  const chart   = this.chart || this.points?.[0]?.series?.chart;
  const dateStr = chart ? chart.time.dateFormat('%d.%m.%Y %H:%M:%S', this.x) : '';
  const elapsed = (startTs != null && this.x != null) ? fmtElapsed(this.x - startTs) : null;

  let html = `<div style="font-size:12px;line-height:1.5">`;
  html += `<div style="margin-bottom:3px"><b>${dateStr}</b>`;
  if (elapsed) {
    html += `<br><span style="color:#666;font-size:11px">⏱ ${elapsed} от загрузки в печь</span>`;
  }
  html += `</div>`;

  (this.points || []).forEach((p) => {
    const dec = p.series.tooltipOptions?.valueDecimals ?? 1;
    const suf = p.series.tooltipOptions?.valueSuffix  ?? '';
    const v   = p.y != null ? `${Number(p.y).toFixed(dec)}${suf}` : '—';
    html += `<div><span style="color:${p.color}">●</span> ${p.series.name}: <b>${v}</b></div>`;
  });

  html += `</div>`;
  return html;
};

const fmtSec = (v) => {
  if (v == null) return '—';
  const s = Math.round(v);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m} мин ${s % 60} с` : `${s} с`;
};

const safeJson = (val) => {
  if (!val) return null;
  if (typeof val === 'object') return val;
  try { return JSON.parse(val); } catch { return null; }
};

const normalizeKeys = (obj) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  return Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])
  );
};

const getTimestamps = (tempsObj) => {
  if (!tempsObj?.times?.length) return [];
  return tempsObj.times.map(t => new Date(t).getTime());
};

// ---------------------------------------------------------------------------
// ⚡ Прореживание min/max: концы сегментов, пики и null-разрывы сохраняются
// ---------------------------------------------------------------------------
const MAX_CHART_POINTS = 2000;

function downsampleMinMax(data, maxPoints = MAX_CHART_POINTS) {
  const n = data.length;
  if (n <= maxPoints) return data;

  const out = [];

  // [from, to) — непрерывный сегмент без null
  const flushSegment = (from, to) => {
    const len = to - from;
    if (len <= 2) {
      for (let i = from; i < to; i++) out.push(data[i]);
      return;
    }
    const budget = Math.max(2, Math.round(maxPoints * len / n));
    if (len <= budget) {
      for (let i = from; i < to; i++) out.push(data[i]);
      return;
    }
    const bucket = Math.ceil(len / (budget / 2));
    out.push(data[from]);
    for (let i = from + 1; i < to - 1; i += bucket) {
      let lo = null, hi = null;
      const end = Math.min(i + bucket, to - 1);
      for (let j = i; j < end; j++) {
        const p = data[j];
        if (p[1] == null) continue;
        if (!lo || p[1] < lo[1]) lo = p;
        if (!hi || p[1] > hi[1]) hi = p;
      }
      if (lo && hi) {
        const [a, b] = lo[0] <= hi[0] ? [lo, hi] : [hi, lo];
        out.push(a);
        if (b !== a) out.push(b);
      }
    }
    out.push(data[to - 1]);
  };

  let segStart = 0;
  for (let i = 0; i < n; i++) {
    if (data[i][1] == null) {
      if (i > segStart) flushSegment(segStart, i);
      // один null-маркер на разрыв, без серий null подряд
      if (out.length === 0 || out[out.length - 1][1] != null) out.push(data[i]);
      segStart = i + 1;
    }
  }
  if (segStart < n) flushSegment(segStart, n);
  return out;
}

// ---------------------------------------------------------------------------
// Константы зон
// ---------------------------------------------------------------------------
const SERIES = {
  Z1: [
    { key: 'z1_1', name: 'З1.1', color: '#1565c0' },
    { key: 'z1_2', name: 'З1.2', color: '#1976d2' },
    { key: 'z1_3', name: 'З1.3', color: '#42a5f5' },
    { key: 'z1_4', name: 'З1.4', color: '#90caf9' },
  ],
  Z2: [
    { key: 'z2_1', name: 'З2.1', color: '#00695c' },
    { key: 'z2_2', name: 'З2.2', color: '#00897b' },
    { key: 'z2_3', name: 'З2.3', color: '#26a69a' },
    { key: 'z2_4', name: 'З2.4', color: '#80cbc4' },
  ],
  Z3: [
    { key: 'z3_1', name: 'З3.1 (верх)', color: '#bf360c' },
    { key: 'z3_2', name: 'З3.2',        color: '#e64a19' },
    { key: 'z3_3', name: 'З3.3',        color: '#ff7043' },
    { key: 'z3_4', name: 'З3.4 (низ)',  color: '#ffab91' },
  ],
  Z4: [
    { key: 'z4_1', name: 'З4.1 (верх)', color: '#b71c1c' },
    { key: 'z4_2', name: 'З4.2',        color: '#c62828' },
    { key: 'z4_3', name: 'З4.3',        color: '#ef5350' },
    { key: 'z4_4', name: 'З4.4 (низ)',  color: '#ef9a9a' },
  ],
};

const REF_KEYS = { Z1: 'z1_1_ref', Z2: 'z2_1_ref', Z3: 'z3_1_ref', Z4: 'z4_1_ref' };

const ZONE_COLORS = { Z1: '#1565c0', Z2: '#00695c', Z3: '#bf360c', Z4: '#b71c1c' };

const EXPORT_BUTTONS = {
  contextButton: {
    menuItems: [
      'viewFullscreen', 'separator',
      'downloadPNG', 'downloadSVG', 'separator',
      'downloadCSV', 'separator', 'printChart',
    ],
  },
};

const CHART_CONTAINER_PROPS = { style: { height: '320px' } };

// ---------------------------------------------------------------------------
// Чарт-утилиты (данные уже нормализованы, timestamps предпосчитаны)
// ---------------------------------------------------------------------------
const computeZoneAvg = (timestamps, normalized, seriesDef) => {
  if (!timestamps.length) return null;
  const arrays = seriesDef
    .filter(s => normalized[s.key]?.length)
    .map(s => normalized[s.key]);
  if (!arrays.length) return null;
  return timestamps.map((ts, i) => {
    const vals = arrays.map(arr => arr[i]).filter(v => v != null);
    return [ts, vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null];
  });
};

const trimToRecovery = (avgData, minDropDeg = 5) => {
  if (!avgData || avgData.length < 4) return avgData;
  let minIdx = 0;
  for (let i = 1; i < avgData.length; i++) {
    if (avgData[i][1] != null && avgData[i][1] < avgData[minIdx][1]) minIdx = i;
  }
  const drop = (avgData[0][1] ?? 0) - (avgData[minIdx][1] ?? 0);
  return drop < minDropDeg ? avgData : avgData.slice(minIdx);
};

const buildContinuousSeries = (zonesDef) => {
  const allPoints = [];
  zonesDef.forEach(({ tempsObj, timestamps, seriesDef, color }) => {
    if (!tempsObj || !timestamps?.length) return;
    const avgData = computeZoneAvg(timestamps, tempsObj, seriesDef);
    if (!avgData) return;
    const trimmed = trimToRecovery(avgData);
    trimmed?.forEach(([ts, val]) => {
      if (val != null) allPoints.push({ ts, val, color });
    });
  });
  if (!allPoints.length) return null;

  const tsMap = new Map();
  for (const p of allPoints) {
    if (!tsMap.has(p.ts) || p.val > tsMap.get(p.ts).val) tsMap.set(p.ts, p);
  }
  const sorted = Array.from(tsMap.values()).sort((a, b) => a.ts - b.ts);
  const data   = sorted.map(p => [p.ts, p.val]);

  const hcZones = [];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].color !== sorted[i - 1].color)
      hcZones.push({ value: sorted[i].ts, color: sorted[i - 1].color });
  }
  return { data, hcZones, lastColor: sorted.at(-1)?.color };
};

// ---------------------------------------------------------------------------
// Сводный график нагрева
// ---------------------------------------------------------------------------
const HeatingCombinedChart = memo(({ zones, chartRef, startTs = null }) => {
  const options = useMemo(() => {
    const profile = buildContinuousSeries(zones);
    if (!profile) return null;

    const series = [{
      name:      'Средняя температура',
      lineWidth: 2.5,
      color:     profile.lastColor,
      zones:     profile.hcZones,   // пороги по оси X — прореживание их не ломает
      zoneAxis:  'x',
      data:      downsampleMinMax(profile.data),
      marker:    { enabled: false },
      tooltip:   { valueSuffix: ' °C', valueDecimals: 1 },
      zIndex:    5,
    }];

    // Задание — из всех зон в единую карту, начиная с первой точки профиля
    const refMap = new Map();
    for (const { tempsObj, timestamps, refKey } of zones) {
      const refData = tempsObj?.[refKey];
      if (!refData?.length || !timestamps?.length) continue;
      timestamps.forEach((ts, i) => { if (refData[i] != null) refMap.set(ts, refData[i]); });
    }
    if (refMap.size) {
      const profileStart = profile.data[0][0];
      const refSorted = Array.from(refMap.entries())
        .sort((a, b) => a[0] - b[0])
        .filter(([ts]) => ts >= profileStart);
      if (refSorted.length) {
        series.push({
          name:      'Задание',
          color:     '#212121',
          lineWidth: 2,
          dashStyle: 'ShortDash',
          zIndex:    10,
          data:      downsampleMinMax(refSorted),
          marker:    { enabled: false },
          tooltip:   { valueSuffix: ' °C', valueDecimals: 0 },
          dataLabels: {
            enabled: true,
            formatter() {
              const i = this.point.index;
              const last = this.series.data.length - 1;
              if (i === 0 || i === last) return `${Math.round(this.y)} °C`;
              return null;
            },
            style: {
              fontSize: '14px',
              fontWeight: '700',
              color: '#212121',
              textOutline: '2px white',
            },
          },
        });
      }
    }

    return {
      time: { timezone: 'Asia/Yekaterinburg' },
      chart: {
        type: 'line', height: 320, zoomType: 'x', animation: false,
        backgroundColor: '#fff',
        style: { fontFamily: '"Roboto","Helvetica","Arial",sans-serif' },
      },
      title:   { text: null },
      credits: { enabled: false },
      xAxis: {
        type: 'datetime', crosshair: true,
        labels: { format: '{value:%H:%M}', style: { fontSize: '11px' } },
      },
      yAxis: {
        title:         { text: '°C', style: { color: '#555' } },
        gridLineColor: '#e0e0e0',
        labels:        { style: { fontSize: '11px' } },
      },
      tooltip: { shared: true, useHTML: true, formatter: makeTooltipFormatter(startTs), style: { fontSize: '12px' } },
      legend:  { enabled: true, itemStyle: { fontSize: '12px', color: '#333' } },
      plotOptions: {
        series: { turboThreshold: 0, animation: false, connectNulls: false },
      },
      exporting: { enabled: true, buttons: EXPORT_BUTTONS },
      series,
    };
  }, [zones, startTs]);

  if (!options) {
    return (
      <Box sx={{ p: 2, textAlign: 'center' }}>
        <Typography variant="caption" color="text.secondary">Нет данных</Typography>
      </Box>
    );
  }

  return (
    <HighchartsReact
      ref={chartRef}
      highcharts={Highcharts}
      options={options}
      containerProps={CHART_CONTAINER_PROPS}
    />
  );
});

// ---------------------------------------------------------------------------
// График отпуска
// ---------------------------------------------------------------------------
const TemperingChart = memo(({ tempData, chartRef, startTs = null }) => {
  const options = useMemo(() => {
    if (!tempData || tempData.length === 0) return null;

    const toChartData = (key) =>
      tempData.map(d => {
        const val = d[key];
        return [new Date(d.time).getTime(), val != null ? Number(val) : null];
      });

    // ⚡ прореживаем ДО расчёта индексов подписей
    const refData = downsampleMinMax(toChartData('tempRef'));
    const actData = downsampleMinMax(toChartData('tempAct'));

    const labelIdx = (() => {
      const set = new Set();
      if (!refData.length) return set;
      const firstNZ = refData.findIndex(p => p[1] != null);
      // индекс максимума = целевая температура выдержки
      let maxI = firstNZ >= 0 ? firstNZ : 0;
      for (let i = 0; i < refData.length; i++) {
        const v = refData[i][1], m = refData[maxI]?.[1];
        if (v != null && (m == null || v > m)) maxI = i;
      }
      set.add(maxI);
      return set;
    })();

    // на больших данных spline дороже line, визуально идентичны
    const chartType = tempData.length > 3000 ? 'line' : 'spline';

    return {
      time: { timezone: 'Asia/Yekaterinburg' },
      chart: { type: chartType, height: 320, zoomType: 'xy', animation: false, backgroundColor: '#fff' },
      title: { text: null },
      credits: { enabled: false },
      xAxis: {
        type: 'datetime', crosshair: true,
        dateTimeLabelFormats: {
          second: '%H:%M:%S', minute: '%H:%M', hour: '%H:%M',
          day: '%d.%m', week: '%d.%m', month: '%m.%Y', year: '%Y',
        },
        labels: { format: '{value:%H:%M}', style: { fontSize: '11px' } },
      },
      yAxis: {
        title: { text: '°C', style: { color: '#555' } }, min: 0,
        gridLineColor: '#e0e0e0', labels: { style: { fontSize: '11px' } },
      },
      tooltip: {
        shared: true, crosshairs: true, useHTML: true,
        formatter: makeTooltipFormatter(startTs),
        style: { fontSize: '12px' },
      },
      legend: { enabled: true, itemStyle: { fontSize: '12px', color: '#333' } },
      plotOptions: {
        series: { turboThreshold: 0, marker: { enabled: false }, animation: false, connectNulls: false },
      },
      exporting: { enabled: true, buttons: EXPORT_BUTTONS },
      series: [
        {
          name: 'Заданная',
          data: refData,
          color: '#1976d2',
          dashStyle: 'Dash',
          lineWidth: 2,
          tooltip: { valueSuffix: ' °C', valueDecimals: 1 },
          dataLabels: {
            enabled: true,
            allowOverlap: false,
            formatter() {
              if (this.y == null) return null;
              if (!labelIdx.has(this.point.index)) return null;
              return `${Math.round(this.y)} °C`;
            },
            align: 'left',
            x: 6,
            y: -4,
            style: {
              fontSize: '14px',
              fontWeight: '700',
              color: '#1976d2',
              textOutline: '2px white',
            },
          },
        },
        {
          name: 'Фактическая',
          data: actData,
          color: '#d29922',
          lineWidth: 2,
          tooltip: { valueSuffix: ' °C', valueDecimals: 1 },
        },
      ],
    };
  }, [tempData, startTs]);

  if (!options)
    return <Alert severity="info" sx={{ m: 1 }}>Температурные данные отпуска отсутствуют</Alert>;

  return (
    <HighchartsReact
      ref={chartRef}
      highcharts={Highcharts}
      options={options}
      containerProps={CHART_CONTAINER_PROPS}
    />
  );
});

// ---------------------------------------------------------------------------
// Основной компонент
// ---------------------------------------------------------------------------
const SheetCustomerReport = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const reportRef = useRef(null);

  const heatingChartRef = useRef(null);
  const temperingChartRef = useRef(null);

  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const furnaceKey   = searchParams.get('furnaceKey');
  const quenchingKey = searchParams.get('quenchingKey');
  const isPrint      = searchParams.get('print') === 'true';

  // ── useState ──────────────────────────────────────────────
  const [furnaceSession,   setFurnaceSession]   = useState(null);
  const [quenchingSession, setQuenchingSession] = useState(null);
  const [temperingData,    setTemperingData]    = useState(null);
  const [loadingTempering, setLoadingTempering] = useState(false);
  const [loading,          setLoading]          = useState(true);
  const [error,            setError]            = useState(null);

  // ── Загрузка сессий: сеттим каждую по мере готовности ────
  useEffect(() => {
    if (!furnaceKey && !quenchingKey) { setLoading(false); return; }
    let cancelled = false;
    let failed = 0;
    const total = (furnaceKey ? 1 : 0) + (quenchingKey ? 1 : 0);
    setLoading(true);
    setError(null);

    const onErr = (src) => (e) => {
      failed++;
      console.error(`[SheetReport] Ошибка загрузки ${src}:`, e);
    };

    const pf = furnaceKey
      ? furnaceApi.getSessionByKey(furnaceKey)
          .then(r => { if (!cancelled) setFurnaceSession(r.data ?? null); })
          .catch(onErr('нагрева'))
      : Promise.resolve();

    const pq = quenchingKey
      ? quenchingApi.getSessionByKey(quenchingKey)
          .then(r => { if (!cancelled) setQuenchingSession(r.data ?? null); })
          .catch(onErr('закалки'))
      : Promise.resolve();

    Promise.allSettled([pf, pq]).finally(() => {
      if (cancelled) return;
      setLoading(false);
      if (total > 0 && failed === total) setError('Ошибка загрузки данных');
    });

    return () => { cancelled = true; };
  }, [furnaceKey, quenchingKey]);

  const f = furnaceSession;
  const q = quenchingSession;

  // ── Нормализация ОДИН раз на сессию ───────────────────────
  const tempsZ1 = useMemo(() => normalizeKeys(safeJson(f?.tempsZ1)), [f]);
  const tempsZ2 = useMemo(() => normalizeKeys(safeJson(f?.tempsZ2)), [f]);
  const tempsZ3 = useMemo(() => normalizeKeys(safeJson(f?.tempsZ3)), [f]);
  const tempsZ4 = useMemo(() => normalizeKeys(safeJson(f?.tempsZ4)), [f]);

  // ⚡ стабильные zones + предпосчитанные timestamps
  const zones = useMemo(() => [
    { zKey: 'Z1', tempsObj: tempsZ1, timestamps: getTimestamps(tempsZ1), seriesDef: SERIES.Z1, refKey: REF_KEYS.Z1, color: ZONE_COLORS.Z1 },
    { zKey: 'Z2', tempsObj: tempsZ2, timestamps: getTimestamps(tempsZ2), seriesDef: SERIES.Z2, refKey: REF_KEYS.Z2, color: ZONE_COLORS.Z2 },
    { zKey: 'Z3', tempsObj: tempsZ3, timestamps: getTimestamps(tempsZ3), seriesDef: SERIES.Z3, refKey: REF_KEYS.Z3, color: ZONE_COLORS.Z3 },
    { zKey: 'Z4', tempsObj: tempsZ4, timestamps: getTimestamps(tempsZ4), seriesDef: SERIES.Z4, refKey: REF_KEYS.Z4, color: ZONE_COLORS.Z4 },
  ], [tempsZ1, tempsZ2, tempsZ3, tempsZ4]);

  const hasTemps = useMemo(() => zones.some(z => z.timestamps.length > 0), [zones]);

  // ── Идентификаторы листа (примитивы — стабильные депсы) ──
  const sheet     = f?.sheet ?? q?.sheet;
  const melt      = f?.melt ?? q?.melt;
  const partNo    = f?.partNo ?? q?.partNo;
  const pack      = f?.pack ?? q?.pack;
  const reheatNum = f?.reheatNum ?? q?.reheatNum ?? 0;

  // ── Загрузка данных отпуска: не перезапускается при приходе второй сессии ──
  useEffect(() => {
    if (!sheet || !melt || !partNo || !pack) {
      setTemperingData(null);
      return;
    }

    const controller = new AbortController();

    const loadTempering = async () => {
      setLoadingTempering(true);
      try {
        // 1. Ищем ключ кассеты
        const keyRes = await api.get(
          `/tempering/cassette-key-by-sheet?sheet=${encodeURIComponent(sheet)}&melt=${encodeURIComponent(melt)}&partNo=${encodeURIComponent(partNo)}&pack=${encodeURIComponent(pack)}&reheatNum=${reheatNum}`,
          { signal: controller.signal }
        );

        if (controller.signal.aborted) return;

        if (keyRes.data.cassetteBusinessKey) {
          // 2. Загружаем сессию отпуска (увеличенный таймаут 120с)
          const sessionRes = await api.get(
            `/tempering/session-by-key?key=${encodeURIComponent(keyRes.data.cassetteBusinessKey)}&coolingMinutes=60`,
            { signal: controller.signal, timeout: 120_000 }
          );
          if (!controller.signal.aborted) setTemperingData(sessionRes.data);
        } else {
          setTemperingData(null);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error('Ошибка поиска данных по отпуску:', err);
        if (err.code === 'ECONNABORTED') {
          setTemperingData({ error: 'Превышено время ожидания данных отпуска' });
        } else if (err.response?.status === 408 || err.response?.status === 504) {
          setTemperingData({ error: 'Сервер не успел подготовить данные отпуска' });
        } else if (err.response?.status === 404) {
          setTemperingData(null); // Лист не в отпуске — нормально
        } else {
          setTemperingData({ error: 'Не удалось загрузить данные отпуска' });
        }
      } finally {
        if (!controller.signal.aborted) setLoadingTempering(false);
      }
    };

    loadTempering();
    return () => { controller.abort(); };
  }, [sheet, melt, partNo, pack, reheatNum]);

  const meta = useMemo(() => ({
    sheet: f?.sheet ?? q?.sheet ?? furnaceKey,
    slab: f?.slab ?? q?.slab,
    melt: f?.melt ?? q?.melt,
    partNo: f?.partNo ?? q?.partNo,
    pack: f?.pack ?? q?.pack,
    reheatNum: f?.reheatNum ?? q?.reheatNum ?? 0,
    alloyCodeText: f?.alloyCodeText ?? q?.alloyCodeText ?? f?.alloyCode ?? q?.alloyCode,
    thickness: f?.thickness ?? q?.thickness,
  }), [f, q, furnaceKey]);

  // Нагрев: отсчёт от входа листа в печь нагрева
  const heatingStartTs = f?.enteredAt ? new Date(f.enteredAt).getTime() : null;
  // Отпуск: отсчёт от загрузки кассеты/листа в печь отпуска
  const temperingStartTs = temperingData?.session?.loadedAt
    ? new Date(temperingData.session.loadedAt).getTime()
    : null;

  // ── Автопечать: ждём и отпуск тоже ────────────────────────
  useEffect(() => {
    if (isPrint && !loading && !loadingTempering && (furnaceSession || quenchingSession)) {
      const timer = setTimeout(() => window.print(), 800);
      return () => clearTimeout(timer);
    }
  }, [isPrint, loading, loadingTempering, furnaceSession, quenchingSession]);

  // ── Early returns (после всех хуков) ──────────────────────
  if (loading && !f && !q) {
    return (
      <Box sx={{ p: 5, textAlign: 'center' }}>
        <CircularProgress />
        <Typography variant="body2" color="text.secondary" mt={2}>Загрузка отчёта...</Typography>
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>
        <Button startIcon={<ArrowBack />} onClick={() => navigate(-1)}>Назад</Button>
      </Box>
    );
  }

  if (!f && !q) {
    return <Alert severity="warning" sx={{ m: 3 }}>Данные для листа №{furnaceKey} не найдены</Alert>;
  }

  return (
    <>
      <PrintStyles />
      <Box ref={reportRef} className="report-container" sx={{ p: 3 }}>
        {/* ── Кнопки (скрываются при печати) ── */}
        <Stack direction="row" spacing={2} mb={2} className="no-print">
            <Button
                variant="contained"
                disabled={loadingTempering}
                onClick={async () => {
                    await generateSheetPdf({
                        meta,
                        furnaceSession: f,
                        quenchingSession: q,
                        temperingData,
                        heatingChartRef,
                        temperingChartRef,
                    });
                }}
            >
                PDF
            </Button>
            <Button
                variant="outlined"
                startIcon={<Print />}
                onClick={() => window.print()}
            >
                Печать
            </Button>
            <Button
                variant="outlined"
                color="warning"
                startIcon={<EditIcon />}
                onClick={() => navigate(
                    `/sheet-edit?furnaceKey=${encodeURIComponent(furnaceKey ?? '')}&quenchingKey=${encodeURIComponent(quenchingKey ?? '')}`
                )}
            >
                Редактировать
            </Button>
        </Stack>

        {/* ══════════════════════════════════════════════
            СТРАНИЦА 1: Шапка + Нагрев
        ══════════════════════════════════════════════ */}
        <Box className="page-heating">
          {/* Шапка */}
          <Paper sx={{ p: 2.5, mb: 2 }}>
            <Stack direction="row" alignItems="center" spacing={1} mb={2} flexWrap="wrap">
              <Typography variant="h5" fontWeight={700}>
                Отчёт о листе №{meta.sheet}
              </Typography>
              {f?.hadAlarm && <Chip label="АВАРИЯ (нагрев)" color="error" size="small" />}
              {q?.hadAlarm && <Chip label="АВАРИЯ (закалка)" color="error" size="small" />}
            </Stack>

            <Grid container spacing={1.5} sx={{ mb: 2 }}>
              {[
                { label: 'Лист', value: meta.sheet },
                { label: 'Сляб', value: meta.slab ?? '—' },
                { label: 'Плавка', value: meta.melt ?? '—' },
                { label: 'Партия', value: meta.partNo ?? '—' },
                { label: 'Пачка', value: meta.pack ?? '—' },
                { label: 'Марка стали', value: meta.alloyCodeText ?? '—' },
                { label: 'Толщина', value: meta.thickness != null ? `${Number(meta.thickness).toFixed(1)} мм` : '—' },
              ].map(({ label, value }) => (
                <Grid item xs={6} sm={4} md={3} lg={2} key={label}>
                  <Box>
                    <Typography variant="caption" color="text.secondary">{label}</Typography>
                    <Typography variant="body2" fontWeight={600} sx={{ fontFamily: 'monospace' }}>
                      {value}
                    </Typography>
                  </Box>
                </Grid>
              ))}
            </Grid>

            <Divider sx={{ my: 1.5 }} />

            <Grid container spacing={1.5}>
              <Grid item xs={12} sm={6} md={3}>
                <Typography variant="caption" color="text.secondary">Вход в печь</Typography>
                <Typography variant="body2" fontWeight={600}>{fmtDate(f?.enteredAt)}</Typography>
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <Typography variant="caption" color="text.secondary">Выход из печи</Typography>
                <Typography variant="body2" fontWeight={600}>{fmtDate(f?.exitedAt)}</Typography>
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <Typography variant="caption" color="text.secondary">Время нагрева</Typography>
                <Typography variant="body2" fontWeight={700} color="warning.dark">
                  {fmtMin(f?.totalMin)}
                </Typography>
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <Typography variant="caption" color="text.secondary">Время закалки</Typography>
                <Typography variant="body2" fontWeight={700} color="info.dark">
                  {fmtSec(q?.totalSec)}
                </Typography>
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <Typography variant="caption" color="text.secondary">Давление воды в коллекторе закалочной машины</Typography>
                <Typography variant="body2" fontWeight={700} color="info.dark">
                  {fmtVal((((q?.pressTopZak) + (q?.pressBotZak)) / 2), 2, 'бар')}
                </Typography>
              </Grid>
              <Grid item xs={12} sm={6} md={3}>
                <Typography variant="caption" color="text.secondary">Температура закалочной жидкости</Typography>
                <Typography variant="body2" fontWeight={700} color="info.dark">
                  {fmtTemp(q?.tempHaccum)}
                </Typography>
              </Grid>
            </Grid>
          </Paper>

          {/* График нагрева */}
          <Paper sx={{ p: 0, overflow: 'hidden' }}>
            <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
              <Typography variant="subtitle2" fontWeight={600}>
                Нагрев — сводный график по зонам
              </Typography>
            </Box>
            <Box sx={{ p: 1 }} className="chart-container">
              {hasTemps ? (
                <HeatingCombinedChart zones={zones} chartRef={heatingChartRef} startTs={heatingStartTs} />
              ) : (
                <Alert severity="info">Температурные данные нагрева отсутствуют</Alert>
              )}
            </Box>
          </Paper>
        </Box>

        {/* ══════════════════════════════════════════════
            СТРАНИЦА 2: Отпуск (виден и во время загрузки)
        ══════════════════════════════════════════════ */}
        {(loadingTempering || temperingData) && (
          <Box className="page-tempering">
            <Paper sx={{ p: 2.5, minHeight: 200 }}>
              <Typography variant="h5" fontWeight={700} mb={2}>
                Отпуск
              </Typography>

              {loadingTempering ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 4, justifyContent: 'center' }}>
                  <CircularProgress size={24} />
                  <Typography variant="body2" color="text.secondary">
                    Загрузка данных отпуска...
                  </Typography>
                </Box>
              ) : temperingData?.error ? (
                <Alert severity="warning" sx={{ mb: 2 }}>
                  {temperingData.error}
                </Alert>
              ) : temperingData?.session ? (
                <>
                  <Grid container spacing={1.5} sx={{ mb: 2 }}>
                    <Grid item xs={6} sm={4} md={2}>
                      <Typography variant="caption" color="text.secondary">Печь</Typography>
                      <Typography variant="body2" fontWeight={600}>
                        №{temperingData.session.furnaceNumber ?? '—'}
                      </Typography>
                    </Grid>
                    <Grid item xs={6} sm={4} md={2}>
                      <Typography variant="caption" color="text.secondary">Загрузка</Typography>
                      <Typography variant="body2" fontWeight={600}>
                        {fmtDate(temperingData.session.loadedAt)}
                      </Typography>
                    </Grid>
                    <Grid item xs={6} sm={4} md={2}>
                      <Typography variant="caption" color="text.secondary">Выгрузка</Typography>
                      <Typography variant="body2" fontWeight={600}>
                        {fmtDate(temperingData.session.unloadedAt)}
                      </Typography>
                    </Grid>
                    <Grid item xs={6} sm={4} md={2}>
                      <Typography variant="caption" color="text.secondary">Время в печи</Typography>
                      <Typography variant="body2" fontWeight={700} color="warning.dark">
                        {fmtMin(temperingData.session.act_time_total)}
                      </Typography>
                    </Grid>
                    <Grid item xs={6} sm={4} md={2}>
                      <Typography variant="caption" color="text.secondary">Температура</Typography>
                      <Typography variant="body2" fontWeight={700} color="primary">
                        {fmtTemp(temperingData.session.tempRef)}
                      </Typography>
                    </Grid>
                  </Grid>
                  <Box className="chart-container">
                    <TemperingChart
                      tempData={temperingData.tempData}
                      chartRef={temperingChartRef}
                      startTs={temperingStartTs}
                    />
                  </Box>
                </>
              ) : !loading && (f || q) ? (
                <Alert severity="info">
                  Данные отпуска для этого листа не найдены (лист ещё не прошёл отпуск или не найден в кассете)
                </Alert>
              ) : null}
            </Paper>
          </Box>
        )}

        {/* Футер (скрывается при печати — он уже в PDF) */}
        <Typography
          variant="caption"
          color="text.disabled"
          display="block"
          textAlign="right"
          mt={3}
          className="no-print"
        >
          Отчёт сформирован: {fmtDate(new Date())} | Лист: {meta.sheet}
        </Typography>
      </Box>
    </>
  );
};

export default SheetCustomerReport;