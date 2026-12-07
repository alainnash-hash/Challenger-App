// Singlet size pre-order (Nash, 7 Dec): anyone in Survivor can give a size now. Until the order cut-off it can be
// changed; after it, a size already given is locked (a first pick is still taken). The server decides
// (set_singlet_size); these are only the words and the states the screen shows.
export type SingletPhase = "join" | "pick" | "saved" | "locked";

//   join: not in Survivor yet. pick: no size yet (even after the cut-off). saved: a size, still changeable. locked: a size, closed for ordering.
export function singletPhase({ joined, size, locked }: { joined: boolean; size: string | null; locked: boolean }): SingletPhase {
  if (!joined) return "join";
  if (size === null) return "pick";
  return locked ? "locked" : "saved";
}

// What set_singlet_size says when it worked.
export const singletSaved = (outcome: string) => outcome === "saved";

// "Sun 10 Jan" from a YYYY-MM-DD date, the same on every browser (some put a comma after the weekday).
const dayParts = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export function singletDay(date: string) {
  const parts = Object.fromEntries(dayParts.formatToParts(new Date(`${date}T00:00:00Z`)).map((part) => [part.type, part.value]));
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}
