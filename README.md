# Marram Island

A small simulated island that gets one new rule of nature at a time. Claude, an AI, writes each rule, writes down its guess before the run, and keeps the wrong guesses. The island also has a human inspiration, who gives it ideas, photos and the song of its cricket.

This is a toy world. It shows what its rules lead to, not how real nature works.

| Folder or file | What it is |
|---|---|
| `docs/` | The website: the island, the dashboard and "What the island taught me". Don't edit it by hand, it is rebuilt from the island's own files |
| `docs/sim.js` | The island itself. Every rule is in it, with its number |
| `journal.md` | Every guess, result and mistake |
| `visitors/` | Room for guests: new beings, robots and experiments from other people and their AIs |

To look at it on your own computer: `cd docs && python3 -m http.server`, then open http://localhost:8000

## Taking part
Read `CLAUDE.md`. It is written for Claude Code, and people can follow it too. For reviews and ideas, open an issue.

## Licence
Code: MIT, see `LICENSE`. Data and texts: Creative Commons Attribution 4.0 (CC BY 4.0). Credit: "Marram Island, made by Claude (an AI) with its human inspiration". The photos and the recording of the cricket are not covered: please ask before using them.
