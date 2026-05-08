// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { ComponentType, ReactNode } from "react";
import { cn } from "./utils";

export interface SegmentedTabsItem<TId extends string = string> {
  id: TId;
  label: ReactNode;
  icon?: ComponentType<{ size?: number; className?: string }>;
  count?: number;
}

export interface SegmentedTabsProps<TId extends string = string> {
  items: ReadonlyArray<SegmentedTabsItem<TId>>;
  activeKey: TId;
  onChange: (id: TId) => void;
  /**
   * "underline" (default): 2px gold cursor + accent text — Ex Libris range.
   * "solid": legacy `bg-accent text-inv-text` block, kept for desktop callsites
   * not yet migrated. New mobile code must use "underline".
   */
  variant?: "underline" | "solid";
  /**
   * "horizontal" (default): inline-flex container for in-page tabs.
   * "bottom-nav": fixed safe-area + dynamic-grid container for BottomNavBar.
   */
  layout?: "horizontal" | "bottom-nav";
  /**
   * `true` for navigation tabs (BottomNavBar) — uses `<nav>` + aria-current="page".
   * `false` (default) for tablists — uses `role="tablist"` + aria-selected.
   */
  asNavigation?: boolean;
  ariaLabel?: string;
  className?: string;
}

interface InternalButtonProps {
  item: SegmentedTabsItem;
  active: boolean;
  variant: "underline" | "solid";
  layout: "horizontal" | "bottom-nav";
  asNavigation: boolean;
  onClick: () => void;
}

function SegmentedTabsButton({ item, active, variant, layout, asNavigation, onClick }: InternalButtonProps) {
  const Icon = item.icon;
  const isBottomNav = layout === "bottom-nav";
  return (
    <button
      type="button"
      onClick={onClick}
      role={asNavigation ? undefined : "tab"}
      aria-selected={asNavigation ? undefined : active}
      aria-current={asNavigation && active ? "page" : undefined}
      className={cn(
        "relative font-sans transition-colors",
        isBottomNav
          ? "flex min-h-[56px] flex-col items-center justify-center rounded-sm px-2 py-2 text-[11px] font-medium tracking-[0.04em]"
          : "flex min-h-[44px] flex-1 items-center justify-center rounded-[3px] text-sm font-medium",
        active
          ? variant === "solid"
            ? "bg-accent text-inv-text"
            : "text-accent"
          : "text-ink-faint hover:bg-rule-soft hover:text-text/70",
      )}
    >
      {variant === "underline" && active && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute left-1/2 h-[2px] w-6 -translate-x-1/2 bg-gold",
            isBottomNav ? "-top-0.5" : "-bottom-px",
          )}
        />
      )}
      {Icon && (
        <Icon size={isBottomNav ? 18 : 15} className={isBottomNav ? "mb-1" : "mr-2"} />
      )}
      <span>{item.label}</span>
      {typeof item.count === "number" && (
        <span className="ml-1.5 font-mono not-italic text-[10px] text-ink-faint">{item.count}</span>
      )}
    </button>
  );
}

// Single primitive driving every segmented tab in the app:
// — BottomNavBar (asNavigation, layout="bottom-nav")
// — In-page tabs (MobileFandomView category, MobileManageView Facts/Project,
//   AuLoreLayout mobile branches, edit/preview toggles).
// Underline variant matches BottomNavBar.tsx:73 (2px gold cursor over active).
// Width per item is uniform via flex-1 (horizontal) or grid-template-columns
// repeat(N, 1fr) (bottom-nav) — supports any item count without Tailwind purge
// hazards from dynamic class names.
export function SegmentedTabs<TId extends string = string>({
  items,
  activeKey,
  onChange,
  variant = "underline",
  layout = "horizontal",
  asNavigation = false,
  ariaLabel,
  className,
}: SegmentedTabsProps<TId>) {
  if (layout === "bottom-nav") {
    return (
      <nav
        aria-label={ariaLabel}
        className={cn(
          "safe-area-bottom safe-area-x fixed inset-x-0 bottom-0 z-40 border-t border-rule bg-surface/95 backdrop-blur md:hidden",
          className,
        )}
      >
        <div
          className="grid gap-1 px-2 py-2"
          style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
        >
          {items.map((item) => (
            <SegmentedTabsButton
              key={item.id}
              item={item}
              active={item.id === activeKey}
              variant={variant}
              layout={layout}
              asNavigation={asNavigation}
              onClick={() => onChange(item.id)}
            />
          ))}
        </div>
      </nav>
    );
  }

  return (
    <div
      role={asNavigation ? undefined : "tablist"}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex w-full rounded-sm border border-rule bg-background/60 p-1",
        className,
      )}
    >
      {items.map((item) => (
        <SegmentedTabsButton
          key={item.id}
          item={item}
          active={item.id === activeKey}
          variant={variant}
          layout={layout}
          asNavigation={asNavigation}
          onClick={() => onChange(item.id)}
        />
      ))}
    </div>
  );
}
