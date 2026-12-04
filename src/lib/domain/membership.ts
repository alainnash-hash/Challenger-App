import { z } from "zod";
import { memberNumberSchema } from "./attendance";

// What ahp-sync tells Rewards about a member's membership, both in the
// /api/rewards/membership answer and in membership.changed webhook events
// (contract agreed with Jimmy, 2026-12-04). No plan name, price or billing.
export const memberClassSchema = z.enum(["customer", "family", "staff"]);
export const planKindSchema = z.enum(["membership", "trial", "class_pack", "family", "staff"]);

export const membershipFields = {
  status: z.string().max(40),
  current: z.boolean(),
  memberClass: memberClassSchema,
  planKind: planKindSchema,
  recoveryAccess: z.boolean().nullable(),
  classAccess: z.boolean().nullable(),
  includedSessionsPerWeek: z.number().int().nonnegative().max(14).nullable(),
  asOf: z.string().max(40),
};

// Sent when any of those fields changes for a linked member, and once for
// every linked member when the feature first runs. Same event_id rules as
// attended days; seq comes from the same outbox, kept per member here.
export const membershipChangedEventSchema = z.object({
  event_id: z.string().regex(/^[A-Za-z0-9:_.-]{1,200}$/),
  seq: z.number().int().positive().safe(),
  type: z.literal("membership.changed"),
  member: memberNumberSchema,
  ...membershipFields,
}).strict();

export type MembershipChangedEvent = z.infer<typeof membershipChangedEventSchema>;

type MembershipFacts = Pick<MembershipChangedEvent, "current" | "recoveryAccess" | "classAccess" | "includedSessionsPerWeek" | "planKind" | "memberClass" | "asOf">;

// The entitlements snapshot stored on the member, from linking and from every
// membership.changed event alike. Unknown access (a plan not yet in ahp-sync's
// plan list) counts as not included, so a member is never asked to use
// something they may not have. A membership that is no longer current keeps
// the link, earned points and visit points, but is offered no missions (home.ts
// eligibleHomeMissions) and, with Summer Survivor, no season counting, until it
// is current again (Jimmy's call for launch, 4 Dec).
export function entitlementsFrom(membership: MembershipFacts) {
  return {
    current: membership.current,
    recovery_access: membership.recoveryAccess === true,
    class_access: membership.classAccess === true,
    included_coaching_per_week: membership.includedSessionsPerWeek ?? 0,
    plan_kind: membership.planKind,
    member_class: membership.memberClass,
    as_of: membership.asOf,
  };
}
