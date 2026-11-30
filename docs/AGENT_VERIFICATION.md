# Lumen verification and review

Open the relevant section when preparing proof, a review or a long handoff.

- `/verify` and `/run`: drive the real app after a UI or storage change. Run `/run-skill-generator` once so they know the preview origin and port rule.
- Before an authorized commit or push, review the outgoing diff. Use `/security-review` when it changes authentication, permissions, secrets or a private-data boundary. Simplify when the diff exposes avoidable complexity.
- `/context` and `/compact` with a focus line (files changed, uncommitted work, accepted decisions, each check's verification state) in long sessions. `/rewind` for a bad edit.
- For schema or storage design, use an advisor when a second opinion helps resolve a compatibility or recovery decision.
- Read-only research may use an authorized independent lane.
