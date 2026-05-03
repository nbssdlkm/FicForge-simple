// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { useEffect, useRef } from "react";
import type { SimpleChatMessage } from "./types";
import { UserMessage } from "./messages/UserMessage";
import { SystemMessage } from "./messages/SystemMessage";
import { WritingDraftCard } from "./messages/WritingDraftCard";
import { ToolCallCard } from "./messages/ToolCallCard";
import { ChapterPreviewCard } from "./messages/ChapterPreviewCard";
import { SettingPreviewCard } from "./messages/SettingPreviewCard";

interface SimpleChatHistoryProps {
  messages: SimpleChatMessage[];
  auPath: string;
  fandomPath?: string;
  isStreaming: boolean;
  /** 全局 busy（streaming + tool 执行中），统一禁用工具卡片按钮。 */
  globalBusy: boolean;
  onAcceptDraft: (messageId: string) => void;
  onRegenerateDraft: (messageId: string) => void;
  onDiscardDraft: (messageId: string) => void;
  onConfirmTool: (messageId: string) => void;
  onSkipTool: (messageId: string) => void;
  onUndoTool: (messageId: string) => void;
  onTogglePreview: (messageId: string) => void;
}

export function SimpleChatHistory({
  messages,
  auPath,
  fandomPath,
  isStreaming,
  globalBusy,
  onAcceptDraft,
  onRegenerateDraft,
  onDiscardDraft,
  onConfirmTool,
  onSkipTool,
  onUndoTool,
  onTogglePreview,
}: SimpleChatHistoryProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastSignatureRef = useRef("");

  // 流式期 / 新消息进入时滚到底；用户手动滚到上方时不强行回拉。
  // 简版策略：每次 messages 末尾的 id+content 长度变化就 scrollTo bottom。
  useEffect(() => {
    const last = messages[messages.length - 1];
    const signature = last
      ? `${last.id}:${"content" in last ? last.content.length : 0}`
      : "";
    if (signature && signature !== lastSignatureRef.current) {
      lastSignatureRef.current = signature;
      const el = scrollRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      }
    }
  }, [messages]);

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto px-4 py-4">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        {messages.map((message) => {
          switch (message.kind) {
            case "user":
              return <UserMessage key={message.id} message={message} />;
            case "system":
              return <SystemMessage key={message.id} message={message} />;
            case "writing-draft":
              return (
                <WritingDraftCard
                  key={message.id}
                  message={message}
                  isStreaming={isStreaming}
                  onAccept={onAcceptDraft}
                  onRegenerate={onRegenerateDraft}
                  onDiscard={onDiscardDraft}
                />
              );
            case "tool-call":
              return (
                <ToolCallCard
                  key={message.id}
                  message={message}
                  globalBusy={globalBusy}
                  onConfirm={onConfirmTool}
                  onSkip={onSkipTool}
                  onUndo={onUndoTool}
                />
              );
            case "chapter-preview":
              return (
                <ChapterPreviewCard
                  key={message.id}
                  message={message}
                  auPath={auPath}
                  onToggleExpanded={onTogglePreview}
                />
              );
            case "setting-preview":
              return (
                <SettingPreviewCard
                  key={message.id}
                  message={message}
                  auPath={auPath}
                  fandomPath={fandomPath}
                  onToggleExpanded={onTogglePreview}
                />
              );
            default: {
              // 类型 exhaustive 检查（编译期保证全分支覆盖）
              const _exhaustive: never = message;
              void _exhaustive;
              return null;
            }
          }
        })}
      </div>
    </div>
  );
}
