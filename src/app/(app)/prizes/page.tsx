import { redirect } from "next/navigation";

// The singlet and the goodies live on the Rewards tab now (Nash, 7 Dec, for the client);
// links to /prizes from before keep working.
export default function PrizesPage() {
  redirect("/rewards");
}
