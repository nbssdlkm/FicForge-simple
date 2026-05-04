// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite (粮坊·简) — SimpleChatPanel 共享类型。
 *
 * 设计原则：每条消息是一个 discriminated union 成员（kind），UI 渲染器按 kind 分发。
 * 持久化（C2）将这套类型直接序列化到 chat.yaml 的 messages 数组里，所以增删字段务必
 * 同步考虑迁移：optional 字段首选；新增 status 状态值要保持向后兼容。
 */

export type SimpleMessageKind =
  | "user"
  | "assistant"
  | "writing-draft"
  | "tool-call"
  | "chapter-preview"
  | "setting-preview"
  | "system";

export type DraftStatus =
  | "streaming"
  | "pending"
  | "accepted"
  | "rejected"
  | "discarded"
  | "error";

export type ToolCallStatus =
  | "pending"
  | "confirmed"
  | "skipped"
  | "undone"
  | "error";

export type SystemTone = "info" | "warning" | "error";

export interface SimpleUserMessage {
  id: string;
  kind: "user";
  timestamp: string;
  content: string;
}

export interface SimpleAssistantMessage {
  id: string;
  kind: "assistant";
  timestamp: string;
  /** AI chat_reply tool 返回的纯文本回答（闲聊 / 元问题 / 澄清反问）。 */
  content: string;
}

export interface SimpleWritingDraftMessage {
  id: string;
  kind: "writing-draft";
  timestamp: string;
  /** 草稿对应章节号；接受时写入这一章。 */
  chapterNum: number;
  /** 草稿标签（A/B/C/...），由 engine 在 confirm 时生成；本地 streaming 阶段先用临时标签。 */
  draftLabel: string;
  /** 当前正文，streaming 期增量更新；finalize 后冻结。 */
  content: string;
  status: DraftStatus;
  /** finalize 时回填，用于"接受"按钮调 confirmChapter。 */
  acceptedAt?: string;
  acceptedRevision?: number;
  errorMessage?: string;
  /** engine done 事件携带的 generated_with；confirm 时回传给 ops 审计。 */
  generatedWith?: Record<string, unknown>;
}

export interface SimpleToolCallMessage {
  id: string;
  kind: "tool-call";
  timestamp: string;
  toolName: string;
  toolArgs: Record<string, unknown>;
  status: ToolCallStatus;
  resultNote?: string;
  errorMessage?: string;
  /**
   * confirm 后落盘，用于"撤销"按钮还原。lore 类型记 category+filename 删文件；
   * pinned 记 index+content 删 pinned；其他 tool（modify_*）当前主仓库也只能
   * "unsupported"，简版同步。chat.yaml 持久化向后兼容：旧消息无此字段读出 undefined。
   */
  undoMeta?: import("../shared/settings-chat/types").ToolUndoMeta | null;
}

export interface SimpleChapterPreviewMessage {
  id: string;
  kind: "chapter-preview";
  timestamp: string;
  chapterNum: number;
  /** 折叠态 / 展开态；UI 自管。 */
  expanded: boolean;
}

export interface SimpleSettingPreviewMessage {
  id: string;
  kind: "setting-preview";
  timestamp: string;
  /** 'characters/Alice.md' 或 'worldbuilding/Magic.md' 等相对路径。 */
  filePath: string;
  expanded: boolean;
}

export interface SimpleSystemMessage {
  id: string;
  kind: "system";
  timestamp: string;
  tone: SystemTone;
  content: string;
}

export type SimpleChatMessage =
  | SimpleUserMessage
  | SimpleAssistantMessage
  | SimpleWritingDraftMessage
  | SimpleToolCallMessage
  | SimpleChapterPreviewMessage
  | SimpleSettingPreviewMessage
  | SimpleSystemMessage;

/** 生成草稿 message id 时的前缀；C2 持久化时按 id 去重。 */
export const MESSAGE_ID_PREFIX = "smplmsg";

export function makeMessageId(): string {
  return `${MESSAGE_ID_PREFIX}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}
