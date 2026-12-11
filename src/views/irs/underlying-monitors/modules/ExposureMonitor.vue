<script setup lang="ts">
import { computed, h, onMounted, reactive, ref } from 'vue';
import { NButton, NInputNumber, NTag } from 'naive-ui';
import { fetchExposureMonitor, fetchRiskConfig, saveRiskConfig, updateUnderlyingMonitor } from '@/service/api';
import { fmtMoney, metricHeader } from '@/views/irs/risk-board/modules/utils';

defineOptions({ name: 'IrsExposureMonitor' });

/** 模板内不可直接引用全局命名空间类型（vue/no-undef-properties），行类型走本地别名 */
type ExposureRow = Api.Irs.ExposureMonitorItem;

const loading = ref(false);
const mon = ref<Api.Irs.ExposureMonitor | null>(null);

// ===== 总体风险敞口设置（单行配置） =====
const cfgLoading = ref(false);
const cfgInput = ref<number | null>(null);
const cfgNote = ref<string | null>(null);

async function loadConfig() {
  const { data, error } = await fetchRiskConfig();
  if (!error && data) {
    cfgInput.value = data.total_risk_exposure;
    cfgNote.value = data.note;
  }
}

async function saveConfig() {
  cfgLoading.value = true;
  try {
    const { error } = await saveRiskConfig(cfgInput.value, cfgNote.value);
    if (!error) {
      window.$message?.success('总体风险敞口已保存');
      await fetchData();
    }
  } finally {
    cfgLoading.value = false;
  }
}

// ===== 监测数据 =====
async function fetchData() {
  loading.value = true;
  try {
    const { data, error } = await fetchExposureMonitor();
    if (!error && data) mon.value = data;
  } finally {
    loading.value = false;
  }
}

const hasConfig = computed(() => (mon.value?.total_risk_exposure ?? null) !== null);

/** 标的行按当前敞口倒序（2026-12-11）：敞口大的排前面；无敞口的行沉底、代码升序兜底保持稳定 */
const sortedItems = computed(() =>
  [...(mon.value?.items ?? [])].sort(
    (a, b) => (b.current_exposure ?? 0) - (a.current_exposure ?? 0) || a.symbol.localeCompare(b.symbol)
  )
);

// 使用率进度条只到 100%，超出部分用文字+红色表达（NProgress 不接受 >100）
const usageBarPct = computed(() => Math.min(mon.value?.usage_pct ?? 0, 100));
const usageOver = computed(() => (mon.value?.usage_pct ?? 0) > 100);

/** Σ目标比例 > 100%：软提示（不拦截保存），黄色提醒允许阶段性超配 */
const sumOver = computed(() => mon.value?.targets_sum_over ?? false);

// ===== 目标比例行内编辑：dirty 表记录未保存值，保存后复位 =====
// 2026-12-10 起目标比例落在 irs_underlying_monitor.target_exposure_pct，
// 保存走 PUT /underlying-monitors/{id}（显式携带语义：null = 清空未设定）；
// 未建标的档案的行（monitor_id=null）不可编辑。
// undefined = 未编辑（哨兵），null = 编辑为「清空」——二者语义不同，不能用 delete 键
const editMap = reactive<Record<string, number | null | undefined>>({});
const savingSymbol = ref<string | null>(null);

function isDirty(row: Api.Irs.ExposureMonitorItem) {
  return editMap[row.symbol] !== undefined && editMap[row.symbol] !== row.target_pct;
}

async function saveTarget(row: Api.Irs.ExposureMonitorItem) {
  if (row.monitor_id == null) return;
  savingSymbol.value = row.symbol;
  const value = editMap[row.symbol];
  try {
    // update 接口 name 必填：监测行的 name 即来自标的档案，原样回传
    const { error } = await updateUnderlyingMonitor(row.monitor_id, {
      name: row.name || row.symbol,
      target_exposure_pct: value ?? null
    });
    if (!error) {
      editMap[row.symbol] = undefined;
      window.$message?.success(`已保存 ${row.name || row.symbol} 的目标比例`);
      await fetchData();
    }
  } finally {
    savingSymbol.value = null;
  }
}

// ===== 状态与格式化 =====
const STATUS_META: Record<
  Api.Irs.ExposureMonitorItem['status'],
  { label: string; type: 'error' | 'success' | 'warning' | 'default' }
> = {
  over: { label: '超限', type: 'error' },
  normal: { label: '正常', type: 'success' },
  no_target: { label: '未设目标', type: 'default' },
  no_config: { label: '敞口未设置', type: 'warning' }
};

const fmtPct = (v: number | null | undefined) => (v == null ? '-' : `${Number(v).toFixed(2)}%`);

const EXPOSURE_NOTES = [
  '当前敞口总额：bills_group_acc「合计」行 risk_exposure 直取（batch-import 未跑过时显示 -）。',
  '标的当前敞口：bills_group_symbol 按归属标的汇总 SUM(risk_exposure)，仅可归属+在仓行，与标的列表「风险敞口」列同源。',
  '差额 = 当前总额 − Σ标的敞口：流水行（出入金/融资等）、已平仓行等不计入标的口径的部分。',
  '目标比例 = 该标的合约敞口占总体风险敞口的配置比例；Σ目标比例 > 100% 仅黄色提示，不做硬拦截。'
];

const columns = [
  {
    title: '标的',
    key: 'symbol',
    width: 150,
    render: (row: Api.Irs.ExposureMonitorItem) =>
      h('span', {}, [
        row.name || row.symbol,
        row.name ? h('span', { style: 'margin-left:6px;color:#909399;font-size:12px' }, row.symbol) : null
      ])
  },
  {
    title: metricHeader('当前敞口', EXPOSURE_NOTES),
    key: 'current_exposure',
    width: 120,
    align: 'right' as const,
    render: (row: Api.Irs.ExposureMonitorItem) => fmtMoney(row.current_exposure)
  },
  {
    title: metricHeader('当前占比', EXPOSURE_NOTES),
    key: 'current_pct',
    width: 110,
    align: 'right' as const,
    render: (row: Api.Irs.ExposureMonitorItem) => fmtPct(row.current_pct)
  },
  {
    title: metricHeader('目标占比', EXPOSURE_NOTES),
    key: 'target_pct',
    width: 170,
    render: (row: Api.Irs.ExposureMonitorItem) =>
      h(NInputNumber, {
        value: editMap[row.symbol] !== undefined ? editMap[row.symbol] : row.target_pct,
        size: 'small',
        min: 0,
        max: 1000,
        disabled: row.monitor_id == null,
        placeholder: row.monitor_id == null ? '未建档案' : '未设定',
        style: 'width:140px',
        'onUpdate:value': (v: number | null) => {
          editMap[row.symbol] = v;
        }
      })
  },
  {
    title: metricHeader('偏差', EXPOSURE_NOTES),
    key: 'drift_pct',
    width: 100,
    align: 'right' as const,
    render: (row: Api.Irs.ExposureMonitorItem) => {
      if (row.drift_pct == null) return '-';
      const over = row.drift_pct > 0;
      return h(
        'span',
        { style: { color: over ? '#d03050' : '#18a058' } },
        `${over ? '+' : ''}${Number(row.drift_pct).toFixed(2)}%`
      );
    }
  },
  {
    title: '状态',
    key: 'status',
    width: 110,
    render: (row: Api.Irs.ExposureMonitorItem) => {
      const meta = STATUS_META[row.status] ?? { label: row.status, type: 'default' as const };
      return h(NTag, { size: 'small', bordered: false, type: meta.type }, { default: () => meta.label });
    }
  },
  {
    title: '操作',
    key: 'op',
    width: 80,
    render: (row: Api.Irs.ExposureMonitorItem) =>
      isDirty(row)
        ? h(
            NButton,
            {
              size: 'tiny',
              type: 'primary',
              loading: savingSymbol.value === row.symbol,
              onClick: () => saveTarget(row)
            },
            { default: () => '保存' }
          )
        : h('span', { style: 'color:#c0c4cc' }, '—')
  }
];

const scrollX = columns.reduce((sum, col) => sum + ((col.width as number) ?? 0), 0);

onMounted(async () => {
  await Promise.all([loadConfig(), fetchData()]);
});
</script>

<template>
  <div>
    <!-- 总体风险敞口设置 + 总额监测 -->
    <NCard :bordered="false" class="card-wrapper mb-16px" size="small">
      <div class="flex flex-wrap items-center gap-24px">
        <div class="flex items-center gap-8px">
          <span class="whitespace-nowrap">总体风险敞口</span>
          <NInputNumber
            v-model:value="cfgInput"
            :min="0"
            :disabled="cfgLoading"
            placeholder="未设置"
            :show-button="false"
            style="width: 160px"
          >
            <template #suffix>元</template>
          </NInputNumber>
          <NButton size="small" type="primary" :loading="cfgLoading" @click="saveConfig">保存</NButton>
        </div>

        <div class="flex items-center gap-8px">
          <span class="whitespace-nowrap text-gray-400">当前敞口总额</span>
          <span style="font-weight: 600">{{ fmtMoney(mon?.current_exposure ?? null) }}</span>
        </div>

        <div class="flex items-center gap-8px">
          <span class="whitespace-nowrap text-gray-400">使用率</span>
          <NProgress
            type="line"
            :percentage="usageBarPct"
            :height="8"
            :show-indicator="false"
            :border-radius="4"
            style="width: 140px"
            :color="usageOver ? '#d03050' : undefined"
          />
          <span :style="{ color: usageOver ? '#d03050' : '', fontWeight: 600 }">
            {{ fmtPct(mon?.usage_pct ?? null) }}
          </span>
        </div>

        <div class="flex items-center gap-8px">
          <span class="whitespace-nowrap text-gray-400">Σ标的敞口</span>
          <span>{{ fmtMoney(mon?.items_exposure_sum ?? null) }}</span>
          <NTooltip trigger="hover" style="max-width: 360px">
            <template #trigger>
              <span class="cursor-help text-gray-300">差额 {{ fmtMoney(mon?.diff_exposure ?? null) }}</span>
            </template>
            差额 = 当前敞口总额 − Σ标的敞口：流水行（出入金/融资等）、已平仓行等不计入标的口径的部分。
          </NTooltip>
        </div>

        <NButton size="small" quaternary @click="fetchData">
          <template #icon><SvgIcon icon="mdi:refresh" /></template>
          刷新
        </NButton>
      </div>
      <NAlert v-if="!hasConfig" class="mt-12px" type="warning" :bordered="false">
        总体风险敞口未设置，标的占比无法计算——请先在左侧设置。
      </NAlert>
      <NAlert v-else-if="sumOver" class="mt-12px" type="warning" :bordered="false">
        Σ目标占比 {{ fmtPct(mon?.targets_sum_pct ?? null) }} 已超过 100%，请检查各标的分配（允许阶段性超配，仅提示）。
      </NAlert>
    </NCard>

    <NCard :bordered="false" class="card-wrapper">
      <NDataTable
        :columns="columns"
        :data="sortedItems"
        :loading="loading"
        :scroll-x="scrollX"
        :row-key="(r: ExposureRow) => r.symbol"
      />
    </NCard>
  </div>
</template>

<style scoped>
/* 单元格不折行：与标的列表页同一约定，超出由表格横向滚动接管 */
:deep(.n-data-table-th),
:deep(.n-data-table-td) {
  white-space: nowrap;
}
</style>
