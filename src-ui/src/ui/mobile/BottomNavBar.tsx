// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { BookOpenText, LibraryBig, MessageSquare, PenSquare, SlidersHorizontal } from "lucide-react";
import { SIMPLE_FEATURES } from "@ficforge/engine";
import { useTranslation } from "../../i18n/useAppTranslation";
import { SegmentedTabs } from "../shared/SegmentedTabs";

export type MobileWorkspaceTab = "chapters" | "writer" | "chat" | "settings" | "manage";

interface BottomNavBarProps {
  activeTab: MobileWorkspaceTab;
  onTabChange: (tab: MobileWorkspaceTab) => void;
}

const TAB_ICONS = {
  chapters: BookOpenText,
  writer: PenSquare,
  chat: MessageSquare,
  settings: LibraryBig,
  manage: SlidersHorizontal,
} as const;

// FicForge Lite: 简版加入"对话"tab,位于"写作"和"设定"之间(5 tabs;
// "对话"在中间)。完整模式不显示"对话"tab(4 tabs)。
const FULL_TAB_IDS: MobileWorkspaceTab[] = ["chapters", "writer", "settings", "manage"];
const SIMPLE_TAB_IDS: MobileWorkspaceTab[] = ["chapters", "writer", "chat", "settings", "manage"];

// Ex Libris bottom nav — parchment body with a gold hairline across the top
// and a 2px gold "cursor" hung over the active tab icon. Visual identical
// to pre-refactor inline impl; the cursor + dynamic grid + safe-area are
// now driven by <SegmentedTabs layout="bottom-nav" asNavigation>.
export function BottomNavBar({ activeTab, onTabChange }: BottomNavBarProps) {
  const { t } = useTranslation();

  const tabLabels: Record<MobileWorkspaceTab, string> = {
    chapters: t("navigation.chapters"),
    writer: SIMPLE_FEATURES.simpleAssembler
      ? t("simple.tabs.reading", { defaultValue: "阅读" })
      : t("navigation.mobileWriter"),
    chat: t("simple.tabs.chat", { defaultValue: "对话" }),
    settings: t("navigation.mobileSettings"),
    manage: t("navigation.manage"),
  };

  const tabIds = SIMPLE_FEATURES.simpleAssembler ? SIMPLE_TAB_IDS : FULL_TAB_IDS;

  return (
    <SegmentedTabs<MobileWorkspaceTab>
      items={tabIds.map((id) => ({
        id,
        label: tabLabels[id],
        icon: TAB_ICONS[id],
      }))}
      activeKey={activeTab}
      onChange={onTabChange}
      layout="bottom-nav"
      asNavigation
      ariaLabel={t("navigation.bottomNavLabel", { defaultValue: "Bottom navigation" })}
    />
  );
}
