// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — chat history → OpenAI multi-turn messages 转换
 *
 * 简版"全塞"哲学：不截取不简化。accepted/discarded/error 章节正文全带、
 * tool 完整 args 全带，让 LLM 看到完整对话连续性。token 消耗在对话面板顶部
 * badge 显示让用户监控（DeepSeek 1M ctx 模型支撑得起）。
 *
 * 跳过：chapter-preview / setting-preview / system message —— UI 操作 / 噪音，
 * 对 LLM 无意义。thinking placeholder 也是 system kind 自然被跳。
 *
 * 当前 user_input 不应通过此 helper 转换 —— 它由 dispatch.user_input 参数单独
 * 传，engine 端 assemble_context_simple 自己拼。caller 调用前应过滤掉刚 append
 * 的当前 user message。
 */

import type { SimpleChatMessage } from "./types";

export interface OpenAIChatMessage {
  role: "user" | "assistant" | "system" | "tool";
  content: string;
}

function statusMarker(
  status: "pending" | "confirmed" | "skipped" | "undone" | "error",
  errorMessage: string | undefined,
): string {
  switch (status) {
    case "confirmed": return "[已执行]";
    case "skipped": return "[已跳过]";
    case "undone": return "[已撤销]";
    case "error": return `[失败：${errorMessage ?? "unknown"}]`;
    case "pending": return "[待用户确认]";
  }
}

function draftStatusMarker(
  status: "streaming" | "pending" | "accepted" | "rejected" | "discarded" | "error",
): string {
  switch (status) {
    case "accepted": return "\n\n[此草稿已被用户接受为正式章节]";
    case "discarded": return "\n\n[此草稿已被用户丢弃]";
    case "rejected": return "\n\n[此草稿已被用户拒绝]";
    case "error": return "\n\n[此草稿生成出错]";
    case "pending": return "\n\n[此草稿等待用户确认]";
    case "streaming": return ""; // streaming 中的不应进 history（caller 应过滤）
  }
}

export function chatToOpenAIMessages(messages: SimpleChatMessage[]): OpenAIChatMessage[] {
  const result: OpenAIChatMessage[] = [];
  for (const msg of messages) {
    switch (msg.kind) {
      case "user":
        result.push({ role: "user", content: msg.content });
        break;
      case "assistant":
        // chat_reply 闲聊回答 — 直接进 history
        result.push({ role: "assistant", content: msg.content });
        break;
      case "writing-draft":
        // 章节草稿 — 全塞正文 + 状态 marker（让 LLM 知道用户接没接受）
        // streaming 状态跳过（不完整内容污染 history）
        if (msg.status === "streaming") break;
        if (!msg.content) break;
        result.push({
          role: "assistant",
          content: msg.content + draftStatusMarker(msg.status),
        });
        break;
      case "tool-call": {
        // tool call — 完整 args + 状态 marker
        const argsBlock = JSON.stringify(msg.toolArgs, null, 2);
        result.push({
          role: "assistant",
          content: `[tool: ${msg.toolName}]\n${argsBlock}\n${statusMarker(msg.status, msg.errorMessage)}`,
        });
        break;
      }
      case "tool-result":
        // agent loop 自动 fetch 的 tool 结果。T1 阶段先占位不输出 OpenAI history,
        // T3（dispatch loop 接通后）会改为 emit `{role:"tool", tool_call_id, content}`，
        // 同时 case "assistant" 携带 toolCalls 时改 emit `{role:"assistant", tool_calls:[...]}`。
        // 当前 dispatch 还是单轮架构，不会产生 tool-result 消息，T1 占位等 T3 启用。
        break;
      case "chapter-preview":
      case "setting-preview":
      case "system":
        // UI 操作 / 噪音消息，对 LLM 无意义；显式 fall-through 不进 history。
        break;
      default: {
        // exhaustive 检查：union 加新成员时编译期强制处理（v4-pro review P1 修复）。
        const _exhaustive: never = msg;
        void _exhaustive;
        break;
      }
    }
  }
  return result;
}
