// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

/**
 * FicForge Lite — SimpleChatPanel（粮坊·简对话面板）
 *
 * 简版默认 AU 视图。承担"用户对话 → AI 流式生成章节 → 接受为正式章节"的核心写作流。
 *
 * C1 范围（本文件）：
 * - 写作流（用户发送指令 → 流式草稿 → 接受/再生成/丢弃）
 * - 章节预览 / 设定预览卡片渲染（卡片自身负责加载，本 panel 不读文件）
 * - 工具调用卡片渲染骨架（实际 LLM tool dispatch 后续 task 接入）
 *
 * C1 范围外（待后续任务）：
 * - chat.yaml 持久化（C2）
 * - 章节预览触发（show_chapter tool，C3）
 * - 设定预览触发（show_setting tool，C4）
 * - Token 计数顶栏（C5）
 * - tool call dispatch（settings_chat 集成）
 *
 * 不持有 raw setter；不暴露 setMessages 之类。详见主仓库 hook 5 铁律。
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "../../i18n/useAppTranslation";
import { useFeedback } from "../../hooks/useFeedback";
import { confirmChapter, getState } from "../../api/engine-client";
import { SimpleChatHistory } from "./SimpleChatHistory";
import { SimpleChatInput } from "./SimpleChatInput";
import { useSimpleChat } from "./useSimpleChat";
import { useSimpleStreaming } from "./useSimpleStreaming";
import { useContextTokenCount } from "./useContextTokenCount";

interface SimpleChatPanelProps {
  auPath: string;
  fandomPath?: string;
  /** 父级路由层提供"切回 Writer 阅读视图"的回调（D1 任务对应 onSwitchToChat 的反向）。 */
  onSwitchToWriter?: () => void;
  className?: string;
}

export function SimpleChatPanel({
  auPath,
  fandomPath,
  onSwitchToWriter,
  className = "",
}: SimpleChatPanelProps) {
  const { t } = useTranslation();
  const { showError, showSuccess, showToast } = useFeedback();
  const chat = useSimpleChat(auPath);
  const streaming = useSimpleStreaming(auPath);

  const [inputText, setInputText] = useState("");
  const [pendingChapterNum, setPendingChapterNum] = useState<number | null>(null);
  const [acceptingDraftId, setAcceptingDraftId] = useState<string | null>(null);
  const [chapterCount, setChapterCount] = useState(0);

  // AU 切换时清掉本 panel 持有的瞬时状态。chat / streaming 自己内部已 reset。
  useEffect(() => {
    setInputText("");
    setPendingChapterNum(null);
    setAcceptingDraftId(null);
    setChapterCount(0);
  }, [auPath]);

  // 加载 state 的 current_chapter（决定下一章号）。简版 MVP：每次 input focus 重读一次。
  const refreshChapterContext = useCallback(async () => {
    try {
      const st = await getState(auPath);
      setPendingChapterNum(st.current_chapter ?? 1);
      setChapterCount(Math.max(0, (st.current_chapter ?? 1) - 1));
    } catch (err) {
      // 读 state 失败不影响 chat 显示，但我们要让用户感知
      showError(err, t("error_messages.unknown"));
    }
  }, [auPath, showError, t]);

  useEffect(() => {
    void refreshChapterContext();
  }, [refreshChapterContext]);

  // === 流式发送 ===
  const startStreamingForDraft = useCallback(
    (draftId: string, chapterNum: number, userInput: string) => {
      void streaming.startStreaming(
        { auPath, chapterNum, userInput },
        {
          onToken: (chunk) => {
            chat.appendDraftChunk(draftId, chunk);
          },
          onDone: (data) => {
            chat.setDraftContent(draftId, data.full_text);
            if (data.draft_label) {
              chat.setDraftLabel(draftId, data.draft_label);
            }
            if (data.generated_with) {
              chat.setDraftGeneratedWith(draftId, data.generated_with);
            }
            chat.setDraftStatus(draftId, "pending");
          },
          onError: (data) => {
            // 透传引擎结构化 error_code 给 UI 显示，不再被 "STREAM_FAILURE" 吞掉
            const codeSuffix = data.error_code ? `[${data.error_code}] ` : "";
            chat.setDraftStatus(draftId, "error", {
              errorMessage: `${codeSuffix}${data.message ?? "unknown"}`,
            });
          },
          onCancelled: () => {
            chat.setDraftStatus(draftId, "discarded");
          },
        },
      );
    },
    [auPath, chat, streaming],
  );

  const handleSend = useCallback(() => {
    const text = inputText.trim();
    if (!text) return;
    if (streaming.isStreaming) return;
    if (acceptingDraftId) return;

    const chapterNum = pendingChapterNum ?? 1;
    chat.appendUserMessage(text);
    const draftId = chat.appendDraftMessage({ chapterNum });
    setInputText("");
    startStreamingForDraft(draftId, chapterNum, text);
  }, [
    acceptingDraftId,
    chat,
    inputText,
    pendingChapterNum,
    startStreamingForDraft,
    streaming.isStreaming,
  ]);

  const handleCancel = useCallback(() => {
    streaming.cancelStreaming();
  }, [streaming]);

  // === 草稿动作 ===
  const handleAcceptDraft = useCallback(
    async (messageId: string) => {
      const target = chat.messages.find((m) => m.id === messageId);
      if (!target || target.kind !== "writing-draft") return;
      // 允许 pending（首次接受）和 error（confirm 失败后重试）两种状态发起。
      if (target.status !== "pending" && target.status !== "error") return;
      setAcceptingDraftId(messageId);
      const draftLabel = target.draftLabel && target.draftLabel !== "?" ? target.draftLabel : "A";
      const draftFileId = `ch${String(target.chapterNum).padStart(4, "0")}_draft_${draftLabel}.md`;
      try {
        // engine `generate_chapter` 的 done 事件之后，draft 文件已写入到
        // `.well-known/drafts/`。这里直接拿 draft_label 拼回 draft_id。
        // content_override 让用户编辑过的草稿（M3 的 mixed provenance）也能走 confirm。
        const result = await confirmChapter(
          auPath,
          target.chapterNum,
          draftFileId,
          target.generatedWith,
          target.content,
        );
        chat.markDraftAccepted(messageId, result.revision);
        chat.appendChapterPreviewMessage(target.chapterNum);
        showSuccess(
          t("simple.draftCard.acceptedToast", {
            defaultValue: "已接受为第 {{num}} 章",
            num: target.chapterNum,
          }),
        );
        await refreshChapterContext();
      } catch (err) {
        chat.setDraftStatus(messageId, "error", {
          errorMessage: err instanceof Error ? err.message : String(err),
        });
        showError(err, t("error_messages.unknown"));
      } finally {
        setAcceptingDraftId(null);
      }
    },
    [auPath, chat, refreshChapterContext, showError, showSuccess, t],
  );

  const handleRegenerateDraft = useCallback(
    (draftId: string) => {
      const target = chat.messages.find((m) => m.id === draftId);
      if (!target || target.kind !== "writing-draft") return;

      // 找最近一条用户消息作为 instruction。C1 简版策略：取列表中本草稿之前最近的 user message。
      const idx = chat.messages.findIndex((m) => m.id === draftId);
      let lastUserContent = "";
      for (let i = idx - 1; i >= 0; i--) {
        const m = chat.messages[i];
        if (m.kind === "user") {
          lastUserContent = m.content;
          break;
        }
      }
      if (!lastUserContent) {
        showToast(
          t("simple.draftCard.regenerateNoUserMsg", { defaultValue: "找不到对应的用户指令，无法再生成" }),
          "warning",
        );
        return;
      }

      // 当前流若仍在跑，先 cancel；然后把当前草稿标记 discarded，新建一条草稿继续流。
      if (streaming.isStreaming) {
        streaming.cancelStreaming();
      }
      chat.setDraftStatus(draftId, "discarded");
      const newDraftId = chat.appendDraftMessage({ chapterNum: target.chapterNum });
      startStreamingForDraft(newDraftId, target.chapterNum, lastUserContent);
    },
    [chat, showToast, startStreamingForDraft, streaming, t],
  );

  const handleDiscardDraft = useCallback(
    (draftId: string) => {
      const target = chat.messages.find((m) => m.id === draftId);
      if (!target || target.kind !== "writing-draft") return;
      if (target.status === "streaming") {
        // 流式期点丢弃 = 取消 + 标记
        streaming.cancelStreaming();
      }
      chat.setDraftStatus(draftId, "discarded");
    },
    [chat, streaming],
  );

  // === 工具卡片：占位实现（C1 MVP 不接入实际 settings_chat dispatch） ===
  // 用 'skipped' + resultNote 替代 'error'，状态为已知占位而非真错误，
  // 后续接入 settings_chat dispatch 后用户可以一键重跑。
  const handleConfirmTool = useCallback(
    (messageId: string) => {
      chat.setToolCallStatus(messageId, "skipped", {
        resultNote: t("simple.toolCard.notWired", {
          defaultValue: "工具调用集成尚未接入（计划在后续任务）",
        }),
      });
    },
    [chat, t],
  );
  const handleSkipTool = useCallback(
    (messageId: string) => chat.setToolCallStatus(messageId, "skipped"),
    [chat],
  );
  const handleUndoTool = useCallback(
    (messageId: string) => chat.setToolCallStatus(messageId, "undone"),
    [chat],
  );

  const globalBusy = streaming.isStreaming || acceptingDraftId !== null;

  // C5: token 估算。auPath 切换 / chapterCount 变化（接受后）触发重算，防抖 500ms。
  const tokenCount = useContextTokenCount(auPath, chapterCount);

  const headerText = useMemo(() => {
    const chNum = pendingChapterNum ?? 1;
    return t("simple.header.summary", {
      defaultValue: "共 {{count}} 章 · 下一章：第 {{next}} 章",
      count: chapterCount,
      next: chNum,
    });
  }, [chapterCount, pendingChapterNum, t]);

  const tokenBadge = useMemo(() => {
    const est = tokenCount.estimate;
    if (!est) return null;
    const formatThousand = (n: number) =>
      n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n);
    const text = `${formatThousand(est.inputTokens)} / ${formatThousand(est.contextWindow)} tokens`;
    const colorClass =
      est.level === "over" ? "text-error border-error/40 bg-error/10"
      : est.level === "warn" ? "text-warning border-warning/40 bg-warning/10"
      : "text-ink-muted border-rule";
    const icon = est.level === "over" ? "🚫" : est.level === "warn" ? "⚠️" : "📊";
    const tooltip = est.level === "over"
      ? t("simple.header.tokensOver", { defaultValue: "超过模型上限，下次发送可能失败" })
      : est.level === "warn"
      ? t("simple.header.tokensWarn", { defaultValue: "接近模型上限" })
      : "";
    return (
      <span
        className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${colorClass}`}
        title={tooltip}
      >
        <span aria-hidden="true">{icon}</span>
        {text}
      </span>
    );
  }, [tokenCount.estimate, t]);

  return (
    <div className={`flex h-full min-h-0 flex-col bg-background ${className}`}>
      <header className="flex items-center justify-between gap-3 border-b border-black/10 bg-surface px-4 py-3 text-sm dark:border-white/10">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="truncate font-semibold text-text">{headerText}</span>
          {tokenBadge}
        </div>
        {onSwitchToWriter ? (
          <button
            type="button"
            onClick={onSwitchToWriter}
            className="shrink-0 rounded-md border border-black/10 px-2 py-1 text-xs text-ink-muted hover:bg-surface dark:border-white/10"
          >
            {t("simple.header.openWriter", { defaultValue: "📖 章节列表 / 阅读视图" })}
          </button>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-hidden">
        <SimpleChatHistory
          messages={chat.messages}
          auPath={auPath}
          fandomPath={fandomPath}
          isStreaming={streaming.isStreaming}
          globalBusy={globalBusy}
          onAcceptDraft={(id) => void handleAcceptDraft(id)}
          onRegenerateDraft={handleRegenerateDraft}
          onDiscardDraft={handleDiscardDraft}
          onConfirmTool={handleConfirmTool}
          onSkipTool={handleSkipTool}
          onUndoTool={handleUndoTool}
          onTogglePreview={chat.togglePreviewExpanded}
        />
      </div>

      <SimpleChatInput
        value={inputText}
        onChange={setInputText}
        onSend={handleSend}
        isStreaming={streaming.isStreaming}
        onCancelStreaming={handleCancel}
        busy={globalBusy}
      />
    </div>
  );
}
