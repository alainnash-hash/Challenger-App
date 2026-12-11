import { guardAdmin, reply } from "@/lib/admin/http";
import { signupList } from "@/lib/admin/signups";
import { adminStore } from "@/lib/admin/store";
import { emailOnFile, getContactLookupEnv } from "@/lib/auth/code-delivery";
import { localDate } from "@/lib/domain/attendance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Every Rewards login and its state, for the dashboard's Sign-ups list (brief B, Jimmy 10 Dec). Read-only. The
// emails are for that staff screen only: nothing here logs them.
// ?delivery=1 adds emailOnFile to each login still waiting on a code: true when the gym has that email as a GHL
// contact (a code was sent), false when it hasn't (no code was ever sent), null when unknown or not asked
// (Nash, 10 Dec: "yes"). Opt-in, so the list the dashboard reads today is unchanged.
export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  try {
    const store = adminStore();
    const today = localDate(Date.now(), await store.gymTimeZone());
    const list = signupList(await store.signupInputs(today));
    if (new URL(request.url).searchParams.get("delivery") !== "1") return reply({ v: 1, ...list }, 200);
    const contacts = getContactLookupEnv();
    const accounts = await Promise.all(list.accounts.map(async (row) => ({
      ...row,
      emailOnFile: contacts && row.state === "code_requested" && row.email
        ? await emailOnFile(row.email, contacts).catch(() => null) : null,
    })));
    return reply({ v: 1, ...list, accounts }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
