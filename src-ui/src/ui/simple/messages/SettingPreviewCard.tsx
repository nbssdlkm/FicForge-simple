import { useState, useEffect, useRef } from "react";
import type { SimpleSettingPreviewMessage } from "../types";
import { Card } from "../../shared/Card";
import { Button } from "../../shared/Button";
import { Spinner } from "../../shared/Spinner";
import { useTranslation } from "../../../i18n/useAppTranslation";
import { readLore } from "../../../api/engine-client";

interface SettingPreviewCardProps {
  message: SimpleSettingPreviewMessage;
  auPath: string;
  fandomPath?: string;
  onToggleExpanded: (messageId: string) => void;
}

export function SettingPreviewCard({
  message,
  auPath,
  fandomPath,
  onToggleExpanded,
}: SettingPreviewCardProps) {
  const { t } = useTranslation();
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    // strict-mode 双 mount 修复：必须在 mount 时显式重置 true
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Parse category + filename
  const parts = message.filePath.split("/");
  const category = parts[0] ?? "";
  const filename = parts.slice(1).join("/") || message.filePath;

  // Determine path base
  const isFandom = category === "core_characters" || category === "core_worldbuilding";
  const missingFandomPath =
    isFandom && !fandomPath
      ? t("simple.previewCard.noFandomPath", {
          defaultValue: "请提供 fandomPath",
        })
      : null;

  // Lazy load: fetch on first expand only
  useEffect(() => {
    if (!message.expanded) return;
    if (content !== null || loading || error !== null) return;
    if (missingFandomPath) return;

    setLoading(true);
    setError(null);
    readLore({
      au_path: isFandom ? undefined : auPath,
      fandom_path: isFandom ? fandomPath : undefined,
      category,
      filename,
    })
      .then((result) => {
        if (!mountedRef.current) return;
        setContent(result.content);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (!mountedRef.current) return;
        setError(err.message);
        setLoading(false);
      });
  }, [message.expanded, content, loading, error, missingFandomPath]);

  const charCount = content ? content.length : 0;

  if (!message.expanded) {
    return (
      <Card className="flex items-center justify-between gap-2 px-4 py-2">
        <span className="text-sm">
          📄 {message.filePath}
          {charCount > 0 && ` · ${charCount}字`}
        </span>
        <Button
          tone="neutral"
          fill="plain"
          size="sm"
          onClick={() => onToggleExpanded(message.id)}
        >
          {t("simple.previewCard.expand", { defaultValue: "▼ 展开" })}
        </Button>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-4 pt-2">
        <span className="text-sm">
          📄 {message.filePath}
          {charCount > 0 && ` · ${charCount}字`}
        </span>
        <Button
          tone="neutral"
          fill="plain"
          size="sm"
          onClick={() => onToggleExpanded(message.id)}
        >
          {t("simple.previewCard.collapse", { defaultValue: "▲ 折叠" })}
        </Button>
      </div>

      <div className="px-4 pb-2">
        {missingFandomPath && (
          <div className="text-sm text-red-500 py-2">⚠ {missingFandomPath}</div>
        )}
        {loading && (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        )}
        {error && (
          <div className="text-sm text-red-500 py-2">
            ⚠{" "}
            {t("simple.previewCard.loadFailed", {
              defaultValue: "加载失败：{{message}}",
              message: error,
            })}
          </div>
        )}
        {content !== null && !loading && !error && !missingFandomPath && (
          <div className="whitespace-pre-wrap text-sm leading-relaxed break-words">
            {content}
          </div>
        )}
      </div>

      {content !== null && !loading && !error && !missingFandomPath && (
        <div className="flex justify-end px-4 pb-2">
          <Button
            tone="neutral"
            fill="plain"
            size="sm"
            onClick={() => onToggleExpanded(message.id)}
          >
            {t("simple.previewCard.collapse", { defaultValue: "▲ 折叠" })}
          </Button>
        </div>
      )}
    </Card>
  );
}
