// Staff and the not-competing list (Nash, 8 Dec: "use app, never compete"): what i_compete() answered, read the same
// way on every screen. Only a clear "no" makes a coach; an error or no answer leaves the usual screens, since the
// database leaves coaches off the boards and out of the awards whatever the screen shows.
export function isCoach(answer: { data: unknown; error: unknown } | null | undefined): boolean {
  return Boolean(answer) && !answer!.error && answer!.data === false;
}
