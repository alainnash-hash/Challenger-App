import type { WriteResult } from "./write";

// What the missions builder's database answers mean for the dashboard
// (agreed with Jimmy, 4 Dec): 409 week_taken / has_completions, 400 for a
// date that isn't one of the season's Mondays, 404 for an unknown mission.
export function missionReply(result: string, id: string | undefined, created: boolean): Omit<WriteResult, "audit"> {
  if (result === "created" || result === "updated") return { status: created ? 201 : 200, body: { id } };
  if (result === "archived") return { status: 200, body: { state: "archived" } };
  if (result === "week_taken" || result === "has_completions" || result === "no_season") return { status: 409, body: { error: result } };
  if (result === "invalid_week" || result === "invalid") return { status: 400, body: { error: result } };
  if (result === "not_found") return { status: 404, body: { error: "not_found" } };
  throw new Error("unexpected mission result");
}
