import { ActionForm } from "./action-form";

// Bring a friend (Nash, 15 Dec): "dont say what they win just ask evan or let evan know you reffered someone input
// the name in the app". The member adds a name; staff tick it off when the friend trains (+points) and when they join.
// Nothing here says what joining earns, and nothing is sent to the friend.
export type ReferralRow = { id: string; name: string; state: "named" | "came_in" | "joined"; points: number | null };

const status = (row: ReferralRow) =>
  row.state === "joined" ? "Joined! Have a chat with Evan."
    : row.state === "came_in" ? `Trained with us${row.points ? ` · +${row.points}` : ""}`
      : "Waiting to come in";

export function ReferFriend({ rows, points }: { rows: ReferralRow[] | null; points: number | null }) {
  return (
    <section className="prizes-card refer-card" aria-labelledby="refer-heading">
      <h2 id="refer-heading">Bring a friend</h2>
      <p className="prizes-muted">
        Training with someone new? Add their name, then let Evan or the front desk know when they come in.
        {points ? ` +${points} points each time a friend you bring trains with us.` : ""}
      </p>
      <ActionForm action="/api/survivor/refer" className="refer-form" resetOnSuccess>
        <label className="refer-label" htmlFor="refer-name">Friend’s name</label>
        <div className="refer-row">
          <input id="refer-name" name="name" className="refer-input" required maxLength={60} autoComplete="off"
            autoCapitalize="words" placeholder="First and last name" />
          <button type="submit" className="survivor-button">Add friend</button>
        </div>
      </ActionForm>
      {rows === null
        ? <p className="prizes-muted">Your friends can’t be shown right now. Please try again soon.</p>
        : rows.length > 0 && (
          <ul className="refer-list" aria-label="Friends you’ve added">
            {rows.map((row) => (
              <li key={row.id} data-state={row.state}>
                <span className="refer-name">{row.name}</span>
                <span className="refer-status">{status(row)}</span>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
