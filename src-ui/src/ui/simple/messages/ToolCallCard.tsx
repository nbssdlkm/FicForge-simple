// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { useState } from "react";
import type { SimpleToolCallMessage } from "../types";
import { Card } from "../../shared/Card";
import { Button } from "../../shared/Button";
import { useTranslation } from "../../../i18n/useAppTranslation";

interface ToolCallCardProps {
  message: SimpleToolCallMessage;
  globalBusy: boolean;
  onConfirm: (messageId: string) => void;
  onSkip: (messageId: string) => void;
  onUndo: (messageId: string) => void;
}
const COLLAPSE_THRESHOLD = 500;

export function ToolCallCard({
  message, globalBusy, onConfirm, onSkip, onUndo,
}: ToolCallCardProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  const argsJson = JSON.stringify(message.toolArgs, null, 2);
  const isLong = argsJson.length > COLLAPSE_THRESHOLD;
  const displayArgs = isLong && !expanded ? argsJson.slice(0, COLLAPSE_THRESHOLD) + "..." : argsJson;

  const statusCls: Record<string, string> = {
    pending: "bg-blue-100 text-blue-800",
    confirmed: "bg-green-100 text-green-800",
    skipped: "bg-gray-100 text-gray-500",
    undone: "bg-gray-100 text-gray-500",
    error: "bg-red-100 text-red-800",
  };
  const statusLabel: Record<string, string> = {
    pending: t("simple.toolCard.pending", { defaultValue: "待确认" }),
    confirmed: t("simple.toolCard.confirmed", { defaultValue: "已执行" }) +
      (message.resultNote ? ` \u00b7 ${message.resultNote}` : ""),
    skipped: t("simple.toolCard.skipped", { defaultValue: "已跳过" }),
    undone: t("simple.toolCard.undone", { defaultValue: "已撤销" }),
    error: message.errorMessage
      ? `\u26a0 ${message.errorMessage}`
      : t("simple.toolCard.error", { defaultValue: "\u26a0 执行失败" }),
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-sm">{"\u{1F6E0}"} {message.toolName}</span>
        <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${statusCls[message.status] ?? ""}`}>
          {statusLabel[message.status] ?? message.status}
        </span>
      </div>

      <pre className="rounded bg-surface p-2 text-xs overflow-auto max-h-60 whitespace-pre-wrap break-all">
        {displayArgs}
      </pre>

      {isLong && (
        <button type="button" className="text-xs text-accent hover:underline"
          onClick={() => setExpanded((v) => !v)}>
          {expanded
            ? t("simple.toolCard.collapse", { defaultValue: "折叠" })
            : t("simple.toolCard.expand", { defaultValue: "展开" })}
        </button>
      )}

      {message.status === "pending" && (
        <div className="flex gap-2">
          <Button tone="accent" size="sm" disabled={globalBusy} onClick={() => onConfirm(message.id)}>
            {t("simple.toolCard.confirm", { defaultValue: "\u2713 确认" })}
          </Button>
          <Button tone="neutral" size="sm" disabled={globalBusy} onClick={() => onSkip(message.id)}>
            {t("simple.toolCard.skip", { defaultValue: "\u2717 跳过" })}
          </Button>
        </div>
      )}

      {message.status === "confirmed" && (
        <div className="flex gap-2">
          <Button tone="neutral" size="sm" disabled={globalBusy} onClick={() => onUndo(message.id)}>
            {t("simple.toolCard.undo", { defaultValue: "\u21b6 撤销" })}
          </Button>
        </div>
      )}
    </Card>
  );
}
