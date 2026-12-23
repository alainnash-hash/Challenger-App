import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RecoveryMissedNotice, RECOVERY_NOTICE_KEY, RECOVERY_NOTICE_UNTIL } from "./recovery-missed-notice";

// Nash, 23 Dec: missed recovery room days before Wed 23 Dec are added back if the member tells Evan or the desk by
// Sun 27 Dec ("please do that. can we do a popup regarding that too"). Once per phone, Recovery Room plans only.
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

describe("RecoveryMissedNotice", () => {
  it("opens once and says how to get missed days added", () => {
    render(<RecoveryMissedNotice now={before} show />);
    expect(showModal).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole("dialog", { name: "Missed your recovery room points?" });
    expect(dialog.textContent).toContain("before Wed 23 Dec");
    expect(dialog.textContent).toContain("tell Evan or the desk");
    expect(dialog.textContent).toContain("by Sun 27 Dec");
    expect(dialog.textContent).toContain("+15");
    expect(dialog.textContent).toContain("Nash");
  });

  it("doesn't come back once it's been closed", () => {
    render(<RecoveryMissedNotice now={before} show />);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(localStorage.getItem(RECOVERY_NOTICE_KEY)).toBe("seen");
    cleanup();
    showModal.mockClear();
    render(<RecoveryMissedNotice now={before} show />);
    expect(showModal).not.toHaveBeenCalled();
  });

  it("waits for another note still to be read, so two never open at once", () => {
    render(<RecoveryMissedNotice now={before} show after="notice:other" />);
    expect(showModal).not.toHaveBeenCalled();
    cleanup();
    localStorage.setItem("notice:other", "seen");
    render(<RecoveryMissedNotice now={before} show after="notice:other" />);
    expect(showModal).toHaveBeenCalledTimes(1);
  });

  it("stays away from plans without the Recovery Room, and after Sun 27 Dec", () => {
    render(<RecoveryMissedNotice now={before} show={false} />);
    render(<RecoveryMissedNotice now={Date.parse(RECOVERY_NOTICE_UNTIL)} show />);
    expect(showModal).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
