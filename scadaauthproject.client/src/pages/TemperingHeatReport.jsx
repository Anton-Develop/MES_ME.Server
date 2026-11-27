// src/pages/TemperingHeatReport.jsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box, Grid, Typography, Stack, Chip, Button,
  CircularProgress, Divider, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, TextField, MenuItem,
  Alert, IconButton, Tooltip, LinearProgress,
} from '@mui/material';
import {
  Download as DownloadIcon,
  Close as CloseIcon,
  ShowChart as ChartIcon,
  GridOn as TableIcon,
  Warning as WarnIcon,
  LocalFireDepartment as FireIcon,
} from '@mui/icons-material';
import Highcharts from 'highcharts';
import HighchartsReact from 'highcharts-react-official';
import 'highcharts/modules/exporting';
import 'highcharts/modules/offline-exporting';
import jsPDF from 'jspdf';
//import html2canvas from 'html2canvas';
import { furnaceApi } from '../api/furnaceApi';
// ✅ Передаём jsPDF в Highcharts для офлайн-экспорта PDF
//if (typeof window !== 'undefined') {
//  window.jsPDF = jsPDF;}
// ---------------------------------------------------------------------------
// Константы и утилиты
// ---------------------------------------------------------------------------
const BG = '#0d1117';
const SURFACE = '#161b22';
const BORDER = '#21262d';
const MUTED = '#8b949e';
const PRIMARY = '#58a6ff';
const TTTT = '#87eb16';
const SUCCESS = '#3fb950';
const WARNING = '#d29922';
const DANGER = '#f85149';
const ACCENT = '#f0883e';

const fmtTemp = (v) => v != null ? `${Number(v).toFixed(1)} °C` : '—';
const fmtMin = (v) => v != null ? `${Number(v).toFixed(0)} мин` : '—';
const fmtDt = (v) => v
  ? new Date(v).toLocaleString('ru-RU', {
      day: '2-digit', month: '2-digit', year: '2-digit',
      hour: '2-digit', minute: '2-digit',
    })
  : '—';

const toIso = (s) => {
  try { return new Date(s).toISOString(); }
  catch { return s; }
};

// ---------------------------------------------------------------------------
// ⭐ Расчёт средней температуры ЗА ПЕРИОД ВЫДЕРЖКИ
// ---------------------------------------------------------------------------
function calcHoldAvgTemp(details, targetTemp) {
  if (!details?.length) return null;

  let target = targetTemp;
  if (target == null || target <= 0) {
    const refs = details.map(d => d.tempRef).filter(v => v != null && v > 0);
    if (!refs.length) return null;
    target = Math.max(...refs);
  }

  const tolerance = 2;

  const holdPoints = details.filter(d =>
    d.tempRef != null &&
    Math.abs(d.tempRef - target) <= tolerance &&
    d.tempAct != null
  );

  if (!holdPoints.length) return null;

  const sum = holdPoints.reduce((acc, d) => acc + d.tempAct, 0);
  return sum / holdPoints.length;
}

// ---------------------------------------------------------------------------
function Metric({ label, value, color, mono = true }) {
  return (
    <Box>
      <Typography sx={{ fontSize: '0.65rem', color: MUTED, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
        {label}
      </Typography>
      <Typography sx={{
        fontFamily: mono ? '"JetBrains Mono", "Fira Code", monospace' : 'inherit',
        fontSize: '0.9rem',
        fontWeight: 600,
        color: color ?? '#e6edf3',
        lineHeight: 1.3,
      }}>
        {value ?? '—'}
      </Typography>
    </Box>
  );
}

// ---------------------------------------------------------------------------
function SessionRow({ session, selected, onClick }) {
  const isDouble = session.cass1No > 0;
  const cassette = isDouble
    ? `К: ${session.cass1No} / ${session.cass2No}`
    : session.cassetteNo ? `К: ${session.cassetteNo}` : '';
  const overTemp = session.tempMax > (session.targetTemp ?? 999);
  const pct = session.targetTime && session.durationMin
    ? Math.min((session.durationMin / session.targetTime) * 100, 100)
    : null;

  return (
    <Box
      onClick={() => onClick(session.id)}
      sx={{
        display: 'flex', alignItems: 'stretch',
        mb: '1px', cursor: 'pointer',
        borderLeft: `3px solid ${selected ? PRIMARY : 'transparent'}`,
        bgcolor: selected ? 'rgba(88,166,255,0.06)' : 'transparent',
        '&:hover': { bgcolor: 'rgba(88,166,255,0.04)', borderLeftColor: selected ? PRIMARY : 'rgba(88,166,255,0.4)' },
        transition: 'all 0.12s',
      }}
    >
      <Box sx={{ flex: 1, px: 1.5, py: 1 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center" mb={0.3}>
          <Typography sx={{
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: '0.78rem', color: PRIMARY, fontWeight: 500,
          }}>
            {fmtDt(session.startedAt)}
          </Typography>
          <Stack direction="row" spacing={0.8} alignItems="center">
            {session.hadFault && (
              <WarnIcon sx={{ fontSize: 13, color: DANGER }} />
            )}
            <Typography sx={{
              fontFamily: 'monospace', fontSize: '0.75rem',
              color: overTemp ? WARNING : SUCCESS,
            }}>
              {fmtTemp(session.tempMax)}
            </Typography>
            <Box sx={{
              px: 0.8, py: 0.1,
              border: `1px solid ${BORDER}`,
              borderRadius: '3px',
              fontSize: '0.68rem',
              fontFamily: 'monospace',
              color: MUTED,
              lineHeight: 1.6,
            }}>
              {fmtMin(session.durationMin)}
            </Box>
          </Stack>
        </Stack>

        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography sx={{ fontSize: '0.68rem', color: MUTED }}>
            {cassette || 'нет кассеты'}
            {session.targetTemp ? ` · Цель: ${fmtTemp(session.targetTemp)}` : ''}
          </Typography>
          <Typography sx={{ fontSize: '0.68rem', color: MUTED, fontFamily: 'monospace' }}>
            ∅ {fmtTemp(session.tempAvg)}
          </Typography>
        </Stack>

        {pct != null && (
          <LinearProgress
            variant="determinate"
            value={pct}
            sx={{
              mt: 0.6, height: 2, borderRadius: 1,
              bgcolor: 'rgba(255,255,255,0.05)',
              '& .MuiLinearProgress-bar': {
                bgcolor: pct > 95 ? SUCCESS : PRIMARY,
              },
            }}
          />
        )}
      </Box>
    </Box>
  );
}

// ---------------------------------------------------------------------------
function buildChartOptions(details, targetTemp, endedAt, session) {
  if (!details?.length) return null;
  
  const ts = details.map(d => new Date(d.time).getTime() + 5 * 60 * 60 * 1000);
  const maxT = Math.max(...details.map(d => d.tempAct ?? 0));
  const yMax = Math.max(maxT * 1.05, (targetTemp ?? 0) * 1.05, 50);

  // ✅ Вертикальная линия окончания цикла
  const endLine = endedAt ? [{
    value: new Date(endedAt).getTime() + 5 * 60 * 60 * 1000,
    color: DANGER,
    dashStyle: 'LongDashDot',
    width: 1.5,
    zIndex: 4,
    label: {
      text: 'Конец цикла',
      style: { color: DANGER, fontSize: '9px', fontWeight: 'bold' },
      align: 'left',
      x: 4, y: 12,
    },
  }] : [];

  // ✅ Светлая тема ТОЛЬКО для экспорта
  const lightExportTheme = {
    chart: {
      backgroundColor: '#ffffff',
      style: { fontFamily: 'Arial, sans-serif' },
    },
    title: {
      text: `Печь №${session?.furnaceNo} · ${fmtDt(session?.startedAt)}`,
      style: { color: '#000000', fontSize: '14px', fontWeight: 'bold' },
      align: 'left',
      x: 20,
    },
    xAxis: {
      lineColor: '#333333',
      tickColor: '#333333',
      gridLineColor: 'rgba(0,0,0,0.08)',
      labels: { style: { color: '#333333', fontSize: '11px' } },
      plotLines: endLine.map(pl => ({
        ...pl,
        color: '#c0392b',
        label: { ...pl.label, style: { color: '#c0392b', fontSize: '10px', fontWeight: 'bold' } },
      })),
    },
    yAxis: [
      {
        gridLineColor: 'rgba(0,0,0,0.08)',
        labels: { style: { color: '#333333', fontSize: '11px' } },
        title: { style: { color: '#333333' } },
      },
      {
        labels: { style: { color: '#333333', fontSize: '11px' } },
        title: { style: { color: '#333333' } },
      },
    ],
    legend: {
      itemStyle: { color: '#333333', fontSize: '11px' },
      itemHoverStyle: { color: '#000000' },
    },
    tooltip: {
      backgroundColor: '#ffffff',
      borderColor: '#cccccc',
      style: { color: '#000000', fontSize: '11px' },
    },
    plotOptions: {
      series: {
        dataLabels: { style: { color: '#000000' } },
      },
    },
    credits: {
      style: { color: '#999999' },
    },
  };

  return {
    chart: {
      type: 'line', height: 550, animation: false,
      backgroundColor: SURFACE,
      style: { fontFamily: '"JetBrains Mono", "Fira Code", monospace' },
      zoomType: 'x',
      marginRight: 60,
    },
    title: { text: null },
    credits: { enabled: false },
    xAxis: {
      type: 'datetime',
      labels: { format: '{value:%H:%M}', style: { color: MUTED, fontSize: '10px' } },
      gridLineColor: 'rgba(255,255,255,0.04)',
      lineColor: BORDER, tickColor: BORDER,
      crosshair: { color: 'rgba(88,166,255,0.3)', width: 1 },
      plotLines: endLine,
    },
    yAxis: [
      {
        title: { text: '°C', style: { color: MUTED }, rotation: 0, margin: 8 },
        gridLineColor: 'rgba(255,255,255,0.05)',
        labels: { style: { color: MUTED, fontSize: '10px' } },
        min: 0, max: yMax,
      },
      {
        title: { text: '%', style: { color: MUTED }, rotation: 0, margin: 8 },
        labels: { format: '{value}%', style: { color: MUTED, fontSize: '10px' } },
        opposite: true,
        min: 0, max: 100,
        gridLineWidth: 0,
      },
    ],
    tooltip: {
      shared: true,
      backgroundColor: '#1c2128',
      borderColor: BORDER,
      borderRadius: 6,
      padding: 10,
      style: { color: '#e6edf3', fontSize: '11px' },
      xDateFormat: '%d.%m.%Y %H:%M',
    },
    legend: {
      enabled: true,
      itemStyle: { color: MUTED, fontSize: '10px', fontWeight: 'normal' },
      itemHoverStyle: { color: '#e6edf3' },
    },
    plotOptions: {
      series: {
        boostThreshold: 200, turboThreshold: 0,
        animation: false, marker: { enabled: false },
        connectNulls: false, step: 'start',
      },
    },
    boost: { enabled: true, useGPUTranslations: true, seriesThreshold: 1 },
    exporting: {
      enabled: true,
      sourceWidth: 1400,
      sourceHeight: 600,
      scale: 2,
      
      fallbackToExportServer: false,
      chartOptions: lightExportTheme,
      buttons: {
        contextButton: {
          menuItems: [
            {
              textKey: 'downloadPNG', text: 'Скачать PNG',
              onclick() { this.exportChart({ type: 'image/png' }); }, // тоже уважает visible серий
            },
            {
              textKey: 'downloadPDF', text: 'Скачать PDF',
              onclick() {
                exportReportPdf(this, lightExportTheme, { session, targetTemp, details })
                  .catch(err => { console.error('PDF export error:', err); alert('Ошибка экспорта PDF: ' + err.message); });
              },
            },
            'separator',
            {
              textKey: 'printChart', text: 'Печать',
              onclick() {
                printReport(this, lightExportTheme, { session, targetTemp, details })
                  .catch(err => { console.error('Print error:', err); alert('Ошибка печати: ' + err.message); });
              },
            },
            'separator',
            {
              text: '[] Полный экран',
              onclick() {
                const container = this.container.closest('.highcharts-container')?.parentElement;
                if (!container) return;
                if (!document.fullscreenElement) container.requestFullscreen?.();
                else document.exitFullscreen?.();
              },
            },
          ],
        },
      },
    },
    series: [
      {
        name: 'T факт', yAxis: 0,
        color: ACCENT, lineWidth: 2,
        data: ts.map((t, i) => [t, details[i].tempAct ?? null]),
        tooltip: { valueSuffix: ' °C', valueDecimals: 1 },
      },
      {
        name: 'T задание', yAxis: 0,
        color: PRIMARY, lineWidth: 2, dashStyle: 'ShortDash',
        data: ts.map((t, i) => [t, details[i].tempRef ?? null]),
        tooltip: { valueSuffix: ' °C', valueDecimals: 1 },
      },
      {
        name: 'Цель ', yAxis: 0,
        color: TTTT, lineWidth: 1.8, dashStyle: 'ShortDash',
        step: 'start',
        data: ts.map((t, i) => [t, details[i].pointRef ?? null]),
        tooltip: { valueSuffix: ' °C', valueDecimals: 1 },
      },
      {
        name: 'T1', yAxis: 0,
        color: SUCCESS, lineWidth: 1, opacity: 0.8,
        data: ts.map((t, i) => [t, details[i].t1 ?? null]),
        tooltip: { valueSuffix: ' °C', valueDecimals: 1 },
      },
      {
        name: 'T2', yAxis: 0,
        color: '#79c0ff', lineWidth: 1, opacity: 0.8,
        data: ts.map((t, i) => [t, details[i].t2 ?? null]),
        tooltip: { valueSuffix: ' °C', valueDecimals: 1 },
      },
      {
        name: 'Прогресс', yAxis: 1,
        color: '#30363d', lineWidth: 1.5,
        data: ts.map((t, i) => {
          const d = details[i];
          if (!d.actTimeTotal || !d.timeProcSet) return [t, null];
          return [t, Math.min((d.actTimeTotal / d.timeProcSet) * 100, 100)];
        }),
        tooltip: { valueSuffix: '%', valueDecimals: 0 },
      },
    ],
  };
}

// ---------------------------------------------------------------------------
function getActualTargetTemp(details) {
  if (!details?.length) return null;
  const refs = details
    .filter(d => d.pointRef != null && d.pointRef > 0)
    .map(d => d.pointRef);
  return refs.length > 0 ? refs[refs.length - 1] : null;
}

// ---------------------------------------------------------------------------
// 📄 Единый экспорт: PDF и печать из одного снимка.
// A4 альбом, фиксированная раскладка, только ВИДИМЫЕ серии.
// ---------------------------------------------------------------------------
const PAGE = {
  w: 297, h: 210,      // A4 landscape, мм
  margin: 10,
  headerH: 16,
  headerGap: 3,
  footerH: 8,
  pxPerMm: 8,          // ~203 dpi, хватает для чёткой печати
};

function svgToImage(svg) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось растеризовать SVG графика')); };
    img.src = url;
  });
}
// Универсальное получение SVG для экспорта: Highcharts 12+ и ≤ 11
function getExportSvg(chart, chartOptions) {
  // Highcharts ≥ 12: класс Exporting на chart.exporting
  if (chart.exporting && typeof chart.exporting.getSVG === 'function') {
    return chart.exporting.getSVG(chartOptions);
  }
  // Highcharts ≤ 11: метод прямо на графике
  if (typeof chart.getSVG === 'function') {
    return chart.getSVG(chartOptions);
  }
  throw new Error('Модуль exporting не инициализирован у этого экземпляра Highcharts');
}
async function renderReportPage(chart, exportTheme, { session, targetTemp, details }) {
  const px = (mm) => Math.round(mm * PAGE.pxPerMm);
  const chartWmm = PAGE.w - 2 * PAGE.margin;                                        // 277
  const chartHmm = PAGE.h - 2 * PAGE.margin - PAGE.headerH - PAGE.headerGap - PAGE.footerH; // 163
  const chartWpx = px(chartWmm);
  const chartHpx = px(chartHmm);

  // ✅ getSVGForExport переносит visible каждой серии из живого графика:
  // отключённые оператором серии в снимок НЕ попадают.
  const svg = await getExportSvg(
      chart,
      Highcharts.merge(exportTheme, {
        chart: { width: chartWpx, height: chartHpx, animation: false },
        title: { text: null },              // заголовок рисуем сами на листе
        exporting: { enabled: false },
        boost: { enabled: false },          // страховка: экспорт без GPU-буста
        plotOptions: { series: { boostThreshold: 0, animation: false } },
      })
    );

  const img = await svgToImage(svg);

  const canvas = document.createElement('canvas');
  canvas.width = px(PAGE.w);
  canvas.height = px(PAGE.h);
  const ctx = canvas.getContext('2d');
  const left = px(PAGE.margin);
  const right = canvas.width - left;

  // Лист
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Шапка
  ctx.textAlign = 'left';
  ctx.fillStyle = '#000000';
  ctx.font = `bold ${px(4.2)}px Arial`;
  ctx.fillText(`Отчёт по отпуску · Печь №${session?.furnaceNo ?? '—'}`, left, px(PAGE.margin + 4.5));

  ctx.fillStyle = '#555555';
  ctx.font = `${px(2.6)}px Arial`;
  const period = `${fmtDt(session?.startedAt)}${session?.endedAt ? ' — ' + fmtDt(session.endedAt) : ''}`;
  const dur = session?.durationMin != null ? ` · Длительность: ${fmtMin(session.durationMin)}` : '';
  ctx.fillText(`Цикл: ${period}${dur}`, left, px(PAGE.margin + 9.5));

  ctx.textAlign = 'right';
  if (targetTemp != null) {
    ctx.fillText(`Целевая T: ${fmtTemp(targetTemp)}`, right, px(PAGE.margin + 4.5));
  }
  const holdAvg = calcHoldAvgTemp(details, targetTemp);
  if (holdAvg != null) {
    ctx.fillText(`Средняя за выдержку: ${fmtTemp(holdAvg)}`, right, px(PAGE.margin + 9.5));
  }

  // Разделитель шапки
  const sepY = px(PAGE.margin + PAGE.headerH);
  ctx.strokeStyle = '#333333';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(left, sepY);
  ctx.lineTo(right, sepY);
  ctx.stroke();

  // График — ровно в отведённую область, пропорции зафиксированы размерами снимка
  ctx.drawImage(img, left, px(PAGE.margin + PAGE.headerH + PAGE.headerGap), chartWpx, chartHpx);

  // Подвал
  ctx.fillStyle = '#777777';
  ctx.font = `${px(2.4)}px Arial`;
  const baseY = canvas.height - px(PAGE.margin) - px(1);
  ctx.textAlign = 'left';
  ctx.fillText(`Сформировано: ${new Date().toLocaleString('ru-RU')}`, left, baseY);
  ctx.textAlign = 'right';
  ctx.fillText('Страница 1 / 1', right, baseY);

  return canvas.toDataURL('image/png');
}

async function exportReportPdf(chart, exportTheme, meta) {
  const dataUrl = await renderReportPage(chart, exportTheme, meta);
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  pdf.addImage(dataUrl, 'PNG', 0, 0, PAGE.w, PAGE.h, undefined, 'FAST');
  const dateStr = meta.session?.startedAt?.slice(0, 10) || 'report';
  pdf.save(`Отпуск_Печь${meta.session?.furnaceNo ?? ''}_${dateStr}.pdf`);
}

async function printReport(chart, exportTheme, meta) {
  const dataUrl = await renderReportPage(chart, exportTheme, meta);

  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: A4 landscape; margin: 0; }
    html, body { margin: 0; padding: 0; }
    img { display: block; width: 297mm; height: 210mm; }
  </style></head><body><img src="${dataUrl}"></body></html>`);
  doc.close();

  const cleanup = () => { if (iframe.parentNode) iframe.parentNode.removeChild(iframe); };
  const doPrint = () => {
    iframe.contentWindow.addEventListener('afterprint', cleanup, { once: true });
    setTimeout(cleanup, 60000); // страховка, если afterprint не сработает
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  };

  const img = doc.querySelector('img');
  if (img.complete && img.naturalWidth > 0) doPrint();
  else { img.onload = doPrint; img.onerror = cleanup; }
}

// ---------------------------------------------------------------------------
function SessionDetail({ session, details, loading, onClose, furnaceNo, onLoadDetails }) {
  const [view, setView] = useState('chart');
  const [coolingMin, setCoolingMin] = useState(0);

  const actualTargetTemp = useMemo(
    () => getActualTargetTemp(details),
    [details]
  );

  const chartOpts = useMemo(
    () => buildChartOptions(details, actualTargetTemp, session?.endedAt, session),
    [details, actualTargetTemp, session?.endedAt, session]
  );

  const holdAvg = useMemo(
    () => calcHoldAvgTemp(details, actualTargetTemp),
    [details, actualTargetTemp]
  );

  const exportCsv = () => {
    if (!details.length) return;
    const keys = Object.keys(details[0]);
    const csv = [keys.join(','), ...details.map(r => keys.map(k => r[k] ?? '').join(','))].join('\n');
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' })),
      download: `tempering_f${furnaceNo}_${session?.startedAt?.slice(0, 10)}.csv`,
    });
    a.click();
  };

   
    useEffect(() => {
      const style = document.createElement('style');
      style.textContent = `
        :fullscreen { background: #161b22; }
        :fullscreen .highcharts-react-container,
        :fullscreen .highcharts-container { width: 100vw !important; height: 100vh !important; }
      `;
      document.head.appendChild(style);
      return () => document.head.removeChild(style);
    }, []);

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 2, py: 1.5, borderBottom: `1px solid ${BORDER}` }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <FireIcon sx={{ fontSize: 16, color: ACCENT }} />
          <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, color: '#e6edf3' }}>
            Цикл от {fmtDt(session?.startedAt)}
          </Typography>
          {session?.hadFault && (
            <Chip
              icon={<WarnIcon sx={{ fontSize: '12px !important' }} />}
              label="Была авария"
              size="small"
              sx={{ bgcolor: 'rgba(248,81,73,0.15)', color: DANGER, border: `1px solid ${DANGER}`, height: 20, fontSize: '0.65rem' }}
            />
          )}
        </Stack>
        <Stack direction="row" spacing={0.5}>
          <Tooltip title="Скачать CSV">
            <IconButton size="small" onClick={exportCsv} disabled={!details.length} sx={{ color: MUTED, '&:hover': { color: PRIMARY } }}>
              <DownloadIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          <IconButton size="small" onClick={onClose} sx={{ color: MUTED, '&:hover': { color: '#e6edf3' } }}>
            <CloseIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Stack>
      </Stack>

      <Box sx={{ px: 2, py: 1.5, borderBottom: `1px solid ${BORDER}` }}>
        <Grid container spacing={2}>
          {[
            { label: 'Начало', value: fmtDt(session?.startedAt) },
            { label: 'Конец', value: fmtDt(session?.endedAt) },
            { label: 'Длительность', value: fmtMin(session?.durationMin) },
            { label: 'Целевая T ', value: fmtTemp(actualTargetTemp ?? session?.targetTemp), color: PRIMARY },
            { label: 'Уст. время', value: fmtMin(session?.targetTime) },
            { label: 'T средняя (выдержка)', value: fmtTemp(holdAvg ?? session?.tempAvg) },
            { label: 'T минимум', value: fmtTemp(session?.tempMin) },
            { label: 'T максимум', value: fmtTemp(session?.tempMax), color: ACCENT },
            { label: 'Номер печи', value: session?.furnaceNo, color: ACCENT },
          ].map(({ label, value, color }) => (
            <Grid item key={label}>
              <Metric label={label} value={value} color={color} />
            </Grid>
          ))}
        </Grid>
      </Box>

      <Stack direction="row" spacing={0} sx={{ px: 2, pt: 1.5, pb: 1 }} alignItems="center">
        {[
          { id: 'chart', icon: <ChartIcon sx={{ fontSize: 14 }} />, label: 'График' },
          { id: 'table', icon: <TableIcon sx={{ fontSize: 14 }} />, label: 'Таблица' },
        ].map(({ id, icon, label }) => (
          <Button
            key={id}
            size="small"
            startIcon={icon}
            onClick={() => setView(id)}
            sx={{
              mr: 0.5,
              fontSize: '0.72rem',
              color: view === id ? PRIMARY : MUTED,
              bgcolor: view === id ? 'rgba(88,166,255,0.1)' : 'transparent',
              border: `1px solid ${view === id ? PRIMARY : BORDER}`,
              borderRadius: '4px',
              textTransform: 'none',
              minWidth: 0, px: 1.2, py: 0.4,
              '&:hover': { bgcolor: 'rgba(88,166,255,0.08)' },
            }}
          >
            {label}
          </Button>
        ))}

        <Divider orientation="vertical" flexItem sx={{ mx: 1, borderColor: BORDER }} />
        <Typography sx={{ fontSize: '0.7rem', color: MUTED, mr: 0.5 }}>Остывание:</Typography>
        {[0, 30, 60, 120].map(min => (
          <Button
            key={min}
            size="small"
            onClick={() => {
              setCoolingMin(min);
              onLoadDetails?.(session.id, min);
            }}
            sx={{
              mr: 0.3,
              fontSize: '0.68rem',
              color: coolingMin === min ? SUCCESS : MUTED,
              bgcolor: coolingMin === min ? 'rgba(63,185,80,0.12)' : 'transparent',
              border: `1px solid ${coolingMin === min ? SUCCESS : BORDER}`,
              borderRadius: '4px',
              textTransform: 'none',
              minWidth: 0, px: 0.8, py: 0.3,
              '&:hover': { bgcolor: 'rgba(63,185,80,0.08)' },
            }}
          >
            {min === 0 ? '—' : `+${min}м`}
          </Button>
        ))}
      </Stack>

      <Box sx={{ flex: 1, overflow: 'auto', px: view === 'chart' ? 1 : 0, pb: 2 }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', pt: 6 }}>
            <CircularProgress size={28} sx={{ color: PRIMARY }} />
          </Box>
        ) : view === 'chart' ? (
          chartOpts
            ? <HighchartsReact highcharts={Highcharts} options={chartOpts} />
            : <Typography sx={{ color: MUTED, textAlign: 'center', pt: 6 }}>Нет данных</Typography>
        ) : (
          <TableContainer>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  {['Время', 'T факт', 'T цель', 'T1', 'T2', 'До конца', 'Прогресс'].map(h => (
                    <TableCell key={h} sx={{ bgcolor: '#161b22', color: MUTED, fontSize: '0.68rem', py: 0.8, borderBottom: `1px solid ${BORDER}` }}>
                      {h}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {details.map((row, idx) => {
                  const pct = row.actTimeTotal && row.timeProcSet
                    ? ((row.actTimeTotal / row.timeProcSet) * 100).toFixed(0)
                    : '—';
                  return (
                    <TableRow key={idx} sx={{ '&:hover': { bgcolor: 'rgba(88,166,255,0.04)' } }}>
                      <TableCell sx={{ color: MUTED, fontSize: '0.68rem', fontFamily: 'monospace', py: 0.5, borderBottom: `1px solid ${BORDER}` }}>
                        {new Date(new Date(row.time).getTime() + 5 * 60 * 60 * 1000).toLocaleTimeString('ru-RU')}
                      </TableCell>
                      <TableCell align="right" sx={{ color: ACCENT, fontSize: '0.72rem', fontFamily: 'monospace', py: 0.5, borderBottom: `1px solid ${BORDER}` }}>
                        {row.tempAct != null ? `${Number(row.tempAct).toFixed(1)} °C` : '—'}
                      </TableCell>
                      <TableCell align="right" sx={{ color: PRIMARY, fontSize: '0.72rem', fontFamily: 'monospace', py: 0.5, borderBottom: `1px solid ${BORDER}` }}>
                        {row.pointRef != null ? `${Number(row.pointRef).toFixed(1)} °C` : '—'}
                      </TableCell>
                      {[
                        { v: row.t1, c: SUCCESS },
                        { v: row.t2, c: '#79c0ff' },
                      ].map(({ v, c }, i) => (
                        <TableCell key={i} align="right" sx={{ color: c, fontSize: '0.72rem', fontFamily: 'monospace', py: 0.5, borderBottom: `1px solid ${BORDER}` }}>
                          {v != null ? `${Number(v).toFixed(1)} °C` : '—'}
                        </TableCell>
                      ))}
                      <TableCell align="right" sx={{ color: WARNING, fontSize: '0.72rem', fontFamily: 'monospace', py: 0.5, borderBottom: `1px solid ${BORDER}` }}>
                        {row.timeProcEnd != null ? `${Number(row.timeProcEnd).toFixed(0)} мин` : '—'}
                      </TableCell>
                      <TableCell align="right" sx={{ color: MUTED, fontSize: '0.72rem', fontFamily: 'monospace', py: 0.5, borderBottom: `1px solid ${BORDER}` }}>
                        {pct === '—' ? pct : `${pct}%`}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Box>
    </Box>
  );
}

// ---------------------------------------------------------------------------
export default function TemperingHeatReport() {
  const [furnaceNo, setFurnaceNo] = useState(1);
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 7);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sessions, setSessions] = useState([]);
  const [total, setTotal] = useState(0);
  const [selId, setSelId] = useState(null);
  const [selSession, setSelSession] = useState(null);
  const [details, setDetails] = useState([]);

  const [listLoading, setListLoading] = useState(false);
  const [detLoading, setDetLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadSessions = useCallback(async () => {
    setListLoading(true);
    setError(null);
    setSelId(null);
    setSelSession(null);
    setDetails([]);
    try {
      const res = await furnaceApi.getTemperingSessions({
        furnaceNo,
        from: toIso(fromDate),
        to: toIso(toDate + 'T23:59:59'),
        page: 1,
        pageSize: 200,
      });
      const payload = res?.data ?? res;
      const items = payload?.items ?? payload?.Items ?? [];
      const total = payload?.total ?? payload?.Total ?? 0;

      console.log('[Tempering] Loaded sessions:', items.length, 'of', total);
      const normalizedItems = items.map(s => ({
        id: s.id ?? s.Id,
        furnaceNo: s.furnaceNo ?? s.FurnaceNo,
        startedAt: s.startedAt ?? s.StartedAt,
        endedAt: s.endedAt ?? s.EndedAt,
        durationMin: s.durationMin ?? s.DurationMin,
        tempMin: s.tempMin ?? s.TempMin,
        tempMax: s.tempMax ?? s.TempMax,
        tempAvg: s.tempAvg ?? s.TempAvg,
        tempRef: s.tempRef ?? s.TempRef,
        targetTemp: s.targetTemp ?? s.TargetTemp,
        targetTime: s.targetTime ?? s.TargetTime,
        hadFault: s.hadFault ?? s.HadFault,
        cassetteNo: s.cassetteNo ?? s.CassetteNo,
        cass1No: s.cass1No ?? s.Cass1No,
        cass2No: s.cass2No ?? s.Cass2No,
      }));
      setSessions(normalizedItems);
      setTotal(total);
    } catch (e) {
      console.error('[Tempering] Load sessions error:', e);
      setError(e.response?.data?.error ?? e.message ?? 'Ошибка загрузки');
    } finally {
      setListLoading(false);
    }
  }, [furnaceNo, fromDate, toDate]);

  const loadDetails = useCallback(async (id, coolingMinutes = 0) => {
    setSelId(id);
    const s = sessions.find(x => x.id === id);
    setSelSession(s ?? null);
    setDetails([]);
    setDetLoading(true);
    try {
      const res = await furnaceApi.getTemperingSessionById(id, coolingMinutes);
      const payload = res?.data ?? res;
      setSelSession(payload?.session ?? payload?.Session ?? s);
      setDetails(payload?.details ?? payload?.Details ?? []);
    } catch (e) {
      console.error('[Tempering] Load details error:', e);
    } finally {
      setDetLoading(false);
    }
  }, [sessions]);

  useEffect(() => { loadSessions(); }, [loadSessions]);

  const exportSessions = () => {
    if (!sessions.length) return;
    const keys = Object.keys(sessions[0]);
    const csv = [keys.join(','), ...sessions.map(r => keys.map(k => r[k] ?? '').join(','))].join('\n');
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' })),
      download: `tempering_f${furnaceNo}_sessions.csv`,
    });
    a.click();
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh', bgcolor: BG, overflow: 'hidden' }}>

      <Box sx={{
        px: 2.5, py: 1.5,
        borderBottom: `1px solid ${BORDER}`,
        bgcolor: SURFACE,
        display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap',
      }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mr: 1 }}>
          <FireIcon sx={{ color: ACCENT, fontSize: 18 }} />
          <Typography sx={{ color: '#e6edf3', fontWeight: 700, fontSize: '0.9rem', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
            Отчёт по отпуску
          </Typography>
        </Stack>

        <Divider orientation="vertical" flexItem sx={{ borderColor: BORDER }} />

        <TextField
          select value={furnaceNo}
          onChange={e => setFurnaceNo(Number(e.target.value))}
          size="small"
          sx={{
            width: 100,
            '& .MuiOutlinedInput-root': {
              bgcolor: BG, color: '#e6edf3', fontSize: '0.8rem',
              '& fieldset': { borderColor: BORDER },
              '&:hover fieldset': { borderColor: '#30363d' },
              '&.Mui-focused fieldset': { borderColor: PRIMARY },
            },
            '& .MuiSelect-icon': { color: MUTED },
          }}
        >
          {[1, 2, 3, 4].map(n => (
            <MenuItem key={n} value={n} sx={{ fontSize: '0.8rem' }}>Печь №{n}</MenuItem>
          ))}
        </TextField>

        {[
          { label: 'с', value: fromDate, set: setFromDate },
          { label: 'по', value: toDate, set: setToDate },
        ].map(({ label, value, set }) => (
          <Stack key={label} direction="row" alignItems="center" spacing={0.5}>
            <Typography sx={{ fontSize: '0.72rem', color: MUTED }}>{label}</Typography>
            <TextField
              type="date" value={value}
              onChange={e => set(e.target.value)}
              size="small"
              InputProps={{ sx: { fontSize: '0.8rem' } }}
              sx={{
                width: 140,
                '& .MuiOutlinedInput-root': {
                  bgcolor: BG, color: '#e6edf3',
                  '& fieldset': { borderColor: BORDER },
                  '&:hover fieldset': { borderColor: '#30363d' },
                  '&.Mui-focused fieldset': { borderColor: PRIMARY },
                },
                '& input[type="date"]::-webkit-calendar-picker-indicator': { filter: 'invert(0.6)' },
              }}
            />
          </Stack>
        ))}

        <Button
          variant="contained" size="small"
          onClick={loadSessions}
          disabled={listLoading}
          sx={{
            bgcolor: PRIMARY, color: '#0d1117', fontWeight: 700,
            fontSize: '0.78rem', textTransform: 'none', px: 2,
            '&:hover': { bgcolor: '#79c0ff' },
            '&.Mui-disabled': { bgcolor: '#30363d', color: MUTED },
          }}
        >
          {listLoading ? <CircularProgress size={14} sx={{ color: '#0d1117' }} /> : 'Показать'}
        </Button>

        <Tooltip title="Экспорт списка CSV">
          <span>
            <IconButton
              size="small"
              onClick={exportSessions}
              disabled={!sessions.length}
              sx={{ color: MUTED, '&:hover': { color: SUCCESS }, border: `1px solid ${BORDER}`, borderRadius: '4px', p: 0.5 }}
            >
              <DownloadIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </span>
        </Tooltip>

        <Box sx={{ ml: 'auto' }}>
          {total > 0 && (
            <Typography sx={{ fontSize: '0.72rem', color: MUTED, fontFamily: 'monospace' }}>
              {sessions.length} / {total} циклов
            </Typography>
          )}
        </Box>
      </Box>

      {error && (
        <Alert
          severity="error"
          onClose={() => setError(null)}
          sx={{ m: 1, bgcolor: 'rgba(248,81,73,0.1)', color: DANGER, border: `1px solid rgba(248,81,73,0.3)`, '& .MuiAlert-icon': { color: DANGER } }}
        >
          {error}
        </Alert>
      )}

      <Box sx={{ flex: 1, display: 'flex', overflow: 'hidden' }}>

        <Box
          sx={{
            width: selId ? 300 : '100%',
            minWidth: selId ? 260 : undefined,
            borderRight: selId ? `1px solid ${BORDER}` : 'none',
            display: 'flex', flexDirection: 'column',
            transition: 'width 0.2s ease',
            overflow: 'hidden',
          }}
        >
          <Box sx={{ px: 2, py: 1, borderBottom: `1px solid ${BORDER}` }}>
            <Typography sx={{ fontSize: '0.7rem', color: MUTED, textTransform: 'uppercase', letterSpacing: '0.1em' }}>
              Циклы нагрева
            </Typography>
          </Box>

          <Box sx={{ flex: 1, overflowY: 'auto' }}>
            {listLoading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', pt: 6 }}>
                <CircularProgress size={24} sx={{ color: PRIMARY }} />
              </Box>
            ) : sessions.length === 0 ? (
              <Box sx={{ textAlign: 'center', pt: 6 }}>
                <Typography sx={{ color: MUTED, fontSize: '0.82rem' }}>
                  Нет данных за выбранный период
                </Typography>
              </Box>
            ) : (
              sessions.map(s => (
                <SessionRow
                  key={s.id}
                  session={s}
                  selected={s.id === selId}
                  onClick={loadDetails}
                />
              ))
            )}
          </Box>
        </Box>

        {selId && (
          <Box sx={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <SessionDetail
              session={selSession}
              details={details}
              loading={detLoading}
              onClose={() => { setSelId(null); setSelSession(null); setDetails([]); }}
              furnaceNo={furnaceNo}
              onLoadDetails={loadDetails}
            />
          </Box>
        )}

        {!selId && !listLoading && sessions.length > 0 && (
          <Box sx={{
            position: 'absolute', right: '30%', top: '50%', transform: 'translateY(-50%)',
            textAlign: 'center', pointerEvents: 'none', display: { xs: 'none', md: 'block' },
          }}>
            <ChartIcon sx={{ fontSize: 48, color: 'rgba(88,166,255,0.1)', mb: 1 }} />
            <Typography sx={{ color: 'rgba(88,166,255,0.3)', fontSize: '0.8rem' }}>
              Выберите цикл для просмотра деталей
            </Typography>
          </Box>
        )}
      </Box>
    </Box>
  );
}