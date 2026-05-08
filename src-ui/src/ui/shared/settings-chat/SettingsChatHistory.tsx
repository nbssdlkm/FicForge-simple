// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { useEffect, useRef } from "react";
import { Bot, MessageSquareText } from "lucide-react";
import { Button } from "../Button";
import { EmptyState } from "../EmptyState";
import { ToolCallCard } from "./ToolCallCard";
import {
  getToolDuplicateWarning,
  getToolMissingTargetError,
  getToolOverwriteWarning,
  getToolValidationError,
  isToolCallResolved,
  type SettingsChatMessage,
  type SettingsMode,
} from "./types";

interface SettingsChatHistoryProps {
  messages: SettingsChatMessage[];
  mode: SettingsMode;
  t: (key: string, options?: Record<string, unknown>) => string;
  compact?: boolean;
  disabled?: boolean;
  availableCharacterNames: string[];
  availableCharacterNameSet: Set<string>;
  existingCharacterFileNames: Set<string>;
  existingWorldbuildingFileNames: Set<string>;
  existingPinnedTexts: string[];
  onConfirmTool: (messageId: string, cardId: string, nextArgs?: Record<string, unknown>) => Promise<void>;
  onSkipTool: (messageId: string, cardId: string) => void;
  onUndoTool: (messageId: string, cardId: string) => Promise<void>;
  onConfirmAll: (messageId: string) => Promise<void>;
  onSkipAll: (messageId: string) => void;
}

// Settings-mode chat history — visual aligned with simple/SimpleChatHistory's
// Ex Libris vocabulary: user messages 右对齐 accent-tinted card + § You eyebrow,
// assistant messages 左对齐 surface card + § AI eyebrow + Bot icon. Tool calls
// stay 内嵌 under the assistant message, rendered by ToolCallCard (unchanged).
export function SettingsChatHistory({
  messages,
  mode,
  t,
  compact = false,
  disabled = false,
  availableCharacterNames,
  availableCharacterNameSet,
  existingCharacterFileNames,
  existingWorldbuildingFileNames,
  existingPinnedTexts,
  onConfirmTool,
  onSkipTool,
  onUndoTool,
  onConfirmAll,
  onSkipAll,
}: SettingsChatHistoryProps) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const hasAnyLoadingToolCall = disabled || messages.some((message) =>
    (message.toolCalls || []).some((card) => card.isLoading)
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div className="flex h-full min-h-[240px] items-center justify-center px-4 py-8">
        <EmptyState
          compact={compact}
          icon={<MessageSquareText size={compact ? 28 : 40} />}
          title={t(mode === "au" ? "settingsMode.emptyTitle" : "settingsMode.fandomEmptyTitle")}
          description={t(mode === "au" ? "settingsMode.emptyDescription" : "settingsMode.fandomEmptyDescription")}
        />
      </div>
    );
  }

  return (
    <div className={`overflow-y-auto ${compact ? "max-h-[360px] space-y-3 pr-1" : "h-full space-y-4 px-4 py-4 md:px-8 md:py-10"}`}>
      {messages.map((message) => {
        const pendingToolCalls = (message.toolCalls || []).filter((card) => !isToolCallResolved(card.status));
        const confirmableToolCalls = pendingToolCalls.filter(
          (card) =>
            !card.isLoading
            && !card.parseError
            && !getToolValidationError(card, card.parsedArgs, t, availableCharacterNameSet)
            && !getToolDuplicateWarning(card, card.parsedArgs, existingPinnedTexts, t)
            && !getToolMissingTargetError(
              card,
              card.parsedArgs,
              existingCharacterFileNames,
              existingWorldbuildingFileNames,
              t
            )
            && !getToolOverwriteWarning(
              card,
              card.parsedArgs,
              existingCharacterFileNames,
              existingWorldbuildingFileNames,
              t
            )
        );
        const isUser = message.role === "user";
        return (
          <div key={message.id} className="space-y-3">
            {/* Ex Libris message bubble — no shadow, hairline border, mono eyebrow */}
            <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
              <div
                className={
                  isUser
                    ? "max-w-[85%] rounded-sm border border-accent/40 bg-accent/8 px-4 py-3"
                    : "max-w-[85%] rounded-sm border border-rule bg-surface px-4 py-3"
                }
              >
                <div
                  className={`mb-1 flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.18em] ${
                    isUser ? "text-accent/80" : "text-gold-bright"
                  }`}
                >
                  {!isUser && <Bot size={10} />}
                  <span>
                    {isUser
                      ? t("settingsMode.userEyebrow", { defaultValue: "§ You" })
                      : t("settingsMode.assistantEyebrow", { defaultValue: "§ AI" })}
                  </span>
                </div>
                <p
                  className="whitespace-pre-wrap break-words font-serif text-text"
                  style={{ fontSize: "var(--ff-body-fs, 14px)", lineHeight: "var(--ff-body-lh, 1.6)" }}
                >
                  {message.content}
                </p>
              </div>
            </div>

            {message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0 ? (
              <div className="space-y-3">
                {pendingToolCalls.length > 1 ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      tone="neutral" fill="outline"
                      size="sm"
                      className="w-full sm:w-auto"
                      onClick={() => void onConfirmAll(message.id)}
                      disabled={confirmableToolCalls.length === 0 || hasAnyLoadingToolCall}
                    >
                      {t("settingsMode.confirmAll")}
                    </Button>
                    <Button tone="neutral" fill="plain" size="sm" className="w-full sm:w-auto" onClick={() => onSkipAll(message.id)} disabled={hasAnyLoadingToolCall}>
                      {t("settingsMode.skipAll")}
                    </Button>
                  </div>
                ) : null}

                {message.toolCalls.map((card) => (
                  <ToolCallCard
                    key={card.id}
                    card={card}
                    mode={mode}
                    t={t}
                    availableCharacterNames={availableCharacterNames}
                    existingCharacterFileNames={existingCharacterFileNames}
                    existingWorldbuildingFileNames={existingWorldbuildingFileNames}
                    existingPinnedTexts={existingPinnedTexts}
                    globalBusy={hasAnyLoadingToolCall}
                    onConfirm={(cardId, nextArgs) => onConfirmTool(message.id, cardId, nextArgs)}
                    onSkip={(cardId) => onSkipTool(message.id, cardId)}
                    onUndo={(cardId) => onUndoTool(message.id, cardId)}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}
