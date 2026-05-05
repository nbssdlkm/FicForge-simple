// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * Agent loop 通用 harness — FicForge agent harness Layer 3。把 simple_chat_dispatch
 * 的 iter loop / 流式 / 错误防御抽通用，业务通过 callback 注入 specific 行为。
 * 任何 agent (facts 提取 / chapter summary / ReAct) 复用此模块。
 */

import type { Message, ToolCall, ToolDefinition, ToolChoice, LLMProvider, GenerateParams } from "../llm/provider.js";
import type { ZodType } from "zod";
import type { ToolBuffer } from "./tool_stream_buffer.js";
import { applyToolDelta, finalizeToolCalls } from "./tool_stream_buffer.js";
import type { TelemetrySink } from "./agent_telemetry.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// Telemetry sink — Layer 5 (commit e034e44) 已落地，可直接 import。

/**
 * Agent loop 通用事件。E 是 business-specific 透传事件类型（simple agent 用来
 * 透传 chat_reply_chunk / done_text / done_tools 等 simple 特有事件）。
 */
export type AgentLoopEvent<E> =
  | { type: "token"; data: string }
  | { type: "tool_call"; data: ToolCall }
  | { type: "tool_result"; data: { tool_call_id: string; tool_name: string; content: string; error_message?: string } }
  | { type: "iter_start"; data: { iter: number } }
  | { type: "max_iter_reached"; data: { iterCount: number } }
  | { type: "empty_response_terminal" }
  | { type: "declared_tools_but_empty_terminal" }
  | { type: "business"; data: E };

/**
 * iter 完成时（finishReason / toolBuffers 都已收齐后）的上下文。
 * 业务侧 callback 用它读取本 iter 的全部状态做决策。
 */
export interface IterContext {
  iter: number;
  finishReason: string | null;
  fullText: string;
  reasoningContent: string;
  toolCalls: ToolCall[];
  hasFullText: boolean;
  hasTools: boolean;
  forceToolOnly: boolean;
  internalHistory: Message[];
}

/**
 * AgentLoopConfig —— 业务侧通过实现这些 callback 注入 simple-specific 行为。
 */
export interface AgentLoopConfig<E> {
  agentName: string;
  maxIter: number;
  tools: ToolDefinition[];
  toolChoice: ToolChoice;
  zodSchemas: Record<string, ZodType>;
  pathFields: Record<string, (string | number)[][]>;

  isReadOnlyTool: (name: string) => boolean;
  isMutatingTool: (name: string) => boolean;
  isTerminalTool?: (name: string) => boolean;

  executeReadTool: (
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<{ content: string; errorMessage?: string }>;

  onIterStart?: (iter: number, history: Message[]) => void | Promise<void>;
  onTokenChunk?: (delta: string, ctx: { iter: number }) => void;
  onToolCallDelta?: (
    buffer: ToolBuffer,
    ctx: { iter: number },
  ) => AgentLoopEvent<E>[] | undefined;
  onTextPathTerminal: (ctx: IterContext) => Promise<AgentLoopEvent<E>[]>;
  onForceToolPath: (
    calls: ToolCall[],
    ctx: IterContext,
  ) => Promise<AgentLoopEvent<E>[] | "continue">;
  onGuardRetry?: (
    kind: "deviation" | "empty_response",
    ctx: { count: number; max: number; iter: number; fullText: string },
  ) => Message | null;
  onPartialRescue?: (fullText: string) => Promise<{ rescued: boolean; label?: string }>;

  telemetry?: TelemetrySink;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isAbortError(e: unknown): boolean {
  if (e instanceof DOMException && e.name === "AbortError") return true;
  if (e instanceof Error && e.name === "AbortError") return true;
  return false;
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("aborted", "AbortError");
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export async function* runAgentLoop<E>(
  config: AgentLoopConfig<E>,
  provider: LLMProvider,
  startMessages: Message[],
  generateParams: Omit<GenerateParams, "messages" | "tools" | "tool_choice">,
  signal?: AbortSignal,
): AsyncGenerator<AgentLoopEvent<E>> {
  const maxGuardRetries = 2;
  const internalHistory: Message[] = [];
  let fullText = "";
  let reasoningContent = "";
  let guardCount = 0;

  try {
    for (let iter = 0; iter < config.maxIter; iter++) {
      // --- abort check ---
      checkAbort(signal);

      // --- iter start ---
      yield { type: "iter_start", data: { iter } };
      await config.onIterStart?.(iter, internalHistory);

      // --- stream ---
      const toolBuffers = new Map<number, ToolBuffer>();
      fullText = "";
      reasoningContent = "";
      let finishReason: string | null = null;

      const messages: Message[] = [...startMessages, ...internalHistory];

      for await (const chunk of provider.generateStream({
        messages,
        max_tokens: generateParams.max_tokens,
        temperature: generateParams.temperature,
        top_p: generateParams.top_p,
        tools: config.tools,
        tool_choice: config.toolChoice,
        signal,
      })) {
        checkAbort(signal);

        if (chunk.delta) {
          fullText += chunk.delta;
          yield { type: "token", data: chunk.delta };
          config.onTokenChunk?.(chunk.delta, { iter });
        }

        if (chunk.reasoning_delta) {
          reasoningContent += chunk.reasoning_delta;
        }

        if (chunk.tool_call_deltas) {
          for (const d of chunk.tool_call_deltas) applyToolDelta(toolBuffers, d);
          if (config.onToolCallDelta) {
            for (const buf of toolBuffers.values()) {
              const events = config.onToolCallDelta(buf, { iter });
              if (events) {
                for (const ev of events) yield ev;
              }
            }
          }
        }

        if (chunk.finish_reason !== null) finishReason = chunk.finish_reason;
      }

      // --- post-stream guard ---
      const hasFullText = fullText.length > 0;
      const hasTools = toolBuffers.size > 0;
      const forceToolOnly = finishReason === "tool_calls";

      // EMPTY_RESPONSE guard
      if (!hasFullText && !hasTools) {
        if (config.onGuardRetry && guardCount < maxGuardRetries) {
          const hint = config.onGuardRetry("empty_response", {
            count: guardCount,
            max: maxGuardRetries,
            iter,
            fullText,
          });
          if (hint) {
            internalHistory.push(hint);
            guardCount++;
            continue;
          }
        }
        yield { type: "empty_response_terminal" };
        return;
      }

      // DECLARED_TOOLS_BUT_EMPTY guard
      if (forceToolOnly && !hasTools) {
        yield { type: "declared_tools_but_empty_terminal" };
        return;
      }

      // --- build iter context ---
      const toolCalls = finalizeToolCalls(toolBuffers);
      const ctx: IterContext = {
        iter,
        finishReason,
        fullText,
        reasoningContent,
        toolCalls,
        hasFullText,
        hasTools,
        forceToolOnly,
        internalHistory,
      };

      // --- route ---
      if (forceToolOnly) {
        const result = await config.onForceToolPath(toolCalls, ctx);
        if (result === "continue") {
          continue;
        }
        for (const ev of result) yield ev;
        return;
      }

      // text path — terminal
      const events = await config.onTextPathTerminal(ctx);
      for (const ev of events) yield ev;
      return;
    }

    // max iter reached
    config.telemetry?.emit({
      kind: "agent_iter_max_reached",
      agentName: config.agentName,
      iterCount: config.maxIter,
    });
    yield { type: "max_iter_reached", data: { iterCount: config.maxIter } };
  } catch (e) {
    // AbortError 不进 partial rescue，直接抛给 caller
    if (isAbortError(e)) throw e;

    // partial rescue
    if (config.onPartialRescue && fullText) {
      await config.onPartialRescue(fullText);
    }

    throw e;
  }
}
