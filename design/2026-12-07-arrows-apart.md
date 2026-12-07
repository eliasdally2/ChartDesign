# Arrows kept apart into one box (K)

## Ask

"For a box that gets 2 arrows pointing to it, add the option to separate the 2 arrows so they don't look overriding each other … in the box c setting, if the app recognizes that 2 arrows point to it, add the option to space out the arrows … (if more than 2 arrows are pointing, same thing) … equally spaced out from the point where they join into the box, in an equal amount of pixels out from the point."

## What was built

- `Box.apart?: number`: the gap in pixels between each two arrows. `APART_GAP` = 8–80, 24 to start. `setApart(chart, boxId, gap | null)` rounds and clamps it, and does nothing unless two or more arrows point at the box.
- While it is set, `joinOf` gives null, so nothing joins and no joined line is drawn. `meetingOf` still finds the arrows; `cleanJoins` uses it, so a joined-line label stays, unseen, and comes back with *Joined*. Both go once fewer than two arrows point at the box.
- Layout: at each edge two or more arrows point into, every line at that edge gets the same gap, centred on the box's middle (no anchor). The gap is `max(room for the widest end, min(chosen, (box width − 2·12) / (n − 1)))`. Room kept between boxes uses the same gap.
- File: `%% cd:apart {"boxId": gap}`; flow charts beside arrows keep it in their boxes.
- UI: the box's **Look** panel shows "N arrows in", **Joined / Apart**, and with Apart a **Gap** slider showing the value in px.

## Rulings

- Apart covers both edges of the box: down arrows into the top and up arrows into the bottom, and any other line at such an edge is spaced with them. Cost if wrong: a line leaving that edge moves with the arrows coming in.
- The gap stops growing once the outer arrows would come within 12 px of the box's corners. The slider can still be moved past that point, and the drawing then stops changing. Cost if wrong: on a narrow box with many arrows, the slider seems to do nothing at its top end.
- The gap does not move to a new box when a row is inserted or removed (joined-line labels do). It goes with the arrows. Cost if wrong: the choice has to be made again after such an edit.
- The choice is in the box's Look panel only, not in the joined line's panel.
- Hidden (*No arrow*) links do not count as arrows pointing at the box.
