"use client";

import { useState } from "react";
import { Hand } from "lucide-react";
import { ActionForm } from "./action-form";

const numbers = new Intl.NumberFormat("en-AU");

// A high-five that changes the moment it's tapped (Nash, 4 Dec: "when i press
// like ... it refreshes the whole page"). The server then confirms; if it
// refuses (offline, rate limit), the hand goes back and the notice says why.
export function HighFive({ post, on, count }: { post: string; on: boolean; count: number }) {
  const [shown, setShown] = useState({ on, count });
  // A fresh read from the server wins.
  const [seen, setSeen] = useState({ on, count });
  if (seen.on !== on || seen.count !== count) { setSeen({ on, count }); setShown({ on, count }); }

  return (
    <ActionForm action="/api/community/high-five"
      onStart={() => setShown((now) => ({ on: !now.on, count: Math.max(now.count + (now.on ? -1 : 1), 0) }))}
      onDone={(outcome) => { if (outcome !== "high_fived" && outcome !== "high_five_removed") setShown({ on, count }); }}>
      <input type="hidden" name="post" value={post} />
      <button type="submit" className="community-icon" aria-pressed={shown.on}
        aria-label={`${shown.on ? "Remove your high-five" : "High-five"}, ${shown.count} so far`}>
        <Hand size={20} aria-hidden="true" /><span aria-hidden="true">{numbers.format(shown.count)}</span>
      </button>
    </ActionForm>
  );
}
