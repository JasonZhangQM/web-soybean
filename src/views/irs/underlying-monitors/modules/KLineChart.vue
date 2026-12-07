<script setup lang="ts">
/**
 * 标的监测抽屉「估值与走势」Tab 的 K 线图（2026-11-30）
 *
 * 三栏联动：K 线 + MA5/20/60/90/120/250（上）、成交量（中）、MACD(12,26,9)（下），
 * 共享 dataZoom（滚轮缩放 + 底部滑块）。全部数值（含均线 / MACD）由后端
 * `GET /irs/um-market-stats` 的 kline 块算好再切片，前端零口径计算、只渲染。
 *
 * 2026-11-30 增右侧档位带（tiers prop 有值时渲染）：主图右侧等高的竖向色带。
 * 2026-12-01 定稿样式：整条**渐变**（绿→琥珀→红随价格连续过渡，色标落在五个档位价上，
 * 与 /risk 卡片 TierScaleBar 同配色同档位语义），收窄为 10px 无文字，档位价数字由
 * 主图 markLine 虚线标在左刻度侧；红色横线游标标记最新收盘所处位置，所在档位区间
 * 红描边高亮——当前 K 线价格落在哪个档位一目了然。档位带 y 轴与主图 y 轴共用同一 min/max
 * （按 K 线高低价 + 五档联合取域），保证价格位置严格对齐；代价是主图 y 轴
 * 不再随 dataZoom 缩放自适应（固定全区间范围），属对齐优先的取舍。
 * 五档缺失 / 非严格递增时不渲染色带，布局退回无色带状态。
 *
 * 2026-12-07 档位折算：个股 K 线是后复权价（历次分红送股累计放大），而档位 pp_* 与主表
 * 现价都是不复权口径，直接叠加会整体错位。后端 `kline.tier_factor`（= 后复权价 ÷ 不复权价）
 * 给到本组件，档位价先乘系数再画（色带、虚线、轴侧数字全部用折算后价位）；
 * 系数为 null 时不画档位带，绝不拿错位的档位凑数。指数不复权，系数恒 1。
 *
 * ⚠️ 轴必须显式 gridIndex——ECharts 默认全部挂在 grid[0]，漏写会让所有系列
 * 画进主图区域（第一版重叠的真正根因）；三栏 grid 不用 containLabel（已废弃
 * 且不生效），全部像素级排布。
 * A 股配色习惯：阳线红、阴线绿；成交量柱与 MACD 柱按同一规则染色。
 * 默认全区间显示（2026-12-01 用户调整：选了近十年就全显近十年），可滚轮 / 滑块缩放。
 */
import { watch } from 'vue';
import { useEcharts } from '@/hooks/common/echarts';

defineOptions({ name: 'UnderlyingKLineChart' });

interface Props {
  /** 后端 kline 块（OHLCV + ma + macd），dates 与 performance.dates 对齐 */
  kline: Api.Irs.UmMarketKline;
  /** 五档（档名 + 档位价，严格递增）；null / 缺档 = 不渲染右侧档位带 */
  tiers?: { name: string; price: number }[] | null;
  /**
   * 档位折算系数（2026-12-07）：个股 K 线是**后复权**价（历次分红送股累计放大），
   * 档位价是**不复权（=前复权现值）**口径，必须 ×系数才能对齐价格轴。
   * 由后端 `kline.tier_factor` 给（同一口径只算一次）；null = 复权锚点缺失、不画档位带。
   * 指数不复权，后端给 1，等于不折算。
   */
  tierFactor?: number | null;
}

const props = defineProps<Props>();

// A 股习惯：涨红跌绿；均线沿用常见行情软件配色（橙/蓝/紫/灰）
const UP = '#e24b4a';
const DOWN = '#3b9a4b';
const C_DIF = '#5da8ff';
const C_DEA = '#f5a623';
/** 均线参数（2026-11-30 用户调参）：5/20/60/90/120/250，后端 kline.ma 同键 */
const MA_KEYS = ['ma5', 'ma20', 'ma60', 'ma90', 'ma120', 'ma250'] as const;
const MA_COLORS: Record<string, string> = {
  ma5: '#f5a623',
  ma20: '#5da8ff',
  ma60: '#b043d6',
  ma90: '#42b883',
  ma120: '#00bcd4',
  ma250: '#888780'
};

// ---------------- 档位带：分段定义与 y 域统一 ----------------

/** 档位分段配色：与 TierScaleBar.TIER_COLORS 同序同值（极低→极高，绿→琥珀→红） */
const TIER_COLORS = ['#0F6E56', '#5DCAA5', '#EF9F27', '#F0997B', '#D85A30'];
/** 超出极高档的延伸段配色（更深一档，不加档名标签） */
const OVER_COLOR = '#8A3D1E';
/** 档位带 grid 宽度与主图右缘让位量（2026-11-30 用户调整：收窄为纯色带，无文字） */
const BAND_WIDTH = 10;
const BAND_RIGHT = 16;
const BAND_GAP = 16;

interface BandSeg {
  y0: number;
  y1: number;
  name?: string;
  price?: number;
  color: string;
  active: boolean;
}

interface BandInfo {
  yMin: number;
  yMax: number;
  segs: BandSeg[];
  close: number | null;
}

/** 价格去尾零（与 TierScaleBar.fmtPrice 同口径） */
function fmtPrice(v: number): string {
  return String(
    Number(v)
      .toFixed(2)
      .replace(/\.?0+$/, '')
  );
}

/**
 * 档位价折算到 K 线的价格轴（2026-12-07）。
 * 个股 K 线是后复权价，档位是不复权现价口径，后端给同一口径的 tier_factor，这里只做乘法：
 *  - `undefined`（旧后端未给字段）按 1 处理，行为与改造前一致；
 *  - `null` = 复权锚点缺失、无法折算 ⇒ 返回 null，整条档位带与虚线都不画，免得画错位。
 */
function tierLevels(): { name: string; price: number }[] | null {
  const t = props.tiers;
  if (!t || t.length !== 5) return null;
  const f = props.tierFactor === null ? Number.NaN : Number(props.tierFactor ?? 1);
  if (!Number.isFinite(f) || f <= 0) return null;
  return t.map(x => ({ name: x.name, price: Number(x.price) * f }));
}

/** 五档校验 + 与 K 线高低价联合取域 + 分段（档位语义与 zoneIdx 一致：≤上界即入档） */
function buildBand(): BandInfo | null {
  const k = props.kline;
  const t = tierLevels();
  if (!t) return null;
  const p = t.map(x => x.price);
  if (!p.every(Number.isFinite) || !p.every((v, i) => i === 0 || p[i - 1] < v)) return null;
  const lows = k.low.filter((v): v is number => v != null);
  const highs = k.high.filter((v): v is number => v != null);
  const closes = k.close.filter((v): v is number => v != null);
  let lo = p[0];
  let hi = p[4];
  if (lows.length) lo = Math.min(lo, Math.min(...lows));
  if (highs.length) hi = Math.max(hi, Math.max(...highs));
  const pad = (hi - lo) * 0.04 || 1;
  // 取整到 2 位：浮点直接算出的 yMin/yMax 会长尾小数（如 3740.598960000003），
  // 显式 min/max 会被 ECharts 原样渲染成 y 轴刻度标签
  const yMin = Math.round((lo - pad) * 100) / 100;
  const yMax = Math.round((hi + pad) * 100) / 100;
  const close = closes.length ? closes[closes.length - 1] : null;
  const segs: BandSeg[] = [];
  for (let i = 0; i < 5; i += 1) {
    segs.push({
      y0: i === 0 ? yMin : p[i - 1],
      y1: p[i],
      name: t[i].name,
      price: t[i].price,
      color: TIER_COLORS[i],
      active: close != null && close <= p[i] && (i === 0 || close > p[i - 1])
    });
  }
  // 超出极高：延伸段不加标签，只承接色带
  segs.push({
    y0: p[4],
    y1: yMax,
    color: OVER_COLOR,
    active: close != null && close > p[4]
  });
  return { yMin, yMax, segs, close };
}

/** 三栏 + 档位带的 grid：有档位带时三栏右缘统一让位，保证 x 向像素对齐 */
function buildGrids(band: BandInfo | null) {
  const rightPad = band ? BAND_WIDTH + BAND_RIGHT + BAND_GAP : 20;
  // 高度分配（2026-11-30 用户调整）：主图加高到 400，成交量/MACD 压缩到 76（容器 680px）
  const grids: Record<string, unknown>[] = [
    { left: 60, right: rightPad, top: 30, height: 400 }, // 主图：K 线 + MA
    { left: 60, right: rightPad, top: 452, height: 76 }, // 成交量
    { left: 60, right: rightPad, top: 548, height: 76 } // MACD
  ];
  if (band) grids.push({ left: undefined, right: BAND_RIGHT, top: 30, width: BAND_WIDTH, height: 400 });
  return grids;
}

function buildXAxes(band: BandInfo | null) {
  const axes: Record<string, unknown>[] = [
    {
      type: 'category',
      boundaryGap: true,
      gridIndex: 0,
      data: [],
      axisLabel: { show: false },
      axisTick: { show: false }
    },
    {
      type: 'category',
      boundaryGap: true,
      gridIndex: 1,
      data: [],
      axisLabel: { show: false },
      axisTick: { show: false }
    },
    { type: 'category', boundaryGap: true, gridIndex: 2, data: [] as string[] }
  ];
  if (band) axes.push({ type: 'value', gridIndex: 3, min: 0, max: 1, show: false });
  return axes;
}

/** 主图 y 轴刻度标签：显式 min/max 均分出的中间刻度带浮点误差，统一保留 2 位再去尾零 */
function fmtAxisPrice(v: number): string {
  return String(Number(Number(v).toFixed(2)));
}

function buildYAxes(band: BandInfo | null) {
  const axes: Record<string, unknown>[] = [
    // 主图 y 轴：有档位带时用统一显式域（对齐优先），无档位带时回退 scale 自适应
    {
      type: 'value',
      gridIndex: 0,
      scale: !band,
      min: band ? band.yMin : null,
      max: band ? band.yMax : null,
      splitNumber: 5,
      axisLabel: { formatter: fmtAxisPrice }
    },
    { type: 'value', gridIndex: 1, splitNumber: 2, axisLabel: { formatter: (v: number) => fmtVol(v) } },
    { type: 'value', gridIndex: 2, scale: true, splitNumber: 3 }
  ];
  if (band) axes.push({ type: 'value', gridIndex: 3, min: band.yMin, max: band.yMax, show: false });
  return axes;
}

/** 档位带 custom series：整条渐变色带 + 最新收盘红色游标线（2026-12-01 用户调整：颜色渐变化；
 * 收窄无文字、数字走主图 markLine 左刻度侧标注、去 silent 支持悬停事件，均同前几轮） */
function buildBandSeries(band: BandInfo): Record<string, unknown> {
  type BandItem =
    | { kind: 'band'; y0: number; y1: number; stops: { offset: number; color: string }[] }
    | { kind: 'seg'; y0: number; y1: number }
    | { kind: 'cur'; y0: number; y1: number };
  // 渐变色标：zrender 线性渐变 offset 0=形状顶部（yMax 高价）→ 1=底部（yMin 低价）。
  // 五个档位价各落一个色标（绿→琥珀→红随价格连续过渡），顶部超出极高段用深红收头、
  // 底部低于极低段保持极低档绿。整条色带只画一个 rect，渐变相对该 rect 包围盒（即全 y 域），
  // 因此 offset 与价格严格线性对应。
  const span = band.yMax - band.yMin;
  const off = (p: number) => Math.min(1, Math.max(0, (band.yMax - p) / span));
  const stops = [
    { offset: 0, color: OVER_COLOR },
    ...band.segs
      .slice(0, 5)
      .map(s => ({ offset: off(s.price ?? band.yMin), color: s.color }))
      .reverse(),
    { offset: 1, color: TIER_COLORS[0] }
  ];
  const items: BandItem[] = [
    { kind: 'band', y0: band.yMin, y1: band.yMax, stops },
    // 当前收盘所在档仍保留红描边高亮（描边范围 = 该档位区间）
    ...band.segs.filter(s => s.active).map(s => ({ kind: 'seg' as const, y0: s.y0, y1: s.y1 })),
    ...(band.close != null ? [{ kind: 'cur' as const, y0: band.close, y1: band.close }] : [])
  ];
  const renderItem = (params: { dataIndex?: number }, api: { coord: (v: number[]) => number[] }) => {
    const cat = items[params.dataIndex ?? 0];
    if (!cat) return null;
    const xLeft = api.coord([0, 0])[0];
    const width = api.coord([1, 0])[0] - xLeft;
    if (cat.kind === 'cur') {
      // 最新收盘游标：贯穿色带的红线（不加文字，数字在左侧 markLine / 悬停 tooltip）
      const y = api.coord([0.5, cat.y0])[1];
      return {
        type: 'group',
        children: [{ type: 'rect', shape: { x: xLeft, y: y - 1, width, height: 2 }, style: { fill: UP } }]
      };
    }
    const top = Math.min(api.coord([0.5, cat.y0])[1], api.coord([0.5, cat.y1])[1]);
    const h = Math.max(1, Math.abs(api.coord([0.5, cat.y1])[1] - api.coord([0.5, cat.y0])[1]));
    return {
      type: 'group',
      children: [
        {
          type: 'rect',
          shape: { x: xLeft, y: top, width, height: h },
          style:
            cat.kind === 'band'
              ? { fill: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: cat.stops } }
              : // 当前档描边：只描边不填充（渐变底色透出）
                { fill: 'transparent', stroke: UP, lineWidth: 1.5 }
        }
      ]
    };
  };
  return {
    name: '档位带',
    type: 'custom',
    xAxisIndex: 3,
    yAxisIndex: 3,
    clip: true,
    // 不再 silent：mouseover 事件用于「悬停档位条 → 显示最新 K 线 tooltip」
    z: 2,
    data: items.map(it => [0.5, it.y0, it.y1]),
    renderItem
  };
}

function fmtNum(v: number | null | undefined, digits = 2): string {
  return v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(digits);
}

/** 成交量缩写：亿 / 万（上游原始单位，不做手数换算） */
function fmtVol(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  if (Math.abs(n) >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
  if (Math.abs(n) >= 1e4) return `${(n / 1e4).toFixed(2)}万`;
  return n.toFixed(0);
}

const bandNow = buildBand();

const { domRef, chart, updateOptions } = useEcharts(() => ({
  // 三栏十字光标联动（不含档位带 value 轴）
  axisPointer: { link: [{ xAxisIndex: [0, 1, 2] }], label: { backgroundColor: '#6a7985' } },
  tooltip: {
    trigger: 'axis',
    axisPointer: { type: 'cross' },
    // 自定义 formatter：默认 tooltip 无法对齐三栏不同量纲，直接按 dataIndex 从 props 取值
    formatter: tooltipFormatter
  },
  legend: {
    data: ['MA5', 'MA20', 'MA60', 'MA90', 'MA120', 'MA250', 'DIF', 'DEA'],
    top: 0,
    left: 'center',
    itemWidth: 14,
    itemHeight: 8,
    textStyle: { fontSize: 12 }
  },
  // 三栏像素级排布（容器 680px）+ 右侧档位带（有五档时），见 buildGrids 注释
  grid: buildGrids(bandNow) as never,
  // ⚠️ 轴必须显式 gridIndex——默认全挂 grid[0] 会让所有系列画进主图（重叠根因）
  xAxis: buildXAxes(bandNow) as never,
  yAxis: buildYAxes(bandNow) as never,
  dataZoom: [
    { type: 'inside', xAxisIndex: [0, 1, 2], start: 0, end: 100 },
    // slider 固定在最底（MACD grid 底 624px 下方，x 轴日期标签占 624~654 之间）
    { type: 'slider', xAxisIndex: [0, 1, 2], bottom: 8, height: 18, start: 0, end: 100 }
  ],
  series: [] as never[]
}));

/** 十字光标 tooltip：一行一指标，开/收染涨跌色，MA 与 MACD 按系列色 */
function tooltipFormatter(params: unknown): string {
  const arr = (Array.isArray(params) ? params : [params]) as { dataIndex?: number }[];
  const i = arr[0]?.dataIndex;
  if (i == null) return '';
  const k = props.kline;
  const open = k.open[i];
  const close = k.close[i];
  // 无 OHLC 的行（上游缺列）不弹详情
  if (open == null && close == null) return k.dates[i];
  const color = (close ?? 0) >= (open ?? 0) ? UP : DOWN;
  const line = (label: string, value: string, c?: string) =>
    `<div style="display:flex;justify-content:space-between;gap:18px;line-height:1.5">` +
    `<span style="opacity:.6">${label}</span>` +
    `<span style="${c ? `color:${c};` : ''}font-weight:500">${value}</span></div>`;
  const rows = [
    line('开', fmtNum(open), color),
    line('收', fmtNum(close), color),
    line('低', fmtNum(k.low[i]), color),
    line('高', fmtNum(k.high[i]), color),
    line('成交量', fmtVol(k.volume[i])),
    ...MA_KEYS.map(key => line(key.toUpperCase(), fmtNum(k.ma[key][i]), MA_COLORS[key])),
    line('DIF', fmtNum(k.macd.dif[i]), C_DIF),
    line('DEA', fmtNum(k.macd.dea[i]), C_DEA),
    line('MACD', fmtNum(k.macd.bar[i]), (k.macd.bar[i] ?? 0) >= 0 ? UP : DOWN)
  ];
  return (
    `<div style="font-size:12px"><div style="font-weight:600;margin-bottom:4px">` +
    `${k.dates[i]}</div>${rows.join('')}</div>`
  );
}

function refresh() {
  const k = props.kline;
  const band = buildBand();
  /** 折算后的五档（个股后复权轴），档位价数字与虚线位置都以此为准 */
  const levels = tierLevels();
  // 默认全区间显示（2026-12-01 用户调整）：选了近十年就全显近十年 K 线，
  // 滚轮 / 滑块可缩放看局部
  const startPct = 0;

  updateOptions(opts => {
    // 档位带随 props 变化整组重建（grid / 轴 / y 域 / 色带系列）。
    // ⚠️ 必须先重建轴、再填日期：buildXAxes 产出的新数组 data 为空，
    // 类目轴没数据蜡烛会整幅画不出来（档位带是 value 轴不受影响）。
    const xAxes = buildXAxes(band) as unknown as { data: string[] }[];
    xAxes.forEach((ax, i) => {
      if (i < 3) ax.data = k.dates;
    });
    (opts.dataZoom as unknown as { start: number; end: number }[]).forEach(z => {
      z.start = startPct;
      z.end = 100;
    });
    opts.grid = buildGrids(band) as never;
    opts.xAxis = xAxes as never;
    opts.yAxis = buildYAxes(band) as never;

    const series: Record<string, unknown>[] = [
      {
        // ECharts 蜡烛数据顺序：[open, close, low, high]；
        // 2026-11-30 用户定稿样式：阳线空心红框（填充透明）、阴线实心绿（A 股习惯）
        name: 'K线',
        type: 'candlestick',
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: k.dates.map((_, i) => [k.open[i], k.close[i], k.low[i], k.high[i]]),
        itemStyle: { color: 'transparent', color0: DOWN, borderColor: UP, borderColor0: DOWN },
        // 五档虚线横贯主图（虚线网格感），档位价数字标在左刻度侧、按档位色区分。
        // 2026-12-07：一律用折算后的档位价（个股后复权轴），数字与 y 轴同单位
        ...(levels
          ? {
              markLine: {
                symbol: 'none',
                silent: true,
                animation: false,
                data: levels.map((t, i) => ({
                  yAxis: t.price,
                  lineStyle: { type: 'dashed' as const, color: TIER_COLORS[i], width: 1, opacity: 0.65 },
                  // 2026-12-01 用户调整：数字放左侧刻度区（与 y 轴刻度同一纵向位置），
                  // 不再画在 K 线区域里（insideStartTop 会叠在蜡烛上）。
                  // markLine label position 'start' = 线起点（网格左缘）外侧偏移 distance px，
                  // 纵向居中于线，正好落在 y 轴刻度带内
                  label: {
                    position: 'start',
                    distance: 8,
                    align: 'right',
                    formatter: fmtPrice(t.price),
                    color: TIER_COLORS[i],
                    fontSize: 10
                  }
                }))
              }
            }
          : {})
      },
      ...MA_KEYS.map(key => ({
        name: key.toUpperCase(),
        type: 'line',
        xAxisIndex: 0,
        yAxisIndex: 0,
        showSymbol: false,
        // 预热头部 null 断线；MA 走平滑会失真，保持折线
        lineStyle: { width: 1, color: MA_COLORS[key] },
        itemStyle: { color: MA_COLORS[key] },
        data: k.ma[key]
      })),
      {
        // 成交量：与 K 线同款样式（2026-11-30）——涨日空心红框、跌日实心绿
        name: '成交量',
        type: 'bar',
        xAxisIndex: 1,
        yAxisIndex: 1,
        data: k.dates.map((_, i) => {
          const up = (k.close[i] ?? 0) >= (k.open[i] ?? 0);
          return {
            value: k.volume[i],
            itemStyle: up ? { color: 'transparent', borderColor: UP, borderWidth: 1 } : { color: DOWN }
          };
        })
      },
      {
        // MACD 柱：正红负绿
        name: 'MACD',
        type: 'bar',
        xAxisIndex: 2,
        yAxisIndex: 2,
        data: k.macd.bar.map(v => ({
          value: v,
          itemStyle: { color: (v ?? 0) >= 0 ? UP : DOWN, opacity: 0.8 }
        }))
      },
      {
        name: 'DIF',
        type: 'line',
        xAxisIndex: 2,
        yAxisIndex: 2,
        showSymbol: false,
        lineStyle: { width: 1.2, color: C_DIF },
        itemStyle: { color: C_DIF },
        data: k.macd.dif
      },
      {
        name: 'DEA',
        type: 'line',
        xAxisIndex: 2,
        yAxisIndex: 2,
        showSymbol: false,
        lineStyle: { width: 1.2, color: C_DEA },
        itemStyle: { color: C_DEA },
        data: k.macd.dea
      }
    ];
    if (band) series.push(buildBandSeries(band));
    opts.series = series as never;
    return opts;
  });
}

/** 悬停档位条：在最后一根蜡烛处弹出完整 tooltip（= 最新 K 线全部指标数据）；移出隐藏。
 * 用 dispatchAction(showTip) 定位到 candlestick 末根，复用同一套自定义 tooltip formatter */
function onBandOver() {
  const n = props.kline.dates.length;
  if (!n) return;
  chart.value?.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: n - 1 });
}
function onBandOut() {
  chart.value?.dispatchAction({ type: 'hideTip' });
}
function bindBandHover() {
  const c = chart.value;
  if (!c) return;
  c.off('mouseover', onBandOver);
  c.off('mouseout', onBandOut);
  c.on('mouseover', { seriesName: '档位带' }, onBandOver);
  c.on('mouseout', { seriesName: '档位带' }, onBandOut);
}
// chart 实例由 hook 在尺寸就绪后创建；dark/light 主题切换会销毁重建，重建后重绑
watch(chart, () => bindBandHover());

watch(() => [props.kline, props.tiers, props.tierFactor], refresh, { deep: true, immediate: true });
</script>

<template>
  <div ref="domRef" class="h-680px w-full"></div>
</template>
