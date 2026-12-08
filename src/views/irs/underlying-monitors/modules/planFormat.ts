/**
 * 档位动作的显示口径 —— 「档位动作与成交」Tab 与「概览」Tab 共用。
 *
 * 2026-12-08 改造：原剧本（触发价/合约/手数）收成 (标的, 档位, 动作) 三元组，
 * 显示口径随之换成档位顺序与动作中文标签。与后端 UnderlyingPlan.TIER_ACTIONS /
 * ACTION_LABELS 一一对应——两处各写一套迟早分叉，改后端记得同步这里。
 */

/** 档位顺序（极低 → 极高），矩阵渲染固定按它排，空档不隐藏。
 *  只含五档：非档位（off）不入此列，由矩阵下方单列一行渲染。 */
export const TIER_ORDER = ['pp_el', 'pp_l', 'pp_m', 'pp_h', 'pp_eh'] as const;

/** 非档位：不因到档而发起的合法操作（逻辑止损 / 持仓增利）。
 *  不加这一档，「无关联=随性交易」的判据会把纪律止损误判成违规——低档与中档
 *  白名单里没有减仓动作，逻辑破坏时无格可挂。
 *  移仓不在其中（2026-12-08 删除）：移仓跟着「发起该仓位的那条档位动作」走，
 *  否则一次换月会被记成平一次 + 开一次。 */
export const OFF_TIER = 'off';

/** 档位中文标签 */
export const TIER_LABELS: Record<string, string> = {
  pp_el: '极低档',
  pp_l: '低档',
  pp_m: '中档',
  pp_h: '高档',
  pp_eh: '极高档',
  off: '非档位'
};

/** 动作中文标签（与后端 ACTION_LABELS 同源；hold 已删——持仓不动没有可执行交易） */
export const ACTION_LABELS: Record<string, string> = {
  add_position: '主动加仓',
  buy_call: '买认购',
  sell_put: '卖出认沽',
  build_base: '建基础仓',
  trim: '减仓',
  sell_call: '卖出认购',
  close: '平仓',
  buy_put: '买认沽',
  stop_loss: '逻辑止损',
  hold_income: '持仓增利'
};

/** 各档位允许的动作（白名单，与后端 TIER_ACTIONS 同源） */
export const TIER_ACTIONS: Record<string, string[]> = {
  pp_el: ['add_position', 'buy_call'],
  pp_l: ['sell_put', 'add_position'],
  pp_m: ['build_base'],
  pp_h: ['trim', 'sell_call'],
  pp_eh: ['close', 'buy_put'],
  off: ['stop_loss', 'hold_income']
};

/** 去尾零的数值显示（档位价可能是 3.6200 这种） */
export function fmtPlanNum(v: number | string | null | undefined) {
  if (v == null || v === '') return '—';
  return String(
    Number(v)
      .toFixed(4)
      .replace(/\.?0+$/, '')
  );
}
