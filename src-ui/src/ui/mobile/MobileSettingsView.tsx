// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { AuLoreLayout } from "../library/AuLoreLayout";

interface MobileSettingsViewProps {
  auPath: string;
}

// AU-level lore management. The AI settings-mode FAB was removed (用户反馈:
// AU 级 AI 设定助手不必要 — fandom 级 FAB 在 MobileFandomView 保留即可)。
// 这页现在是 AuLoreLayout 的纯 mobile wrapper。
export function MobileSettingsView({ auPath }: MobileSettingsViewProps) {
  return (
    <div className="relative h-full overflow-y-auto md:hidden">
      <AuLoreLayout auPath={auPath} />
    </div>
  );
}
