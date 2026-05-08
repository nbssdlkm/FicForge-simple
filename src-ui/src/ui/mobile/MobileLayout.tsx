// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { SIMPLE_FEATURES } from "@ficforge/engine";
import type { ChapterInfo } from "../../api/engine-client";
import { useTranslation } from "../../i18n/useAppTranslation";
import { ThemeToggle } from "../shared/ThemeToggle";
import { WriterLayout } from "../writer/WriterLayout";
import { SimpleChatPanel } from "../simple/SimpleChatPanel";
import { SimpleReadingView } from "../simple/SimpleReadingView";
import { getAuLandingPage } from "../simple/landing";
import { BottomNavBar, type MobileWorkspaceTab } from "./BottomNavBar";
import { MobileChapterList } from "./MobileChapterList";
import { MobileManageView } from "./MobileManageView";
import { MobileSettingsView } from "./MobileSettingsView";

// FicForge Lite: 'chat' page 复用 mobile 的 writer tab 槽位。完整模式下不会出现。
type WorkspacePage = "writer" | "chat" | "facts" | "au_lore" | "settings";

interface MobileLayoutProps {
  activePage: WorkspacePage;
  auPath: string;
  auName: string;
  chapters: ChapterInfo[];
  loadingChapters: boolean;
  currentChapter: number;
  selectedChapter: number | null;
  onNavigate: (page: string, path?: string) => void;
  onSelectChapter: (chapterNum: number) => void;
  onClearViewChapter: () => void;
  onChaptersChanged?: () => void;
  milestoneElement?: React.ReactNode;
}

function mapPageToTab(page: WorkspacePage): MobileWorkspaceTab {
  if (page === "au_lore") return "settings";
  if (page === "facts" || page === "settings") return "manage";
  if (page === "chat") return "chat";
  return "writer";
}

function mapPageToManageSection(page: WorkspacePage): "facts" | "project" {
  return page === "settings" ? "project" : "facts";
}

export function MobileLayout({
  activePage,
  auPath,
  auName,
  chapters,
  loadingChapters,
  currentChapter,
  selectedChapter,
  onNavigate,
  onSelectChapter,
  onClearViewChapter,
  onChaptersChanged,
  milestoneElement,
}: MobileLayoutProps) {
  const [activeTab, setActiveTab] = useState<MobileWorkspaceTab>(() => mapPageToTab(activePage));
  const previousPageRef = useRef<WorkspacePage>(activePage);

  useEffect(() => {
    if (previousPageRef.current !== activePage) {
      setActiveTab(mapPageToTab(activePage));
      previousPageRef.current = activePage;
    }
  }, [activePage]);

  const manageSection = useMemo(() => mapPageToManageSection(activePage), [activePage]);

  const handleTabChange = (nextTab: MobileWorkspaceTab) => {
    setActiveTab(nextTab);

    if (nextTab === "chapters") {
      return;
    }

    if (nextTab === "settings") {
      onNavigate("au_lore", auPath);
      return;
    }

    if (nextTab === "manage") {
      onNavigate("facts", auPath);
      return;
    }

    if (nextTab === "chat") {
      onClearViewChapter();
      onNavigate("chat", auPath);
      return;
    }

    onClearViewChapter();
    onNavigate("writer", auPath);
  };

  const { t } = useTranslation();

  return (
    <div className="app-height relative flex flex-col overflow-hidden bg-background text-text md:hidden">
      {/* Global mobile header — double-row layout so the AU name (often
          long: 中文 fandom + 副标题 + 版本号) can take the full width on its
          own row. Top row: "← Library" link + ThemeToggle (right). Bottom
          row: AU name (italic display, truncates only if it really has to).
          ThemeToggle keeps h-11 触摸命中, header height ~52px. */}
      <header className="safe-area-top flex shrink-0 items-center gap-2 border-b border-rule bg-surface/85 px-3 py-1 backdrop-blur">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <button
            type="button"
            className="flex items-center gap-1 self-start font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-accent"
            onClick={() => onNavigate("library")}
          >
            <ArrowLeft size={13} />
            <span>{t("library.title")}</span>
          </button>
          <span className="truncate font-display italic text-[15px] font-medium leading-tight text-text">
            {auName}
          </span>
        </div>
        <ThemeToggle />
      </header>

      <div className="flex-1 overflow-hidden pb-24">
        {activeTab === "writer" && milestoneElement}
        {activeTab === "chapters" ? (
          <MobileChapterList
            auPath={auPath}
            auName={auName}
            chapters={chapters}
            loading={loadingChapters}
            selectedChapter={selectedChapter}
            onSelectChapter={(chapterNum) => {
              onSelectChapter(chapterNum);
              setActiveTab("writer");
              // 章节选中走 WriterLayout 阅读视图（即便简版默认也是；用户从章节列表
              // 进单章一般是想"读"那一章，不是"对话"）。
              onNavigate("writer", auPath);
            }}
            onStartWriting={() => {
              onClearViewChapter();
              setActiveTab("writer");
              onNavigate(getAuLandingPage(), auPath);
            }}
            onChaptersChanged={onChaptersChanged}
          />
        ) : null}

        {activeTab === "writer" ? (
          SIMPLE_FEATURES.simpleAssembler ? (
            <SimpleReadingView auPath={auPath} viewChapter={selectedChapter} />
          ) : (
            <WriterLayout
              auPath={auPath}
              onNavigate={(page) => onNavigate(page, auPath)}
              viewChapter={selectedChapter}
              onClearViewChapter={onClearViewChapter}
              onChaptersChanged={onChaptersChanged}
            />
          )
        ) : null}

        {activeTab === "chat" ? (
          <SimpleChatPanel auPath={auPath} />
        ) : null}

        {activeTab === "settings" ? (
          <MobileSettingsView auPath={auPath} currentChapter={currentChapter} />
        ) : null}

        {activeTab === "manage" ? (
          <MobileManageView
            auPath={auPath}
            defaultSection={manageSection}
            onImportComplete={onChaptersChanged}
            onNavigateAfterImport={(target) => {
              onClearViewChapter();
              setActiveTab("writer");
              onNavigate(target === "writer" ? getAuLandingPage() : target, auPath);
            }}
          />
        ) : null}
      </div>

      <BottomNavBar activeTab={activeTab} onTabChange={handleTabChange} />
    </div>
  );
}
