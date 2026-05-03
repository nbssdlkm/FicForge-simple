import { useState, useEffect, useRef } from "react";
import type { SimpleChapterPreviewMessage } from "../types";
import { Card } from "../../shared/Card";
import { Button } from "../../shared/Button";
import { Spinner } from "../../shared/Spinner";
import { useTranslation } from "../../../i18n/useAppTranslation";
import { getChapterContent } from "../../../api/engine-client";

interface ChapterPreviewCardProps {
  message: SimpleChapterPreviewMessage;
  auPath: string;
  onToggleExpanded: (messageId: string) => void;
}

export function ChapterPreviewCard({
  message,
  auPath,
  onToggleExpanded,
}: ChapterPreviewCardProps) {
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

  // Lazy load: fetch on first expand only
  useEffect(() => {
    if (!message.expanded) return;
    if (content !== null || loading || error !== null) return;

    setLoading(true);
    setError(null);
    getChapterContent(auPath, message.chapterNum)
      .then((text) => {
        if (!mountedRef.current) return;
        setContent(text);
        setLoading(false);
      })
      .catch((err: Error) => {
        if (!mountedRef.current) return;
        setError(err.message);
        setLoading(false);
      });
  }, [message.expanded, content, loading, error, auPath, message.chapterNum]);

  const charCount = content ? content.length : 0;

  if (!message.expanded) {
    return (
      <Card className="flex items-center justify-between gap-2 px-4 py-2">
        <span className="text-sm">
          📖 第 {message.chapterNum} 章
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
          📖 第 {message.chapterNum} 章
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
        {content !== null && !loading && !error && (
          <div className="whitespace-pre-wrap text-sm leading-relaxed break-words">
            {content}
          </div>
        )}
      </div>

      {content !== null && !loading && !error && (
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
