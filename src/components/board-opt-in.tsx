// Joining asks once, pre-ticked (Nash, 10 Dec via Jimmy): "Show me on the gym board & TV". In a join form it sends
// board_asked=1 and, ticked, board=1; the join action sets show_on_leaderboard from it for a new join only. Staff
// never show whatever it says. Controlled (checked + onChange) where the join is sent by script (the Join page).
export function BoardOptIn({ checked, onChange }: { checked?: boolean; onChange?: (on: boolean) => void }) {
  const controlled = onChange !== undefined;
  return (
    <label className="board-opt-in">
      {!controlled && <input type="hidden" name="board_asked" value="1" />}
      <input type="checkbox" {...(controlled
        ? { checked: checked ?? true, onChange: (event) => onChange(event.target.checked) }
        : { name: "board", value: "1", defaultChecked: true })} />
      <span>Show me on the gym board &amp; TV</span>
    </label>
  );
}
