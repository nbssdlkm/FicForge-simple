// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";

export interface AiFabProps {
  onClick: () => void;
  ariaLabel: string;
  /** Optional mono uppercase label rendered above the button (e.g. "AI 助手"). */
  hint?: string;
  /** Defaults to `<Sparkles size={22} />`. */
  icon?: ReactNode;
  /**
   * Distance from screen bottom in pixels. Default 24 (no BottomNavBar above).
   * MobileSettingsView passes 96 (above BottomNavBar 56px + breathing room).
   */
  bottomOffset?: number;
}

// Floating action button — Ex Libris "金边墨石钮印". Drawer-dark body with a
// 2px gold inset ring (recipe lifted from Modal.tsx:22) and a soft outer
// shadow, so it reads as belted brass on the parchment surface rather than
// the accent-green capsule the legacy implementations used. Container is
// pointer-events-none so the FAB never blocks scrolling around it; only the
// button itself accepts clicks.
export function AiFab({ onClick, ariaLabel, hint, icon, bottomOffset = 24 }: AiFabProps) {
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-30 flex justify-end px-4 md:hidden"
      style={{ bottom: bottomOffset }}
    >
      <div className="flex flex-col items-end gap-1.5">
        {hint && (
          <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-text/55">
            {hint}
          </span>
        )}
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          className="pointer-events-auto inline-flex h-14 w-14 items-center justify-center rounded-full bg-drawer text-inv-text"
          style={{ boxShadow: "inset 0 0 0 2px var(--color-gold-bright), 0 8px 20px rgba(var(--color-text-rgb), 0.3)" }}
        >
          {icon ?? <Sparkles size={22} />}
        </button>
      </div>
    </div>
  );
}
