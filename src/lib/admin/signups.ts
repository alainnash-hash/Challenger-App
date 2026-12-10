// The dashboard's Sign-ups list (brief B, Jimmy 10 Dec; Nash: "good on all"): every Rewards login and where it is
// stuck, so reception can help. Pure: the store gathers the rows, this decides each login's state.
export const SIGNUP_STATES = ["code_requested", "signed_in_unlinked", "linked_not_joined", "joined"] as const;
export type SignupState = (typeof SIGNUP_STATES)[number];

export type SignupInputs = {
  // The running (or next) season, the same one the Survivor overview reads.
  season: { id: string; name: string } | null;
  users: { id: string; email: string | null; createdAt: string; lastSignInAt: string | null }[];
  members: { id: string; authUserId: string; memberNumber: string | null; linkedAt: string | null; staff: boolean }[];
  joined: { memberId: string; joinedAt: string }[];
  nonCompetitors: string[];
};

export type SignupRow = {
  email: string | null; state: SignupState; createdAt: string; lastSignInAt: string | null;
  linkedAt: string | null; joinedAt: string | null; memberNumber: string | null; coach: boolean;
};

export function signupList({ season, users, members, joined, nonCompetitors }: SignupInputs) {
  const byUser = new Map(members.map((member) => [member.authUserId, member]));
  const joinedAt = new Map(joined.map((row) => [row.memberId, row.joinedAt]));
  const listed = new Set(nonCompetitors.map((number) => number.toUpperCase()));
  const accounts: SignupRow[] = users.map((user) => {
    const member = byUser.get(user.id);
    // Linked means staff or the member matched the login to a gym number; a code alone makes a login, not a link.
    const linked = member && member.linkedAt && member.memberNumber ? member : null;
    const joinedOn = linked ? joinedAt.get(linked.id) ?? null : null;
    const state: SignupState = joinedOn ? "joined" : linked ? "linked_not_joined" : user.lastSignInAt ? "signed_in_unlinked" : "code_requested";
    return {
      email: user.email, state, createdAt: user.createdAt, lastSignInAt: user.lastSignInAt,
      linkedAt: linked?.linkedAt ?? null, joinedAt: joinedOn, memberNumber: linked?.memberNumber ?? null,
      // The same rule as member_competes(): staff, or on the not-competing list.
      coach: linked ? linked.staff || listed.has(linked.memberNumber!.toUpperCase()) : false,
    };
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const counts = Object.fromEntries(SIGNUP_STATES.map((state) => [state, accounts.filter((row) => row.state === state).length])) as Record<SignupState, number>;
  return { season: season ? { name: season.name } : null, counts, accounts };
}
