---
description: When to record an architecture decision, and the format to use.
---

# Architecture decision records

An ADR records a decision with lasting consequences: what forced it, what was decided, and what it rules out. Write it before the work starts, so the decision can still change.

Write one for a choice that is expensive to undo, or that a maintainer would later question. Skip it for a bug fix, a refactor, or a choice you can reverse in one pull request.

## Writing one

1. Copy the template into `NNNN-title.md`, numbered in order: `0001-use-sqlite-for-local-state.md`.
2. Set `status: proposed`, and link the issue where the decision is discussed.
3. Add the ADR to [Records](#records).
4. Ask the developer to accept it. Then set `status: accepted` and start building.

```md
---
description: One sentence that says what was decided.
issue: https://github.com/owner/repo/issues/12
status: proposed
last_updated: 2026-01-31
---

# NNNN. Title

## Context

What forces a decision now, and the constraints on it.

## Decision

What we chose, described from the outside: the API, format or behavior others rely on.

## Boundaries and invariants

Which component owns what, how data moves between them, and what must always hold.

## Alternatives

Each serious option, and the reason it lost.

## Consequences

What gets easier, what gets harder, and what this rules out.
```

| Field | Value |
| --- | --- |
| `issue` | A link to the discussion, or `none` |
| `status` | `proposed`, `accepted`, `rejected`, or `superseded by NNNN` |
| `last_updated` | The date of the last change, as `YYYY-MM-DD` |

- Keep it to one page. Add a small diagram when it shows the data flow better than text.
- Leave out task lists and implementation detail. Those belong in the issue and the code.
- Don't rewrite an accepted ADR to say something else. Write a new one, and set the old one to `superseded by NNNN`.

## Records

List each one as a link with its status.

- [0001. Web toolchain](./0001-web-toolchain.md): `accepted`
- [0002. Solve left and right together, and stay bit-exact](./0002-solve-stereo-together.md): `proposed`
