---
paths:
  - "src/**/*.tsx"
  - "src/style.css"
---

# UI changes

Follow `docs/UI-FEEL-RULES.md`. In short: radius and motion tokens only, a hover and press response on anything clickable, `data-tip` in place of `title=`, no all-caps slogans or taglines, undo in place of confirm where a change is reversible. `npm test` runs `src/ui-feel.test.ts`, which fails on the checkable ones.
