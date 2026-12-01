# How to start

1. Copy everything in this folder into the root of your empty rewards-app repo
   (AGENTS.md, design/, prompts/). Commit and push: "add project rules and designs".
2. Open the repo in VS Code and start a Codex chat.
3. Type: "Read AGENTS.md, then follow prompts/session-1-foundation.md exactly."
4. Codex will stop 3 times and wait for you:
   - after checking your setup (reply "go"),
   - to run `npx supabase login` yourself and give it your Supabase project ref and keys,
   - after it proves no data is readable without login (reply "go").
5. At the end it opens a pull request. Check the Vercel preview on your phone, then merge.

The later sessions (2 to 7), the ahp-sync prompt and the Pulse prompt are in the
"AHP Rewards app – Codex build prompts" doc. Send them one at a time after Session 1 is merged.
