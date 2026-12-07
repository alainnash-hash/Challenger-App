"use client";

import { useState } from "react";
import type { HomeDashboardData } from "@/lib/domain/home";
import { BonusMissionPoints, bonusMissionDetails, bonusMissionView } from "./bonus-mission";
import { Sheet } from "./sheet";

type Mission = HomeDashboardData["bonusMissions"][number];

// A bonus mission card that opens its details (Nash, 7 Dec: "clicking try the
// recovery room doesnt click"). The same card on Home and Missions, in each
// page's own classes.
export function BonusMissionCard({ mission, look }: { mission: Mission; look: "home" | "missions" }) {
  const [open, setOpen] = useState(false);
  const view = bonusMissionView(mission);
  const details = bonusMissionDetails(mission);
  return <>
    <button type="button" className={look === "home" ? "home-mission" : "missions-bonus-row"} data-done={view.done || undefined}
      aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <span className={look === "home" ? "home-mission-icon" : "missions-bonus-icon"} data-kind={mission.kind}>{view.icon}</span>
      <span className={look === "home" ? "home-mission-copy" : "missions-bonus-copy"}>
        <span className={look === "home" ? undefined : "missions-bonus-title"}>{view.title}</span>
        <span className={look === "home" ? "home-muted" : "missions-muted"}>{view.note}</span>
      </span>
      <BonusMissionPoints mission={mission} className={look === "home" ? "home-mission-points" : "missions-points"} />
    </button>
    {open && <Sheet title={view.title} onClose={() => setOpen(false)}>
      <dl className="sheet-facts">
        <div><dt>What to do</dt><dd>{details.what}</dd></div>
        <div><dt>How it counts</dt><dd>{details.how}</dd></div>
        <div><dt>Points</dt><dd>{details.points}</dd></div>
        <div><dt>This {mission.kind === "checkup" ? "month" : "week"}</dt><dd>{details.status}</dd></div>
      </dl>
    </Sheet>}
  </>;
}
