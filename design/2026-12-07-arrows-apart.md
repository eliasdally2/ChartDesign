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

## Update 2026-12-08: apart by default

The user asked for the opposite default: "Make the spacing between the arrows on by default, and can be toggled off per box."

- `Box.joined?: true` opts a box into one joined line; otherwise arrows into it are apart, at `apart` or APART_GAP.start (24 px). `setJoined(chart, id, on)`; `setApart(chart, id, gap)` also un-joins. Turning a join off writes the gap down.
- Saved as `%% cd:joined ["id", …]` beside `%% cd:apart`.
- Rows inserted or removed now carry the join, its label and the gap to the box the arrows go to.

Rulings:
- Charts saved before this change, where a joined line has a label and no gap, stay joined (the label was the reason to join). Unlabelled joins in those charts come apart, as the new default says. Cost if wrong: an older chart looks different until the user taps *Joined* on that box.
- *Apart* is listed first in the Look panel, as it is the default.

## Update 2026-12-08: a lone arrow into an edge comes into its middle

The user asked: "for any box in the chart, when an arrow is going towards it, the app should check if that box edge has any arrows / lines going towards it, if not, then it has to get that line to come into the middle of that edge, no matter where is the line coming from … Exception if two or more lines come into that box into that particular edge, then the spacing out should be followed."

- `placePorts` now places every line at a top or bottom edge in one go: the lines between neighbouring rows, in order, with the ends of loops (arrows that skip rows) beyond them. The middle goes to the one arrow pointing in, if only one does, whether it comes from the row above, the row below or around the outside. Otherwise a joined line, or with no arrow pointing in, the one line running straight to a box above or below, keeps it as before.
- Loop ends on a box's side: a lone head among them takes the side's middle.
- With the middle held, lines that would run within 12 px of the box's corner (or off it) squeeze closer, never nearer than 6 px for two lines leaving or the room the ends need for a head (`squeeze`, `METRICS.tightGap`). Only if that is not enough does the arrow move over, as little as it must.
- A joined box keeps its other edge apart: two or more arrows up into the bottom of a box that joins the ones into its top are spaced at its gap (before, a joined box spaced neither edge).
- Links from a flow chart beside an arrow: on an edge no line points into yet, only the edge's middle is offered (`boxPorts`). If every way to a free middle runs through a box or label, any free place is used.
- A label's check for lines too close beside it allows for rounding (a line exactly the clear space away no longer counts as too close). Without it, a line moved by this rule could send its label far across the chart.

### Rulings

- A straight arrow between a box and the one right below it gets a small step when the lower box's top edge gives its middle to another arrow coming in. Cost if wrong: some lines that were straight now have a 10 px jog.
- Links are routed after the chart is laid out, so they cannot push a line that leaves the box out of an edge's middle; they come in beside it, or at another edge's middle. Cost if wrong: in a crowded chart a link may come in off the middle.
