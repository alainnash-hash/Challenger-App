"use client";

import { ActionForm } from "./action-form";

// The weekly story mission (rules v1: +10, at most once a week): post any
// Instagram story and tag @assethp, then tap Done. No image from the app
// (Nash, 4 Dec: "the mission is just post a story and tag us. no image
// generations"); the shareable image is the "Last week" recap's. Points land at
// once; staff check tagged stories in the dashboard and can undo them.
export function SurvivorShare({ points, claimed }: { points: number; claimed: boolean }) {
  if (claimed) return <p className="missions-muted">Done this week. Thanks! Tag us again next week for +{points}.</p>;
  return (
    <ActionForm action="/api/survivor/share" className="survivor-share">
      <button type="submit" className="survivor-button">Done, I tagged @assethp</button>
    </ActionForm>
  );
}
