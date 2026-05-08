// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { BookOpen, ChevronRight, Pencil } from "lucide-react";
import { Spinner } from "../shared/Spinner";
import type { ChapterInfo } from "../../api/engine-client";
import { updateChapterTitle } from "../../api/engine-client";
import { useTranslation } from "../../i18n/useAppTranslation";
import { useFeedback } from "../../hooks/useFeedback";
import { Button } from "../shared/Button";
import { EmptyState } from "../shared/EmptyState";
import { ListRow } from "../shared/ListRow";

interface MobileChapterListProps {
  auPath: string;
  auName: string;
  chapters: ChapterInfo[];
  loading: boolean;
  selectedChapter: number | null;
  onSelectChapter: (chapterNum: number) => void;
  onStartWriting: () => void;
  onChaptersChanged?: () => void;
}

function callNo(n: number): string {
  return String(n).padStart(2, "0");
}

function formatWordCount(n: number): string | null {
  if (n <= 0) return null;
  if (n >= 10000) return `${(n / 10000).toFixed(1)} 万字`;
  return `${n} 字`;
}

export function MobileChapterList({
  auPath,
  auName,
  chapters,
  loading,
  selectedChapter,
  onSelectChapter,
  onStartWriting,
  onChaptersChanged,
}: MobileChapterListProps) {
  const { t } = useTranslation();
  const { showError } = useFeedback();

  const [editingNum, setEditingNum] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const originalRef = useRef("");
  const committingRef = useRef(false); // 防止 Enter+blur 双重提交

  const startEditing = (ch: ChapterInfo, e: React.MouseEvent) => {
    e.stopPropagation();
    originalRef.current = ch.title || "";
    setEditingNum(ch.chapter_num);
    setEditingValue(ch.title || "");
    committingRef.current = false;
  };

  const commitEdit = async () => {
    if (editingNum === null || committingRef.current) return;
    committingRef.current = true;
    const trimmed = editingValue.trim();
    if (trimmed !== originalRef.current) {
      try {
        await updateChapterTitle(auPath, editingNum, trimmed);
        onChaptersChanged?.();
      } catch (err) {
        showError(err, t("error_messages.unknown"));
      }
    }
    setEditingNum(null);
  };

  const cancelEdit = () => { committingRef.current = true; setEditingNum(null); };

  return (
    <section className="flex h-full flex-col bg-background md:hidden">
      <header className="safe-area-top border-b border-rule bg-surface/85 px-4 py-4 backdrop-blur">
        <h1 className="truncate font-display text-2xl font-semibold text-text">{auName}</h1>
        <p className="mt-1 font-serif text-sm text-text/60">{t("mobile.chapters.hint")}</p>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto px-3 py-4">
        {loading ? (
          <div className="flex items-center justify-center py-16 text-text/50">
            <Spinner size="md" />
          </div>
        ) : chapters.length === 0 ? (
          <EmptyState
            icon={<BookOpen size={42} />}
            title={t("mobile.chapters.emptyTitle")}
            description={t("mobile.chapters.emptyDesc")}
            actions={[
              {
                key: "start-writing",
                element: <Button onClick={onStartWriting}>{t("mobile.chapters.startWriting")}</Button>,
              },
            ]}
          />
        ) : (
          chapters.map((chapter) => {
            const isActive = selectedChapter === chapter.chapter_num;
            const isEditing = editingNum === chapter.chapter_num;
            const trimmedTitle = chapter.title?.trim() ?? "";
            const trimmedContent = chapter.content?.trim() ?? "";
            const wordCount = chapter.content?.length ?? 0;

            // 选中优先 active; 未选中且无标题 → draft (草稿样式); 否则 default。
            const variant: "default" | "active" | "draft" = isActive
              ? "active"
              : !trimmedTitle
                ? "draft"
                : "default";

            // Title fallback 链:已编辑 input → trim 后标题 → 首句斜体占位 → "未命名章节" 字面量
            let titleNode: ReactNode;
            if (isEditing) {
              titleNode = (
                <input
                  autoFocus
                  value={editingValue}
                  onChange={(e) => setEditingValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); void commitEdit(); }
                    else if (e.key === "Escape") cancelEdit();
                  }}
                  onBlur={() => void commitEdit()}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full border-b border-accent/50 bg-transparent font-display text-[15px] font-medium text-text outline-none"
                />
              );
            } else if (trimmedTitle) {
              titleNode = trimmedTitle;
            } else if (trimmedContent) {
              titleNode = (
                <em className="font-serif italic">{`"${trimmedContent.slice(0, 14)}…"`}</em>
              );
            } else {
              titleNode = t("mobile.chapters.untitled");
            }

            const rightSlot = isEditing ? <></> : (
              <div className="flex shrink-0 items-center gap-1">
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => startEditing(chapter, e)}
                  className="rounded-full p-1.5 text-text/30 transition-colors active:bg-rule-soft"
                >
                  <Pencil size={14} />
                </span>
                <ChevronRight size={18} className="text-text/40" />
              </div>
            );

            return (
              <ListRow
                key={chapter.chapter_num}
                callNo={`№ ${callNo(chapter.chapter_num)}`}
                meta={formatWordCount(wordCount)}
                title={titleNode}
                variant={variant}
                rightSlot={rightSlot}
                ariaCurrent={isActive ? "page" : undefined}
                onClick={() => {
                  if (editingNum === chapter.chapter_num) return;
                  onSelectChapter(chapter.chapter_num);
                }}
              />
            );
          })
        )}
      </div>
    </section>
  );
}
