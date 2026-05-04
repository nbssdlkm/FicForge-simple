// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite（粮坊·简）feature flags.
 *
 * 这是简版 fork（D:\fanfic-system-simple）的核心开关。每一处 flag 在主 app 完整模式
 * 仍走原有路径；简版默认走简化分支。flag 的值是编译期常量，**禁止从配置 / 用户输入
 * 动态决定** —— 简版和主 app 的行为差异必须在构建时就完全确定，不能跨实例混用。
 *
 * Why a single source: 任何引用方都从此模块 import，禁止散落硬编码 `true`/`false`。
 * 加新 flag 时同步更新 docs/internal/plans/simple-app-mvp-plan.md §四.7。
 */

export interface SimpleFeatures {
  /** assemble_context 走"全塞"分支：不做 P0-P5 预算切分，直接把全部 worldbuilding + characters + chapters 拼成 user message。 */
  readonly simpleAssembler: boolean;
  /** confirm_chapter 后跳过 RAG 增量索引；保持 ragManager 代码可调用，但简版入口不再触发。 */
  readonly disableRAG: boolean;
  /** 跳过 facts 提取流水线（confirm 完不弹"是否提取事实"提示，也不调 extract_facts_from_chapter）。 */
  readonly disableFactsExtraction: boolean;
  /** 跳过章节摘要生成（M8 三层架构里的 Chapter Summary 层；简版 MVP 不做）。 */
  readonly disableChapterSummary: boolean;
}

export const SIMPLE_FEATURES: SimpleFeatures = {
  simpleAssembler: true,
  disableRAG: true,
  disableFactsExtraction: true,
  disableChapterSummary: true,
};

/**
 * Agent loop 单次 dispatch 最多迭代轮数。read-only tool 自动 fetch + 注 history
 * 后 continue 一轮。超过此值仍未到 terminal（chat_reply / chapter text / mutating
 * tool confirm pending）→ emit AGENT_MAX_ITERATIONS error 让用户拆分请求。
 *
 * 5 是 plan §六 风险缓解协议商定值（balance：足够覆盖"先读 1-2 个文件再决定"的多步
 * 场景；不足以让 LLM 死循环 show 不同文件浪费 token）。修改请同步 plan §六 + tests。
 */
export const SIMPLE_AGENT_MAX_ITER = 5;
