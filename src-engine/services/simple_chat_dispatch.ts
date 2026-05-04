// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — simple_chat_dispatch（agent MVP Phase 1, T4）
 *
 * 简版 multi-turn agent loop。一次 dispatch 可能多轮 LLM call：
 *  - read-only tool（show_chapter / show_setting）engine 自动 fetch + 注 history → 下一轮
 *  - mutating tool（modify_*_file / create_*_file / add_pinned_context / update_writing_style）
 *    走 human-in-the-loop：emit tool_call → break → 用户 confirm 后由 SimpleChatPanel 启
 *    新 dispatch round 喂回 result（Phase 2）
 *  - chat_reply tool / chapter text streaming / max_iter 触达 / LLM 协议异常 → terminal
 *
 * Single-iter 行为不变（旧 caller / 测试不受影响）：iter 0 命中 terminal 直接 return；
 * read-only fetch 引发 continue 才进 iter 1+。
 *
 * 此 service 不执行 mutating tool 副作用（沿用 settings_chat / useSimpleToolExecutor
 * 栈），只产出意图 + 自动执行 read-only fetch。
 */

import type { Project } from "../domain/project.js";
import type { State } from "../domain/state.js";
import type { Settings } from "../domain/settings.js";
import type { ChapterRepository } from "../repositories/interfaces/chapter.js";
import type { DraftRepository } from "../repositories/interfaces/draft.js";
import type { PlatformAdapter } from "../platform/adapter.js";
import type { LLMProvider, Message, ToolCall, ToolChoice, ToolDefinition, ToolCallChunkDelta } from "../llm/provider.js";
import { LLMError } from "../llm/provider.js";
import { create_provider, resolve_llm_config, resolve_llm_params } from "../llm/config_resolver.js";
import { assemble_context_simple } from "./context_assembler.js";
import { withAuLock } from "./au_lock.js";
import { createDraft } from "../domain/draft.js";
import { createGeneratedWith } from "../domain/generated_with.js";
import type { GeneratedWith } from "../domain/generated_with.js";
import { now_utc, joinPath } from "../repositories/implementations/file_utils.js";
import { get_tools_for_mode } from "../domain/settings_tools.js";
import { SIMPLE_AGENT_MAX_ITER } from "../config/simple_features.js";

// ---------------------------------------------------------------------------
// 常量 — UI 端 switch case 引用，避免字符串散落
// ---------------------------------------------------------------------------

export const SIMPLE_TOOL_SHOW_CHAPTER = "show_chapter";
export const SIMPLE_TOOL_SHOW_SETTING = "show_setting";
export const SIMPLE_TOOL_CHAT_REPLY = "chat_reply";

/**
 * 修改类工具集合（agent loop 走 human-in-the-loop：emit ToolCallCard → break → 用户
 * confirm 后另起 dispatch round）。跟 settings_tools.ts SIMPLE_DISABLED_TOOLS 配合：
 * 这里列的是"在简版有效的修改类"，对应 _SIMPLE_AU_MODIFY_TOOLS 过滤后的剩余 6 个 +
 * fandom 模式下的 core_* 2 个（简版 fork 沿用 fandom layer）。
 *
 * 对齐 settings_tools.ts: _AU_TOOLS (9) - SIMPLE_DISABLED_TOOLS (3 = add_fact /
 * modify_fact / update_core_includes) = _SIMPLE_AU_MODIFY_TOOLS (6) + _FANDOM_TOOLS
 * 中 create_/modify_core_character_file (2) = 8 个，跟下面集合大小一致（v4-pro C3
 * review P2-11 对齐确认）。修改任一侧时同步另一侧 + 跑 agent loop 测试验证。
 *
 * 单一真相源：UI 端 isMutatingSimpleTool / settings 校验逻辑统一从此 import。
 */
export const SIMPLE_MUTATING_TOOLS: ReadonlySet<string> = new Set([
  "create_character_file",
  "modify_character_file",
  "create_worldbuilding_file",
  "modify_worldbuilding_file",
  "add_pinned_context",
  "update_writing_style",
  "create_core_character_file",
  "modify_core_character_file",
]);

const SIMPLE_READ_ONLY_TOOLS: ReadonlySet<string> = new Set([
  SIMPLE_TOOL_SHOW_CHAPTER,
  SIMPLE_TOOL_SHOW_SETTING,
]);

function isMutatingTool(name: string): boolean {
  return SIMPLE_MUTATING_TOOLS.has(name);
}

function isReadOnlyTool(name: string): boolean {
  return SIMPLE_READ_ONLY_TOOLS.has(name);
}

// ---------------------------------------------------------------------------
// 事件 + 参数 schema
// ---------------------------------------------------------------------------

export type SimpleChatEvent =
  | { type: "token"; data: string }
  | { type: "tool_call"; data: ToolCall }                         // 累积完成的单个 tool call
  /**
   * chat_reply tool args.content 字段流式增量。dispatch 边累积 tool_call_deltas 边
   * partial-parse content 字段，每次新内容 emit 给 UI 实时渲染对话气泡。流式期间
   * 不 emit chat_reply 的 tool_call 事件（避免 UI 重复 append）；hasChatReply 终结
   * 路径只 emit 其它（read-only / mutating）tool_call。
   * 真机 2026-05-04 选 Option A 实现 (用户确认)。
   */
  | { type: "chat_reply_chunk"; data: string }
  /**
   * agent loop 自动 fetch read-only tool 的结果。UI 持久化为 SimpleToolResultMessage
   * 落 chat.yaml；同时由 dispatch 直接注入 internalHistory 喂下一轮，UI 不需回传。
   * tool_call_id 必须跟同 iter 的 tool_call 事件 data.id 对得上（OpenAI 协议要求）。
   */
  | { type: "tool_result"; data: { tool_call_id: string; tool_name: string; content: string; error_message?: string } }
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

/**
 * 续写意图判据：用户消息含明确续写动词 / 长场景描述 → 续写。
 *
 * 用途：dispatch agent loop 的 guard retry —— 若用户消息不像续写指令，但 LLM 在
 * iter 0 走 text path（finish=stop + hasFullText 无 tool），说明 LLM 偏离了
 * chat_reply 路径（v4-pro C-2 review 诊断的 prompt attention dilution + thinking
 * model bias 联合根因，2026-05-04 真机暴露）。此时 dispatch 注入 hint message
 * 让 LLM 重试，避免渲染成"章节待确认卡片"误导用户。
 *
 * 关键字精确命中（仅明确写作动词）：
 * - "写" / "续写" / "续" / "继续" / "再写" / "重写" / "下一章" / "下章"
 * - "主角进" / 类似具体场景动作（暂不加，30+ 字长描述兜底）
 * 不含：单字"章"（"看第3章"误判）/ "段"（"段子"误判）/ "起"（"哪起"误判）
 *
 * 漏判 chitchat → guard retry 兜底（重试 1-2 次后 fallback flush）；
 * 误判 chitchat 为 writing → 用户看到 writing-draft 卡片，是当前 P0 痛点。
 */
const WRITING_INTENT_RE = /写|续|继续|下一章|下章|主角进|场景|开篇/;
const WRITING_INTENT_LONG_THRESHOLD = 30; // 30+ 字大概率是详细场景描述

function looksLikeWritingIntent(userInput: string): boolean {
  const trimmed = userInput.trim();
  if (trimmed.length === 0) return false;
  if (WRITING_INTENT_RE.test(trimmed)) return true;
  if (trimmed.length >= WRITING_INTENT_LONG_THRESHOLD) return true;
  return false;
}

/**
 * 增量从 partial JSON tool args 中提取 `"content"` 字段当前已累积的字符串。
 * 用于 chat_reply tool 流式 UX：args 是 stringified JSON，但 LLM 边累积边 stream，
 * 我们手动 partial-parse content 字段每次 delta 取 diff emit 给 UI 实时渲染。
 *
 * 处理 JSON 字符串的转义（\n/\t/\"/\\/\uXXXX 等）；遇到不完整 escape 时保守返回
 * 已 parse 的部分（下一次 args 增长后再补全）。返回 null 表示 `"content"` 字段
 * 还没出现。
 */
function extractPartialChatReplyContent(args: string): string | null {
  const keyMatch = /"content"\s*:\s*"/.exec(args);
  if (!keyMatch) return null;
  let i = keyMatch.index + keyMatch[0].length;
  let result = "";
  while (i < args.length) {
    const ch = args[i];
    if (ch === "\\") {
      if (i + 1 >= args.length) return result; // 不完整 escape，等下一次
      const next = args[i + 1];
      switch (next) {
        case "n": result += "\n"; break;
        case "t": result += "\t"; break;
        case "r": result += "\r"; break;
        case '"': result += '"'; break;
        case "\\": result += "\\"; break;
        case "/": result += "/"; break;
        case "b": result += "\b"; break;
        case "f": result += "\f"; break;
        case "u": {
          if (i + 5 >= args.length) return result;
          const hex = args.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) return result;
          result += String.fromCharCode(parseInt(hex, 16));
          i += 6;
          continue;
        }
        default: result += next; break;
      }
      i += 2;
    } else if (ch === '"') {
      return result; // 闭合引号，content 已完整
    } else {
      result += ch;
      i++;
    }
  }
  return result; // 未到闭合引号，partial 返回
}

/**
 * 解析 LLM 累积出来的 stringified args（OpenAI 协议要求 args 是 JSON 字符串）。
 * 失败 → 空对象（让 validateToolArgs 走 missing fields 路径让 LLM 重试）。
 */
function parseToolArgs(rawArgs: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(rawArgs || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* fall through */
  }
  return {};
}

/**
 * 校验 mutating tool args 是否含全部必填字段。args 不全时 dispatch 会注 error
 * tool_result 让 LLM 重试，不让用户面对"按确认就报错"的死锁（commit 6beb720 真机
 * 复现的 deepseek-v4-pro tool-calling args=`{}` bug）。
 *
 * tools 数组从 get_tools_for_mode("simple") 拿，schema.required 是 source of truth。
 * 若工具名在 schema 找不到（理论上不会，LLM 不应调没声明的 tool）→ valid=true 跳过。
 */
function validateToolArgs(
  toolName: string,
  args: Record<string, unknown>,
  toolDefs: ToolDefinition[],
): { valid: boolean; missingFields: string[] } {
  const def = toolDefs.find((t) => t.function.name === toolName);
  if (!def) return { valid: true, missingFields: [] };
  const params = def.function.parameters as { required?: string[] } | undefined;
  const required = Array.isArray(params?.required) ? params.required : [];
  const missing = required.filter((field) => {
    const v = args[field];
    if (v === undefined || v === null) return true;
    if (typeof v === "string" && v.trim() === "") return true;
    if (Array.isArray(v) && v.length === 0) return true;
    return false;
  });
  return { valid: missing.length === 0, missingFields: missing };
}

/**
 * agent loop read-only tool 自动 fetch 实现。返回 OpenAI tool result content：
 * - 成功：文件原文
 * - 文件不存在：machine-readable code（FILE_NOT_FOUND / CHAPTER_NOT_FOUND），
 *   errorMessage 自然语言放 UI 持久化（不入 OpenAI history 防 LLM 把自然语言当事实）
 * - args 非法：machine-readable INVALID_ARGS code
 *
 * 关键：return content 是 LLM 看到的（机器码 + 必要 hint），errorMessage 是 UI 看到的。
 */
async function executeReadTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: { au_id: string; chapter_repo: ChapterRepository; adapter: PlatformAdapter },
): Promise<{ content: string; errorMessage?: string }> {
  if (toolName === SIMPLE_TOOL_SHOW_CHAPTER) {
    const num = Number(args.chapter_num);
    if (!Number.isInteger(num) || num <= 0) {
      return {
        content: "INVALID_ARGS: chapter_num must be a positive integer.",
        errorMessage: `show_chapter 收到非法 chapter_num：${String(args.chapter_num)}`,
      };
    }
    try {
      const exists = await ctx.chapter_repo.exists(ctx.au_id, num);
      if (!exists) {
        return {
          content: `CHAPTER_NOT_FOUND: chapter ${num} does not exist yet.`,
          errorMessage: `第 ${num} 章不存在`,
        };
      }
      const text = await ctx.chapter_repo.get_content_only(ctx.au_id, num);
      return { content: text };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        content: `READ_FAILED: ${msg}`,
        errorMessage: `读第 ${num} 章失败：${msg}`,
      };
    }
  }

  if (toolName === SIMPLE_TOOL_SHOW_SETTING) {
    const filePath = typeof args.file_path === "string" ? args.file_path.trim() : "";
    if (!filePath) {
      return {
        content: "INVALID_ARGS: file_path is required (e.g., 'characters/Alice.md').",
        errorMessage: "show_setting 收到空 file_path",
      };
    }
    // 防越界访问 AU 之外的文件：file_path 必须以 characters/ worldbuilding/
    // core_characters/ core_worldbuilding/ 开头，否则拒
    // 大小写不敏感比较 —— Windows / macOS fs case-insensitive，LLM 可能产 "Characters/Alice.md"
    // 这种轻微大小写漂移；正常用 lower 形式做白名单 check（v4-pro C3 review P0-3）。
    // 实际访问时保留原 case 让 fs 自己处理（Windows/Mac 大小写不敏感会命中，Linux 大小写敏感
    // 会按 LLM 给的 case 找）。
    const allowedPrefixes = ["characters/", "worldbuilding/", "core_characters/", "core_worldbuilding/"];
    const lowerPath = filePath.toLowerCase();
    if (!allowedPrefixes.some((p) => lowerPath.startsWith(p))) {
      return {
        content: `INVALID_ARGS: file_path must start with one of [${allowedPrefixes.join(", ")}]`,
        errorMessage: `show_setting 路径越界：${filePath}`,
      };
    }
    if (filePath.includes("..")) {
      return {
        content: "INVALID_ARGS: file_path must not contain '..'",
        errorMessage: `show_setting 路径含 '..'：${filePath}`,
      };
    }
    try {
      const fullPath = joinPath(ctx.au_id, filePath);
      const exists = await ctx.adapter.exists(fullPath);
      if (!exists) {
        return {
          content: "FILE_NOT_FOUND",
          errorMessage: `${filePath} 不存在`,
        };
      }
      const text = await ctx.adapter.readFile(fullPath);
      return { content: text };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return {
        content: `READ_FAILED: ${msg}`,
        errorMessage: `读 ${filePath} 失败：${msg}`,
      };
    }
  }

  // 不支持的工具 — 理论上 LLM 不应到这里（dispatch 路由前已分流），但兜底
  return {
    content: `UNSUPPORTED_READ_TOOL: ${toolName}`,
    errorMessage: `executeReadTool 不识别工具：${toolName}`,
  };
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
  let fullText = "";          // 仅 latest iter 的累积，partial rescue 用
  const startTime = performance.now();

  try {
    const llmConfig = resolve_llm_config(session_llm, project, settings);
    const modelName = llmConfig.model;
    const llmParams = resolve_llm_params(modelName, session_params, project, settings);
    const provider = _provider_override ?? create_provider(llmConfig);

    const [character_files, worldbuilding_files] = await Promise.all([
      loadMdDir(adapter, joinPath(au_id, "characters")),
      loadMdDir(adapter, joinPath(au_id, "worldbuilding")),
    ]);

    // 一次性 assemble：systemMessage（项目参考资料） / userMessage（user_input）/ max_tokens
    // 不变；agent loop 各 iter 复用。简版"全塞" + 1M ctx，不需要每 iter 重算 budget。
    const ctx = await assemble_context_simple(
      project, state, user_input,
      chapter_repo, au_id,
      character_files, worldbuilding_files, language,
    );
    const { systemMessage, userMessage, max_tokens } = ctx;

    const tools = (_tools_override ?? (get_tools_for_mode("simple") as unknown as ToolDefinition[]));

    // partial rescue 安全网：label 必须在 streaming 前分配（v4 盲审 2026-05-04 P0-2），
    // 否则 catch 路径 `if (fullText && label)` 永远为 false → 已 stream 的部分文本
    // 静默丢失。agent loop 中每个 iter 走 text 路径都会用同一 label（draft 写在
    // 最后一次写入；中间 iter 不写 draft，所以 list-once 没问题）。
    const existingDrafts = await draft_repo.list_by_chapter(au_id, chapter_num);
    label = nextDraftLabel(existingDrafts.map((d) => d.variant));

    // agent loop internal history：从外部 history 拷贝起步，把 user_input 进 history
    // 一次（之后 iter 都从 internalHistory 拼 messages）。read-only tool 自动 fetch
    // 后会 push assistant.tool_calls + tool result 进来。
    const internalHistory: Message[] = [...history, userMessage];

    // chat_reply 偏离 guard：若 user_input 不像续写指令，suppress token emit 直到
    // classify 完成（避免 retry 时已经 stream 的 token 卡在 UI draft），最多重试
    // MAX_CHAT_REPLY_GUARD_RETRIES 次注入 hint。详见 looksLikeWritingIntent 注释。
    const isWritingIntent = looksLikeWritingIntent(user_input);
    let chatReplyGuardCount = 0;
    const MAX_CHAT_REPLY_GUARD_RETRIES = 2;

    for (let iter = 0; iter < SIMPLE_AGENT_MAX_ITER; iter++) {
      // iter 间显式 abort 检查：generateStream 内部 throw AbortError 会被 outer catch
      // 重 throw，但 iter N 完成 → iter N+1 开始之间也要能短路（read-only fetch 后
      // 用户突然 cancel）。
      if (signal?.aborted) {
        throw new DOMException("aborted", "AbortError");
      }

      // 每 iter 重置流式累积器（fullText 在 partial rescue 用，先 reset）
      fullText = "";
      let reasoningContent = ""; // thinking 模型 chain-of-thought，多轮回传必须
      const toolBuffers = new Map<number, ToolBuffer>();
      let inputTokens = 0;
      let outputTokens: number | null = null;
      let finishReason: string | null = null;

      // chat_reply guard token 缓冲：非续写意图时 token 先缓冲不 emit，等 classify
      // 完成；如果走 text path 且需要 retry，丢弃；如果走 tool path 或最终决定接受
      // text path（用户可能用单字"嘿"实际想写章节，guard 上限到达后 fallback），
      // 一次性 flush 给 UI（虽然延迟感稍重但避免 UI 看到部分草稿）。
      const suppressTokens = !isWritingIntent;
      const bufferedTokens: string[] = [];

      // chat_reply 流式：跟 toolBuffers 累积同步 partial-parse content 字段，emit
      // 增量给 UI。streamingActive 后 hasChatReply terminal 路径不再 emit chat_reply
      // 的 tool_call (避免 UI 重复 append)。
      let chatReplyEmittedLen = 0;
      let chatReplyStreamingActive = false;

      const messages: Message[] = [systemMessage, ...internalHistory];

      // 注：forced tool_choice 路径（shouldForceChatReply）暂时禁用 ——
      // DeepSeek-reasoner API 直接拒收非 "auto" 的 tool_choice（"does not support
      // this tool_choice"，2026-05-04 真机复现）。仅当模型支持 forced function
      // call 时才能启用，留待 provider capability 探测层落地后再开。
      // 当前依赖 prompt 硬约束 + chat_reply tool description + post-processing
      // guard retry（v4-pro C-2 review B-2 LangGraph 标准做法）防偏离。
      const toolChoice: ToolChoice = "auto";

      for await (const chunk of provider.generateStream({
        messages,
        max_tokens,
        temperature: llmParams.temperature,
        top_p: llmParams.top_p,
        tools,
        tool_choice: toolChoice,
        signal,
      })) {
        if (chunk.delta) {
          fullText += chunk.delta;
          if (suppressTokens) {
            bufferedTokens.push(chunk.delta);
          } else {
            yield { type: "token", data: chunk.delta };
          }
        }
        if (chunk.reasoning_delta) {
          reasoningContent += chunk.reasoning_delta;
        }
        if (chunk.tool_call_deltas) {
          for (const d of chunk.tool_call_deltas) applyToolDelta(toolBuffers, d);
          // chat_reply 流式：每次 delta 后 partial-parse content emit 增量
          for (const buf of toolBuffers.values()) {
            if (buf.name !== SIMPLE_TOOL_CHAT_REPLY) continue;
            const partial = extractPartialChatReplyContent(buf.args);
            if (partial !== null && partial.length > chatReplyEmittedLen) {
              const delta = partial.slice(chatReplyEmittedLen);
              yield { type: "chat_reply_chunk", data: delta };
              chatReplyEmittedLen = partial.length;
              chatReplyStreamingActive = true;
            }
          }
        }
        if (chunk.input_tokens !== null) inputTokens = chunk.input_tokens;
        if (chunk.output_tokens !== null) outputTokens = chunk.output_tokens;
        if (chunk.finish_reason !== null) finishReason = chunk.finish_reason;
      }

      const hasFullText = fullText.length > 0;
      const hasTools = toolBuffers.size > 0;
      const forceToolOnly = finishReason === "tool_calls";

      // === chat_reply guard retry（v4-pro C-2 review B-2 LangGraph 标准做法）===
      // 用户消息不像续写意图 + LLM 走 text path（text 非空 + 无 tool）→ LLM 偏离了
      // chat_reply 路径，渲染成 writing-draft 卡片误导用户。注入 hint 让 LLM 重试。
      // suppressTokens 模式下 buffered token 还没 emit 给 UI，retry 直接丢弃即可。
      if (
        suppressTokens &&
        !forceToolOnly &&
        hasFullText &&
        !hasTools &&
        chatReplyGuardCount < MAX_CHAT_REPLY_GUARD_RETRIES
      ) {
        chatReplyGuardCount++;
        console.warn(
          `[dispatch_simple_chat iter=${iter}] chat_reply 偏离 guard #${chatReplyGuardCount}：` +
          `LLM 走了 text path 但 user_input 不像续写指令；丢弃 ${fullText.length} chars buffered，` +
          `注入 hint 重试。`,
        );
        // 注入 user-role hint（thinking 模型对 user-role 指令权重 > system message middle 段）
        internalHistory.push({
          role: "user",
          content: language === "en"
            ? "[system note] You replied with plain text but the user message was not a writing instruction. Please use the chat_reply tool to respond (put your reply in the content field)."
            : "[系统提示] 你刚才用纯文本回复了，但用户消息不是续写指令。请改用 chat_reply tool 重新回复（把要说的话填在 content 字段）。",
        });
        // bufferedTokens 自动作废（每 iter 重新声明）；fullText 也会在下个 iter 重置
        continue;
      }

      // === 协议异常防御（v4 二次盲审 2026-05-04）—— terminal ===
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
        // 一次性 retry 给模型：可能是 thinking 模型把全部 budget 花在 reasoning 链没
        // 输出实际 content。注入 hint 让模型简洁回复（v4-pro C-2 review LangGraph
        // guard 模式）。重试上限到达才 emit error 终结。
        if (chatReplyGuardCount < MAX_CHAT_REPLY_GUARD_RETRIES) {
          chatReplyGuardCount++;
          console.warn(
            `[dispatch_simple_chat iter=${iter}] EMPTY_RESPONSE guard #${chatReplyGuardCount}：` +
            `模型返回空响应，注入 hint 让其简洁回复。`,
          );
          internalHistory.push({
            role: "user",
            content: language === "en"
              ? "[system note] Your previous response was empty. Please respond with chat_reply tool (concise content) or write the chapter body if applicable."
              : "[系统提示] 你刚才返回空响应。请用 chat_reply tool 简洁回复，或者如果是续写则直接输出章节正文。",
          });
          continue;
        }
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

      // === 分流 ===
      // 优先 forceToolOnly 路径：可能 continue（read-only fetch + 注 history）或
      // terminal（chat_reply / mutating tool valid args / 协议异常）或 retry（args 不全）。
      if (forceToolOnly) {
        if (hasFullText) {
          console.warn(
            `[dispatch_simple_chat iter=${iter}] finishReason='tool_calls' 但同时收到 fullText (${fullText.length} 字符)，按 LLM 决策走 tool 路径，text 内容丢弃`,
          );
        }
        const calls = finalizeToolCalls(toolBuffers);

        // chat_reply 是 terminal。LLM 同 batch 混调 chat_reply + read-only 时（实测
        // 真机出现），需要先 fetch read-only 把 tool_result 配对持久化，再 emit chat_reply
        // terminal。否则 chat.yaml 会留下 orphan assistant.tool_calls (来自 read-only)
        // 没有对应 tool message，下一轮 OpenAI 报 400 "insufficient tool messages
        // following tool_calls message"（真机 2026-05-04 复现）。
        const hasChatReply = calls.some((c) => c.function.name === SIMPLE_TOOL_CHAT_REPLY);
        if (hasChatReply) {
          // Phase A: 先处理 read-only tools（fetch + emit pair）
          const readOnlyCalls = calls.filter((c) => isReadOnlyTool(c.function.name));
          for (const c of readOnlyCalls) {
            if (signal?.aborted) {
              throw new DOMException("aborted", "AbortError");
            }
            yield { type: "tool_call", data: c };
            const args = parseToolArgs(c.function.arguments);
            const result = await executeReadTool(c.function.name, args, { au_id, chapter_repo, adapter });
            if (signal?.aborted) {
              throw new DOMException("aborted", "AbortError");
            }
            yield {
              type: "tool_result",
              data: {
                tool_call_id: c.id,
                tool_name: c.function.name,
                content: result.content,
                ...(result.errorMessage !== undefined ? { error_message: result.errorMessage } : {}),
              },
            };
          }
          // Phase B: chat_reply (+ any other non-read-only tool, 兜底场景) emit terminal
          // 流式 chat_reply 路径：UI 已经收过 chat_reply_chunk 增量 append，再 emit
          // tool_call(chat_reply) 会让 onToolCall chat_reply 分支重复 append（UI 看到
          // 两条同内容的 assistant message）。所以流式过的 chat_reply 跳过 tool_call。
          const restCalls = calls.filter((c) => !isReadOnlyTool(c.function.name));
          for (const c of restCalls) {
            if (c.function.name === SIMPLE_TOOL_CHAT_REPLY && chatReplyStreamingActive) {
              continue;
            }
            yield { type: "tool_call", data: c };
          }
          yield { type: "done_tools", data: { tool_calls: calls } };
          return;
        }

        const allReadOnly = calls.every((c) => isReadOnlyTool(c.function.name));
        if (allReadOnly) {
          // 自动 fetch + 注 internalHistory + emit tool_result + continue
          // 注 assistant 消息（含 tool_calls）让 LLM 下一轮看到自己上一步的决定
          internalHistory.push({
            role: "assistant",
            content: fullText, // 通常空
            tool_calls: calls,
            // thinking 模型多轮要求回传 reasoning_content（DeepSeek API 400 修复）
            ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
          });
          for (const c of calls) {
            // executeReadTool 内部 await 不可中断（adapter.readFile 没接 signal）；
            // 在每个 fetch 前 / 后做 abort check，让用户 cancel 在多 read-only 调用
            // 之间能短路（v4-pro C3 review P0-1）。
            if (signal?.aborted) {
              throw new DOMException("aborted", "AbortError");
            }
            yield { type: "tool_call", data: c };
            const args = parseToolArgs(c.function.arguments);
            const result = await executeReadTool(c.function.name, args, { au_id, chapter_repo, adapter });
            if (signal?.aborted) {
              throw new DOMException("aborted", "AbortError");
            }
            yield {
              type: "tool_result",
              data: {
                tool_call_id: c.id,
                tool_name: c.function.name,
                content: result.content,
                ...(result.errorMessage !== undefined ? { error_message: result.errorMessage } : {}),
              },
            };
            internalHistory.push({
              role: "tool",
              tool_call_id: c.id,
              content: result.content,
            });
          }
          continue; // 下一轮 iter
        }

        // 包含 mutating tool（或不识别的 tool）—— validate args，缺字段则 inject
        // error tool_result 让 LLM retry；args 都齐则 emit ToolCallCard + break PENDING。
        const validations = calls.map((c) => ({
          call: c,
          isMutating: isMutatingTool(c.function.name),
          parsedArgs: parseToolArgs(c.function.arguments),
          ...validateToolArgs(c.function.name, parseToolArgs(c.function.arguments), tools),
        }));
        const hasInvalidArgs = validations.some((v) => v.isMutating && !v.valid);

        if (hasInvalidArgs) {
          // 注 assistant.tool_calls + 每个 tool 的 result（错误描述 / batch retry hint）
          internalHistory.push({
            role: "assistant",
            content: fullText,
            tool_calls: calls,
            ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
          });
          for (const v of validations) {
            const c = v.call;
            // valid 兄弟 tool 收到 BATCH_RETRY 时附原始 args，让 LLM 直接拷贝原 call
            // 而非依赖记忆重新生成（v4-pro C3 review P1-7：DeepSeek 重试不可靠）。
            const errContent = !v.valid
              ? `TOOL_ARGS_INVALID: missing required fields: [${v.missingFields.join(", ")}]. Re-call with all required args filled.`
              : `TOOL_BATCH_RETRY: a sibling tool call had invalid args; please reissue this call next round if still needed. Original call: ${c.function.name}(${c.function.arguments || "{}"})`;
            yield {
              type: "tool_result",
              data: {
                tool_call_id: c.id,
                tool_name: c.function.name,
                content: errContent,
                error_message: !v.valid
                  ? `${c.function.name} 参数不全：缺 [${v.missingFields.join(", ")}]，已让 AI 重试`
                  : undefined,
              },
            };
            internalHistory.push({
              role: "tool",
              tool_call_id: c.id,
              content: errContent,
            });
          }
          continue; // 下一轮 iter
        }

        // mutating args 都齐：emit ToolCallCard 路径（PENDING_USER_CONFIRM terminal）
        // **不**注入 internalHistory；用户 confirm 后 SimpleChatPanel 会另起 dispatch
        // round 携 modify result 喂回（Phase 2 接通）。
        for (const c of calls) yield { type: "tool_call", data: c };
        yield { type: "done_tools", data: { tool_calls: calls } };
        return;
      }

      // text 路径（finish≠'tool_calls'）—— terminal
      // 双 emit 分流（2026-05-04 真机 P0 修复）：LLM 同时产出 fullText + 任何 mutating
      // tool 时，fullText 大概率是"解释 / 确认"语句而非章节正文（用户在改设定，不是
      // 写章节）。把 fullText 当 chapter 写 draft 会误导用户走"接受为第 N 章"流程
      // → 改为不 emit done_text，靠 onDoneTools 把 streaming draft 标 discarded
      // (v4 盲审 P0-1 已有 UI 逻辑兼容)。read-only tool 双 emit 仍保留旧行为
      // (LLM 写 chapter + 顺手调 show 罕见但不冲突)。
      const elapsedMs = Math.trunc(performance.now() - startTime);
      const ts = now_utc();
      const allCallsForCheck = finalizeToolCalls(toolBuffers);
      const hasMutatingInBatch = allCallsForCheck.some((c) => isMutatingTool(c.function.name));
      const emitText = hasFullText && !hasMutatingInBatch;
      const emitTools = hasTools;

      if (hasFullText && hasMutatingInBatch) {
        console.warn(
          `[dispatch_simple_chat iter=${iter}] 双 emit + mutating tool：fullText (${fullText.length} chars) ` +
          `当成 LLM 解释（discarded draft），不写 chapter draft`,
        );
      }

      // 走到这里说明 chat_reply guard retry 上限已达 / 已被绕过；如果 suppressTokens
      // 模式下有 buffered token，flush 给 UI 让 done_text 之前 chunks 可见。
      if (suppressTokens && emitText && bufferedTokens.length > 0) {
        for (const t of bufferedTokens) yield { type: "token", data: t };
      }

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

      if (emitTools) {
        const calls = finalizeToolCalls(toolBuffers);
        for (const c of calls) yield { type: "tool_call", data: c };
        yield { type: "done_tools", data: { tool_calls: calls } };
      }
      return; // text 路径必 terminal
    }

    // iter 跑满未 return —— 死循环 read-only fetch 或 args invalid retry
    yield {
      type: "error",
      data: {
        error_code: "AGENT_MAX_ITERATIONS",
        message: language === "en"
          ? `Agent loop exceeded ${SIMPLE_AGENT_MAX_ITER} iterations without reaching a terminal action. Please simplify the request or split into multiple steps.`
          : `Agent 超 ${SIMPLE_AGENT_MAX_ITER} 轮未到终态，请简化请求或拆分多步。`,
        actions: [],
        partial_draft_label: null,
      },
    };
    return;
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

