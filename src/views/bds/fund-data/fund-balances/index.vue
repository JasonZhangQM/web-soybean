<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { fetchFundBalances } from '@/service/api';
import { trimSearchParams } from '@/utils/common';
import { dateRangeShortcuts } from '@/utils/date-shortcuts';
import { usePageState } from '@/hooks/common/page-state';
import { useSymbolSearch } from '@/hooks/common/symbol-search';
import { createTablePagination, setPaginationTotal } from '@/hooks/common/table';

defineOptions({ name: 'FundBalancesPage' });

const loading = ref(false);
const tableData = ref<Api.Bds.FundBalance[]>([]);
// 分页配置（remote 模式，使用全局工厂函数）
const pagination = createTablePagination();

// 搜索参数：symbol 模糊匹配，rpt_type 报表类型，
// date_range 报告期间 [起, 止]（同指数估值页交易日期，两端点闭区间）
const searchParams = reactive<{
  symbol?: string | null;
  rpt_type?: number | null;
  date_range?: [string, string] | null;
  agg_scope?: string | null;
}>({});
// 会话记忆：切回本页时恢复筛选条件与页码
usePageState({ searchParams, pagination });

// rpt_type 下拉选项
const rptTypeOptions = [
  { label: '一季度报', value: 1 },
  { label: '中报', value: 6 },
  { label: '前三季报', value: 9 },
  { label: '年报', value: 12 }
];

// 汇总口径下拉选项（agg_scope 列，2026-12-01 增）
const aggScopeOptions = [
  { label: '全部成分', value: 'all' },
  { label: '剔除金融', value: 'exfin' }
];

// 代码远程搜索（NSelect remote，防抖 300ms）；数据更新统一走批量同步，本页无同步入口
const { symbolOptions, symbolLoading, handleSymbolSearch, clearSymbolOptions } = useSymbolSearch();

// 拉取资产负债表列表
async function fetchData() {
  loading.value = true;
  try {
    const [startDate, endDate] = searchParams.date_range || [];
    const { data, error } = await fetchFundBalances({
      symbol: searchParams.symbol || undefined,
      // rpt_type 为 null 时传 undefined，避免向后端发送 null
      rpt_type: searchParams.rpt_type ?? undefined,
      agg_scope: searchParams.agg_scope || undefined,
      start_date: startDate || undefined,
      end_date: endDate || undefined,
      limit: pagination.pageSize,
      offset: (pagination.page - 1) * pagination.pageSize
    });
    if (!error) {
      tableData.value = data.items;
      // 无筛选时后端读计数表缓存（不数 35 万行全表）；缓存缺失/过旧会回落估算并标 ≈
      setPaginationTotal(pagination, data.total, data.total_is_estimated);
    }
  } finally {
    loading.value = false;
  }
}

function handleSearch() {
  trimSearchParams(searchParams);
  pagination.page = 1;
  fetchData();
}

// 重置搜索条件并刷新（页码必须回到 1，否则重置后停在第 N 页可能为空页）
function handleReset() {
  searchParams.symbol = null;
  searchParams.rpt_type = null;
  searchParams.date_range = null;
  searchParams.agg_scope = null;
  clearSymbolOptions();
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

// 数值格式化：后端 Decimal 字段返回字符串，单位为元，转换为亿元保留 2 位小数
function fmtNum(val: unknown) {
  return val != null ? (Number(val) / 1e8).toFixed(2) : '-';
}

// rpt_type 格式化：数值映射为报表类型名称
function fmtRptType(val: number | null) {
  if (val == null) return '-';
  const map: Record<number, string> = { 1: '一季度报', 6: '中报', 9: '前三季报', 12: '年报' };
  return map[val] || String(val);
}

// 汇总口径格式化：all=全部成分 / exfin=剔除金融（预留扩展值原样显示）
function fmtAggScope(val: string | null | undefined) {
  if (!val) return '-';
  const map: Record<string, string> = { all: '全部成分', exfin: '剔除金融' };
  return map[val] || val;
}

// 数值科目配置：key 与 title 对齐 ORM comment，一行一条；渲染统一走 makeNumColumn
const balanceFieldConfigs: Array<{ key: keyof Api.Bds.FundBalance; title: string }> = [
  { key: 'mny_cptl', title: '货币资金' },
  { key: 'acct_rcv', title: '应收账款' },
  { key: 'invt', title: '存货' },
  { key: 'ttl_cur_ast', title: '流动资产合计' },
  { key: 'fix_ast', title: '固定资产' },
  { key: 'lt_eqy_inv', title: '长期股权投资' },
  { key: 'intg_ast', title: '无形资产' },
  { key: 'gw', title: '商誉' },
  { key: 'ttl_ncur_ast', title: '非流动资产合计' },
  { key: 'ttl_ast', title: '资产总计' },
  { key: 'sht_ln', title: '短期借款' },
  { key: 'acct_pay', title: '应付账款' },
  { key: 'ttl_cur_liab', title: '流动负债合计' },
  { key: 'lt_ln', title: '长期借款' },
  { key: 'ttl_ncur_liab', title: '非流动负债合计' },
  { key: 'ttl_liab', title: '负债合计' },
  { key: 'cptl_rsv', title: '资本公积' },
  { key: 'ret_prof', title: '未分配利润' },
  { key: 'ttl_eqy_pcom', title: '归母股东权益合计' },
  { key: 'ttl_eqy', title: '股东权益合计' }
];

// 数值列工厂：统一宽度 110、右对齐、fmtNum 渲染（与财务指标页 makeDerivColumn 同构）
function makeNumColumn(cfg: { key: keyof Api.Bds.FundBalance; title: string }) {
  return {
    title: cfg.title,
    key: cfg.key,
    width: 110,
    align: 'right' as const,
    render: (row: Api.Bds.FundBalance) => fmtNum(row[cfg.key])
  };
}

const columns = [
  { title: '代码', key: 'symbol', width: 110, fixed: 'left' as const },
  {
    title: '类型',
    key: 'sec_type',
    width: 60,
    fixed: 'left' as const,
    render: (row: Api.Bds.FundBalance) => (row.sec_type === 'index' ? '指数' : '个股')
  },
  {
    title: '口径',
    key: 'agg_scope',
    width: 76,
    fixed: 'left' as const,
    render: (row: Api.Bds.FundBalance) => fmtAggScope(row.agg_scope)
  },
  { title: '报告日期', key: 'rpt_date', width: 100, fixed: 'left' as const },
  { title: '发布日期', key: 'pub_date', width: 100, fixed: 'left' as const },
  {
    title: '报表类型',
    key: 'rpt_type',
    width: 100,
    fixed: 'left' as const,
    render: (row: Api.Bds.FundBalance) => fmtRptType(row.rpt_type)
  },
  { title: '快照数', key: 'snap_cons_cnt', width: 60, align: 'right' as const },
  { title: '聚合数', key: 'agg_cons_cnt', width: 60, align: 'right' as const },
  ...balanceFieldConfigs.map(makeNumColumn)
];

onMounted(() => fetchData());
</script>

<template>
  <div class="p-16px">
    <NCard :bordered="false" class="card-wrapper mb-16px" size="small">
      <!-- 筛选表单：flex-wrap 允许窄屏自动换行，gap 控制项间距；同步统一走批量同步页 -->
      <NForm inline label-placement="left" :show-feedback="false" class="flex flex-wrap gap-12px">
        <NFormItem label="个股/指数代码">
          <NSelect
            v-model:value="searchParams.symbol"
            :options="symbolOptions"
            :loading="symbolLoading"
            filterable
            remote
            clearable
            placeholder="输入代码或名称搜索"
            style="width: 280px"
            @search="handleSymbolSearch"
            @update:value="handleSearch"
          />
        </NFormItem>
        <NFormItem label="报表类型">
          <NSelect
            v-model:value="searchParams.rpt_type"
            :options="rptTypeOptions"
            clearable
            placeholder="全部"
            style="width: 150px"
            @update:value="handleSearch"
          />
        </NFormItem>
        <NFormItem label="汇总口径">
          <NSelect
            v-model:value="searchParams.agg_scope"
            :options="aggScopeOptions"
            clearable
            placeholder="全部"
            style="width: 130px"
            @update:value="handleSearch"
          />
        </NFormItem>
        <NFormItem label="报告期间">
          <NDatePicker
            v-model:formatted-value="searchParams.date_range"
            type="daterange"
            value-format="yyyy-MM-dd"
            :shortcuts="dateRangeShortcuts"
            clearable
            style="width: 250px"
            @update:formatted-value="handleSearch"
          />
        </NFormItem>
        <NFormItem>
          <NSpace>
            <NButton @click="handleSearch">搜索</NButton>
            <NButton @click="handleReset">重置</NButton>
          </NSpace>
        </NFormItem>
      </NForm>
    </NCard>
    <NCard :bordered="false" class="card-wrapper">
      <NDataTable
        :columns="columns"
        :data="tableData"
        :scroll-x="2906"
        :loading="loading"
        remote
        :pagination="pagination"
        @update:page="handlePageChange"
        @update:page-size="handlePageSizeChange"
      />
    </NCard>
  </div>
</template>
