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
import { getSimpleChat, saveSimpleChat, type SimpleChatMessageEnvelope } from "../../api/engine-client";
import {
  makeMessageId,
  nowIso,
  type SimpleAssistantMessage,
  type SimpleAssistantToolCall,
  type SimpleChatMessage,
  type SimpleSystemMessage,
  type SimpleToolCallMessage,
  type SimpleToolResultMessage,
  type SimpleUserMessage,
  type SimpleWritingDraftMessage,
  type DraftStatus,
  type ToolCallStatus,
  type SystemTone,
} from "./types";

export interface UseSimpleChatResult {
  messages: SimpleChatMessage[];
  /** chat 历史已从 chat.yaml 加载完成（C2 持久化）。加载完前调用方应展示 loading。 */
  isLoaded: boolean;
  /** 加载报错（损坏 / 权限）。null 表示无错。 */
  loadError: string | null;
  /** 添加用户消息，返回 message id。 */
  appendUserMessage: (content: string) => string;
  /** 添加 AI 闲聊回答消息（chat_reply tool 路径），或携带 toolCalls 的 agent 一轮。
   * toolCalls 仅在 agent loop 调 read-only tool 时填（content 可为空字符串）。
   * 闲聊路径只传 content，保持旧 caller 不需要改动。 */
  appendAssistantMessage: (content: string, toolCalls?: SimpleAssistantToolCall[]) => string;
  /** 流式增量追加到 assistant 消息 content（chat_reply 流式路径）。 */
  appendAssistantChunk: (id: string, chunk: string) => void;
  /** 添加 agent loop 自动 fetch 的工具结果消息，喂回下一轮 LLM。返回 message id。 */
  appendToolResultMessage: (init: {
    toolCallId: string;
    toolName: string;
    content: string;
    errorMessage?: string;
  }) => string;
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
  /** 修改 tool call 状态；可一并写入 resultNote / errorMessage / undoMeta。
   * undoMeta=null 等同 unset；undoMeta=undefined 表示不变（向后兼容）。 */
  setToolCallStatus: (
    id: string,
    status: ToolCallStatus,
    opts?: {
      resultNote?: string;
      errorMessage?: string;
      undoMeta?: import("../shared/settings-chat/types").ToolUndoMeta | null;
    },
  ) => void;
  /** 添加章节预览消息。 */
  appendChapterPreviewMessage: (chapterNum: number) => string;
  /** 添加设定预览消息。 */
  appendSettingPreviewMessage: (filePath: string) => string;
  /** 章节/设定预览展开/折叠切换。 */
  togglePreviewExpanded: (id: string) => void;
  /** 添加系统消息（提示/警告/错误条幅）。 */
  appendSystemMessage: (tone: SystemTone, content: string) => string;
  /** 删除指定 id 的消息。 */
  removeMessage: (id: string) => void;
  /** 清空（AU 切换内部已自动调，这里暴露给"清除聊天"按钮）。 */
  clearMessages: () => void;
}

const DEBOUNCE_MS = 200;

export function useSimpleChat(auPath: string): UseSimpleChatResult {
  const [messages, setMessages] = useState<SimpleChatMessage[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const messagesRef = useRef<SimpleChatMessage[]>([]);
  /** 区分 load token 防止 AU 快速切换时旧 load resolve 覆盖新 AU 的状态。 */
  const loadTokenRef = useRef(0);
  /** 区分 save token 同样防 AU 切换后旧 save 串到新 AU。 */
  const auPathRef = useRef(auPath);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    auPathRef.current = auPath;
  }, [auPath]);

  // AU 切换：清空 + 异步 load chat.yaml（铁律 2：state 与 reset 同文件）。
  useEffect(() => {
    setMessages([]);
    setIsLoaded(false);
    setLoadError(null);
    const token = ++loadTokenRef.current;

    void getSimpleChat(auPath)
      .then((file) => {
        if (loadTokenRef.current !== token) return;
        // engine envelope → UI discriminated union 直接 cast；engine repo 已校验
        // id/timestamp/kind 三件套；详细字段不验证（向后兼容旧版 message 形状）。
        setMessages(file.messages as unknown as SimpleChatMessage[]);
        setIsLoaded(true);
      })
      .catch((err) => {
        if (loadTokenRef.current !== token) return;
        setLoadError(err instanceof Error ? err.message : String(err));
        setIsLoaded(true); // 即便错也允许写新 chat
      });
  }, [auPath]);

  // 防抖保存（仅在加载完成且无 loadError 时触发）。
  // 关键：loadError 非空时**不 save**——load 失败原因可能是临时（文件锁、权限瞬时拒绝），
  // 磁盘上其实有内容；自动 save 会用空 [] 覆盖造成静默数据丢失（v4 盲审 P0-2）。
  // 用户能看到 loadError 提示，但内存里的新消息不入磁盘，等下次成功 load 后再恢复。
  useEffect(() => {
    if (!isLoaded) return;
    if (loadError !== null) return;
    const targetAuPath = auPathRef.current;
    const timeout = setTimeout(() => {
      if (auPathRef.current !== targetAuPath) return;
      void saveSimpleChat(targetAuPath, messages as unknown as SimpleChatMessageEnvelope[]).catch(() => {
        // save 失败不阻断 UX；这里静默吞，等 C2 进一步加 toast / banner 兜底
      });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [auPath, isLoaded, loadError, messages]);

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

  const appendAssistantMessage = useCallback(
    (content: string, toolCalls?: SimpleAssistantToolCall[]): string => {
      const message: SimpleAssistantMessage = {
        id: makeMessageId(),
        kind: "assistant",
        timestamp: nowIso(),
        content,
        // 不带 toolCalls 时不写空字段，保持旧版闲聊消息形状不变（chat.yaml diff 干净）
        ...(toolCalls && toolCalls.length > 0 ? { toolCalls } : {}),
      };
      appendMessage(message);
      return message.id;
    },
    [appendMessage],
  );

  const appendAssistantChunk = useCallback(
    (id: string, chunk: string) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "assistant") return prev;
        return { ...prev, content: prev.content + chunk };
      });
    },
    [updateMessage],
  );

  const appendToolResultMessage = useCallback(
    (init: {
      toolCallId: string;
      toolName: string;
      content: string;
      errorMessage?: string;
    }): string => {
      const message: SimpleToolResultMessage = {
        id: makeMessageId(),
        kind: "tool-result",
        timestamp: nowIso(),
        toolCallId: init.toolCallId,
        toolName: init.toolName,
        content: init.content,
        ...(init.errorMessage !== undefined ? { errorMessage: init.errorMessage } : {}),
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
    (
      id: string,
      status: ToolCallStatus,
      opts?: {
        resultNote?: string;
        errorMessage?: string;
        undoMeta?: import("../shared/settings-chat/types").ToolUndoMeta | null;
      },
    ) => {
      updateMessage(id, (prev) => {
        if (prev.kind !== "tool-call") return prev;
        return {
          ...prev,
          status,
          ...(opts?.resultNote !== undefined ? { resultNote: opts.resultNote } : {}),
          ...(opts?.errorMessage !== undefined ? { errorMessage: opts.errorMessage } : {}),
          ...(opts?.undoMeta !== undefined ? { undoMeta: opts.undoMeta } : {}),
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

  const removeMessage = useCallback((id: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  return {
    messages,
    isLoaded,
    loadError,
    appendUserMessage,
    appendAssistantMessage,
    appendAssistantChunk,
    appendToolResultMessage,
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
    removeMessage,
    clearMessages,
  };
}
