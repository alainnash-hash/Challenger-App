import { cleanup, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PageSkeleton } from "./page-skeleton";

describe("page skeleton", () => {
  afterEach(cleanup);
  it.each(["home", "missions", "list"] as const)("announces one loading message and hides the shapes (%s)", (variant) => {
    const { container } = render(<PageSkeleton variant={variant} />);
    const status = within(container).getByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.textContent).toBe("Loading");
    expect(container.querySelector(".page-skeleton-shapes")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelectorAll(".skeleton-bar").length).toBeGreaterThan(0);
  });
});
