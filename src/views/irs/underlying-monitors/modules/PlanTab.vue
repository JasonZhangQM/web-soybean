<script setup lang="ts">
/**
 * 档位动作与成交 Tab
 *
 * 档位动作（2026-12-10 去标的化）：固定五档矩阵，全局预案 (档位, 动作) 二元组、所有标的共用。
 * 1. **封闭枚举**：每档只允许白名单内的 1-2 个动作，行内只选动作类型，没有触发价/合约/手数——
 *    执行细节在账单里，档位改版后动作自动跟随，不存在「档位改了、动作没跟」的裂缝。
 * 2. **空档必须显示**：「这一档我什么都没打算做」是决策，占位灰行不过滤。
 * 3. **改一处即全部生效**：本矩阵是全局预案，登记/停用/删除影响所有标的，不再按标的各配一份。
 * 4. 成交行的「想法」来自 `bills_bill_note`，一行 = 一笔成交（后端已压掉 1:N）；
 *    plan_id 关联即归因——笔记通过它 JOIN 到「档位·动作」中文标签。
 */
import { ref, computed, h, onMounted, watch } from 'vue';
import { NButton, NDropdown, NTag, NTooltip } from 'naive-ui';
import {
  saveUnderlyingPlan,
  deleteUnderlyingPlan,
  fetchUnderlyingMonitorTrades,
  fetchUnderlyingMonitorPlans,
  type UnderlyingTrade
} from '@/service/api';
import BillNotePanel from '@/views/bills/bills/modules/BillNotePanel.vue';
import { useBillsStore } from '@/store/modules/bills';
import UnderlyingDataTable from './UnderlyingDataTable.vue';
import SectionBar from './SectionBar.vue';
import { TIER_ORDER, TIER_LABELS, ACTION_LABELS, TIER_ACTIONS, OFF_TIER, fmtPlanNum } from './planFormat';

defineOptions({ name: 'UnderlyingPlanTab' });

const props = defineProps<{ umId: number; symbol: string; um: Api.Irs.UnderlyingMonitor }>();
const emit = defineEmits<{ (e: 'dirty'): void }>();

// 自管数据（懒加载，切到本 Tab 时 onMounted 拉）
const plans = ref<Api.Irs.UnderlyingPlan[]>([]);
const trades = ref<UnderlyingTrade[]>([]);
const saving = ref(false);
const deletingId = ref<number | null>(null);

async function loadPlans() {
  const { data, error } = await fetchUnderlyingMonitorPlans(props.umId);
  if (!error && data) plans.value = data;
}

// ---------------- 五档矩阵 ----------------
/**
 * 落档口径（方案 §9，与后端 um_version.tier_of 同式）：左闭右开、跌破即入档。
 * 这是纯显示判定（矩阵高亮），后端情景命中另有同一口径实现，两处必须同步改。
 */
function tierOf(pp: Record<string, number | null>, price: number | null): string | null {
  if (price == null || pp.pp_l == null || pp.pp_m == null || pp.pp_h == null) return null;
  if (price < pp.pp_l) return 'pp_el';
  if (price < pp.pp_m) return 'pp_l';
  if (price < pp.pp_h) return 'pp_m';
  if (pp.pp_eh == null) return null;
  return price >= pp.pp_eh ? 'pp_eh' : 'pp_h';
}

const ppMap = computed<Record<string, number | null>>(() => ({
  pp_el: props.um.pp_el != null ? Number(props.um.pp_el) : null,
  pp_l: props.um.pp_l != null ? Number(props.um.pp_l) : null,
  pp_m: props.um.pp_m != null ? Number(props.um.pp_m) : null,
  pp_h: props.um.pp_h != null ? Number(props.um.pp_h) : null,
  pp_eh: props.um.pp_eh != null ? Number(props.um.pp_eh) : null
}));

const currentTier = computed(() => tierOf(ppMap.value, props.um.price != null ? Number(props.um.price) : null));

/** 距现价：(档位价 / 现价 − 1) × 100，带符号一位小数；现价或档位缺失显示 — */
function distText(pp: number | null): string {
  if (pp == null || props.um.price == null) return '—';
  const pct = (pp / Number(props.um.price) - 1) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

/** 矩阵行：固定五档、极高在顶（与方案 §7.3 示例一致），空档占位不过滤 */
const matrixRows = computed(() =>
  [...TIER_ORDER].reverse().map(tier => {
    const pp = ppMap.value[tier];
    const configured = plans.value.filter(p => p.tier === tier);
    return {
      tier,
      tierLabel: TIER_LABELS[tier],
      pp,
      ppText: fmtPlanNum(pp),
      dist: distText(pp),
      isCurrent: currentTier.value === tier,
      actions: TIER_ACTIONS[tier].map(action => {
        const plan = configured.find(p => p.action_type === action);
        return { action, label: ACTION_LABELS[action], plan };
      })
    };
  })
);

/** 非档位行：逻辑止损 / 持仓增利。不因到档而发起，但也不是随性交易。
 *  单独一行而不是塞进 matrixRows —— TIER_ORDER 只有五档，塞进去会多出一个假档位行，
 *  档位价与距现价两列对它也永远是空值。
 *  移仓不在此行（2026-12-08 删）：移仓两条腿挂发起该仓位的档位动作，归因才不会被拆成两笔。 */
const offRow = computed(() => {
  const configured = plans.value.filter(p => p.tier === OFF_TIER);
  return {
    tier: OFF_TIER,
    tierLabel: TIER_LABELS[OFF_TIER],
    actions: TIER_ACTIONS[OFF_TIER].map(action => {
      const plan = configured.find(p => p.action_type === action);
      return { action, label: ACTION_LABELS[action], plan };
    })
  };
});

async function addAction(tier: string, action: string) {
  saving.value = true;
  try {
    const { error } = await saveUnderlyingPlan(props.umId, { tier, action_type: action });
    if (!error) {
      window.$message?.success(`已登记：${TIER_LABELS[tier]} · ${ACTION_LABELS[action]}`);
      await loadPlans();
      emit('dirty');
    }
  } finally {
    saving.value = false;
  }
}

async function toggleCancel(p: Api.Irs.UnderlyingPlan) {
  saving.value = true;
  try {
    const { error } = await saveUnderlyingPlan(props.umId, {
      tier: p.tier,
      action_type: p.action_type,
      is_cancelled: !p.is_cancelled
    });
    if (!error) {
      window.$message?.success(p.is_cancelled ? '已启用' : '已软停用（归因保留）');
      await loadPlans();
      emit('dirty');
    }
  } finally {
    saving.value = false;
  }
}

function handleDelete(p: Api.Irs.UnderlyingPlan) {
  window.$dialog?.warning({
    title: `删除「${TIER_LABELS[p.tier]} · ${p.action_label}」？`,
    content:
      '删了就查不到「当时打算怎么做」了；这条档位动作被成交笔记关联过的话，删除会让那些笔记的归因断链。只是暂时不做请用「软停用」。',
    positiveText: '仍要删除',
    negativeText: '取消',
    onPositiveClick: async () => {
      deletingId.value = p.id;
      try {
        const { error } = await deleteUnderlyingPlan(props.umId, p.id);
        if (!error) {
          window.$message?.success('已删除');
          await loadPlans();
          emit('dirty');
        }
      } finally {
        deletingId.value = null;
      }
    }
  });
}

/** 已配置动作的下拉项：软停用/启用 + 删除（点 tag 弹出） */
function planDropdown(p: Api.Irs.UnderlyingPlan) {
  return [
    { label: p.is_cancelled ? '启用' : '软停用（保留归因）', key: 'toggle' },
    { label: '删除', key: 'delete' }
  ];
}

function onPlanSelect(key: string | number, p?: Api.Irs.UnderlyingPlan) {
  if (!p) return;
  if (key === 'toggle') toggleCancel(p);
  else if (key === 'delete') handleDelete(p);
}

// ---------------- 归属成交（服务端分页 + 筛选，保持原状） ----------------
const tradeColumns = [
  { title: '分类', key: 'category', width: 70 },
  {
    title: '合约',
    key: 'symbol',
    width: 160,
    render: (t: UnderlyingTrade) => h('span', { style: 'user-select: text' }, t.symbol)
  },
  {
    title: '名称',
    key: 'name',
    width: 160,
    ellipsis: { tooltip: true },
    render: (t: UnderlyingTrade) => t.name ?? '-'
  },
  {
    title: '成交时间',
    key: 'trade_time',
    width: 160,
    render: (t: UnderlyingTrade) => t.trade_time?.slice(0, 19).replace('T', ' ') ?? '-'
  },
  { title: '买卖', key: 'b_s', width: 44 },
  { title: '沽购', key: 'c_p', width: 44, render: (t: UnderlyingTrade) => t.c_p ?? '-' },
  { title: '开平', key: 'o_c', width: 44, render: (t: UnderlyingTrade) => t.o_c ?? '-' },
  {
    title: '成交价',
    key: 'price',
    width: 100,
    align: 'right' as const,
    render: (t: UnderlyingTrade) => Number(t.price).toFixed(4)
  },
  { title: '数量', key: 'vol', width: 80, align: 'right' as const },
  {
    title: '发生额',
    key: 'amount_act',
    width: 110,
    align: 'right' as const,
    render: (t: UnderlyingTrade) => (t.amount_act != null ? Number(t.amount_act).toFixed(2) : '-')
  },
  {
    title: '档位动作',
    key: 'plan_id',
    width: 130,
    render: (t: UnderlyingTrade) => renderPlan(t)
  },
  {
    title: '想法',
    key: 'note_idea',
    width: 120,
    render: (t: UnderlyingTrade) => renderIdea(t)
  },
  { title: '账户', key: 'account', width: 60 }
];

/** 档位动作 id → 简称（与 /bills/bills 一致：档位·动作） */
const planLabelMap = computed(() => {
  const m = new Map<number, string>();
  for (const p of plans.value) m.set(p.id, `${p.tier_label}·${p.action_label}`);
  return m;
});

/** 档位动作列：点击进入「记一笔」，可改关联；未关联时也提供入口 */
function renderPlan(t: UnderlyingTrade) {
  if (t.plan_id == null) {
    return h(
      NButton,
      { text: true, size: 'tiny', class: 'opacity-60', onClick: () => openNote(t) },
      { default: () => '未关联' }
    );
  }
  const full = planLabelMap.value.get(t.plan_id) ?? `动作 #${t.plan_id}`;
  return h(
    NTooltip,
    { trigger: 'hover', placement: 'bottom-start', style: 'max-width: 460px' },
    {
      trigger: () =>
        h(
          'div',
          {
            class: 'cursor-pointer overflow-hidden whitespace-nowrap text-ellipsis text-12px',
            onClick: () => openNote(t)
          },
          full
        ),
      default: () => h('div', { style: 'white-space: pre-wrap' }, `档位动作 #${t.plan_id}\n${full}`)
    }
  );
}

/** 想法列：单行省略 + 悬停全文；点击进入「记一笔」 */
function renderIdea(t: UnderlyingTrade) {
  if (!t.note_idea) {
    return h(
      NButton,
      { text: true, size: 'tiny', class: 'opacity-60', onClick: () => openNote(t) },
      { default: () => '写想法' }
    );
  }
  const flat = t.note_idea.replace(/\s*\n\s*/g, ' ').trim();
  return h(
    NTooltip,
    { trigger: 'hover', placement: 'bottom-start', style: 'max-width: 460px' },
    {
      trigger: () =>
        h(
          'div',
          {
            class: 'cursor-pointer overflow-hidden whitespace-nowrap text-ellipsis text-12px',
            onClick: () => openNote(t)
          },
          flat
        ),
      default: () =>
        h('div', { style: 'white-space: pre-wrap' }, [
          flat,
          t.note_idea_at ? `\n落笔 ${t.note_idea_at.replace('T', ' ').slice(0, 16)}` : ''
        ])
    }
  );
}

// ---- 成交分页 + 档位动作 / 分类 / 账户 / 合约筛选（全部服务端，避免只在前 50 笔里筛） ----
const billsStore = useBillsStore();
const planFilter = ref<number | null>(null);
const categoryFilter = ref<string | null>(null);
const accountFilter = ref<string | null>(null);
const symbolFilter = ref('');
const tradeTotal = ref<number | null>(null);
const page = ref(1);
/** 归属成交默认 10 条/页，服务端分页；与列表页默认页大小一致 */
const pageSize = ref(10);
const planFilterOptions = computed(() =>
  plans.value.map(p => ({ label: `#${p.id} ${p.tier_label}·${p.action_label}`, value: p.id }))
);
// 分类选项用账单 store 的全局缓存（覆盖全部类别，不限当前页成交出现过的）
const categoryOptions = computed(() => billsStore.getCategoryOptions());
const accountOptions = computed(() => billsStore.getAccountOptions());

/** 拉取指定页；页码越界（如删了数据）时回退到第 1 页 */
async function loadTrades(targetPage = page.value) {
  const { data, error } = await fetchUnderlyingMonitorTrades(props.umId, {
    page: targetPage,
    pageSize: pageSize.value,
    planId: planFilter.value,
    category: categoryFilter.value,
    account: accountFilter.value,
    symbol: symbolFilter.value.trim()
  });
  if (error || !data) return;
  if (!data.items.length && targetPage > 1) {
    // 当前页已空（筛选条件变化或数据被删），回第 1 页
    await loadTrades(1);
    return;
  }
  trades.value = data.items;
  tradeTotal.value = data.total;
}

function handlePageChange(p: number) {
  page.value = p;
  loadTrades(p);
}

function handlePageSizeChange(size: number) {
  pageSize.value = size;
  page.value = 1;
  loadTrades(1);
}

/** 条件变化一律从第 1 页重查 */
function searchFromFirst() {
  page.value = 1;
  loadTrades(1);
}

// 条件变动实时筛选：下拉项变化立即从第 1 页重查
watch([planFilter, categoryFilter, accountFilter], searchFromFirst);

// 合约输入防抖 300ms 后实时筛选（服务端模糊查询，不每字符打接口）；清空立即查
let symbolTimer: ReturnType<typeof setTimeout> | undefined;
function handleSymbolFilterInput(value: string) {
  clearTimeout(symbolTimer);
  if (!value) {
    searchFromFirst();
    return;
  }
  symbolTimer = setTimeout(searchFromFirst, 300);
}

function resetFilters() {
  planFilter.value = null;
  categoryFilter.value = null;
  accountFilter.value = null;
  symbolFilter.value = '';
  searchFromFirst();
}

onMounted(() => {
  // 账户/分类选项复用账单 store 的全局缓存（首次拉取后不再重复请求）
  billsStore.loadAccounts();
  billsStore.loadCategories();
  loadPlans();
  loadTrades(1);
});

// ---- 记一笔弹窗（与账单页同一个面板：想法 + 档位动作整体保存） ----
const showNoteModal = ref(false);
const noteTrade = ref<UnderlyingTrade | null>(null);
const notePanelRef = ref<InstanceType<typeof BillNotePanel> | null>(null);

function openNote(t: UnderlyingTrade) {
  noteTrade.value = t;
  showNoteModal.value = true;
}

async function handleNoteSave() {
  const ok = await notePanelRef.value?.save();
  if (ok) {
    showNoteModal.value = false;
    // 只刷当前页成交（笔记变了 note_idea/plan_id 两列），不走 DetailDrawer 全量重拉
    await loadTrades(page.value);
    emit('dirty');
  }
}
</script>

<template>
  <div>
    <SectionBar :title="`档位动作(${plans.filter(p => !p.is_cancelled).length})`">
      <span class="text-12px text-gray-400">
        全标的共用预案：改一处即全部生效 · 档位改版后动作自动跟随 · 空档 = 这档什么都不做，也是决策
      </span>
    </SectionBar>
    <!--
      五档矩阵：极高在顶、极低在底；当前档整行高亮。
      动作列 = 该档白名单内的全部动作：已配置显示实心 tag（点弹出 停用/删除），
      未配置显示虚线「+ 动作名」占位（点击即登记，全标的生效），停用的灰显并注「已停用」。
    -->
    <table class="mb-12px w-full border-collapse text-13px">
      <thead>
        <tr class="text-left text-12px text-gray-500">
          <th class="border-b px-8px py-6px font-400" style="width: 120px">档位</th>
          <th class="border-b px-8px py-6px text-right font-400" style="width: 110px">档位价</th>
          <th class="border-b px-8px py-6px text-right font-400" style="width: 90px">距现价</th>
          <th class="border-b px-8px py-6px font-400">动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in matrixRows" :key="row.tier" :class="row.isCurrent ? 'bg-orange-50' : ''">
          <td class="border-b px-8px py-6px">
            <span :class="row.isCurrent ? 'font-600' : ''">{{ row.tierLabel }}</span>
            <NTag v-if="row.isCurrent" size="tiny" type="warning" :bordered="false" class="ml-6px">当前档</NTag>
          </td>
          <td class="border-b px-8px py-6px text-right" style="user-select: text">{{ row.ppText }}</td>
          <td class="border-b px-8px py-6px text-right text-12px">{{ row.dist }}</td>
          <td class="border-b px-8px py-6px">
            <div class="flex flex-wrap gap-6px">
              <template v-for="a in row.actions" :key="a.action">
                <!-- 已配置：实心/灰显 tag，点开下拉（软停用/删除） -->
                <NDropdown
                  v-if="a.plan"
                  trigger="click"
                  :options="planDropdown(a.plan)"
                  @select="key => onPlanSelect(key, a.plan)"
                >
                  <NTag
                    size="small"
                    :bordered="false"
                    :type="a.plan.is_cancelled ? 'default' : 'success'"
                    :class="a.plan.is_cancelled ? 'opacity-60' : ''"
                    class="cursor-pointer"
                  >
                    {{ a.label }}{{ a.plan.is_cancelled ? '（已停用）' : '' }}
                  </NTag>
                </NDropdown>
                <!-- 未配置：虚线占位，点击即登记该动作 -->
                <NTag
                  v-else
                  size="small"
                  dashed
                  type="default"
                  class="cursor-pointer opacity-70"
                  @click="addAction(row.tier, a.action)"
                >
                  + {{ a.label }}
                </NTag>
              </template>
            </div>
          </td>
        </tr>

        <!-- 非档位：虚线分隔，不与五档同色阶——它不是档位，没有档位价也没有距现价 -->
        <tr class="border-t border-dashed border-gray-300">
          <td class="px-8px py-6px text-gray-500">
            {{ offRow.tierLabel }}
            <NTooltip trigger="hover">
              <template #trigger>
                <span class="ml-2px cursor-help text-11px text-gray-400">ⓘ</span>
              </template>
              不因到档而发起的合法操作。逻辑止损 = 逻辑被证伪而离场（低档与中档白名单没有减仓
              动作，止损只能落这里）；持仓增利 = 有仓就做的常态收租 / 网格 / 做 T，与价格落在哪一档
              无关。不登记这些，会被「无关联=随性交易」判成违规。
              <br />
              <br />
              持仓增利 ≠ 高档的卖出认购：后者是「涨到高档才卖」，前者是「有仓就滚动卖」。价格在低档 仍持卖 call
              义务仓的，归持仓增利——归卖出认购会伪造一次高档减仓。
              <br />
              <br />
              移仓（换月 / 滚动）不在此处：平旧仓与开新仓两条腿都挂「发起该仓位的那条档位动作」，
              滚动盈亏才能并成一次循环的净额。拆开挂会把一次机械换月记成平一次 + 开一次。
            </NTooltip>
          </td>
          <td class="px-8px py-6px text-right text-gray-400">—</td>
          <td class="px-8px py-6px text-right text-gray-400">—</td>
          <td class="px-8px py-6px">
            <div class="flex flex-wrap gap-6px">
              <template v-for="a in offRow.actions" :key="a.action">
                <NDropdown
                  v-if="a.plan"
                  trigger="click"
                  :options="planDropdown(a.plan)"
                  @select="key => onPlanSelect(key, a.plan)"
                >
                  <NTag
                    size="small"
                    :bordered="false"
                    :type="a.plan.is_cancelled ? 'default' : 'info'"
                    :class="a.plan.is_cancelled ? 'opacity-60' : ''"
                    class="cursor-pointer"
                  >
                    {{ a.label }}{{ a.plan.is_cancelled ? '（已停用）' : '' }}
                  </NTag>
                </NDropdown>
                <NTag
                  v-else
                  size="small"
                  dashed
                  type="default"
                  class="cursor-pointer opacity-70"
                  @click="addAction(offRow.tier, a.action)"
                >
                  + {{ a.label }}
                </NTag>
              </template>
            </div>
          </td>
        </tr>
      </tbody>
    </table>

    <SectionBar :title="`归属成交(${tradeTotal ?? trades.length}笔)`">
      <span class="text-12px text-gray-400">点「档位动作」或「想法」可关联动作、写想法</span>
    </SectionBar>
    <div class="mb-8px flex flex-wrap items-center gap-8px">
      <NSelect
        v-model:value="planFilter"
        :options="planFilterOptions"
        clearable
        filterable
        size="small"
        placeholder="按档位动作筛选"
        style="width: 190px"
      />
      <NSelect
        v-model:value="categoryFilter"
        :options="categoryOptions"
        clearable
        filterable
        size="small"
        placeholder="按分类筛选"
        style="width: 110px"
      />
      <NSelect
        v-model:value="accountFilter"
        :options="accountOptions"
        clearable
        size="small"
        placeholder="按账户筛选"
        style="width: 130px"
      />
      <NInput
        v-model:value="symbolFilter"
        clearable
        size="small"
        placeholder="合约/名称模糊筛选，实时"
        style="width: 200px"
        @update:value="handleSymbolFilterInput"
      />
      <NButton size="small" @click="resetFilters">重置</NButton>
    </div>
    <UnderlyingDataTable :columns="tradeColumns" :data="trades" :page-size="0" />
    <div class="mt-8px flex justify-end">
      <NPagination
        :page="page"
        :page-size="pageSize"
        :item-count="tradeTotal ?? trades.length"
        :page-sizes="[10, 20, 50, 100]"
        :prefix="() => `共 ${tradeTotal ?? trades.length} 笔`"
        show-size-picker
        @update:page="handlePageChange"
        @update:page-size="handlePageSizeChange"
      />
    </div>

    <!-- 记一笔：想法 + 档位动作（与账单页同一个面板） -->
    <NModal
      v-model:show="showNoteModal"
      preset="card"
      title="记一笔：想法与档位动作"
      class="w-640px"
      :mask-closable="false"
    >
      <div v-if="noteTrade" class="mb-8px text-12px text-gray-500">
        {{ noteTrade.trade_time?.slice(0, 16).replace('T', ' ') }} · {{ noteTrade.name }} ({{ noteTrade.symbol }}) ·
        {{ noteTrade.b_s }}{{ noteTrade.o_c }}
      </div>
      <BillNotePanel
        ref="notePanelRef"
        :key="`note-${noteTrade?.id ?? 0}`"
        :bill-id="noteTrade?.id ?? null"
        :trade-time="noteTrade?.trade_time ?? null"
        :category="noteTrade?.category ?? null"
        :plans="plans"
      />
      <template #footer>
        <NSpace justify="end">
          <NButton @click="showNoteModal = false">关闭</NButton>
          <NButton @click="handleNoteSave">保存</NButton>
        </NSpace>
      </template>
    </NModal>
  </div>
</template>
