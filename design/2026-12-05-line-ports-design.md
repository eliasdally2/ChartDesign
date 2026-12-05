# Lines leave boxes, never other lines

## Why

The user asked, 5 Dec 2026: when a box's bottom middle is already taken by a
line, a feedback line going up should leave from the middle of the box's side;
lines should always come out of boxes, never out of other lines; and two lines
from one box to two boxes should run side by side with a small gap, the pair
centred on the box ("the space is actually in the true middle").

In the HPA chart today the two red feedback lines leave Cortisol down its black
trunk and join the green lines just above Hypothalamus and Anterior pituitary,
and the green and red lines to Blood glucose and Immune response share one black
stem.

## What changes

- **Ports.** Every line touches a box at its own point (a port). Lines at one
  edge of a box sit a small gap apart (10 px between line starts; more where an
  arrowhead or a ⊣ bar needs room), the set centred on the box's middle. If one
  of them runs straight to a box directly above or below, or is a joined line,
  it keeps the middle and the others sit beside it, so straight lines stay
  straight.
- **Fan-out.** Each arrow out of a box is its own line from its own port.
  Ports are in the order of the boxes the lines go to, so they never cross.
  Lines heading the same way take their own horizontal runs, the one going
  further running higher.
- **Feedback and other lines around the outside.** At each end, if the box's
  bottom (tail) or top (head) edge has another line on it, the line leaves or
  enters the middle of the box's side facing its channel, running straight out
  to the channel. Several on one side are spread around the side's middle,
  ordered so they never cross. Where the way to the channel is blocked (another
  box further out in that row, or another loop's label there), the line uses its
  own port on the edge instead, beside the others. A line alone on its edge keeps
  the edge's middle, as today.
- **Joins.** Arrows converging into one box from the row above (or from below,
  pointing up) still join into one stretch, which can carry a label: the user
  built that feature. A line around the outside no longer joins them; the
  "joined just above the box" stretch and its label are gone, and such a saved
  label is dropped when the chart opens.

## Approaches considered

1. **Ports on every edge, side exits for loops (chosen).** Meets all three asks
   and keeps merges.
2. **Only split fan-outs; loops keep sharing.** Smaller, but leaves the red
   lines coming out of the black trunk, which was the user's first complaint.
3. **Also split merges into separate lines.** Would remove the joined-line
   labels the user asked for earlier, so not done without asking.

## Calls made for the user (to confirm)

- The arrival end of a feedback line gets the same rule as its start.
- Merges keep joining.
- Gap 10 px between line starts.

## Left to the builder

Track ordering, conflict handling where crossing is unavoidable, contour
widths for spread lines.
