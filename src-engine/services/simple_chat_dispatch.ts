// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — simple_chat_dispatch
 *
 * 简版统一对话调度：一次 LLM streaming + tools 调用同时支持
 *  (a) 写章节（content stream → 落 draft 文件）
 *  (b) tool calls（show_chapter / show_setting / modify_*_file 等）
 *
 * 调用方据 finish_reason 分流：
 *  - 'stop'        → write 路径（emit token chunks + done_text + 写 draft）
 *  - 'tool_calls'  → tool 路径（emit done_tools 携带完整 ToolCall[]，UI 端执行）
 *
 * 此 service 不执行 tool 副作用（show_* 是 UI 状态变化；modify_* 沿用现有
 * settings_chat 执行栈），只产出意图。
 */

import type { Project } from "../domain/project.js";
import type { State } from "../domain/state.js";
import type { Settings } from "../domain/settings.js";
import type { ChapterRepository } from "../repositories/interfaces/chapter.js";
import type { DraftRepository } from "../repositories/interfaces/draft.js";
import type { PlatformAdapter } from "../platform/adapter.js";
import type { LLMProvider, Message, ToolCall, ToolDefinition, ToolCallChunkDelta } from "../llm/provider.js";
import { LLMError } from "../llm/provider.js";
import { create_provider, resolve_llm_config, resolve_llm_params } from "../llm/config_resolver.js";
import { assemble_context_simple } from "./context_assembler.js";
import { withAuLock } from "./au_lock.js";
import { createDraft } from "../domain/draft.js";
import { createGeneratedWith } from "../domain/generated_with.js";
import type { GeneratedWith } from "../domain/generated_with.js";
import { now_utc, joinPath } from "../repositories/implementations/file_utils.js";
import { get_tools_for_mode } from "../domain/settings_tools.js";

// ---------------------------------------------------------------------------
// 常量 — UI 端 switch case 引用，避免字符串散落
// ---------------------------------------------------------------------------

export const SIMPLE_TOOL_SHOW_CHAPTER = "show_chapter";
export const SIMPLE_TOOL_SHOW_SETTING = "show_setting";

// ---------------------------------------------------------------------------
// 事件 + 参数 schema
// ---------------------------------------------------------------------------

export type SimpleChatEvent =
  | { type: "token"; data: string }
  | { type: "tool_call"; data: ToolCall }                         // 累积完成的单个 tool call
  | { type: "done_text"; data: { full_text: string; draft_label: string; chapter_num: number; generated_with: GeneratedWith } }
  | { type: "done_tools"; data: { tool_calls: ToolCall[] } }
  | { type: "error"; data: { error_code: string; message: string; actions: string[]; partial_draft_label: string | null } };

export interface SimpleChatDispatchParams {
  au_id: string;
  chapter_num: number;
  user_input: string;
  /**
   * 对话历史 messages（OpenAI 多轮格式：user/assistant 交替）。简版"全塞"哲学：
   * 不截取不简化，章节正文 / tool args 全带，让 LLM 看到完整对话连续性。token
   * 消耗在对话面板顶部 badge 显示让用户监控。空数组表示首轮（无历史）。
   * 问题 8 修复（2026-05-04）。
   */
  history?: Message[];
  session_llm: Record<string, string> | null;
  session_params: Record<string, number> | null;
  project: Project;
  state: State;
  settings: Settings;
  chapter_repo: ChapterRepository;
  draft_repo: DraftRepository;
  adapter: PlatformAdapter;
  language?: "zh" | "en";
  signal?: AbortSignal;
  /** 测试注入：override LLM provider。 */
  _provider_override?: LLMProvider;
  /** 测试注入：override tools 列表。默认走 get_tools_for_mode("simple")。 */
  _tools_override?: ToolDefinition[];
}

// ---------------------------------------------------------------------------
// 内部：tool_call 累积器
// ---------------------------------------------------------------------------

interface ToolBuffer {
  index: number;
  id: string;
  name: string;
  args: string;
}

function applyToolDelta(buffers: Map<number, ToolBuffer>, delta: ToolCallChunkDelta): void {
  let buf = buffers.get(delta.index);
  if (!buf) {
    buf = { index: delta.index, id: delta.id ?? "", name: "", args: "" };
    buffers.set(delta.index, buf);
  }
  if (delta.id) buf.id = delta.id;
  // OpenAI 协议：name 只在首 chunk 给完整值，后续 chunks 不带 name 字段。
  // 用 `=` 而不是 `+=` 防御非标 implementation 在每个 chunk 都重发 name 时拼出
  // "show_chaptershow_chapter"（v4 盲审 P1-4）。
  if (delta.function?.name) buf.name = delta.function.name;
  if (delta.function?.arguments) buf.args += delta.function.arguments;
}

function finalizeToolCalls(buffers: Map<number, ToolBuffer>): ToolCall[] {
  return [...buffers.values()]
    .sort((a, b) => a.index - b.index)
    .map((b, i) => ({
      id: b.id || `tc-${Date.now()}-${i}`,
      type: "function" as const,
      function: { name: b.name, arguments: b.args || "{}" },
    }));
}

function nextDraftLabel(existingLabels: string[]): string {
  const used = new Set(existingLabels);
  for (let i = 0; i < 26; i++) {
    const label = String.fromCharCode(65 + i);
    if (!used.has(label)) return label;
  }
  throw new Error("草稿标签已用尽（A-Z）");
}

async function loadMdDir(adapter: PlatformAdapter, dirPath: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  let exists = false;
  try {
    exists = await adapter.exists(dirPath);
  } catch {
    return result;
  }
  if (!exists) return result;
  let files: string[] = [];
  try {
    files = await adapter.listDir(dirPath);
  } catch {
    return result;
  }
  for (const f of files.sort()) {
    if (!f.endsWith(".md")) continue;
    try {
      const content = await adapter.readFile(joinPath(dirPath, f));
      result[f.replace(/\.md$/, "")] = content;
    } catch {
      continue;
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

export async function* dispatch_simple_chat(
  params: SimpleChatDispatchParams,
): AsyncGenerator<SimpleChatEvent> {
  const {
    au_id, chapter_num, user_input,
    history = [],
    session_llm, session_params,
    project, state, settings,
    chapter_repo, draft_repo, adapter,
    language = "zh", signal,
    _provider_override, _tools_override,
  } = params;

  let label = "";
  let fullText = "";
  const startTime = performance.now();
  const toolBuffers = new Map<number, ToolBuffer>();

  try {
    const llmConfig = resolve_llm_config(session_llm, project, settings);
    const modelName = llmConfig.model;
    const llmParams = resolve_llm_params(modelName, session_params, project, settings);
    const provider = _provider_override ?? create_provider(llmConfig);

    const [character_files, worldbuilding_files] = await Promise.all([
      loadMdDir(adapter, joinPath(au_id, "characters")),
      loadMdDir(adapter, joinPath(au_id, "worldbuilding")),
    ]);

    const ctx = await assemble_context_simple(
      project, state, user_input,
      chapter_repo, au_id,
      character_files, worldbuilding_files, language,
    );
    const { systemMessage, userMessage, max_tokens } = ctx;

    // 多轮对话拼装：[system + 项目参考资料] → ...history (user/assistant alternating)
    // → 当前 user_input。简版"全塞"history 不截取不简化（D-0044 follow-up）。
    // 用具名 systemMessage/userMessage 而非裸 messages[0]/[1] 索引（v4 盲审 P1-3）。
    const messages: Message[] = [
      systemMessage,          // system + 项目参考资料
      ...history,             // chat 历史（已转 OpenAI 格式，UI 端 chatToOpenAIMessages 转换）
      userMessage,            // 当前 user_input
    ];

    const tools = (_tools_override ?? (get_tools_for_mode("simple") as unknown as ToolDefinition[]));

    // partial rescue 安全网：label 必须在 streaming 前分配，否则 catch 路径
    // `if (fullText && label)` 永远为 false（label 仍是 ""）→ 已 stream 的部分文本
    // 静默丢失。tool 路径用不到 label 但提前分配是幂等的（下次 text 路径再 list
    // 看不到该 label 落盘，仍会算回同一个 letter）。v4 盲审 2026-05-04 P0-2。
    const existingDrafts = await draft_repo.list_by_chapter(au_id, chapter_num);
    label = nextDraftLabel(existingDrafts.map((d) => d.variant));

    let inputTokens = 0;
    let outputTokens: number | null = null;
    let finishReason: string | null = null;

    for await (const chunk of provider.generateStream({
      messages,
      max_tokens,
      temperature: llmParams.temperature,
      top_p: llmParams.top_p,
      tools,
      tool_choice: "auto",
      signal,
    })) {
      if (chunk.delta) {
        fullText += chunk.delta;
        yield { type: "token", data: chunk.delta };
      }
      if (chunk.tool_call_deltas) {
        for (const d of chunk.tool_call_deltas) applyToolDelta(toolBuffers, d);
      }
      if (chunk.input_tokens !== null) inputTokens = chunk.input_tokens;
      if (chunk.output_tokens !== null) outputTokens = chunk.output_tokens;
      if (chunk.finish_reason !== null) finishReason = chunk.finish_reason;
    }

    const hasFullText = fullText.length > 0;
    const hasTools = toolBuffers.size > 0;
    const forceToolOnly = finishReason === "tool_calls";

    // === 协议异常防御（v4 二次盲审 2026-05-04）===
    // 两种 LLM 协议异常 yield error，避免 UI 静默落空 draft / emit 空 tools：
    //  - DECLARED_TOOLS_BUT_EMPTY：finish='tool_calls' 但没任何 tool buffer
    //  - EMPTY_RESPONSE：fullText 和 tool 都空（任意 finish_reason）
    if (forceToolOnly && !hasTools) {
      yield {
        type: "error",
        data: {
          error_code: "DECLARED_TOOLS_BUT_EMPTY",
          message: language === "en"
            ? "Model declared tool_calls but produced no tool call. Please retry."
            : "模型声明要调用工具但没产出有效 tool call，请重试。",
          actions: [],
          partial_draft_label: null,
        },
      };
      return;
    }
    if (!hasFullText && !hasTools) {
      yield {
        type: "error",
        data: {
          error_code: "EMPTY_RESPONSE",
          message: language === "en"
            ? "Model returned empty response. Please retry."
            : "模型返回空响应，请重试。",
          actions: [],
          partial_draft_label: null,
        },
      };
      return;
    }

    const elapsedMs = Math.trunc(performance.now() - startTime);
    const ts = now_utc();

    // === 分流（v4 盲审 2026-05-04 P0-1）===
    // 协议异常已在前防御拦下（DECLARED_TOOLS_BUT_EMPTY / EMPTY_RESPONSE），到这里
    // 至少有一边非空。finish_reason 为 source of truth：
    //  A. finish='tool_calls'（含 hasTools=true 已保证）→ tool only（fullText 是思考碎片，丢弃 + warn）
    //  B. finish≠'tool_calls' + 同时有 fullText 和 tools → 双 emit（draft + tool calls 都展示）
    //  C. finish≠'tool_calls' + 仅 fullText → 纯 text 路径
    //  D. finish≠'tool_calls' + 仅 hasTools（finish 不规范如 'length' 但 toolBuffers 非空）→ 兜底 tool 路径
    let emitText: boolean;
    let emitTools: boolean;
    if (forceToolOnly) {
      emitText = false;
      emitTools = true;
      if (hasFullText) {
        console.warn(
          `[dispatch_simple_chat] finishReason='tool_calls' 但同时收到 fullText (${fullText.length} 字符)，按 LLM 决策走 tool 路径，text 内容丢弃`,
        );
      }
    } else if (hasFullText && hasTools) {
      // 双 emit
      emitText = true;
      emitTools = true;
    } else if (hasTools) {
      // 兜底 tool only
      emitText = false;
      emitTools = true;
    } else {
      // 仅 fullText（全空已被防御提前 return）
      emitText = true;
      emitTools = false;
    }

    // text 路径：写 draft + emit done_text（label / existingDrafts 已在 streaming 前分配）
    if (emitText) {
      const gw = createGeneratedWith({
        mode: llmConfig.mode,
        model: modelName,
        temperature: llmParams.temperature,
        top_p: llmParams.top_p,
        input_tokens: inputTokens,
        output_tokens: outputTokens ?? 0,
        char_count: fullText.length,
        duration_ms: elapsedMs,
        generated_at: ts,
      });

      const draft = createDraft({
        au_id, chapter_num, variant: label,
        content: fullText, generated_with: gw,
      });
      await withAuLock(au_id, async () => {
        await draft_repo.save(draft);
      });

      yield {
        type: "done_text",
        data: {
          full_text: fullText,
          draft_label: label,
          chapter_num,
          generated_with: gw,
        },
      };
    }

    // tool 路径：emit tool_call * N + done_tools
    if (emitTools) {
      const calls = finalizeToolCalls(toolBuffers);
      for (const c of calls) yield { type: "tool_call", data: c };
      yield { type: "done_tools", data: { tool_calls: calls } };
    }
  } catch (e) {
    if (e instanceof DOMException ? e.name === "AbortError" : e instanceof Error && e.name === "AbortError") {
      throw e;
    }

    // 部分 text 救回为 draft（方便用户手工挽救）
    if (fullText && label) {
      const partial = createDraft({
        au_id, chapter_num, variant: label, content: fullText,
      });
      try {
        await withAuLock(au_id, async () => { await draft_repo.save(partial); });
      } catch { /* 已是兜底，再失败也不阻断 error 回报 */ }
    }

    if (e instanceof LLMError) {
      yield {
        type: "error",
        data: {
          error_code: e.error_code,
          message: e.message,
          actions: e.actions,
          partial_draft_label: fullText ? label : null,
        },
      };
      return;
    }

    yield {
      type: "error",
      data: {
        error_code: "DISPATCH_FAILURE",
        message: e instanceof Error ? e.message : String(e),
        actions: [],
        partial_draft_label: fullText ? label : null,
      },
    };
  }
}

