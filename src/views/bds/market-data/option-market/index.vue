<script setup lang="ts">
import { ref, reactive, computed, onMounted, h, watch } from 'vue';
import { NSelect, NInput, useMessage } from 'naive-ui';
import { useRouter } from 'vue-router';
import {
  deleteOptionConfig,
  fetchGroupSymbolOptions,
  fetchOptionConfigs,
  fetchOptionMarket,
  fetchOptionMarketFilters,
  fetchOptionMarketLatestDate,
  updateOptionConfig,
  updateOptionMarket
} from '@/service/api';
import { trimSearchParams } from '@/utils/common';
import { dateRangeShortcuts } from '@/utils/date-shortcuts';
import { usePageState } from '@/hooks/common/page-state';
import { createTablePagination, setPaginationTotal } from '@/hooks/common/table';

defineOptions({ name: 'OptionMarketPage' });

/**
 * 期权行情（`bds_option_market`）
 *
 * 数据由**配置驱动**同步：`bds_option_config` 决定"要同步哪些合约"，
 * 同步入口统一在「批量同步」页（宏观卡片期权行情段），本页只管展示与维护清单。
 *
 * 三个必须先知道的展示口径（否则会把 null 当成数据缺失）：
 * 1. `settle`（结算价）**只有商品期权拿得到**——股指与 ETF 期权的 akshare 接口本来就没有
 *    这个字段，所以显示 `-` 并带 tooltip，**不拿前结价冒充**（会误导风险计算）。
 * 2. `delta_opt` 同理，只有商品期权有（认沽为负）。
 * 3. `volume` / `open_interest` 对 ETF 恒为 null：接口的「数量」列实测恒等于返回行数
 *    （26 行全是 26），不是成交量，宁缺勿造。
 * 4. **日期是「交易期间」不是「精确日」**（2026-10-27 改，2026-11-17 升级为区间）：不填=
 *    全部历史（按 trade_date 倒序）；填了=从起始日筛到截止日（两端闭区间，只填一端=
 *    单边筛到最新）。表按日累积成时间序列，精确单日筛法会让「最近几天」这种最常见
 *    的核账动作变成反复改日期。
 *
 * ⚠️ 清单（行情表与同步清单）的唯一身份都是 `contract_id`（openctp 合约ID），
 * 交易所标准码**不在本页展示**（行情表既不存也不返回，要看去「合约字典」）。
 * contract_id 三品种三种写法：IO 是 `IO2611-P-4000`、au 是 `au2612P840`（去账单前缀即可）、
 * ETF 是 8 位数字 `10012562`，而券商码是 `SHQQ.10012562` —— 两者前缀不同，
 * 所以单独显示「券商码」列，对账时才不会对不上。
 *
 * 🔴 2026-10-27 起，清单里的**合约规格是只读派生值**（来自 `bds_option_info`），
 * 本页不再提供任何规格编辑或「补全规格」入口 —— 规格的权威在交易所字典，
 * 要更新只有一条路：去「合约字典」页点刷新。
 *
 * 🔄 2026-11-10 主表与清单都在「合约ID」后加「类型」（字典 cp 派生，不从合约ID 猜码：
 * ETF 的 8 位数字码根本不含方向）；清单在「到期日」后加「剩余天」。
 * ⚠️ 两处「剩余天」**口径不同**：主表 = 到期日 − 行情日（历史快照），
 * 清单 = 到期日 − 今天（当前还剩几天）。基准不同、数字天然不同，不是算错。
 *
 * 🔄 2026-11-10 二次：清单「到期月」列下线、「行权价」列上线（字典 `strike` 只读派生）。
 * 行权价是选合约真正要看的；两处「行权价」来源也不同
 * （清单=交易所原始值，主表=当日接口口径），别强行对齐。
 *
 * 🔄 2026-11-10 三次：「到期月」加回在「行权价」之后，两列并存。它不是到期日的展示变体，
 * 而是 `end_month` 这个**同步入参**（批量同步期权段按「品种×到期月」分组据此），
 * 商品期权（沪金）恒为 ALL = 接口一次返回当日全部到期月，与「到期日」的月份可能不同。
 * 同日另加「加入日期」（配置 create_time 的日期部分）。
 */

const message = useMessage();
const router = useRouter();
// 项目惯例：dialog 走 window.$dialog（AppProvider 在 provider 内部注册），
// 页面里直接 useDialog() 拿不到 provider 上下文
const dialog = window.$dialog;

const loading = ref(false);
const tableData = ref<Api.Bds.OptionMarket[]>([]);
const pagination = createTablePagination();

// 筛选条件（searchParams 必须在 pagination 之前声明，反序会报 TS2448）；
// date_range 交易期间 [起, 止]（同指数估值页交易日期，两端闭区间）
const searchParams = reactive<{
  option_name?: string | null;
  end_month?: string | null;
  option_type?: string | null;
  contract_id?: string | null;
  date_range?: [string, string] | null;
}>({});
usePageState({ searchParams, pagination });

const filters = ref<Api.Bds.OptionMarketFilters>({ option_names: [], end_months: [], und_keys: [] });
const latest = ref<Api.Bds.OptionMarketLatestDate>({
  latest_trade_date: null,
  by_und: {},
  sync_time: null
});

const optionNameOptions = computed(() => filters.value.option_names.map(n => ({ label: n, value: n })));
const typeOptions = [
  { label: '认沽', value: 'put' },
  { label: '认购', value: 'call' }
];

/**
 * 类型显示：后端按合约字典 `cp` 派生（C→call / P→put）。
 * 不从 contract_id 猜码 —— IO2611-P-4000 / au2612P840 里能看出 P，
 * 但 ETF 的 8 位数字 contract_id 根本没有方向，猜就会出空值。
 */
function optionTypeText(v?: string | null): string {
  if (v === 'call') return '认购';
  if (v === 'put') return '认沽';
  return '-';
}

/** 价格：小面值（ETF 0.08 级）保留 4 位，大面值（IO/黄金）2 位 */
function fmtPx(v: unknown): string {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return Math.abs(n) < 10 ? n.toFixed(4) : n.toFixed(2);
}

/** 行权价：整数不显示小数（4000 / 6.25） */
function fmtStrike(v: unknown): string {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  return Number.isFinite(n) ? String(Number(n.toFixed(4))) : '-';
}

/** 该品种接口是否提供该字段（决定 `-` 是"接口不提供"还是"数据缺失"） */
const NO_SETTLE_UND = ['csi300', 'csi500etf'];

/** 缺失值渲染：带 tooltip 说明「接口不提供」，避免被当成同步失败 */
function dash(title: string) {
  return h('span', { style: 'color: #bbb', title }, '-');
}

function fmtMissing(v: unknown, title: string, digits = 4) {
  if (v === null || v === undefined || v === '') return dash(title);
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(digits) : dash(title);
}

const columns = [
  {
    title: '行情日期',
    key: 'trade_date',
    width: 110,
    fixed: 'left' as const,
    render: (r: Api.Bds.OptionMarket) =>
      h(
        'a',
        {
          style: 'color:#2080f0;cursor:pointer',
          onClick: () => openEditMarket(r),
          title: '点击编辑该行情'
        },
        r.trade_date
      )
  },
  {
    title: '合约ID',
    key: 'contract_id',
    width: 160,
    fixed: 'left' as const,
    // 唯一身份：三品种写法统一（IO2611-P-4000 / au2612P840 / 10012562）。
    // 交易所标准码不在本页展示 —— 行情表既不存也不返回它，要看去「合约字典」。
    render: (r: Api.Bds.OptionMarket) => h('span', { style: 'font-family: monospace' }, r.contract_id)
  },
  {
    // 与主表「类型」筛选项同口径：call/put 由字典 cp 派生，字典缺行时为 null → '-'
    title: '类型',
    key: 'option_type',
    width: 60,
    fixed: 'left' as const,
    render: (r: Api.Bds.OptionMarket) => optionTypeText(r.option_type)
  },
  {
    title: '行权价',
    key: 'price_strike',
    width: 95,
    align: 'right' as const,
    fixed: 'left' as const,
    render: (r: Api.Bds.OptionMarket) => fmtStrike(r.price_strike)
  },
  { title: '到期日', key: 'delisted_date', width: 110, render: (r: Api.Bds.OptionMarket) => r.delisted_date || '-' },
  {
    title: '剩余天',
    key: 'days_left',
    width: 60,
    align: 'right' as const,
    // 口径 = 到期日 − **行情日**（历史快照）；同步清单同名列按「今天」算，别对齐
    render: (r: Api.Bds.OptionMarket) =>
      r.days_left == null
        ? '-'
        : h(
            'span',
            { title: '到期日 − 行情日（历史快照口径）；同步清单的剩余天按「今天」算，两处基准不同' },
            String(r.days_left)
          )
  },
  {
    title: '现价',
    key: 'price',
    width: 95,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) => fmtPx(r.price)
  },
  {
    title: '结算价',
    key: 'settle',
    width: 95,
    align: 'right' as const,
    // 股指/ETF 的接口根本没有结算价字段 ⇒ 明确留空，不拿前结价顶替（会误导保证金计算）
    render: (r: Api.Bds.OptionMarket) =>
      NO_SETTLE_UND.includes(r.und_key) ? dash('该品种接口不提供结算价（仅商品期权有）') : fmtPx(r.settle)
  },
  {
    title: '标的价',
    key: 'price_ud',
    width: 95,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) => fmtPx(r.price_ud)
  },
  {
    title: '内在价值',
    key: 'value_i',
    width: 95,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) => fmtPx(r.value_i)
  },
  {
    title: '时间价值',
    key: 'value_t',
    width: 95,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) => fmtPx(r.value_t)
  },
  // ---- 以下 5 列为衍生字段（2026-10-27 新增，钩子落库时计算）----
  // 都由 price_ud 派生：标的价缺失（如盘前同步的历史行）时整组为空，属正常现象。
  // 年化 = 对应 % × 365 ÷ 剩余自然天，仅剩 0 天时置 0（防除零）。
  {
    title: '平值(%)',
    key: 'atm_i',
    width: 88,
    align: 'right' as const,
    // 行权价相对标的价的偏移：正 = 行权价在标的上方（对 put 是虚值方向）
    render: (r: Api.Bds.OptionMarket) => fmtMissing(r.atm_i, '平值(%)（标的价缺失时为空）', 2)
  },
  {
    title: '时间(%)',
    key: 'ratio_t',
    width: 88,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) => fmtMissing(r.ratio_t, '时间价值占行权价 %（标的价缺失时为空）', 2)
  },
  {
    title: '内在(%)',
    key: 'ratio_i',
    width: 88,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) => fmtMissing(r.ratio_i, '内在价值占行权价 %（标的价缺失时为空）', 2)
  },
  {
    title: '时间(%Y)',
    key: 'ratio_t_y',
    width: 90,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) => fmtMissing(r.ratio_t_y, '时间(%) 年化 = ×365÷剩余自然天', 2)
  },
  {
    title: '内在(%Y)',
    key: 'ratio_i_y',
    width: 90,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) => fmtMissing(r.ratio_i_y, '内在(%) 年化 = ×365÷剩余自然天', 2)
  },
  {
    title: 'delta',
    key: 'delta_opt',
    width: 90,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) =>
      NO_SETTLE_UND.includes(r.und_key)
        ? dash('该品种接口不提供 delta（仅商品期权有）')
        : fmtMissing(r.delta_opt, 'delta', 4)
  },
  {
    title: '成交量',
    key: 'volume',
    width: 90,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) =>
      r.volume == null
        ? dash('该品种接口的成交量字段不可信（ETF 的「数量」列恒等于返回行数），故留空')
        : String(r.volume)
  },
  {
    title: '持仓量',
    key: 'open_interest',
    width: 90,
    align: 'right' as const,
    render: (r: Api.Bds.OptionMarket) =>
      r.open_interest == null ? dash('该品种接口不提供持仓量') : String(r.open_interest)
  }
];

/** scroll-x 必须 ≥ 列宽和，否则 naive-ui 会压缩列导致折行（§4.11） */
const scrollX = computed(() => columns.reduce((sum, c) => sum + (c.width || 0), 0));

/** 行键：主键即唯一（表有 uk(contract_id, trade_date)，id 稳定） */
function marketRowKey(r: Api.Bds.OptionMarket) {
  return r.id;
}

/** 配置行键 */
function configRowKey(r: Api.Bds.OptionConfig) {
  return r.id;
}

// ===================== 查询 =====================

async function fetchData() {
  loading.value = true;
  try {
    const [startDate, endDate] = searchParams.date_range || [];
    const { data, error } = await fetchOptionMarket({
      option_name: searchParams.option_name || undefined,
      end_month: searchParams.end_month || undefined,
      option_type: searchParams.option_type || undefined,
      contract_id: searchParams.contract_id || undefined,
      trade_date: startDate || undefined,
      trade_date_end: endDate || undefined,
      limit: pagination.pageSize,
      offset: (pagination.page - 1) * pagination.pageSize
    });
    if (error) {
      message.error((error as any)?.message || '期权行情获取失败');
      return;
    }
    tableData.value = data?.items || [];
    setPaginationTotal(pagination, data?.total || 0, data?.total_is_estimated);
  } finally {
    loading.value = false;
  }
}

async function loadMeta() {
  const [f, l] = await Promise.all([fetchOptionMarketFilters(), fetchOptionMarketLatestDate()]);
  if (!f.error && f.data) filters.value = f.data;
  if (!l.error && l.data) latest.value = l.data;
}

function handleSearch() {
  trimSearchParams(searchParams);
  pagination.page = 1;
  fetchData();
}

// 到期月输入框（2026-12-11 由下拉改直接输入）：仅清空时立即重搜（输入过程仍由回车触发）
function handleEndMonthInput(value: string | null) {
  if (!value || !value.trim()) handleSearch();
}

// 合约ID 输入框：仅清空时立即重搜（输入过程保持回车触发，避免每敲一个字都请求）
function handleContractInput(value: string | null) {
  if (!value || !value.trim()) handleSearch();
}

function handleReset() {
  searchParams.option_name = null;
  searchParams.end_month = null;
  searchParams.option_type = null;
  searchParams.contract_id = null;
  searchParams.date_range = null;
  pagination.page = 1;
  fetchData();
}

function handlePageChange(page: number) {
  pagination.page = page;
  fetchData();
}

function handlePageSizeChange(pageSize: number) {
  pagination.pageSize = pageSize;
  pagination.page = 1;
  fetchData();
}

// ===================== 同步清单抽屉 =====================

const configDrawer = ref(false);
const configLoading = ref(false);
const configRows = ref<Api.Bds.OptionConfig[]>([]);

/**
 * 清单表分页：**本地分页**（`bds_option_config` 一次全量拉回，量级只有几十行，
 * 不值得为它做服务端 offset/limit）。
 *
 * 不用 `createTablePagination()`：那个是给远程列表页配的，`itemCount` 强制初始化为 0
 * 且由 `setPaginationTotal` 回填；本地分页必须**不传 itemCount**，naive-ui 才会按
 * `data.length` 自己算总数。
 *
 * pageSize 与项目其他列表页一致（20），所以表格高度也一致 —— 超过 20 行自动翻页，
 * 不会随配置条数无限变长。
 */
const configPagination = reactive({
  page: 1,
  pageSize: 20,
  pageSizes: [10, 20, 50],
  showSizePicker: true,
  // prefix 的入参里 itemCount 是 `number | undefined`（本地分页由 naive-ui 按
  // data.length 现算，类型上仍放宽为可选），所以这里要兜 0，别直接拼。
  prefix: (info: { itemCount?: number }) => `共 ${info.itemCount ?? 0} 条`,
  onUpdatePage: (p: number) => {
    configPagination.page = p;
  },
  onUpdatePageSize: (s: number) => {
    configPagination.pageSize = s;
    configPagination.page = 1;
  }
});

async function loadConfigs() {
  configLoading.value = true;
  try {
    const { data, error } = await fetchOptionConfigs();
    if (!error && data) configRows.value = data;
  } finally {
    configLoading.value = false;
  }
}

// ===== 清单筛选（2026-12-11）：原抽屉顶部大段口径说明删除，改为就地筛选 =====
// 纯前端过滤（configRows 本就一次全量），不改后端、不动 loadConfigs。
// 品种选项从当前清单行现取 distinct，避免另拉一份选项源。
const cfgFilters = reactive<{
  keyword: string | null;
  option_name: string | null;
  option_type: string | null;
  enabled: number | null;
}>({ keyword: null, option_name: null, option_type: null, enabled: 1 });

const cfgNameOptions = computed(() => {
  const set = new Set<string>();
  for (const r of configRows.value) set.add(r.option_name);
  return [...set].sort().map(n => ({ label: n, value: n }));
});
const cfgTypeOptions = [
  { label: '认购', value: 'call' },
  { label: '认沽', value: 'put' }
];
const cfgEnabledOptions = [
  { label: '启用', value: 1 },
  { label: '停用', value: 0 }
];

const configFilteredRows = computed(() =>
  configRows.value.filter(r => {
    if (cfgFilters.option_name && r.option_name !== cfgFilters.option_name) return false;
    if (cfgFilters.option_type && r.option_type !== cfgFilters.option_type) return false;
    if (cfgFilters.enabled != null && r.is_enabled !== cfgFilters.enabled) return false;
    const kw = cfgFilters.keyword?.trim().toLowerCase();
    if (kw) {
      // 关键字命中任一身份字段：合约ID / 交易所标准码 / 券商码
      const hay = `${r.contract_id} ${r.symbol ?? ''} ${r.broker_symbol ?? ''}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  })
);

function resetCfgFilters() {
  cfgFilters.keyword = null;
  cfgFilters.option_name = null;
  cfgFilters.option_type = null;
  cfgFilters.enabled = 1; // 重置回到默认值「启用」，不是清空
}

// 过滤条件变化时回到第一页：本地分页不会自动收敛，不重置会停在可能为空的页
watch(cfgFilters, () => {
  configPagination.page = 1;
});

// ---------------- 券商码内联编辑（跨模块只读调 bills） ----------------
//
// `broker_symbol` 是「认领实盘持仓」的唯一钥匙：`risk_scenario.load_context()` 用
// `{broker_symbol: cfg}` 去匹配账单 `bills_group.symbol`，匹配不上**直接 raise**，
// 整个 `/bills/risk-scenario` 返回 500 —— 不是少算一条。所以这个字段要么填对，
// 要么明确留空，不能靠手打。
//
// 候选来自 bills：`GET /bills/group-symbols/symbol-options`（服务端已去重、剔除
// 资金流水占位码、持仓中优先）。**接口放 bills 是刻意的**——「有哪些合法账单码」
// 属于账单事实，bds 后端一行 import 都不加（规则 4.12 依赖只能向下），
// 写入仍走 `PUT /bds/option-config/{id}`。

/** 券商码候选（一次拉全，81 个，不分页） */
const brokerCodes = ref<Api.Bills.GroupSymbolCode[]>([]);
/** 正在写库的行 id（行级 loading，防止同一行连点并发） */
const brokerSaving = ref<number | null>(null);
/**
 * 受控组件的重绘触发器。
 *
 * NSelect 的 value 绑的是 `row.broker_symbol`。用户在确认框里点了「取消」时 row 没变，
 * Vue 认为 props 没变化不会重渲染，NSelect 会停在新选的值上（显示与数据不一致）。
 * 取消时把这个数 +1，拼进 NSelect 的 key，强制重建，值就回弹到真实值。
 */
const brokerResetKey = ref(0);

async function loadBrokerCodes() {
  if (brokerCodes.value.length) return; // 候选几乎不变，一次会话拉一次就够
  const { data, error } = await fetchGroupSymbolOptions();
  if (!error && data) brokerCodes.value = data;
}

/**
 * 每行一份下拉选项。**必须是 per-row**，不能用全局一份：
 *
 * 1. **被别的行占用的码要 disabled** —— `bds_option_config.broker_symbol` 没有唯一约束，
 *    两行填同一个码会让 `risk_scenario` 的字典静默「后写覆盖先写」，不报错但算错人。
 *    内联编辑会把这种误操作从「偶尔」变成「随手」，所以必须在选项层面堵住。
 * 2. **当前值不在候选里时要补一条** —— 比如该合约的账单成交已不在库里，或码是历史手填的。
 *    不补的话 NSelect 显示空白，用户以为没填，随手选一个就把原本正确的值改掉了。
 * 3. 持仓中的码加「持仓中」后缀：81 个候选里真正在用的只有几张，不标就得一个个找。
 */
const brokerOptionsByRow = computed(() => {
  const usedBy = new Map<string, number>(); // symbol -> 占用它的 config 行 id
  for (const r of configRows.value) {
    if (r.broker_symbol) usedBy.set(r.broker_symbol, r.id);
  }
  const known = new Set(brokerCodes.value.map(c => c.symbol));
  const map = new Map<number, Array<{ label: string; value: string; disabled?: boolean }>>();
  for (const r of configRows.value) {
    const opts = brokerCodes.value.map(c => ({
      label: Number(c.value_total ?? 0) !== 0 ? `${c.symbol}（持仓中）` : c.symbol,
      value: c.symbol,
      // 自己占用自己不算冲突：`?? r.id` 让「没被任何人占用」与「被自己占用」同样放行
      disabled: (usedBy.get(c.symbol) ?? r.id) !== r.id
    }));
    if (r.broker_symbol && !known.has(r.broker_symbol)) {
      opts.unshift({ label: `${r.broker_symbol}（账单里查不到）`, value: r.broker_symbol, disabled: false });
    }
    map.set(r.id, opts);
  }
  return map;
});

/**
 * 写券商码（只发这一个字段，后端对 None 视为「不改」，空串才是清空）。
 *
 * 成功后才写回 row：这样接口失败时 UI 自动回弹到旧值，不会出现「界面显示改了、库里没改」。
 */
async function saveBrokerSymbol(row: Api.Bds.OptionConfig, next: string) {
  brokerSaving.value = row.id;
  try {
    const { error } = await updateOptionConfig(row.id, { broker_symbol: next });
    if (error) {
      message.error('券商码更新失败');
      brokerResetKey.value += 1; // 失败也要回弹，否则界面停在没生效的新值上
      return;
    }
    row.broker_symbol = next || null;
    message.success(next ? `券商码已改为 ${next}` : `已清空 ${row.contract_id} 的券商码`);
  } finally {
    brokerSaving.value = null;
  }
}

async function handleBrokerChange(row: Api.Bds.OptionConfig, val: string | null) {
  const next = (val ?? '').trim();
  if ((row.broker_symbol ?? '') === next) return;

  if (!next) {
    // 清空不是「少个备注」：该合约会退出风险情景推演（匹配不上直接 raise 500）
    dialog?.warning({
      title: '清空券商码',
      content:
        `清空 ${row.contract_id} 的券商码后，该合约将**退出风险情景推演**` +
        '（系统靠券商码认领账单持仓，匹配不上会直接报错，不是少算一条）。确定清空？',
      positiveText: '确定清空',
      negativeText: '取消',
      onPositiveClick: () => saveBrokerSymbol(row, ''),
      onNegativeClick: () => {
        brokerResetKey.value += 1; // 取消：强制回弹到库里的值
      }
    });
    return;
  }
  await saveBrokerSymbol(row, next);
}

/** 券商码列：下拉即改，选了就落库；空值显示占位而不是 '-' */
function renderBrokerSymbol(row: Api.Bds.OptionConfig) {
  return h(NSelect, {
    key: `broker-${row.id}-${brokerResetKey.value}`,
    value: row.broker_symbol ?? null,
    options: brokerOptionsByRow.value.get(row.id) ?? [],
    clearable: true,
    filterable: true,
    size: 'small',
    placeholder: '未填（点此选账单码）',
    loading: brokerSaving.value === row.id,
    'onUpdate:value': (v: string | null) => handleBrokerChange(row, v)
  });
}

// ===================== 行情手工修改弹窗 =====================

const editDrawer = ref(false);
const editLoading = ref(false);
const editRow = ref<Api.Bds.OptionMarket | null>(null);
const editForm = reactive<{
  price: string;
  pre_settle: string;
  settle: string;
  price_ud: string;
  delta_opt: string;
  volume: string;
  open_interest: string;
}>({
  price: '',
  pre_settle: '',
  settle: '',
  price_ud: '',
  delta_opt: '',
  volume: '',
  open_interest: ''
});

/** 数字/空串 → number | null（输入空串视为清空） */
function toNumOrNull(s: string): number | null {
  const t = (s ?? '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function openEditMarket(row: Api.Bds.OptionMarket) {
  editRow.value = row;
  editForm.price = row.price == null ? '' : String(row.price);
  editForm.pre_settle = row.pre_settle == null ? '' : String(row.pre_settle);
  editForm.settle = row.settle == null ? '' : String(row.settle);
  editForm.price_ud = row.price_ud == null ? '' : String(row.price_ud);
  editForm.delta_opt = row.delta_opt == null ? '' : String(row.delta_opt);
  editForm.volume = row.volume == null ? '' : String(row.volume);
  editForm.open_interest = row.open_interest == null ? '' : String(row.open_interest);
  editDrawer.value = true;
}

async function saveEditMarket() {
  if (!editRow.value) return;
  editLoading.value = true;
  try {
    const payload: Api.Bds.OptionMarketUpdate = {
      price: toNumOrNull(editForm.price),
      pre_settle: toNumOrNull(editForm.pre_settle),
      settle: toNumOrNull(editForm.settle),
      price_ud: toNumOrNull(editForm.price_ud),
      delta_opt: toNumOrNull(editForm.delta_opt),
      volume: toNumOrNull(editForm.volume),
      open_interest: toNumOrNull(editForm.open_interest)
    };
    const { data, error } = await updateOptionMarket(editRow.value.id, payload);
    if (error) {
      message.error((error as any)?.message || '行情更新失败');
      return;
    }
    // 本地替换该行（不重新翻页），同时刷新最新行情日期与同步时间提示
    const idx = tableData.value.findIndex(r => r.id === editRow.value!.id);
    if (idx >= 0 && data) tableData.value[idx] = data;
    editDrawer.value = false;
    message.success('行情已更新');
  } finally {
    editLoading.value = false;
  }
}

function openConfigDrawer() {
  configDrawer.value = true;
  configPagination.page = 1;
  loadConfigs();
  loadBrokerCodes();
}

/** 规格唯一来源是合约字典：跳过去刷新（本页不再提供补全入口） */
function goOptionInfo() {
  configDrawer.value = false;
  router.push({ name: 'bds_option-info' });
}

async function toggleConfig(row: Api.Bds.OptionConfig, enabled: boolean) {
  const { error } = await updateOptionConfig(row.id, { is_enabled: enabled ? 1 : 0 });
  if (error) {
    message.error('更新失败');
    return;
  }
  row.is_enabled = enabled ? 1 : 0;
  // 提示统一用 contract_id：清单与行情表都以它为唯一身份，标准码不在本页展示
  const label = row.contract_id;
  message.success(enabled ? `已启用 ${label}` : `已停用 ${label}`);
}

function removeConfig(row: Api.Bds.OptionConfig) {
  dialog?.warning({
    title: '删除同步配置',
    content: `删除 ${row.contract_id} 的同步配置？已同步的行情不会被删（行情是事实数据，删配置只影响后续同步范围）。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      const { error } = await deleteOptionConfig(row.id);
      if (error) {
        message.error('删除失败');
        return;
      }
      message.success('已删除');
      loadConfigs();
    }
  });
}

const configColumns = [
  {
    // 唯一身份：ETF 的标准码跨标的会撞（`C2612M01350` 同属 588000/588080），
    // 只有合约ID 能唯一指定一行。
    // 🔴 2026-10-27：`bds_option_config` 已无 `symbol` 物理列，标准码是 join 字典的
    //    派生值 ⇒ 「代码」列整列删除。要看标准码去「合约字典」页，本薄清单只留
    //    「要同步什么、怎么拉」。
    title: '合约ID',
    key: 'contract_id',
    width: 130,
    render: (r: Api.Bds.OptionConfig) => h('span', { style: 'font-family:monospace' }, r.contract_id)
  },
  {
    // 只读派生（字典 cp）：ETF 的 8 位数字合约ID 不含方向，只有字典能给出认购/认沽
    title: '类型',
    key: 'option_type',
    width: 60,
    render: (r: Api.Bds.OptionConfig) => optionTypeText(r.option_type)
  },
  {
    // 券商码：**本页唯一的可编辑派生业务键**（另一个可编辑列是启用开关）。
    // 240 宽（10-27 由 190 加宽）：19 字符的 CFFEX.IO2611-P-4000 之外，
    // 还要放下拉箭头 + 「（账单里查不到）」这条兜底选项的后缀 —— NSelect 的
    // 下拉面板默认跟随触发器宽度，190 时后缀会被截断，正是最需要看清的那一行。
    // 候选来自 bills 的账单标的表 —— 选不到不存在的码，10-26 那次「手拼码多 6 位」
    // 那类错在结构上不可能再发生。
    title: '券商码',
    key: 'broker_symbol',
    width: 260,
    render: (r: Api.Bds.OptionConfig) => renderBrokerSymbol(r)
  },
  { title: '品种', key: 'option_name', width: 150 },
  {
    // 🔄 2026-11-10：到期月列一度下线，换成行权价 —— 选合约真正要看的；
    //    同日三次变更又把「到期月」加回在本列之后，两列并存（理由见该列注释）。
    // 只读派生自字典 strike（交易所原始值），**不从标准码解析**：ETF 的 P2612A07000
    // 带 A 后缀是调整合约，拼出来的行权价会与交易所口径不符。
    // ⚠️ 与主表 price_strike（当日行情接口口径）来源不同，对账时别要求两者相等。
    title: '行权价',
    key: 'strike',
    width: 90,
    align: 'right' as const,
    render: (r: Api.Bds.OptionConfig) =>
      r.strike == null ? dash('字典里查不到该合约，先刷新合约字典') : fmtStrike(r.strike)
  },
  {
    // 🔄 2026-11-10 三次变更加回：本表**物理字段** end_month（YYYYMM），不是从到期日
    // 派生的展示值 —— 它是一键同步的接口入参，批量同步期权段的「品种×到期月」分组也用它。
    // 'ALL' 是商品期权（沪金）：接口一次返回当日全部到期月，填实际月份会让人误以为只拉一个月。
    // ⚠️ 与「到期日」的月份不必然一致（ALL 行尤其明显），别拿它推算到期日。
    title: '到期月',
    key: 'end_month',
    width: 60,
    render: (r: Api.Bds.OptionConfig) => (r.end_month === 'ALL' ? '全部月份' : r.end_month || '-')
  },
  {
    // 到期日：join 字典的 last_trade_date（权威值），纯只读派生（2026-10-27 五次变更加回）。
    // 到期月只是 YYYYMM 的同步入参，看不出「具体哪天到期、还剩几天」，续月决策需要日粒度。
    title: '到期日',
    key: 'expiry_date',
    width: 110,
    render: (r: Api.Bds.OptionConfig) => r.expiry_date || dash('字典里查不到该合约，先刷新合约字典')
  },
  {
    // ⚠️ 与主表「剩余天」同名但口径不同：这里 = 到期日 − 今天（当前决策视图），
    //    主表 = 到期日 − 行情日（按日快照）。基准不同，数字天然不同，不是算错。
    title: '剩余天',
    key: 'days_left',
    width: 60,
    align: 'right' as const,
    render: (r: Api.Bds.OptionConfig) =>
      r.days_left == null
        ? dash('字典里查不到该合约，先刷新合约字典')
        : h(
            'span',
            {
              // 实测清单里确有已到期仍启用的合约（days_left 为负），标红才一眼看得见
              style: r.days_left < 0 ? 'color:#d03050' : undefined,
              title: '到期日 − 今天（自然日，负数=已到期）；主表「剩余天」按行情日算，两处基准不同'
            },
            String(r.days_left)
          )
  },
  {
    title: '启用',
    key: 'is_enabled',
    width: 60,
    render: (r: Api.Bds.OptionConfig) =>
      h('span', { style: `color:${r.is_enabled ? '#2f9e6e' : '#bbb'}` }, r.is_enabled ? '是' : '否')
  },
  {
    // 「加入日期」= 该合约首次写进同步清单的日期（配置行 create_time 的日期部分）。
    // 后端给的是无时区 ISO 串（2026-10-29T09:35:08），直接切片、不转 Date，
    // 否则浏览器时区换算可能把日期挪一天；完整时间戳放 title 里留痕。
    // ⚠️ 删掉后重新加入会重置；它不是合约上市日，也不是首次同步到行情的日期。
    title: '加入日期',
    key: 'create_time',
    width: 110,
    render: (r: Api.Bds.OptionConfig) =>
      r.create_time
        ? h('span', { title: `首次加入清单：${r.create_time}` }, r.create_time.slice(0, 10))
        : dash('该行没有创建时间')
  },
  // 🔴 2026-10-27 三次变更：「规格（来自合约字典）」列整列删除。
  //    原因：①方向/行权价/乘数/到期日只是把字典里的值抄到这一页，要看得去「合约字典」页；
  //    ②该列末尾的保证金族（margin_type）压根不来自字典，是品种级派生（`margin_type_of`），
  //    标题「来自合约字典」名不副实。后端响应里的 cp/strike/multiplier/margin_type/
  //    expiry_date 五个字段也随之删除，本清单只回答「同步什么、怎么拉」。
  // 🔄 2026-11-10 例外：「类型」「剩余天」「行权价」以**独立只读列**加回，
  //    不再塞进「规格」那一坨；「到期月」先下线、随后又加回在「行权价」之后（两列并存）。
  //    理由：类型与剩余天是「该不该续月」的依据、行权价是选合约的依据；且
  //    ETF 的 8 位数字合约ID 不含方向、A 类调整合约不能靠标准码猜行权价。
  //    口径差异见上方「剩余天」「行权价」两列注释。
  // 🔄 2026-11-10 再加「加入日期」：取本表既有的 create_time，纯前端展示，后端无改动。
  // 🔄 2026-11-10 三次：加回「到期月」，end_month 本就在响应体里，纯前端、后端无改动。
  // 🔴 2026-10-27 四次变更：「备注」列删除（同时后端删掉 source / note 两列）。
  //    note 恒为「从持仓导入（券商码）」的复述、source 恒 holding，都是 import-holding
  //    下线后的残留；券商码本身已可内联编辑，这两个字段没有任何信息增量。
  {
    title: '操作',
    key: 'actions',
    width: 150,
    render: (r: Api.Bds.OptionConfig) =>
      h('div', { style: 'display:flex;gap:8px' }, [
        h(
          'span',
          {
            style: 'color:#2080f0;cursor:pointer;user-select:none',
            onClick: () => toggleConfig(r, !r.is_enabled)
          },
          r.is_enabled ? '停用' : '启用'
        ),
        h(
          'span',
          {
            style: 'color:#d03050;cursor:pointer;user-select:none',
            onClick: () => removeConfig(r)
          },
          '删除'
        )
      ])
  }
];

/** scroll-x 必须 ≥ 列宽和，否则 naive-ui 会压缩列导致折行（§4.11）。
 *  清单列宽以后会随字段增减变动，改成按列宽和现算，不再手抄一个固定数字。 */
const configScrollX = computed(() => configColumns.reduce((sum, c) => sum + (c.width || 0), 0));

onMounted(() => {
  loadMeta();
  fetchData();
});
</script>

<template>
  <div class="p-16px">
    <NCard :bordered="false" class="card-wrapper mb-16px" size="small">
      <NForm inline label-placement="left" :show-feedback="false" class="flex flex-wrap gap-12px">
        <NFormItem label="品种">
          <NSelect
            v-model:value="searchParams.option_name"
            :options="optionNameOptions"
            clearable
            placeholder="全部"
            style="width: 170px"
            @update:value="handleSearch"
          />
        </NFormItem>
        <!--
 2026-12-11 到期月改为直接输入（对齐 /bds/option-info 的模糊输入查询方式）：
             后端要求精确 6 位 YYYYMM，不再用下拉——下拉只列"行情表实有月份"，
             查字典里还没行情的新月份时反而选不到 
-->
        <NFormItem label="到期月">
          <NInput
            v-model:value="searchParams.end_month"
            clearable
            placeholder="YYYYMM，如 202612"
            style="width: 150px"
            @keyup.enter="handleSearch"
            @update:value="handleEndMonthInput"
          />
        </NFormItem>
        <NFormItem label="类型">
          <NSelect
            v-model:value="searchParams.option_type"
            :options="typeOptions"
            clearable
            placeholder="全部"
            style="width: 110px"
            @update:value="handleSearch"
          />
        </NFormItem>
        <NFormItem label="交易期间">
          <NDatePicker
            v-model:formatted-value="searchParams.date_range"
            type="daterange"
            value-format="yyyy-MM-dd"
            :shortcuts="dateRangeShortcuts"
            clearable
            style="width: 280px"
            @update:formatted-value="handleSearch"
          />
        </NFormItem>
        <NFormItem label="合约ID">
          <NInput
            v-model:value="searchParams.contract_id"
            clearable
            placeholder="模糊匹配，回车搜索"
            style="width: 180px"
            @keyup.enter="handleSearch"
            @update:value="handleContractInput"
          />
        </NFormItem>
        <NFormItem>
          <NSpace>
            <NButton @click="handleSearch">搜索</NButton>
            <NButton @click="handleReset">重置</NButton>
          </NSpace>
        </NFormItem>

        <!-- 同步清单：期权行情由该清单驱动，同步入口统一在「批量同步」页（宏观卡片期权行情段） -->
        <NFormItem class="ml-auto">
          <NButton @click="openConfigDrawer">
            <template #icon><SvgIcon icon="mdi:format-list-checks" /></template>
            同步清单
          </NButton>
        </NFormItem>
      </NForm>

      <div class="mt-8px text-12px" style="color: #999">
        最新行情日：
        <b>{{ latest.latest_trade_date || '（暂无数据）' }}</b>
        <template v-if="latest.sync_time">· 最近同步 {{ latest.sync_time }}</template>
        ·
        <b>不填「交易期间」= 全部历史</b>
        （按交易日倒序，最新在前）；填了则
        <b>按区间筛选</b>
        （起始/截止任填一端 = 单边筛到最新），不是只看某一天。 · 数据由「
        <b>同步清单</b>
        」驱动，同步入口统一在「批量同步」页（后台任务，进度按组显示）。 「到期月」按
        <b>到期日所在月</b>
        筛选（au2612 的到期日在 11 月，故归入 202611；IO2611 与它同月）。
        <b>结算价 / delta 只有商品期权可得</b>
        ：股指与 ETF 期权的接口本就没有这两个字段，显示
        <span style="color: #bbb">-</span>
        是正常现象，不拿前结价冒充结算价。
      </div>
    </NCard>

    <NCard :bordered="false" class="card-wrapper">
      <NDataTable
        :columns="columns"
        :data="tableData"
        :loading="loading"
        remote
        :pagination="pagination"
        :row-key="marketRowKey"
        :scroll-x="scrollX"
        @update:page="handlePageChange"
        @update:page-size="handlePageSizeChange"
      />
    </NCard>

    <!--
 after-leave 刷主表：券商码在主表也有一列（来自 config join），
         抽屉里改完不重拉的话那一列会停在旧值，核账时容易看错 
-->
    <!--
 72%（11-10 定稿，66% → 80% → 75% → 72% 逐档试宽）：全站右侧业务抽屉统一宽度，
         与 irs/underlying-monitors 详情抽屉一致。框架自带的主题设置面板（400px）不在此列，不动。
         表格 scroll-x 按列宽和现算，更窄的屏仍走横向滚动，不会被压列折行。
-->
    <NDrawer v-model:show="configDrawer" width="72%" placement="right" @after-leave="fetchData">
      <NDrawerContent closable>
        <template #header>
          <div class="flex w-full items-center justify-between pr-16px">
            <span>期权行情同步清单</span>
            <NSpace>
              <NButton size="small" @click="goOptionInfo">
                <template #icon><SvgIcon icon="mdi:book-open-variant" /></template>
                合约字典
              </NButton>
              <NButton size="small" :loading="configLoading" @click="loadConfigs">刷新</NButton>
            </NSpace>
          </div>
        </template>
        <!-- 2026-12-11 原顶部大段口径说明删除，改为就地筛选（关键口径提示保留在各列 title 悬停里） -->
        <NForm inline label-placement="left" :show-feedback="false" class="mb-8px flex flex-wrap gap-12px">
          <NFormItem label="品种">
            <NSelect
              v-model:value="cfgFilters.option_name"
              :options="cfgNameOptions"
              clearable
              filterable
              placeholder="全部"
              style="width: 220px"
            />
          </NFormItem>
          <NFormItem label="类型">
            <NSelect
              v-model:value="cfgFilters.option_type"
              :options="cfgTypeOptions"
              clearable
              placeholder="全部"
              style="width: 100px"
            />
          </NFormItem>
          <NFormItem label="启用">
            <NSelect
              v-model:value="cfgFilters.enabled"
              :options="cfgEnabledOptions"
              clearable
              placeholder="全部"
              style="width: 90px"
            />
          </NFormItem>
          <NFormItem label="关键字">
            <NInput
              v-model:value="cfgFilters.keyword"
              clearable
              placeholder="合约ID / 标准码 / 券商码"
              style="width: 220px"
            />
          </NFormItem>
          <NFormItem>
            <NButton @click="resetCfgFilters">重置</NButton>
          </NFormItem>
        </NForm>
        <NDataTable
          :columns="configColumns"
          :data="configFilteredRows"
          :loading="configLoading"
          :row-key="configRowKey"
          :pagination="configPagination"
          :scroll-x="configScrollX"
        />
      </NDrawerContent>
    </NDrawer>

    <!-- 行情手工修改弹窗（抽屉左开，合约与日期固定不可改） -->
    <NDrawer v-model:show="editDrawer" width="520px" placement="left" :mask-closable="false">
      <NDrawerContent closable>
        <template #header>
          <span>手工修正行情</span>
        </template>
        <div v-if="editRow" class="mb-16px">
          <div class="mb-6px text-13px" style="color: #666">
            合约：
            <span style="font-family: monospace">{{ editRow.contract_id }}</span>
            · 行情日期：{{ editRow.trade_date }}
          </div>
          <div class="text-12px" style="color: #999">
            仅修正接口偶发取错的字段；
            <b>留空=清空为 null</b>
            ，不填的字段不动。
            <br />
            value_i / value_t / atm_i / ratio_* 等衍生列会在保存时自动按唯一口径重算。
          </div>
        </div>
        <NForm label-placement="left" label-width="110px" class="mt-12px">
          <NFormItem label="最新价 price">
            <NInput v-model:value="editForm.price" placeholder="如 12.18" />
          </NFormItem>
          <NFormItem label="前结算价 pre_settle">
            <NInput v-model:value="editForm.pre_settle" placeholder="如 11.80" />
          </NFormItem>
          <NFormItem label="结算价 settle">
            <NInput v-model:value="editForm.settle" placeholder="如 12.15；股指/ETF 留空" />
          </NFormItem>
          <NFormItem label="标的价 price_ud">
            <NInput v-model:value="editForm.price_ud" placeholder="如 1150.50" />
          </NFormItem>
          <NFormItem label="delta">
            <NInput v-model:value="editForm.delta_opt" placeholder="如 -0.4532" />
          </NFormItem>
          <NFormItem label="成交量">
            <NInput v-model:value="editForm.volume" placeholder="如 1431；ETF 留空" />
          </NFormItem>
          <NFormItem label="持仓量">
            <NInput v-model:value="editForm.open_interest" placeholder="如 5682" />
          </NFormItem>
        </NForm>
        <div class="mt-16px flex gap-8px">
          <NButton :loading="editLoading" @click="saveEditMarket">保存</NButton>
          <NButton :disabled="editLoading" @click="editDrawer = false">取消</NButton>
        </div>
      </NDrawerContent>
    </NDrawer>
  </div>
</template>

<style scoped>
/* 列宽不足时 naive-ui 默认折行，不是省略号；统一 nowrap 保证一行显示（配 scroll-x 横向滚动） */
:deep(.n-data-table-th),
:deep(.n-data-table-td) {
  white-space: nowrap;
}
</style>
