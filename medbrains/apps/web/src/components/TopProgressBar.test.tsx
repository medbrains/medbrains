import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@/test/test-utils";
import { TopProgressBar } from "./TopProgressBar";

describe("TopProgressBar", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders a hairline progress bar on route mount and clears after 240 ms", () => {
    const { container } = render(<TopProgressBar />);

    const track = container.querySelector('[aria-hidden="true"]');
    expect(track).not.toBeNull();
    expect(track?.children.length).toBe(1);

    act(() => {
      vi.advanceTimersByTime(240);
    });

    expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
  });
});
