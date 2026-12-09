# suite-common collaboration: scope note (Q4)

Tracks the ROADMAP Q4 goal "Suite-common design collaboration" (#390).

## What Protota is

Protota is a mockup tool for GTK4/Libadwaita. It is not a design platform, and
it does not own any part of suite-common.

## Relationship today

[tuna-os/suite-common](https://github.com/tuna-os/suite-common) is the upstream
for the GNOME GUI spec. Protota keeps a vendored, read-only snapshot in
[`docs/spec/`](spec/README.md), including `tokens/` (spacing, sizing,
typography, style classes, icons). No Protota code, script or test reads it.

## Decision for Q4

| Question | Answer |
| --- | --- |
| Is Protota a design tool for suite-common, or a dependent of it? | Neither. It may *consume* suite-common design tokens. It does not feed designs back. |
| Is consuming tokens in scope for Q4? | **In scope as an evaluation only.** No integration code is committed for Q4. |
| Is any other collaboration in scope (shared components, a design working group, publishing mockups into suite-common)? | **Out of scope for Q4.** |

## Evaluation (what "complete" means)

The evaluation is done when it answers, in a note or ADR under `docs/adr/`:

1. Which `docs/spec/tokens/` values does the renderer hard-code today, and do
   they match upstream?
2. Can the renderer read those values from a pinned upstream snapshot without
   a new runtime dependency? (Protota stays a pure browser app; see
   [CONTEXT.md](../CONTEXT.md).)
3. Go or no-go: consume tokens in Q1, or keep the snapshot as a
   reference document only.

Success criterion for a "go": at least one token set controls how the renderer draws, and the unit
conformance suite (`npm run test:unit`) still passes unchanged.

## Owner and date

Owner: protota maintainers (the maintainers must still name a person in
`ROADMAP.md`). Target: end of Q4. Both are proposals until a maintainer
confirms them.
