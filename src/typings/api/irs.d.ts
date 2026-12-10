declare namespace Api {
  /** 估值模块 */
  namespace Irs {
    /** 贴水监测（对应 DiscountMonitorOut，共 16 字段，合并配置与监测） */
    interface DiscountMonitor {
      /** 主键 */
      id: number;
      /** 连续合约 */
      symbol_con: string;
      /** 真实合约 */
      symbol: string | null;
      /** 主力 */
      is_main: boolean;
      /** 合约类别 */
      symbol_type: string | null;
      /** 连续合约名称 */
      con_name: string | null;
      /** 标的代码 */
      symbol_ud: string | null;
      /** 到期日 */
      delisted_date: string | null;
      /** 剩余天数 */
      days_left: number | null;
      /** 持仓量 */
      position: number | null;
      /** 合约现价 */
      price: number | null;
      /** 基础现价 */
      price_ud: number | null;
      /** 贴水 */
      discount: number | null;
      /** 贴水率(%) */
      ratio: number | null;
      /** 贴水率(%Y) */
      ratio_y: number | null;
      /** 创建时间 */
      create_time: string;
      /** 更新时间 */
      update_time: string;
    }

    /** 同步结果（{status, message}） */
    interface SyncResult {
      /** 同步状态 */
      status: string;
      /** 同步消息 */
      message: string;
    }

    /** 标的监测（对应 UnderlyingMonitorOut，主表 27 字段 + 9 个 v3 派生字段） */
    interface UnderlyingMonitor {
      /** 代码（业务主键，API 禁改） */
      symbol: string;
      /** 名称 */
      name: string | null;
      /** 主题（唯一定义处，跨合约聚合用） */
      theme: string | null;
      /** 估值价-极低 */
      pp_el: number | null;
      /** 估值价-低 */
      pp_l: number | null;
      /** 估值价-中 */
      pp_m: number | null;
      /** 估值价-高 */
      pp_h: number | null;
      /** 估值价-极高 */
      pp_eh: number | null;
      /** 上年末收盘价 */
      py_close: number | null;
      /** 年高 */
      y_high: number | null;
      /** 年低 */
      y_low: number | null;
      /** 最新价 */
      price: number | null;
      /** 年高(%) */
      pv_yh: number | null;
      /** 年低(%) */
      pv_yl: number | null;
      /** 最新(%) */
      pv_yy: number | null;
      /** 极低(%) */
      pv_el: number | null;
      /** 低(%) */
      pv_l: number | null;
      /** 中(%) */
      pv_m: number | null;
      /** 高(%) */
      pv_h: number | null;
      /** 极高(%) */
      pv_eh: number | null;
      /** 极低(y%) */
      pv_el_y: number | null;
      /** 低(y%) */
      pv_l_y: number | null;
      /** 中(y%) */
      pv_m_y: number | null;
      /** 高(y%) */
      pv_h_y: number | null;
      /** 极高(y%) */
      pv_eh_y: number | null;
      /** 目标合约敞口占总体风险敞口比例（%；null=未设定；编辑走 PUT underlying-monitors 显式携带语义） */
      target_exposure_pct: number | null;
      /** 派生：当前所处档位区间（带语义：极低~低 / 低~中 …，左闭右开） */
      zone: string | null;
      /** 派生：当前档位对应 PE 分位（pct_10y，仅指数标的有效，其余 null） */
      pe_pct: number | null;
      /** 派生：当前档位对应 PB 分位（pct_10y，仅指数标的有效，其余 null） */
      pb_pct: number | null;
      /** 派生：当前生效档位版本日期 */
      pp_effective_date: string | null;
      /** 派生：档位版本总数 */
      pp_version_count: number | null;
      /** 派生：最早的未来版日期（页面提示「待生效 X-XX」） */
      pp_pending_date: string | null;
      /** 派生：最新研究定稿日 */
      research_date: string | null;
      /** 派生：最新研究结论 */
      research_conclusion: string | null;
      /** 派生：下次复核日 */
      next_review: string | null;
      /**
       * 派生：标的项下持仓风险敞口合计（bills_group_symbol 按归属汇总 SUM(risk_exposure)）。
       * 与标的推演 subject_exposure 同源；null = 未设置，列表显示 '-' 且排最后。
       * 列表在后端按该值倒序（分页前 ORDER BY），前端不二次排序。
       */
      risk_exposure: number | null;
      /** 派生：标的项下持仓市值合计（bills_group_symbol 按归属汇总 SUM(value_total)；null = 无数据） */
      value_total: number | null;
      /** 派生：标的项下浮动盈亏合计（bills_group_symbol 按归属汇总 SUM(pf_total)，账面口径） */
      pf_total: number | null;
      /** 主键（会漂移，关联键一律用 symbol） */
      id: number;
      /** 创建时间 */
      create_time: string;
      /** 更新时间 */
      update_time: string;
    }

    /** 档位版本（对应 UnderlyingVersionOut）：五档 + 现算 pv_* + 状态 + 与上一版差值 */
    interface UnderlyingVersion {
      id: number;
      symbol: string;
      /** 生效日：`effective_date <= D` 的最大版就是 D 日的档位 */
      effective_date: string;
      note: string | null;
      pp_el: number | null;
      pp_l: number | null;
      pp_m: number | null;
      pp_h: number | null;
      pp_eh: number | null;
      pv_el: number | null;
      pv_l: number | null;
      pv_m: number | null;
      pv_h: number | null;
      pv_eh: number | null;
      pv_el_y: number | null;
      pv_l_y: number | null;
      pv_m_y: number | null;
      pv_h_y: number | null;
      pv_eh_y: number | null;
      /** current = 当前生效 / history = 历史 / pending = 未来日 */
      status: 'current' | 'history' | 'pending';
      /** 是否还有更晚的未来版 */
      pending_next: boolean;
      /** 相对上一版各档位差值（字段名 -> number） */
      diff: Record<string, number>;
      create_time: string;
      update_time: string;
    }

    /** 标的研究（对应 UnderlyingResearchOut，按 research_date 留版） */
    interface UnderlyingResearch {
      id: number;
      symbol: string;
      /** 研究定稿日（版本键） */
      research_date: string;
      /** 数据截止日（回放当时的价与估值） */
      data_asof: string | null;
      /** 核心论点：买什么（≤80 字，不写价格/估值/档位） */
      thesis: string | null;
      /** 结论（枚举：买入/增持/持有/观望/减持/卖出） */
      conclusion: string | null;
      /** 最大风险（≤120 字，含时点+阈值） */
      max_risk: string | null;
      /** 前提条件（≤200 字，只写标的层阈值，组合约束不写） */
      pre_condition: string | null;
      /** 下次复核日 */
      next_review: string | null;
      /** 报告文件名（唯一双向链，不含 .md） */
      report_ref: string | null;
      /** 摘要（≤500 字，不写价格快照） */
      research_brief: string | null;
      create_time: string;
      update_time: string;
    }

    /** 档位动作（对应 UnderlyingPlanOut；2026-12-10 去标的化：全局预案 (档位,动作) 二元组，所有标的共用） */
    interface UnderlyingPlan {
      id: number;
      /** 档位：pp_el / pp_l / pp_m / pp_h / pp_eh */
      tier: string;
      /** 动作枚举（9 个，后端白名单校验） */
      action_type: string;
      /** 软停用（保留归因：停用不删行） */
      is_cancelled: boolean;
      /** 派生：档位中文标签（极低/低档/中档/高档/极高/无档） */
      tier_label: string;
      /** 派生：动作中文标签（卖认沽…） */
      action_label: string;
      create_time: string;
      update_time: string;
    }

    /** 投资逻辑（对应 UnderlyingLogicOut） */
    interface UnderlyingLogic {
      id: number;
      symbol: string;
      seq: number;
      content: string;
      /** 定价依据 */
      pricing: string | null;
      /** 状态：完好 / 减弱 / 破坏（与 models.UnderlyingLogic.STATE_CHOICES 一致） */
      state: string;
      state_at: string | null;
      evidence: string | null;
      create_time: string;
      update_time: string;
    }

    /** 归属覆盖率行（每个标的的合约行数与成交笔数） */
    interface UnderlyingCoverageRow {
      symbol: string;
      name: string | null;
      group_rows: number | null;
      bill_rows: number | null;
    }

    /** 未归属合约行 */
    interface UnderlyingUnmappedRow {
      id: number;
      category: string;
      symbol: string;
      count: number | null;
      pf_total: number | null;
      bill_rows: number | null;
    }

    /** 状态变更审计日志行（append-only，复盘回放） */
    interface UnderlyingLogicState {
      id: number;
      /** logic=逻辑状态演化；logic_pricing=定价情况演化（历史行或有 invalidate，证伪已删除） */
      subject_type: 'logic' | 'logic_pricing' | 'invalidate';
      subject_id: number;
      symbol: string;
      from_state: string | null;
      to_state: string;
      /** 变更日期（append-only 行创建即变更；前端只取日期部分） */
      create_time: string;
      note: string | null;
    }

    /** 总体风险敞口设置（单行，决策层） */
    interface UmRiskConfig {
      id: number;
      /** 总体风险敞口（金额，人工设置；null=未设置） */
      total_risk_exposure: number | null;
      note: string | null;
    }

    /** 敞口监测单标的行 */
    interface ExposureMonitorItem {
      /** 标的代码（COALESCE(underlying_symbol, symbol)） */
      symbol: string;
      /** 标的名称（不在标的监测表时为 null） */
      name: string | null;
      /** 对应 irs_underlying_monitor.id（null=未建标的档案，目标比例不可编辑） */
      monitor_id: number | null;
      /** 当前合约敞口合计（与标的列表「风险敞口」列同源） */
      current_exposure: number | null;
      /** 当前占比 = 当前敞口 ÷ 总体风险敞口（%） */
      current_pct: number | null;
      /** 目标占比（irs_underlying_monitor.target_exposure_pct） */
      target_pct: number | null;
      /** 偏差 = 当前占比 − 目标占比（%） */
      drift_pct: number | null;
      /** over=超限 / normal=正常 / no_target=未设目标 / no_config=总体敞口未设置 */
      status: 'over' | 'normal' | 'no_target' | 'no_config';
    }

    /** 敞口监测响应：总额监测 + 标的明细 + 配置软校验 */
    interface ExposureMonitor {
      /** 总体风险敞口设置值（null=未设置） */
      total_risk_exposure: number | null;
      /** 当前敞口总额（GroupAcc '合计' 行直取；null=合计行缺失） */
      current_exposure: number | null;
      /** 使用率 = 当前总额 ÷ 总体敞口（%） */
      usage_pct: number | null;
      /** Σ各标的当前敞口 */
      items_exposure_sum: number | null;
      /** 差额 = 当前总额 − Σ标的敞口（流水行/平仓行等口径差额） */
      diff_exposure: number | null;
      /** Σ目标比例（%） */
      targets_sum_pct: number | null;
      /** Σ目标比例 > 100% 软提示 */
      targets_sum_over: boolean;
      items: ExposureMonitorItem[];
    }

    /** 最新分位表单标的行（GET /irs/um-percentile/stats） */
    interface UmPctLatestSubject {
      /** 标的代码（gm 格式） */
      symbol: string;
      /** index / stock */
      subject_type: string;
      /** 锚点：该标的上游估值序列最后一个交易日 */
      as_of: string | null;
      /** PE 10 年分位（0~100，status 非 ok 时为 null） */
      pe_pct_10y: number | null;
      /** PB 10 年分位（0~100） */
      pb_pct_10y: number | null;
      /** ok / loss / no_data */
      status_pe: string;
      status_pb: string;
    }

    /** 最新分位表状态（一标的一行，范围固定=标的监测表） */
    interface UmPctLatestStats {
      /** 表内行数（≤ 监测表标的数） */
      rows: number;
      /** 最近一次刷新时刻 */
      calc_at: string | null;
      /** 表内最老刷新时刻（多标的不同批写入时用于判新鲜度） */
      oldest_calc_at: string | null;
      subjects: UmPctLatestSubject[];
      /** 各标的所属上游估值表末日 */
      source_as_of: Record<string, string | null>;
    }

    // ==================== 风险看板（2026-11-08 自 Api.Bills 迁入） ====================

    /** 风险看板-账户风险卡 */
    interface RiskBoardAccount {
      /** 基准净值（模型盯市修正后） */
      net0: number;
      /** 融资余额 */
      fin: number;
      /** 客户权益 = net0 + 融资 */
      eq: number;
      /** 保证金占用 */
      margin: number;
      /** 真实风险度 = 保证金 / 净资产 */
      real: number | null;
      /** 交易所风险度 = 保证金 / 客户权益 */
      exch: number | null;
      /** 自有资金保证金覆盖率 = 净资产 / 保证金 */
      coverage: number | null;
      /** 是否已触发追保（交易所口径）；账户卡不返回，仅情景行提供 */
      breached?: boolean;
      /** 账户层面全部持仓的账面浮盈（bills_group_acc.pf_total，排除合计） */
      pf_now: number;
      /** 账户风险敞口（bills_group_acc.risk_exposure，人工确认口径，含账户全部持仓）；null = 全部未设置 */
      risk_exposure: number | null;
    }

    /** 风险看板-逐仓持仓 */
    interface RiskBoardPosition {
      /** 账户 */
      acct: string;
      /** 交易代码 */
      symbol: string;
      /** 品种：fut / call / put / sec */
      kind: string;
      /** 情景分组键 */
      und_key: string | null;
      /** 持仓数量 */
      qty: number;
      /** 名义市值 */
      nominal: number;
      /** 最大亏损；null=卖认购理论上行无上限 */
      max_loss: number | null;
      /** 标的变动 1% 的盈亏敏感度 */
      drop1_loss: number;
      /** 当前保证金 */
      margin_now: number;
      /** 当前盈亏：该合约在本账户的账面浮盈（bills_group.pf_total，按账户×合约聚合） */
      pf_now: number;
      /** C=认购 / P=认沽（仅期权） */
      cp: string | null;
      /** long=买方 / short=卖方（仅期权） */
      side: string | null;
      /** 行权价（仅期权） */
      strike: number | null;
      /** 到期日 ISO 字符串（仅期权） */
      expiry: string | null;
      /** 剩余天数（仅期权） */
      days: number | null;
      /** 盯市单价：期权=盯市价（结算价优先）、期货/证券=bills_group 持仓现价；无行情为 null */
      px: number | null;
      /** 隐含波动率（仅期权） */
      sigma: number | null;
      /** delta（仅期权） */
      delta: number | null;
    }

    /** 风险看板-单情景逐仓明细 */
    interface RiskBoardDetail {
      /** 交易代码 */
      name: string;
      /** 账户 */
      acct: string;
      /** 品种：fut / call / put / sec */
      kind: string;
      /** 保证金公式族：cffex / etf / shex */
      mtype: string | null;
      /** 情景分组键 */
      und_key: string | null;
      /** 该情景下的保证金 */
      margin: number;
      /** 该情景下的盈亏（正=亏） */
      loss: number;
      /** 另一时点（now ⇄ expiry）逐仓盈亏（正=亏）；仅 detail=true */
      loss_other: number | null;
    }

    /** 风险看板-单情景 × 账户 */
    interface RiskBoardScenario {
      /** 组合亏损（正=亏，负=盈） */
      loss: number;
      /** 剩余净值 */
      net: number;
      /** 保证金占用 */
      margin: number;
      /** 真实风险度 */
      real: number | null;
      /** 交易所风险度 */
      exch: number | null;
      /** 是否追保 */
      breached: boolean;
      /** 逐仓明细（仅 ALL 行且 detail=true） */
      detail: RiskBoardDetail[] | null;
    }

    /** 风险看板-追保临界点 */
    interface RiskBoardFirstCall {
      /** 账户 */
      account: string;
      /** 临界跌幅；负数=上涨侧触发 */
      drop: number;
      /** down / up / now */
      direction: string;
      /** 临界点剩余净值 */
      net: number | null;
      /** 临界点保证金 */
      margin: number | null;
    }

    /** 单品种组额度读数（结构集中度控制，与两道防线正交） */
    interface BudgetScope {
      scope: string;
      /** 中文名 */
      name: string;
      /** 该组当前保证金占用 */
      margin: number;
      /** 占账户净值比例 */
      pct: number | null;
      /** 上限；null = 未设上限（只报不判） */
      cap: number | null;
      /** 额度 = net0 × cap − margin */
      headroom: number | null;
      /** ok / over / unknown */
      status: string;
    }

    /** 单道防线（到档情景）余缺读数 */
    interface BudgetLine {
      /** 低档 / 极低档 */
      label: string;
      /** 分母口径：net（R 防线，自有资金）/ eq（E 防线，客户权益含融资） */
      denom: string;
      /** 阈值（budget_tier_r / budget_tier_e，默认 1） */
      cap: number | null;
      /** 到档情景保证金 */
      margin_at: number | null;
      /** 到档情景分母 */
      denom_at: number | null;
      /** 到档风险度；分母非正（穿仓）为 null */
      ratio: number | null;
      /** margin_at − cap × denom_at；>0 = 超限 */
      gap: number | null;
      /** 需入金 = gap ÷ cap（达标时恒 0） */
      fund_needed: number | null;
      /** 剩余空间 = −gap（缺口时恒 0） */
      left: number | null;
    }

    /** 单账户预算卡（档位锚定双防线） */
    interface BudgetAccount {
      net0: number;
      /** 账面净值（acc_aset − diff_br） */
      book_net: number;
      /** net0 − 账面净，非 0 时必须提示（BS 重估差） */
      book_gap: number;
      margin: number;
      /** r（低档防线R）/ e（极低档防线E） */
      lines: Record<string, BudgetLine>;
      by_scope: BudgetScope[];
      /** 卡在哪：r / e（breach）或品种组名（over） */
      binding: string | null;
      /** breach / over / ok / skip */
      verdict: string;
    }

    /** 风险预算块（档位锚定双防线，irs/service/budget.py） */
    interface Budget {
      /** tier_v1 */
      engine: string;
      /** 修正锚：min(档位价, 现价) */
      anchor: string;
      /** {r, e} 全局生效阈值 */
      thresholds: Record<string, number | null>;
      accounts: Record<string, BudgetAccount>;
      /** 合约 → {acct, scope}，加仓点查额度用 */
      symbols: Record<string, Record<string, string>>;
      summary: {
        verdict: string;
        judged_accounts: number;
        breached_accounts: string[];
        lines: Record<string, BudgetLine>;
      };
    }

    /** 风险看板完整响应（GET /irs/risk-board） */
    interface RiskBoard {
      /** 引擎版本 */
      engine_ver: string;
      /** 计算日 */
      calc_date: string;
      /** 期权行情快照日 */
      data_as_of: string | null;
      /** 行情滞后交易日数（0=当日，1=T−1） */
      stale_days: number;
      /** now=即期 / expiry=到期 */
      horizon: string;
      /** IV 冲击倍数 */
      iv_mult: number;
      /** 组合净资产 */
      net_total: number;
      /** 组合保证金 */
      margin_total: number;
      /** 组合真实风险度 */
      real_total: number | null;
      /** 数学最大亏损合计（不含无上限合约） */
      max_exposure: number;
      /** 是否存在理论上行无上限的卖认购 */
      max_exposure_unbounded: boolean;
      /** 组合账面浮盈（ALL 视角 = 各账户之和，已排除合计行） */
      pf_now_total: number;
      /** 组合风险敞口（各账户 bills_group_acc.risk_exposure 之和；全部未设置=null） */
      risk_exposure_total: number | null;
      /** 分账户风险卡 */
      accounts: Record<string, RiskBoardAccount>;
      /** 逐仓明细 */
      positions: RiskBoardPosition[];
      /** [mode][drop_pct][account] */
      grid: Record<string, Record<string, Record<string, RiskBoardScenario>>>;
      /** [mode] 最近追保点 */
      first_call: Record<string, RiskBoardFirstCall | null>;
      /** [mode][account] 追保点 */
      first_call_all: Record<string, Record<string, RiskBoardFirstCall | null>>;
      /** 风险预算与加仓额度 */
      budget: Budget;
      /** 情景模式中文名 */
      mode_names: Record<string, string>;
      /** 情景档位（负数=涨幅） */
      steps: number[];
      /** 上行情景档位（负数=涨幅） */
      upside_steps: number[];
      /** 数据降级/兜底提示 */
      warnings: string[];
    }

    /** 风险看板重算结果（POST /irs/run/risk-board，2026-11-14 起纯计算不落库） */
    interface RiskBoardRunResult {
      /** 执行状态 */
      status: string;
      /** 引擎版本 */
      engine_ver: string;
      /** 计算日 */
      calc_date: string;
      /** 本次停用的过期合约 */
      disabled_contracts: string[];
      /** 组合净资产 */
      net_total: number;
      /** 组合保证金 */
      margin_total: number;
      /** 组合真实风险度 */
      real_total: number | null;
      /** [mode] 最近追保点 */
      first_call: Record<string, RiskBoardFirstCall | null>;
      /** 数据降级/兜底提示 */
      warnings: string[];
    }

    // ============ 标的推演（POST /irs/simulate，2026-11-11） ============
    /** 逐仓情景明细行（全部在仓持仓，含冻结行；Σdelta_pnl 可与 combo.loss 对账） */
    interface SimulatePositionRow {
      acct: string;
      symbol: string | null;
      name: string;
      /** fut / call / put 等（risk_scenario 持仓类型） */
      kind: string;
      cp: string | null;
      strike: number | null;
      qty: number | null;
      mult: number | null;
      /** 归属监测标的代码；null = 未归属到任何标的（与是否改价无关） */
      subject: string | null;
      /** 归属标的名称；未归属时为 null */
      subject_name: string | null;
      /** 是否被本次假设价改价命中（改价行高亮，与 subject 无关） */
      changed: boolean;
      price_now: number | null;
      price_at: number | null;
      /** 跌幅（正=下跌）；0 = 冻结 */
      shift: number;
      /** 当前盈亏 = 账单账面浮盈 + 盯市修正（与模型 Δ 同为结算价/BS 口径）；静态 */
      pf_now: number;
      /** 主时点 Δ 盈亏（= 顶部所选时点，供组合对账） */
      delta_pnl: number;
      /** 即期 Δ 盈亏（BS 重估口径） */
      delta_pnl_now: number;
      /** 到期 Δ 盈亏（内在价值口径） */
      delta_pnl_expiry: number;
      /** /irs/simulate：到期累计盈亏 = 当前盈亏 + 到期Δ盈亏，覆盖全部品种、恒有值 */
      cum_pnl_expiry?: number;
      margin_at: number;
      margin_delta: number;
      /** 人工确认风险敞口（bills_group，按账户+合约拆分）；null = 未设置 */
      risk_exposure: number | null;
    }

    /** 分账户风险指标（与档位 Tab 的 LevelScenarioAccount 同构，全部由后端现算） */
    interface SimulateAccount {
      account: string;
      /** 账户当前盈亏 = 全部持仓账面浮盈 + 盯市修正（与模型 Δ 同源）；静态 */
      pf_now: number;
      /** 账户风险敞口 = bills_group_acc.risk_exposure（人工静态值，含账户全部持仓）；null = 未设置 */
      risk_exposure: number | null;
      /** 主时点 Δ 盈亏（= 顶部所选时点，供组合对账） */
      delta_pnl: number;
      /** 即期 Δ 盈亏（BS 重估口径） */
      delta_pnl_now: number;
      /** 到期 Δ 盈亏（内在价值口径） */
      delta_pnl_expiry: number;
      /** /irs/simulate：账户到期累计盈亏 = 该行当前盈亏 + 到期Δ盈亏；档位情景端点不返回 */
      cum_pnl_expiry?: number;
      /** 到档净值（真实口径分母，扣 diff_br） */
      net_at: number;
      /** 客户权益（交易所口径分母） */
      eq_at: number;
      /** 到档保证金 */
      margin_at: number;
      /** 相对 0% 基准的保证金变化（正=占用增加） */
      margin_delta: number;
      /** 真实风险度 = 保证金 / 净资产 */
      real: number | null;
      /** 交易所风险度 = 保证金 / 客户权益 */
      exch: number | null;
      /** 覆盖率 R（真实口径）= 净值 / 保证金 = 1/real；无保证金时为 null */
      coverage: number | null;
      /** 覆盖率 E（交易所口径）= 客户权益 / 保证金 = 1/exch；无保证金时为 null */
      coverage_exch: number | null;
      /** 追保只判交易所口径（breached） */
      breached: boolean;
    }

    /** 单标的假设态小结 */
    interface SimulateSubject {
      name: string | null;
      price_now: number;
      price_at: number;
      pct: number;
      zone_now: string | null;
      zone_at: string | null;
      /** 假设价落进的档位（tier 键；无法落档为 null） */
      tier_at: string | null;
      /** 该档全部未停用档位动作（2026-12-08 改造：原 plans_at 命中判定已删） */
      tier_actions_at: {
        tier: string;
        action_type: string;
        action_label: string;
      }[];
      pf_now: number;
      pf_at_level: number;
      delta_pnl: number;
      margin_at: number;
      margin_delta: number;
      positions: SimulatePositionRow[];
      price_basis: Record<string, unknown>;
    }

    /** 组合层读数（combo，与 level-scenario 同构） */
    interface SimulateCombo {
      net_at: number;
      /** Σ各账户客户权益（= net_at + Σ融资），本页列名「到档权益」，同时是组合 exch 的分母 */
      eq_at: number;
      margin_total: number;
      /** 相对 0% 基准的组合保证金变化；单标的档位情景无基准时为 null */
      margin_delta: number | null;
      /** 组合覆盖率 R（真实口径，net_at ÷ margin_total），与逐账户同式；净值 ≤ 0 时为 0 或负数 */
      coverage: number | null;
      /** 组合覆盖率 E（交易所口径，eq_at ÷ margin_total = 1/exch），与逐账户同式 */
      coverage_exch: number | null;
      /** 组合真实风险度（保证金/净资产）；净值 ≤ 0 时分母非正 ⇒ null */
      real: number | null;
      /** 交易所口径（保证金/客户权益） */
      exch: number | null;
      loss: number;
      /** /irs/simulate 的 combo：组合当前盈亏 = Σ分账户（含盯市修正）；baseline_combo / 档位情景不带 */
      pf_now?: number;
      /** /irs/simulate 的 combo：到期累计盈亏 = Σ分账户；baseline_combo / 档位情景不带 */
      cum_pnl_expiry?: number;
    }

    /** 标的推演响应（POST /irs/simulate） */
    interface SimulateResult {
      as_of: string;
      data_as_of: string | null;
      stale_days: number | null;
      engine_ver: string;
      horizon: string;
      iv_mult: number;
      changed_symbols: string[];
      combo: SimulateCombo;
      /** 0% 基准（overrides 全空时的读数，与 risk-board 同口径，供对照） */
      baseline_combo: SimulateCombo;
      /** 另一时点（horizon 的反面）的组合读数；仅档位压力表取 Δ 盈亏用，其余前端不用 */
      combo_other: SimulateCombo;
      budget: {
        /** tier_v1（档位锚定双防线） */
        engine: string;
        /** {r, e} 全局生效阈值 */
        thresholds: Record<string, number | null>;
        summary: {
          verdict: string;
          judged_accounts: number;
          breached_accounts: string[];
          lines: Record<string, BudgetLine>;
        };
        note: string;
      };
      subjects: Record<string, SimulateSubject>;
      /**
       * 标的项下持仓风险敞口合计（按归属标的汇总逐仓 risk_exposure，NULL=未设置不计入）。
       * 左栏卡片与右栏逐仓明细共用这一份排序依据；静态人工值，不随假设价变化。
       */
      subject_exposure: Record<string, number>;
      position_rows: SimulatePositionRow[];
      /** 分账户风险指标（空账户不展示） */
      accounts: SimulateAccount[];
      warnings: string[];
    }

    // ============ 五档档位压力（POST /irs/simulate/levels，2026-11-13） ============
    /** 档位逐仓行：与 SimulatePositionRow 同构，另带保证金品种族分组字段 */
    interface SimulateLevelPosition {
      acct: string;
      /** 合约代码（与 RiskBoardPosition.symbol 对齐，做行匹配用） */
      name: string;
      symbol: string | null;
      kind: string;
      cp: string | null;
      strike: number | null;
      qty: number | null;
      subject: string | null;
      subject_name: string | null;
      changed: boolean;
      price_now: number | null;
      price_at: number | null;
      pf_now: number;
      /** 即期 Δ 盈亏（正=盈） */
      delta_pnl_now: number;
      /** 到期 Δ 盈亏（正=盈） */
      delta_pnl_expiry: number;
      margin_at: number;
      margin_delta: number;
      risk_exposure: number | null;
      /** 保证金公式族：cffex / etf / shex（按品种族分组用） */
      mtype: string | null;
      und_key: string | null;
    }

    /** 单个档位的三层读数 */
    interface SimulateLevel {
      key: string;
      label: string;
      /** 该档实际生效的假设价（点击压力表行时直接喂给左栏滑块批量套用） */
      overrides: Record<string, number>;
      /** 实际参与该档的标的数（无该档位 / 档位价=现价的标的保持现价） */
      subject_count: number;
      skipped_symbols: string[];
      /** 各标的到档幅度区间；null = 该档无标的生效 */
      pct_min: number | null;
      pct_max: number | null;
      combo: SimulateCombo;
      baseline_combo: SimulateCombo;
      /** 相对 0% 基准的 Δ 亏损（正=亏）；压力表「组合盈亏」= −delta_loss */
      delta_loss: number;
      /** 组合层即期 Δ 盈亏（正=盈）= −run(now).loss 原值，与 Σ账户 / Σ逐仓同式 */
      delta_pnl_now: number;
      /** 组合层到期 Δ 盈亏（正=盈）= −run(expiry).loss 原值；含全组合时间价值衰减 */
      delta_pnl_expiry: number;
      /** 组合层到期累计盈亏 = 组合当前盈亏 + 本档到期Δ（全部品种；后端 combo 给） */
      cum_pnl_expiry: number;
      accounts: SimulateAccount[];
      positions: SimulateLevelPosition[];
    }

    /** 五档档位压力响应 */
    interface SimulateLevelsResult {
      as_of: string;
      data_as_of: string | null;
      stale_days: number | null;
      engine_ver: string;
      horizon: string;
      iv_mult: number;
      /** 到档价升序：el / l / m / h / eh */
      level_order: string[];
      level_labels: Record<string, string>;
      levels: Record<string, SimulateLevel>;
      /** 现价 0% 基准 */
      baseline: {
        combo: SimulateCombo;
        accounts: SimulateAccount[];
        positions: SimulateLevelPosition[];
        budget: SimulateResult['budget'];
        /** 现价行即期 Δ 恒 0（不重估就没有 Δ） */
        delta_pnl_now: number;
        /** 现价行到期 Δ = 全组合时间价值衰减（卖期权为正收益，故通常为正数） */
        delta_pnl_expiry: number;
        /** 现价行到期累计盈亏 = 组合当前盈亏 + 现价到期Δ；与 /irs/simulate 的 combo 相等 */
        cum_pnl_expiry: number;
      };
      warnings: string[];
    }

    // ============ 标的监测抽屉「估值与走势」Tab（2026-11-08） ============
    /** 单指标 3/5/10 年分位（日历对日口径，来自 irs_um_percentile） */
    interface UmMarketPctTriple {
      '3y': number | null;
      '5y': number | null;
      '10y': number | null;
    }

    /** 最新估值分位截面整行：只做展示，前端不重算分位 */
    interface UmMarketPercentile {
      symbol: string;
      /** index / stock */
      subject_type: string;
      as_of: string | null;
      source_as_of: string | null;
      calc_at: string | null;
      /** 4 指标当前值 */
      current: Record<string, number | null>;
      /** 4 指标 × 3 窗口分位 */
      pct: Record<string, UmMarketPctTriple>;
      /** ok / loss / no_data */
      status: Record<string, string>;
    }

    /** 估值原始值序列（不是分位序列） */
    interface UmMarketValuation {
      dates: string[];
      values: (number | null)[];
      as_of: string | null;
      current: number | null;
    }

    /** 区间收益/回撤摘要，数值与日期全部后端算好 */
    interface UmMarketPerformanceSummary {
      start_date: string | null;
      end_date: string | null;
      cum_return: number | null;
      current_drawdown: number | null;
      max_drawdown: number | null;
      max_dd_peak_date: string | null;
      max_dd_trough_date: string | null;
      max_dd_peak_value: number | null;
      max_dd_trough_value: number | null;
      recovered: boolean;
      recover_date: string | null;
    }

    interface UmMarketPerformance {
      dates: string[];
      cum_return: (number | null)[];
      drawdown: (number | null)[];
      summary: UmMarketPerformanceSummary;
      /** post=个股后复权 / none=指数不复权 */
      adjust: string;
      first_close: number;
      last_close: number;
    }

    /** K 线块（2026-11-30）：OHLCV 原值 + 均线/MACD，后端算好再按区间切片，日期与 performance.dates 对齐 */
    interface UmMarketKline {
      dates: string[];
      open: (number | null)[];
      high: (number | null)[];
      low: (number | null)[];
      close: (number | null)[];
      /** 上游原始单位（个股=股），前端只做万/亿缩写展示，不换算手数 */
      volume: (number | null)[];
      /** MA5/20/60/90/120/250（2026-11-30 用户调参）：close 简单滑动平均，预热不足的头部为 null */
      ma: {
        ma5: (number | null)[];
        ma20: (number | null)[];
        ma60: (number | null)[];
        ma90: (number | null)[];
        ma120: (number | null)[];
        ma250: (number | null)[];
      };
      /** MACD(12,26,9)：DIF=EMA12−EMA26、DEA=EMA9(DIF)、BAR=2×(DIF−DEA)，A 股标准参数 */
      macd: { dif: (number | null)[]; dea: (number | null)[]; bar: (number | null)[] };
      /**
       * 档位折算系数（2026-12-07）：个股 K 线为后复权价，档位 pp_* 是不复权（=前复权现值）口径，
       * 档位价 × 该系数才对得上 K 线价格轴；指数不复权恒 1。null = 复权锚点缺失、无法折算（不画档位带）
       */
      tier_factor: number | null;
    }

    /** 无估值/行情标的的降级展示（主表行情字段） */
    interface UmMarketFallback {
      price: number | null;
      py_close: number | null;
      y_high: number | null;
      y_low: number | null;
      ytd_return_pct: number | null;
      to_high_pct: number | null;
      to_low_pct: number | null;
    }

    interface UmMarketFreshness {
      latest_trade_date: string | null;
      percentile_as_of: string | null;
      percentile_source_as_of: string | null;
      valuation_as_of: string | null;
      price_as_of: string | null;
      /** 数据末日落后几个交易日（0=当日、1=T−1），按 bds_trade_date 计数、与风险看板同口径；null=无落表行情 */
      stale_days: number | null;
    }

    /** GET /irs/um-market-stats 响应：五块数据一次返回（2026-11-30 增 K 线块） */
    interface UmMarketStats {
      symbol: string;
      subject_type: string | null;
      range: string;
      /** K 线周期：day / week / month / year（只作用于 kline 块，2026-11-30） */
      period: string;
      metric: string;
      metric_label: string;
      coverage: { percentile: boolean; valuation: boolean; price: boolean };
      percentile: UmMarketPercentile | null;
      valuation: UmMarketValuation | null;
      /** 估值分位历史（对照图叠加线，2026-12-01）：按日落盘表 10 年窗口分位序列；无历史行的标的为 null */
      pct_hist: { window: string; dates: string[]; values: (number | null)[] } | null;
      performance: UmMarketPerformance | null;
      /** K 线块（OHLCV + 均线 + MACD），无日频行情时为 null */
      kline: UmMarketKline | null;
      fallback: UmMarketFallback | null;
      freshness: UmMarketFreshness;
      /** 无数据 / 部分缺失时的人话说明 */
      message: string | null;
    }

    // ------------------------------------------------ 标的监测抽屉「财务分析」(2026-11-17)

    /** 财务序列 / 快照卡共用的单期指标（比率 ×100 存百分比、绝对值单位=元） */
    interface UmFinancePeriod {
      rpt_date: string;
      pub_date: string | null;
      /** 报告期标签：2025FY / 2026Q1（x 轴直接用，方案 v8） */
      rpt_label?: string;
      /** 季度标记：Q1~Q4 / FY（FY 期的 sq_* 即 Q4 单季） */
      q_tag?: string;
      /** 盈利能力（%） */
      roe: number | null;
      roe_avg: number | null;
      roic: number | null;
      roa: number | null;
      sale_gpm: number | null;
      sale_npm: number | null;
      /** 成长性（%）：扣非累计同比由后端 make_item 按去年同期现算（deriv 表无现成列，2026-12-01 增） */
      net_prof_pcom_yoy: number | null;
      ttl_inc_oper_yoy: number | null;
      ttl_asset_yoy: number | null;
      net_prof_pcom_cut_yoy: number | null;
      /** 偿债（资产负债率 % / 流动·速动比率倍） */
      ast_liab_rate: number | null;
      curr_rate: number | null;
      quick_rate: number | null;
      liab_eqy_rate: number | null;
      /** 营运（总资产周转率 % / 周转天数天） */
      ttl_ast_turnover_rate: number | null;
      acct_rcv_turnover_days: number | null;
      inv_turnover_days: number | null;
      /** 查询层派生：净现比（倍）与扣非占比（%） */
      net_cash_ratio: number | null;
      cut_ratio: number | null;
      /** 绝对值（元）：归母净利润 / 扣非归母 / 营业总收入 / 经营现金流净额 */
      net_prof: number | null;
      net_prof_cut: number | null;
      revenue: number | null;
      ocf: number | null;
      /** 单季差分（元，仅 freq=latest 返回）：本期累计−上季累计，Q1=累计本身，资产负债表时点值不做单季 */
      sq_net_prof?: number | null;
      sq_net_prof_cut?: number | null;
      sq_revenue?: number | null;
      sq_ocf?: number | null;
      /** 单季同比（%）：本季单季 vs 去年同期单季；去年单季缺失或非正 → null */
      sq_net_prof_yoy?: number | null;
      sq_net_prof_cut_yoy?: number | null;
      sq_revenue_yoy?: number | null;
      sq_ocf_yoy?: number | null;
    }

    /** 最新报告期快照（UmFinancePeriod 基础上追加 TTM 滚动 12 个月差分） */
    interface UmFinanceLatest extends UmFinancePeriod {
      ttm_net_prof: number | null;
      ttm_net_prof_cut: number | null;
      ttm_revenue: number | null;
      ttm_ocf: number | null;
    }

    /** GET /irs/um-finance-stats 响应：财务序列 + 快照卡，口径全在后端算 */
    interface UmFinanceStats {
      symbol: string;
      name: string | null;
      /** index / stock / null（外盘等无财务数据的主体） */
      subject_type: string | null;
      /** 近 N 年年报（freq=annual 时生效）；latest 口径期数固定 12，忽略 years */
      years: number;
      /** 口径：annual=近N年年报 / latest=近12个标准报告期（含单季差分） */
      freq: 'annual' | 'latest';
      /** 汇总口径（2026-12-01 增）：all=全部成分 / exfin=剔除金融（仅指数标的有第二套行） */
      agg_scope: 'all' | 'exfin';
      coverage: {
        deriv_rows: number;
        three_table_rows: number;
        latest_rpt_date: string | null;
        /** 序列最早报告期（annual=最早年报 / latest=窗口首期） */
        data_start: string | null;
        empty: boolean;
        empty_reason: string | null;
        /** 以下三项仅指数标的有值 */
        snap_cons_cnt?: number;
        agg_cons_cnt?: number;
        coverage_pct?: number;
        /** 全口径快照总数（2026-12-02 增，仅指数）：剔除金融时作对照展示，不参与覆盖率判定 */
        all_snap_cons_cnt?: number | null;
      };
      /** 财务序列（freq=annual 年报 / latest 近 10 年报告期含单季差分，2026-11-26 由 12 期扩为 10 年） */
      series: UmFinancePeriod[];
      latest: UmFinanceLatest | null;
      /** 空态 / 覆盖不足时的人话说明 */
      message: string | null;
    }
  }
}
