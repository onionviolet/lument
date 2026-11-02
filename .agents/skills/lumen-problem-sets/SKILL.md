---
name: lumen-problem-sets
description: Create or revise source-grounded Lumen problem sets and linked retrieval cards for a named course or exam, using existing collection formats and review gates.
---

# Lumen problem sets

Work from the Lumen repository root. Read PROJECT.md and docs/ASSESSMENT-INTAKE-STANDARDS.md, then docs/QUESTION-GENERATION-RULES.md. For clinical material also read docs/GUIDELINE-QUESTION-RULES.md; for worked teaching read docs/TEACHING-GUIDANCE.md. These owners hold subject-specific rules; do not replace them with a generic multiple-choice template.

Establish the requested target, source/version, objective, response format and scoring before a broad batch. For a small ordinary learning set, use the supplied objective and source; do not invent an exam alignment claim. Read existing linked questions/cards before generating duplicates. Use current primary authority for changeable clinical or exam claims. Screen PDFs with pdf-screen and the host PDF skill when available; if screening is unavailable, disclose it and use visual reading.

Choose a small coherent learning demand per deck. Use descriptive learner titles such as Airway Management; keep holds, import bookkeeping and review annotations in metadata rather than title prefixes when the existing format supports it. Preserve original identities and source locators. Do not silently retitle existing records or merge records by title similarity.

Inspect src/assessment.ts validators, src/model.ts and the relevant existing importer before producing a machine-readable collection. Reuse supported formats and source/revision bindings. Supply an unambiguous key, explanation of the correct reasoning and useful distractor/placement feedback. Check each problem by solving it independently and tracing the answer to the source. Flag ambiguity, stale guidance and unsupported answers rather than filling gaps with plausible text.

Generated material starts as drafts with honest key provenance. Runnable promotion requires the existing content/source review contract; never mark a batch reviewed merely because it parses. Keep held material out of ready counts. Record source review versus independent expert review separately, particularly for clinical material. Do not fabricate attempts, mastery or official exam coverage.

Use concise cards for focused retrieval where useful. Keep long explanations with problems or as reference notes. Link question/card/source derivatives using supported identity links; do not force every problem into a card. Coding, proofs and language performance retain their subject-appropriate tasks.

Deliver the set as an existing supported draft/import artifact or an authorized app update, with a short receipt naming target, source locators, formats, runnable/draft/held counts and unresolved issues. Validate against the actual importer or validators using synthetic fixtures. Real learner imports require the user's task authorization and a recoverable backup. No sending, paid provider enablement, publication or commit follows merely from creating a set.
