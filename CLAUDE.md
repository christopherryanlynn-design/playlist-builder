# Playlist Builder: notes for Claude

## Standing rules live in Big Blue Marble (BBM)

This file holds no copies of them. BBM is the private repo
`christopherryanlynn-design/big-blue-marble`. Load it with this one. If it
isn't here, attach or clone it before starting work; if you can't, say so.

Read first, in BBM:

1. `CLAUDE.md`: the prime directive and the Directives. Its page formats and
   ledger rules are only for editing BBM itself.
2. `concepts/claude-interaction-conventions.md`: how to work with Chris,
   including writing style.
3. `concepts/household.md`, the Needs section: accessibility needs any
   screen must meet.

This repo is public. Never copy anything from BBM into its code, docs,
commits or pull requests.

## Working here

[README.md](README.md) says what the app does, what each file is for, and how
to run and test it. Keep it current when those change.

- Run the tests with `python3 test.py` before every push. It exits 1 if any fail.
- Run the app without opening a browser: `python3 serve.py --no-browser`, at
  http://127.0.0.1:8888/.
- When a feedback ticket can't close until the person who sent it does something,
  add a comment to it starting `Your turn:`, saying in a sentence or two what to
  do and what closes it. The Feedback window shows it to them. A working note
  doesn't, so without it the ticket just looks open.
- A push to `main` publishes the live site, so work on a branch.
