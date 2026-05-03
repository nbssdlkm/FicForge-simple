// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — useSimpleChat
 *
 * Owns the in-memory chat history for SimpleChatPanel. Single AU = single thread；
 * AU 切换时自动清空（C2 接入持久化后改为读 chat.yaml）。
 *
 * 严格遵守主仓库 hook 5 铁律：
 * - 不接收 setter
 * - state + reset 同文件（auPath 切换时 reset）
 * - 不暴露 raw setter，只暴露语义化 method
 * - 跨 hook 只传 value（streaming hook 调本 hook 的 method 改 message）
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  makeMessageId,
  nowIso,
  type SimpleChatMessage,
  type SimpleSystemMessage,
  type SimpleToolCallMessage,
  type SimpleUserMessage,
  type SimpleWritingDraftMessage,
  type DraftStatus,
  type ToolCallStatus,
  type SystemTone,
} from "./types";

export interface UseSimpleChatResult {
  messages: SimpleChatMessage[];
  /** 添加用户消息，返回 message id。 */
  appendUserMessage: (content: string) => string;
  /** 添加写作草稿消息，初始 status='streaming'。返回 message id。 */
  appendDraftMessage: (init: { chapterNum: number; draftLabel?: string }) => string;
  /** streaming 期增量追加 chunk。 */
  appendDraftChunk: (id: string, chunk: string) => void;
  /** 用 finalText 替换 streaming 内容（用于 done 事件）。 */
  setDraftContent: (id: string, finalText: string) => void;
  /** 用引擎返回的真实 draft label 替换流式期占位的 "?"。 */
  setDraftLabel: (id: string, label: string) => void;
  /** 保存引擎返回的 generated_with 元数据，confirm 时回传引擎做 ops 审计。 */
  setDraftGeneratedWith: (id: string, generatedWith: Record<string, unknown>) => void;
  /** 修改草稿状态（streaming → pending → accepted/rejected/discarded/error）。 */
  setDraftStatus: (id: string, status: DraftStatus, opts?: { errorMessage?: string; revision?: number }) => void;
  /** 接受草稿后回填元数据（acceptedAt + revision），同时把 status 设为 'accepted'。 */
  markDraftAccepted: (id: string, revision: number) => void;
  /** 添加 tool call 消息（status='pending'）。 */
  appendToolCallMessage: (init: { toolName: string; toolArgs: Record<string, unknown> }) => string;
  /** 修改 tool call 状态。 */
  setToolCallStatus: (id: string, status: ToolCallStatus, opts?: { resultNote?: string; errorMessage?: string }) => void;
  /** 添加章节预览消息。 */
  appendChapterPreviewMessage: (chapterNum: number) => string;
  /** 添加设定预览消息。 */
  appendSettingPreviewMessage: (filePath: string) => string;
  /** 章节/设定预览展开/折叠切换。 */
  togglePreviewExpanded: (id: string) => void;
  /** 添加系统消息（提示/警告/错误条幅）。 */
  appendSystemMessage: (tone: SystemTone, content: string) => string;
  /** 清空（AU 切换内部已自动调，这里暴露给"清除聊天"按钮）。 */
  clearMessages: () => void;
}

export function useSimpleChat(auPath: string): UseSimpleChatResult {
  const [messages, setMessages] = useState<SimpleChatMessage[]>([]);
  const messagesRef = useRef<SimpleChatMessage[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // AU 切换 → 清空（铁律 2：state 与 reset 同文件）。
  useEffect(() => {
    setMessages([]);
  }, [auPath]);

  const appendMessage = useCallback((message: SimpleChatMessage) => {
    setMessages((prev) => [...prev, message]);
  }, []);

  const updateMessage = useCallback(
    (id: string, updater: (prev: SimpleChatMessage) => SimpleChatMessage) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === id ? updater(m) : m)),
      );
    },
    [],
  );

  const appendUserMessage = useCallback(
    (content: string): string => {
      const message: SimpleUserMessage = {
        id: makeMessageId(),
        kind: "user",
        timestamp: nowIso(),
        content,
      };
      appendMessage(message);
      return message.id;
    },
    [appendMessage],
  );

  const appendDraftMessage = useCallback(
    (init: { chapterNum: number; draftLabel?: string }): string => {
      const message: SimpleWritingDraftMessage = {
        id: makeMessageId(),
        kind: "writing-draft",
        timestamp: nowIso(),
        chapterNum: init.chapterNum,
        draftLabel: init.draftLabel ?? "?",
        content: "",
        status: "streaming",
      };
      appendMessage(message);
      return message.id;
    },
    [appendMessage],
  );

  const appendDraftChunk = useCallback(
    (id: string, chunk: string) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "writing-draft") return prev;
        return { ...prev, content: prev.content + chunk };
      });
    },
    [updateMessage],
  );

  const setDraftContent = useCallback(
    (id: string, finalText: string) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "writing-draft") return prev;
        return { ...prev, content: finalText };
      });
    },
    [updateMessage],
  );

  const setDraftLabel = useCallback(
    (id: string, label: string) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "writing-draft") return prev;
        return { ...prev, draftLabel: label };
      });
    },
    [updateMessage],
  );

  const setDraftGeneratedWith = useCallback(
    (id: string, generatedWith: Record<string, unknown>) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "writing-draft") return prev;
        return { ...prev, generatedWith };
      });
    },
    [updateMessage],
  );

  const setDraftStatus = useCallback(
    (id: string, status: DraftStatus, opts?: { errorMessage?: string; revision?: number }) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "writing-draft") return prev;
        return {
          ...prev,
          status,
          ...(opts?.errorMessage !== undefined ? { errorMessage: opts.errorMessage } : {}),
          ...(opts?.revision !== undefined ? { acceptedRevision: opts.revision } : {}),
        };
      });
    },
    [updateMessage],
  );

  const markDraftAccepted = useCallback(
    (id: string, revision: number) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "writing-draft") return prev;
        return {
          ...prev,
          status: "accepted",
          acceptedAt: nowIso(),
          acceptedRevision: revision,
          errorMessage: undefined,
        };
      });
    },
    [updateMessage],
  );

  const appendToolCallMessage = useCallback(
    (init: { toolName: string; toolArgs: Record<string, unknown> }): string => {
      const message: SimpleToolCallMessage = {
        id: makeMessageId(),
        kind: "tool-call",
        timestamp: nowIso(),
        toolName: init.toolName,
        toolArgs: init.toolArgs,
        status: "pending",
      };
      appendMessage(message);
      return message.id;
    },
    [appendMessage],
  );

  const setToolCallStatus = useCallback(
    (id: string, status: ToolCallStatus, opts?: { resultNote?: string; errorMessage?: string }) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "tool-call") return prev;
        return {
          ...prev,
          status,
          ...(opts?.resultNote !== undefined ? { resultNote: opts.resultNote } : {}),
          ...(opts?.errorMessage !== undefined ? { errorMessage: opts.errorMessage } : {}),
        };
      });
    },
    [updateMessage],
  );

  const appendChapterPreviewMessage = useCallback(
    (chapterNum: number): string => {
      const message: SimpleChatMessage = {
        id: makeMessageId(),
        kind: "chapter-preview",
        timestamp: nowIso(),
        chapterNum,
        expanded: false,
      };
      appendMessage(message);
      return message.id;
    },
    [appendMessage],
  );

  const appendSettingPreviewMessage = useCallback(
    (filePath: string): string => {
      const message: SimpleChatMessage = {
        id: makeMessageId(),
        kind: "setting-preview",
        timestamp: nowIso(),
        filePath,
        expanded: false,
      };
      appendMessage(message);
      return message.id;
    },
    [appendMessage],
  );

  const togglePreviewExpanded = useCallback(
    (id: string) => {
      updateMessage(id, (prev) => {
        if (prev.kind === "chapter-preview" || prev.kind === "setting-preview") {
          return { ...prev, expanded: !prev.expanded };
        }
        return prev;
      });
    },
    [updateMessage],
  );

  const appendSystemMessage = useCallback(
    (tone: SystemTone, content: string): string => {
      const message: SimpleSystemMessage = {
        id: makeMessageId(),
        kind: "system",
        timestamp: nowIso(),
        tone,
        content,
      };
      appendMessage(message);
      return message.id;
    },
    [appendMessage],
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  return {
    messages,
    appendUserMessage,
    appendDraftMessage,
    appendDraftChunk,
    setDraftContent,
    setDraftLabel,
    setDraftGeneratedWith,
    setDraftStatus,
    markDraftAccepted,
    appendToolCallMessage,
    setToolCallStatus,
    appendChapterPreviewMessage,
    appendSettingPreviewMessage,
    togglePreviewExpanded,
    appendSystemMessage,
    clearMessages,
  };
}
