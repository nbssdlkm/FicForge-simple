// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { useEffect, useRef } from "react";
import { useTranslation } from "../../i18n/useAppTranslation";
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

function ExampleHint({ icon, label }: { icon: string; label: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-rule bg-surface px-3 py-2 text-xs text-ink-muted">
      <span aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </div>
  );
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

  const { t } = useTranslation();

  if (messages.length === 0) {
    return (
      <div ref={scrollRef} className="flex h-full items-center justify-center overflow-y-auto px-4 py-12">
        <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-6 text-center">
          <div className="flex flex-col items-center gap-3">
            <span className="text-5xl" aria-hidden="true">📜</span>
            <h2 className="font-display text-2xl font-semibold text-text">
              {t("simple.history.emptyTitle", { defaultValue: "跟 AI 对话开始写文" })}
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-ink-muted">
              {t("simple.history.emptyDesc", {
                defaultValue: "简版默认全塞所有设定 + 已写章节给 LLM。直接说要写什么、要查什么、要改什么 —— AI 会自动决定走流式生成 / 拉章节预览 / 改设定。",
              })}
            </p>
          </div>
          <div className="grid w-full max-w-md grid-cols-1 gap-2 text-left">
            <ExampleHint icon="✍️" label={t("simple.history.example1", { defaultValue: "写第一章 主角进酒馆，遇到神秘的剑客" })} />
            <ExampleHint icon="📖" label={t("simple.history.example2", { defaultValue: "看一下第 2 章" })} />
            <ExampleHint icon="📄" label={t("simple.history.example3", { defaultValue: "看 characters/Alice.md" })} />
            <ExampleHint icon="✏️" label={t("simple.history.example4", { defaultValue: "把 Alice 的发色改成银色" })} />
          </div>
          <p className="text-xs text-ink-faint">
            {t("simple.history.emptyFootnote", {
              defaultValue: "AI 会先问明意图再动手 —— 所有设定改动都要你点【确认】才会落盘。",
            })}
          </p>
        </div>
      </div>
    );
  }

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
