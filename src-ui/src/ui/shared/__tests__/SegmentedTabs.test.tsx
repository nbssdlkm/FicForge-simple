// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Heart } from "lucide-react";
import { SegmentedTabs } from "../SegmentedTabs";

describe("SegmentedTabs — underline variant (默认)", () => {
  test("active item 渲染 gold 下划线 + accent 文字, 非 active 没有", () => {
    const { container } = render(
      <SegmentedTabs
        items={[
          { id: "a", label: "AAA" },
          { id: "b", label: "BBB" },
        ]}
        activeKey="a"
        onChange={() => {}}
      />,
    );
    const buttons = container.querySelectorAll("button");
    expect(buttons[0]).toHaveAttribute("aria-selected", "true");
    expect(buttons[0].className).toContain("text-accent");
    expect(buttons[0].querySelector("span[aria-hidden='true']")).not.toBeNull();
    expect(buttons[1]).toHaveAttribute("aria-selected", "false");
    expect(buttons[1].className).not.toContain("text-accent");
    expect(buttons[1].querySelector("span[aria-hidden='true']")).toBeNull();
  });

  test("count 用独立 mono span (避免 (n) 圆括号排版破坏)", () => {
    render(
      <SegmentedTabs
        items={[{ id: "a", label: "Items", count: 12 }]}
        activeKey="a"
        onChange={() => {}}
      />,
    );
    const countSpan = screen.getByText("12");
    expect(countSpan.className).toContain("font-mono");
    expect(countSpan.className).toContain("text-ink-faint");
  });

  test("点击非 active item 触发 onChange 并传该 id", () => {
    const onChange = vi.fn();
    const { container } = render(
      <SegmentedTabs
        items={[
          { id: "a", label: "AAA" },
          { id: "b", label: "BBB" },
        ]}
        activeKey="a"
        onChange={onChange}
      />,
    );
    const buttons = container.querySelectorAll("button");
    fireEvent.click(buttons[1]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("b");
  });

  test("icon 在 horizontal 布局右移到文字左侧 (mr-2)", () => {
    const { container } = render(
      <SegmentedTabs
        items={[{ id: "a", label: "AAA", icon: Heart }]}
        activeKey="a"
        onChange={() => {}}
      />,
    );
    const svg = container.querySelector("svg");
    expect(svg?.classList.contains("mr-2")).toBe(true);
    expect(svg?.classList.contains("mb-1")).toBe(false);
  });

  test("icon 在 bottom-nav 布局上方 (mb-1)", () => {
    const { container } = render(
      <SegmentedTabs
        items={[{ id: "a", label: "AAA", icon: Heart }]}
        activeKey="a"
        onChange={() => {}}
        layout="bottom-nav"
      />,
    );
    const svg = container.querySelector("svg");
    expect(svg?.classList.contains("mb-1")).toBe(true);
    expect(svg?.classList.contains("mr-2")).toBe(false);
  });
});

describe("SegmentedTabs — solid variant (legacy desktop 兼容)", () => {
  test("active item 用 bg-accent + text-inv-text, 不渲染下划线", () => {
    const { container } = render(
      <SegmentedTabs
        items={[
          { id: "a", label: "AAA" },
          { id: "b", label: "BBB" },
        ]}
        activeKey="a"
        onChange={() => {}}
        variant="solid"
      />,
    );
    const buttons = container.querySelectorAll("button");
    expect(buttons[0].className).toContain("bg-accent");
    expect(buttons[0].className).toContain("text-inv-text");
    expect(buttons[0].querySelector("span[aria-hidden='true']")).toBeNull();
  });
});

describe("SegmentedTabs — bottom-nav layout", () => {
  test("nav 容器 + safe-area + fixed + md:hidden", () => {
    const { container } = render(
      <SegmentedTabs
        items={[
          { id: "a", label: "AAA" },
          { id: "b", label: "BBB" },
          { id: "c", label: "CCC" },
        ]}
        activeKey="a"
        onChange={() => {}}
        layout="bottom-nav"
        asNavigation
      />,
    );
    const nav = container.querySelector("nav");
    expect(nav).not.toBeNull();
    expect(nav?.className).toContain("safe-area-bottom");
    expect(nav?.className).toContain("fixed");
    expect(nav?.className).toContain("md:hidden");
  });

  test("grid-template-columns 按 items 数量动态 (3 / 4 / 5 都对)", () => {
    const make = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: String(i), label: `T${i}` }));
    for (const n of [3, 4, 5]) {
      const { container, unmount } = render(
        <SegmentedTabs
          items={make(n)}
          activeKey="0"
          onChange={() => {}}
          layout="bottom-nav"
        />,
      );
      const grid = container.querySelector("nav > div") as HTMLElement;
      expect(grid.style.gridTemplateColumns).toBe(`repeat(${n}, minmax(0, 1fr))`);
      unmount();
    }
  });

  test("asNavigation 时用 aria-current='page' 而非 aria-selected", () => {
    const { container } = render(
      <SegmentedTabs
        items={[
          { id: "a", label: "AAA" },
          { id: "b", label: "BBB" },
        ]}
        activeKey="a"
        onChange={() => {}}
        layout="bottom-nav"
        asNavigation
      />,
    );
    const buttons = container.querySelectorAll("button");
    expect(buttons[0]).toHaveAttribute("aria-current", "page");
    expect(buttons[0]).not.toHaveAttribute("aria-selected");
    expect(buttons[1]).not.toHaveAttribute("aria-current");
    expect(buttons[1]).not.toHaveAttribute("aria-selected");
  });
});

describe("SegmentedTabs — horizontal layout (默认)", () => {
  test("容器 role='tablist' + inline-flex", () => {
    const { container } = render(
      <SegmentedTabs
        items={[
          { id: "a", label: "AAA" },
          { id: "b", label: "BBB" },
        ]}
        activeKey="a"
        onChange={() => {}}
        ariaLabel="Test tabs"
      />,
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.getAttribute("role")).toBe("tablist");
    expect(wrapper.getAttribute("aria-label")).toBe("Test tabs");
    expect(wrapper.className).toContain("inline-flex");
  });
});
