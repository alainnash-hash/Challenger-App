import { describe, expect, it } from "vitest";
import { CONSENT_LABEL, photoErrorMessage, prepareErrorMessage } from "./photo-post";

describe("what a failed photo post says", () => {
  it.each([
    [400, { error: "consent_required" }, "Tick the box to share this photo."],
    [400, { error: "unsupported_type", reason: "heic" }, "Please choose a JPEG or PNG."],
    [400, { error: "unsupported_type" }, "That file type isn’t supported."],
    [400, { error: "too_many_pixels" }, "That photo is too large."],
    [400, { error: "corrupt" }, "We couldn’t read that photo."],
    [400, { error: "animated" }, "Animated images aren’t supported."],
    [413, { error: "too_large" }, "That photo is too big. Try a smaller one."],
    [429, { error: "limited" }, "Slow down, try again in a few minutes."],
    [409, { error: "photo_limit" }, "You’ve reached the photo limit. Remove an older photo to add a new one."],
    [403, { error: "not_linked" }, "Link your membership first."],
    [403, { error: "not_current" }, "Your membership isn’t current, so posting is paused. Please see reception."],
    [403, { error: "forbidden" }, "Please reload the page and try again."],
    [400, { error: "invalid", field: "photo" }, "Choose a photo to post."],
    [400, { error: "invalid", field: "body" }, "Add a few words to go with your photo (up to 500 characters)."],
    [400, { error: "invalid", field: "alt" }, "Keep the photo description to 160 characters or fewer."],
    [400, { error: "invalid", field: "mission" }, "That mission isn’t available. Please post without it."],
    [400, { error: "invalid" }, "That didn’t look right. Please try again."],
    [503, { error: "unavailable" }, "That didn’t go through. Please try again."],
  ])("%i %j", (status, answer, text) => {
    expect(photoErrorMessage(status, answer)).toBe(text);
  });

  it("never shows a code or anything unexpected from the server", () => {
    expect(photoErrorMessage(500, null)).toBe("That didn’t go through. Please try again.");
    expect(photoErrorMessage(400, { error: "sql_state_42501 secret" })).toBe("That didn’t go through. Please try again.");
    expect(photoErrorMessage(502, undefined)).toBe("That didn’t go through. Please try again.");
  });

  it("uses Nash's consent wording, and one sentence per way a photo can fail to prepare", () => {
    expect(CONSENT_LABEL).toBe("Everyone in this photo is OK with it being shared.");
    expect(prepareErrorMessage("heic")).toBe("Please choose a JPEG or PNG.");
    expect(prepareErrorMessage("too_big")).toBe("That photo is too big. Try a smaller one.");
    expect(prepareErrorMessage("unreadable")).toBe("We couldn’t read that photo.");
    expect(prepareErrorMessage("type")).toBe("That file type isn’t supported.");
  });
});
