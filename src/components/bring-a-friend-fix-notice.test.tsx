import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { BringAFriendFixNotice, FIX_NOTICE_KEY, FIX_NOTICE_UNTIL } from "./bring-a-friend-fix-notice";

// Nash, 23 Dec: "make a pop up about the fix tell honestly the refereal link was broken now its fixed you can resend
// the link". Once per phone, for members while Bring a friend is on, until Sun 3 Jan.
const before = Date.parse("2026-12-24T00:00:00Z");
let showModal: ReturnType<typeof vi.fn>;
let close: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
  close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); });
  Object.assign(HTMLElement.prototype, { showModal, close });
});
afterEach(() => {
  cleanup();
  delete (HTMLElement.prototype as Partial<{ showModal: unknown; close: unknown }>).showModal;
  delete (HTMLElement.prototype as Partial<{ showModal: unknown; close: unknown }>).close;
});

describe("BringAFriendFixNotice", () => {
  it("opens once, says plainly what broke, and points back to the link", () => {
    render(<BringAFriendFixNotice now={before} points={200} />);
    expect(showModal).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole("dialog", { name: "Sorry, your invite link was broken" });
    expect(dialog.textContent).toContain("opened a Google search instead of your invite");
    expect(dialog.textContent).toContain("It’s fixed now");
    expect(dialog.textContent).toContain("+200");
    expect(dialog.textContent).toContain("Nash");
    expect(within(dialog).getByRole("link", { name: "Send my link again" }).getAttribute("href")).toBe("/rewards#bring-a-friend");
    expect(within(dialog).getByRole("button", { name: "Got it" })).toBeTruthy();
  });

  it("doesn't come back once it's been closed", () => {
    render(<BringAFriendFixNotice now={before} points={200} />);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(localStorage.getItem(FIX_NOTICE_KEY)).toBe("seen");
    cleanup();
    showModal.mockClear();
    render(<BringAFriendFixNotice now={before} points={200} />);
    expect(showModal).not.toHaveBeenCalled();
  });

  it("counts as seen when they go to send the link", () => {
    render(<BringAFriendFixNotice now={before} points={200} />);
    fireEvent.click(screen.getByRole("link", { name: "Send my link again" }));
    expect(localStorage.getItem(FIX_NOTICE_KEY)).toBe("seen");
  });

  it("stays away while Bring a friend is off, and after Sun 3 Jan", () => {
    render(<BringAFriendFixNotice now={before} points={null} />);
    render(<BringAFriendFixNotice now={Date.parse(FIX_NOTICE_UNTIL)} points={200} />);
    expect(showModal).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
