<script setup lang="ts">
/**
 * 标的档案抽屉（2026-10-30 架构升级）
 *
 * 开抽屉时只拉「概览最小集」detail（瘦身版），各 Tab 数据切到时懒加载。
 * 每个 Tab 完全自治：写操作后只刷自己那份数据，不再 emit('refresh') 级联。
 * 列表刷新（fetchData）统一在抽屉关闭时触发一次。
 *
 * ⚠️ 关联键一律用 `symbol`：主表 `id` 会漂移（历史上删过约 47 次，AUTO_INCREMENT 已到 56
 * 而只有 8 行），拿 id 做跨表引用迟早指错行。
 */
import { ref, computed, watch } from 'vue';
import { NButton, NTag } from 'naive-ui';
import { fetchUnderlyingMonitorDetail, syncIrs, type UnderlyingMonitorDetail } from '@/service/api';
import { executeSync } from '@/utils/sync-feedback';
import { fmtPrice } from '@/views/irs/risk-board/modules/utils';
import { TIER_NAMES, TIER_BANDS, toSubjectRow } from '@/views/risk/modules/types';
import OverviewTab from './OverviewTab.vue';
import MarketStatsTab from './MarketStatsTab.vue';
import FinanceTab from './FinanceTab.vue';
import ResearchVersionPanel from './ResearchVersionPanel.vue';
import VersionTab from './VersionTab.vue';
import PlanTab from './PlanTab.vue';

defineOptions({ name: 'UnderlyingDetailDrawer' });

const props = defineProps<{
  show: boolean;
  /** 列表行；只用于首屏骨架，真实数据以 detail 为准 */
  row: Api.Irs.UnderlyingMonitor | null;
}>();

const emit = defineEmits<{
  (e: 'update:show', v: boolean): void;
  (e: 'edit', row: Api.Irs.UnderlyingMonitor): void;
  /** 抽屉关闭时通知父组件刷列表（可能主题/zone/结论等列表字段变了） */
  (e: 'changed'): void;
}>();

const loading = ref(false);
/** 标题栏「拉取最新价」专用 loading：与 detail 的 loading 分离，避免刷新时整页闪烁 */
const quoteLoading = ref(false);
/** 行情同步成功次数：传给档位 Tab，联动重算到档情景（基准价 um.price 变了） */
const priceVersion = ref(0);
/** 写操作计数：通知概览 Tab 重拉投资逻辑只读表（增删改逻辑后概览明细要跟上） */
const logicVersion = ref(0);
const detail = ref<UnderlyingMonitorDetail | null>(null);
const tab = ref('overview');
/** 抽屉打开期间有无任何写操作 — 决定关闭时要不要 emit('changed') */
let dirty = false;

const visible = computed({
  get: () => props.show,
  set: v => emit('update:show', v)
});

const um = computed(() => detail.value?.um ?? props.row);

/**
 * K 线右侧档位带的五档（2026-11-30）：主表 pp_el…pp_eh 归一为「档名+档位价」升序数组。
 * 五档齐全且严格递增才返回，否则 null（K 线图不渲染档位带，防手填错序数据画歪）。
 * 与 /risk 刻度条同一套归一（toSubjectRow.pp）与递增判据，不另写一份口径。
 */
const klineTiers = computed(() => {
  const row = um.value;
  if (!row) return null;
  const pp = toSubjectRow(row).pp;
  if (!pp) return null;
  const seq = TIER_BANDS.map(b => pp[b] as number);
  if (!seq.every((v, i) => i === 0 || seq[i - 1] < v)) return null;
  return TIER_BANDS.map(b => ({ name: TIER_NAMES[b], price: pp[b] as number }));
});

const title = computed(() => {
  const v = um.value;
  if (!v) return '标的档案';
  return `${v.symbol} ${v.name ?? ''}`.trim();
});

/** 标题栏直接显示标的当前价（um.price = 最新价）；未登记时不占位。
 *  价格格式走全站统一 fmtPrice（最多 4 位、去尾零），与其它价格列一致。 */
const currentPrice = computed(() => um.value?.price ?? null);

/** 头部标签：主题 / 类型 / 最新研究结论 / 复核到期 */
const headerTags = computed(() => {
  const v = um.value;
  if (!v) return [];
  const tags: Array<{ text: string; type: 'default' | 'info' | 'warning' | 'error' | 'success' }> = [];
  if (v.theme) tags.push({ text: v.theme, type: 'info' });
  // 档位带（P0-1）+ 当前档位对应的 PE/PB 分位（P0-4 纠偏，仅指数标的有值）
  if (v.zone) tags.push({ text: v.zone, type: 'info' });
  if (v.pe_pct != null || v.pb_pct != null) {
    const pe = v.pe_pct != null ? Number(v.pe_pct).toFixed(1) : '—';
    const pb = v.pb_pct != null ? Number(v.pb_pct).toFixed(1) : '—';
    tags.push({ text: `PE 分位 ${pe}% / PB 分位 ${pb}%`, type: 'warning' });
  }
  const latest = detail.value?.latest_research;
  if (latest?.conclusion) tags.push({ text: latest.conclusion, type: 'success' });
  else tags.push({ text: '未做研究', type: 'warning' });
  if (latest?.next_review && latest.next_review < new Date().toISOString().slice(0, 10)) {
    tags.push({ text: `复核到期 ${latest.next_review}`, type: 'error' });
  }
  return tags;
});

/**
 * 请求序号：连续快速切换标的时只认最后一次响应，
 * 否则先发的慢请求后到，会把上一个标的的 detail 盖到新标的上。
 */
let loadSeq = 0;

/** withSpin=false 用于「只更新数据」的静默重拉（如行情同步后），不闪整页遮罩 */
async function load(withSpin = true) {
  if (!props.row) return;
  const seq = ++loadSeq;
  if (withSpin) loading.value = true;
  try {
    const { data, error } = await fetchUnderlyingMonitorDetail(props.row.id);
    if (seq !== loadSeq) return; // 已被更新的请求取代，丢弃旧响应
    if (!error && data) detail.value = data;
  } finally {
    if (seq === loadSeq && withSpin) loading.value = false;
  }
}

/**
 * 标题栏「现价」旁的更新标志：与列表页「行情」按钮同一接口
 * syncIrs('underlying-monitor')（gm current → 写 um.price → flush 触发 pv_* 钩子）。
 * 成功后静默重拉 detail 让现价 / zone / 分位标签跟上，并标记 dirty 让关抽屉时刷列表；
 * priceVersion +1 通知已挂载的档位 Tab 重算到档情景（基准价变了，pct 也随之变）。
 */
async function handleRefreshPrice() {
  await executeSync(
    () => syncIrs('underlying-monitor'),
    quoteLoading,
    async () => {
      dirty = true;
      await load(false);
      priceVersion.value += 1;
    }
  );
}

/** 子 Tab 写操作后标记 dirty，并刷新 detail（让概览 Tab 的计数/剧本列表跟上最新状态） */
function markDirty() {
  dirty = true;
  // 幂等：抽屉还开着就重拉一次概览数据（PlanTab 改档位动作后概览的生效数会变）
  if (visible.value) load();
  // 通知概览 Tab 重拉投资逻辑只读表（LogicTab 增删改逻辑后 emit('dirty') 走到这里）
  logicVersion.value += 1;
}

watch(
  () => [props.show, props.row?.id] as const,
  ([show]) => {
    if (show) {
      // 换标的时回到概览，避免停在上一个标的的档位 Tab 上误改
      tab.value = 'overview';
      dirty = false;
      // 换标的必须先清空 detail：各 Tab 的懒加载数据都在自己的 onMounted 里拉，
      // 组件不销毁就不会重拉。清空 detail 会让 NTabs（v-else）整体卸载再挂载，
      // 各 Tab 才会带着新标的重新 onMounted；否则概览的「对应交易代码」会一直停在上一个标的。
      if (detail.value && props.row && detail.value.um.id !== props.row.id) detail.value = null;
      load();
    } else {
      // 抽屉关闭：有写操作才刷列表（1 次列表查询可接受）
      if (dirty) {
        emit('changed');
        dirty = false;
      }
    }
  },
  { immediate: true }
);

function goTab(name: string) {
  tab.value = name;
}

/**
 * 编辑入口必须传 detail 里的**最新** um，不是父页给的骨架行：
 * 在抽屉里点过「拉取最新价」后 detail.um.price 已变而 props.row 没变，
 * 若仍用骨架行回填，展开行情折叠再提交就会把旧价写回库。
 */
function openEdit() {
  const target = um.value;
  if (target) emit('edit', target);
}

/** 宿主在编辑保存后调：静默重拉档案，标题 / 主题 / 现价标签立即跟上，不用关掉重开 */
defineExpose({ refresh: () => load(false) });
</script>

<template>
  <!--
    宽度用百分比：档位/计划/成交三个表加起来最宽 1210px，固定 1080 会把列挤到换行；
    72%（11-10 定稿：66% → 80% → 75% → 72%；与 bds/option-market 同步清单抽屉统一）：
    1920 屏约 1382px 能铺开 1210px 的表格，1600 屏约 1152px ⇒ 走横向滚动。
    框架自带的主题设置面板（400px）不在此列，不动。
  -->
  <NDrawer v-model:show="visible" width="72%" placement="right">
    <NDrawerContent :title="title" closable :native-scrollbar="false">
      <template #header>
        <div class="flex flex-wrap items-center gap-8px">
          <span class="font-500">{{ title }}</span>
          <span v-if="currentPrice != null" class="font-600">现价 {{ fmtPrice(currentPrice) }}</span>
          <NTooltip trigger="hover">
            <template #trigger>
              <NButton size="tiny" text :loading="quoteLoading" aria-label="拉取最新价" @click="handleRefreshPrice">
                <template #icon><SvgIcon icon="mdi:sync" /></template>
              </NButton>
            </template>
            拉取最新价（同步实时行情，与列表页「行情」按钮同接口）
          </NTooltip>
          <NTag v-for="t in headerTags" :key="t.text" size="small" :bordered="false" :type="t.type">
            {{ t.text }}
          </NTag>
          <NButton v-if="um" size="tiny" text class="ml-8px" @click="openEdit">编辑标的信息</NButton>
        </div>
      </template>

      <NSpin :show="loading">
        <div v-if="!detail" class="py-40px text-center text-gray-400">载入中…</div>
        <!--
          去掉 animated（动画 + v-if 冲突）。
          用 lazy 让每个 Tab 只在**第一次切到时** mount — 触发 onMounted 懒加载接口。
          之后再切回来组件不销毁，数据保留在子组件的 ref 里，直接展示。
        -->
        <NTabs v-else v-model:value="tab" type="line">
          <!-- 概览：首屏直接渲染，跟 detail 接口一起秒开 -->
          <NTabPane name="overview" tab="概览" display-directive="show">
            <OverviewTab :detail="detail" :logic-version="logicVersion" @goto="goTab" />
          </NTabPane>
          <!-- 估值与走势（2026-11-08）：懒加载，一次拉分位/估值/收益/回撤；关联键用 symbol -->
          <NTabPane name="market" tab="估值与走势" display-directive="show:lazy">
            <MarketStatsTab :symbol="detail.um.symbol" :tiers="klineTiers" />
          </NTabPane>
          <!-- 财务分析（2026-11-17）：懒加载，年报序列 + 快照卡；个股/指数统一 symbol 零分流 -->
          <NTabPane name="finance" tab="财务分析" display-directive="show:lazy">
            <FinanceTab :symbol="detail.um.symbol" />
          </NTabPane>
          <!-- 其他 Tab：show:lazy = 第一次激活才 mount，之后保持挂载（v-show），切回零等待 -->
          <!-- 研究与复盘（2026-11-27 合并）：逻辑、复盘作为子组件嵌在 ResearchVersionPanel 内 -->
          <NTabPane name="research" tab="研究与复盘" display-directive="show:lazy">
            <ResearchVersionPanel :um-id="detail.um.id" :symbol="detail.um.symbol" @dirty="markDirty" />
          </NTabPane>
          <!-- 档位 + 到档情景（2026-11-09 合并；2026-11-10 起情景在档位 Tab 内直接展示） -->
          <NTabPane name="version" tab="档位" display-directive="show:lazy">
            <VersionTab
              :um-id="detail.um.id"
              :symbol="detail.um.symbol"
              :price-version="priceVersion"
              @dirty="markDirty"
            />
          </NTabPane>
          <NTabPane name="plan" tab="档位动作与成交" display-directive="show:lazy">
            <PlanTab :um-id="detail.um.id" :symbol="detail.um.symbol" :um="detail.um" @dirty="markDirty" />
          </NTabPane>
        </NTabs>
      </NSpin>

      <template #footer>
        <div class="text-12px text-gray-400">
          关联键用 symbol（id 会漂移）；主题只在本页维护；映射的编辑入口在合约页
        </div>
      </template>
    </NDrawerContent>
  </NDrawer>
</template>
