# From the clipboard: decisions made while building it, and what was left for later

Taken from the build record (2026-12-08) before it was removed. "Ruling" lines are calls made on the user's behalf while the plan ran without stops; "minor (deferred)" lines are review findings judged small and left for later. Each ruling ends with what it costs if it was wrong.

## Rulings

- Ruling: Task 3 (build, push, main, live check, republish) is done by the controller, as the Write plan's ship steps were — it is release work, not code — cost if wrong: none
- Ruling: Task 1 runs while the Write plan's fix wave is re-reviewed (it only creates two new files); Task 2 waits until that wave is closed, since both touch App.tsx — cost if wrong: none
- Ruling: Task 2 is dispatched only after the Write fixes are built into docs/ and pushed — build:pages builds from the working tree, which would pick up Task 2's half-made App.tsx — cost if wrong: a short wait
- Task 2: Ruling: the "Ask still running" e2e passes with the effect's guard removed — kept as is: it pins what the user sees (a notes request with the new text is sent) — cost if wrong: a future change that skips the Ask in that case is not caught
- Task 2: Ruling: text with a key needs two Undos to reach the chart before (blank chart with the notes, then the chart before), as From notes + Ask does today — the middle step keeps the notes for another Ask — cost if wrong: one more Undo tap
- Final: Ruling: the final reviewer corrected the Task 2 guard ruling — the `ask.run.state !== 'running'` guard is load-bearing (it waits while the AI client chunk loads); it stays; the e2e passes either way only because the chunk is cached — cost if wrong: none (kept)
- Final: Ruling: Minor 1 (Mermaid with YAML front matter sent to the AI as notes) folded into Important 1's fix — same function — cost if wrong: none
- Final: Ruling: Minor 2 (the page build's "can't read the clipboard" is probably wrong on the iPad; no message offered a way in for a picture) re-graded and folded in — one honest wording for both builds — cost if wrong: one message
- Final: Ruling: Minor 3 (one catch for everything in finish) and Minor 4 (e2e stub asserts read() is called inside the click) folded in — the file was open anyway; Minor 4 pins Review Focus 1 — cost if wrong: a few lines
- Final: Ruling: Important 2 (c), the real-iPad check of photo / web JPEG / PNG / screenshot / Notes text, cannot run here — it goes to the user; the tile's line stays as approved, and the new "can't use this" message points photos to From a picture — cost if wrong: the tile's line promises pictures that only work as PNG (the message then says what to do)

## Deferred minors

- Nothing shows that a clipboard read is in progress, and a second tap while the Paste bubble is open starts a second read.
- The Ask-running e2e cannot see the guard (it would need the AI client chunk slowed on a cold load).
- Mermaid code with a trailing `%%` comment on the header line is taken as notes; a bare mailto: or www. address is sent as notes (both safe: nothing is lost, and Undo works).
- The e2e read-in-the-tap check catches a read moved to a later task, not one behind a microtask await (Chromium keeps window.event); the unit test pins the synchronous call.

## To check on the iPad

Copy each of these, then tap From the clipboard on the start screen:

1. A screenshot (Copy from the screenshot editor) — should open as a picture.
2. A photo copied in Photos — Safari may pass it only as a link; then the message says to use From a picture.
3. A picture copied from a web page — same as the photo.
4. Text from Notes — should open as notes and run Ask (with a key).
5. Mermaid code (`flowchart TD` …) — should open the chart directly.
