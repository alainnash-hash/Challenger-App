// What the posting screen says when a photo post does not go through (Steve's contract, 4 Dec).
// Pure: the server's answer in, a plain sentence out. Never shows a code or a server message.

export const CONSENT_LABEL = "Everyone in this photo is OK with it being shared.";
export const CONSENT_REQUIRED = "Tick the box to share this photo.";
export const UNAVAILABLE = "That didn’t go through. Please try again.";

type Answer = { error?: unknown; field?: unknown; reason?: unknown } | null | undefined;

const invalidField: Record<string, string> = {
  photo: "Choose a photo to post.",
  body: "Add a few words to go with your photo (up to 500 characters).",
  alt: "Keep the photo description to 160 characters or fewer.",
  mission: "That mission isn’t available. Please post without it.",
};

export function photoErrorMessage(status: number, answer: Answer): string {
  const error = typeof answer?.error === "string" ? answer.error : "";
  const field = typeof answer?.field === "string" ? answer.field : "";
  const reason = typeof answer?.reason === "string" ? answer.reason : "";
  if (status === 413 || error === "too_large") return "That photo is too big. Try a smaller one.";
  if (status === 429 || error === "limited") return "Slow down, try again in a few minutes.";
  switch (error) {
    case "consent_required": return CONSENT_REQUIRED;
    case "invalid": return invalidField[field] ?? "That didn’t look right. Please try again.";
    case "unsupported_type": return reason === "heic" ? "Please choose a JPEG or PNG." : "That file type isn’t supported.";
    case "too_many_pixels": return "That photo is too large.";
    case "corrupt": return "We couldn’t read that photo.";
    case "animated": return "Animated images aren’t supported.";
    case "photo_limit": return "You’ve reached the photo limit. Remove an older photo to add a new one.";
    case "not_linked": return "Link your membership first.";
    case "not_current": return "Your membership isn’t current, so posting is paused. Please see reception.";
    case "forbidden": return "Please reload the page and try again.";
    default: return UNAVAILABLE;
  }
}

// Why a photo could not be prepared in the browser (see src/lib/photos/downscale.ts).
export function prepareErrorMessage(code: "heic" | "type" | "too_big" | "unreadable"): string {
  switch (code) {
    case "heic": return "Please choose a JPEG or PNG.";
    case "type": return "That file type isn’t supported.";
    case "too_big": return "That photo is too big. Try a smaller one.";
    default: return "We couldn’t read that photo.";
  }
}
