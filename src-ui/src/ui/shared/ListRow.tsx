// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "./utils";

export interface ListRowProps {
  /** Catalog number, mono uppercase. e.g. "№ 03" or "CH.001". */
  callNo?: string;
  /** Right-side metadata on the callno row, e.g. "3,840 字". */
  meta?: ReactNode;
  /** Main title. ReactNode so callers can pass <input> for inline edit. */
  title: ReactNode;
  /** Optional italic small line below title — first-sentence preview etc. */
  subtitle?: ReactNode;
  /**
   * "default": gold rail + parchment surface (plain row).
   * "active": gold-bright rail + tinted accent bg (selected row).
   * "draft": faded rail + half-translucent surface (untitled / wip row).
   */
  variant?: "default" | "active" | "draft";
  /** Right slot. Defaults to <ChevronRight size=16>. */
  rightSlot?: ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
  ariaCurrent?: "page" | undefined;
}

const VARIANTS: Record<NonNullable<ListRowProps["variant"]>, { container: string; callNo: string }> = {
  default: {
    container: "border-l-gold bg-surface text-text hover:bg-rule-soft",
    callNo: "text-gold",
  },
  active: {
    container: "border-l-gold-bright bg-accent/10 text-accent",
    callNo: "text-gold-bright",
  },
  draft: {
    container: "border-l-gold/40 bg-surface/50 text-ink-muted hover:bg-rule-soft",
    callNo: "text-warning",
  },
};

// Single primitive for every list row in mobile (chapters list, fandom lore
// list — and eventually any "card-pulled-from-drawer" list). Layout:
//
//   [callno · meta]    ← optional mono uppercase "card head"
//    Title             ← display font, ReactNode so it accepts inline-edit input
//    Subtitle          ← optional italic preview line
//                                                          [rightSlot]
//
// Variant tokens drive container background + left rail color. Title color
// inherits container `text-current`, so active rows go accent-colored end
// to end without per-element overrides.
export function ListRow({
  callNo,
  meta,
  title,
  subtitle,
  variant = "default",
  rightSlot,
  onClick,
  ariaLabel,
  ariaCurrent,
}: ListRowProps) {
  const v = VARIANTS[variant];
  const containerClassName = cn(
    "flex w-full items-center justify-between rounded-r-sm border border-rule border-l-2 px-4 py-3.5 text-left transition-colors",
    v.container,
  );
  const inner = (
    <>
      <div className="min-w-0 flex-1">
        {(callNo || meta) && (
          <div className="flex items-baseline justify-between font-mono text-[9px] uppercase tracking-[0.14em]">
            {callNo && <span className={v.callNo}>{callNo}</span>}
            {meta && <span className="text-ink-faint">{meta}</span>}
          </div>
        )}
        <div className="mt-0.5 truncate font-display text-[15px] font-medium text-current">
          {title}
        </div>
        {subtitle && (
          <div className="mt-0.5 truncate font-serif italic text-[12px] text-ink-muted">
            {subtitle}
          </div>
        )}
      </div>
      {rightSlot ?? <ChevronRight size={16} className="ml-3 shrink-0 text-text/35" />}
    </>
  );

  // Render as <button> when interactive (onClick provided), else as
  // <div role="listitem"> for display-only — avoids screen readers
  // announcing "button" when nothing happens on click.
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        aria-current={ariaCurrent}
        className={containerClassName}
      >
        {inner}
      </button>
    );
  }
  return (
    <div
      role="listitem"
      aria-label={ariaLabel}
      aria-current={ariaCurrent}
      className={containerClassName}
    >
      {inner}
    </div>
  );
}
