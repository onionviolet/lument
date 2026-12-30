# AI-native learning, October 12, 2026

The unmodified product input is `AI-NATIVE-BRIEF.md`. Its broader possibilities remain part of the vision. This implementation extends the existing Lumen workspace; it does not introduce another data authority or replace its original briefs.

**Planning update, 2026-10-20:** [ROADMAP.md](../ROADMAP.md) C1-C10 and M1-M5 include representation generators, the artifact workbench and selective harness/tool integrations. The feature scout is now reconciled into those owners, with [UX1-UX5 UI flows](archive/2026-12/ROADMAP_2026-12-11.md#ui-flows-and-product-quality); planned contracts live in [schema design](SCHEMA-V2-DESIGN.md#planned-course-artifact-and-evidence-contracts). These extensions remain unimplemented; the implementation map and dated verification below do not establish them. The user explicitly requested planning only. Read `PROJECT.md`/`ARCHITECTURE.md` for the later implemented storage/backup state rather than the October 12 schema description below.

**Teaching guidance, accepted 2026-10-21:** AI09 explanations and worked study artifacts follow the requirements in [Teaching guidance and worked explanation structure](TEACHING-GUIDANCE.md). Show the question, explain the intuitive model and method, identify where each number comes from, work the steps, and offer a check or intermediate step after teaching. This is a saved content requirement, not a claim that existing request templates enforce it. Assessment restrictions and assistance-aware evidence remain unchanged; runtime implementation is still on hold.

## What changed

Previously the source AI button sent an entire source to one Ollama endpoint and saved an unreviewed explanation note. Learning studio now searches saved work locally, previews selected context, routes by declared capabilities and privacy, and preserves editable artifacts with explicit review and acceptance. Sources, objectives and sets provide contextual entry points. Direct studying remains available with AI disabled and offline.

## Requirement-to-workflow map

| ID | Requirement and classification | Working route and persisted authority | Acceptance / limits |
|---|---|---|---|
| AI01 | Required: provider-independent local, remote and hybrid boundary | Settings → AI help; Ollama-compatible and OpenAI-compatible local chat adapters; optional loopback credential gateway; per-action model preferences | Remote execution requires explicit server configuration and send. No paid provider was enabled. Hybrid text tasks can use different models. Non-text execution remains below. |
| AI02 | Required: request capabilities, not brands | `actions` declares text / structured requirements; provider declares capabilities, context, locality and estimated quality/latency/cost | Incompatible or disallowed providers are refused before fetch. Additional capability declarations are extension metadata, not working features. |
| AI03 | Required: inspectable privacy/routing | Local only, Prefer local, Balanced, Best available, Ask before external; request-specific device-only control | All policies require exact request preview and explicit send. Local only means this device. Private-IP network models require explicit permission and still leave this device. No fallback after failure. |
| AI04 | Required: selected context | Source passage, related source, saved note/set/objective, previous attempt, explicit learning memory | Personal notes and attempts are excluded by default; selection is editable and removable. Read-only local keyword search, not semantic embedding search. No whole-folder upload. |
| AI05 | Required: durable lifecycle and provenance | Generated → reviewed → accepted; learner-edited, superseded and rejected states; artifact original, request, selected source revisions, provider/model/time, revision checkpoints and target objects | Notes, practice sets and courses are created only by acceptance. Editing invalidates review. Malformed structured output is kept for repair. Claims and citations remain unverified model output. |
| AI06 | Required: reuse before curriculum generation | Studio search and selected existing sets; learning-path draft inventories selected material; reuseSetId references selected set | Course drafts cannot reuse an unselected set or cite an unselected source. It inventories selected saved objects, not every folder or course automatically. |
| AI07 | Required: executable learning primitive registry | Numeric production, exact code-output prediction, source comparison/argument; input, checking, advisory feedback, persistence, accessible fallback, source, phone, export and runtime contracts | Only supported kinds and allowed schema fields can be accepted. No generated code installation. Existing six direct study modes remain separate working study contracts. |
| AI08 | Required: real generated interactive objects | Accepted learning paths create existing runtime objectives, practice and activities; reuse existing sets where selected | Numeric/code answers use the deterministic engine. Prose stays pending human review. Generated graphs, arbitrary tools and new simulations are not implemented. |
| AI09 | Required: contextual tutoring and pedagogical preferences | Explain, hint, ask a prediction/teach-back question, advisory feedback, improve existing material; guided/socratic/concise/worked/challenge/exam policy | AI is not a fictional teacher persona. Assessment context refuses all AI requests before network access. Model compliance and teaching quality require human review. |
| AI10 | Required: course critique and gap evidence | Model critique is a reviewable artifact; independent deterministic gap checks show missing sources, missing linked practice, no production and no checked retrieval after a scheduled delay | Recommendations do not rewrite courses; learner can dismiss/restore the deterministic recommendations. No chat fluency or engagement metric changes mastery. |
| AI11 | Required: inspectable personal memory | Settings → explicit educational preferences; manually include an entry in selected context | Editable/deletable portable text, no inferred sensitive or psychological profile. |
| AI12 | Required: learner state independent of models | Existing attempts, evidence, reviews and schedules remain in IndexedDB; acceptance creates no learner evidence | Replacing a provider does not alter or erase evidence. Raw attempts and original marks remain separate from overrides. |
| AI13 | Required: knowledge ownership / index portability | Preserved source text and revisions, paragraph retrieval and source/objective/note/card/attempt references; JSON backup | No hosted vector store. No embeddings are generated; a future embedding cache must be rebuildable from these originals. This is a relationship layer, not a completed general concept graph. |
| AI14 | Required: local-first failure and recovery | Existing atomic save/undo/export; full backups include AI configuration, artifacts, context, originals, edits and accepted objects | Legacy v1 backups remain accepted. Fresh-profile exact extension restoration is verified. Credentials are absent from portable configuration. |
| AI15 | Required: source changes and learner edits | Artifacts flag changed/missing source; retain exact context; source-return opens its saved revision; generated activities retain source revision | Acceptance refuses references to deleted source revisions/notes. A changed source does not silently regenerate work. Full continuous course-difference analysis is not implemented. |
| AI16 | Optional provider modality extensions | Capability vocabulary includes embeddings, reranking, vision, documents, images, speech, code/math reasoning, tools, low latency and offline execution | No speculative learner buttons. Text and structured chat are the executed provider contracts in this change. |
| AI17 | Exploratory: micro-tools and specialized learning engines | Registry is the admission boundary; deterministic engine retains authority | Additional diagrams, simulations, speech activities, symbolic engines, sandboxed execution and declarative micro-tools need their own functioning runtime, persistence and review contracts. |
| AI18 | Optional: returned-work extraction, web supplementation, collaboration | Original vision preserved verbatim | Not implemented. No inferred human grades, web fetch, account or cloud collaboration was added. |

## The "Use AI" switch and the course reminder

One switch in Settings, "Use AI" (`preferences.aiEnabled`), turns AI help on. The first time, a short notice says what gets sent, where it goes, that it can be wrong, that some courses have their own rules, and that it may cost money. While the switch is off, any AI button shows the same notice and carries on once the learner accepts. Someone who already had AI on sees the notice once in Learning studio, and nothing is switched off.

A course marked "AI help: Not allowed" is a reminder, never a refusal. When selected material belongs to that course, Learning studio shows "You noted that this course doesn't allow AI help" beside "Use it anyway". The press covers that selection only and isn't saved. The reminder follows the course's own notes, sources, sets, objectives, guide reviews and saved study files, and cards whose saved source belongs to the course. A guide with no course has its own setting, which covers the review it was made from. Flipping "Use AI" leaves the Undo of the last edit in place. Material with no saved link to the course doesn't carry it. Connected assistants aren't stopped or reminded.

## Providers and exact requests

Configure model declarations in Settings. Capability, context, quality, latency and cost values are supplied by the learner; they are not model benchmarks. Context limits are character budgets for the complete serialized request, including instructions. Compatible local servers need browser CORS permission for the stable origin. Loopback endpoints use no browser credentials. Private local-network servers use explicit private IPs, not DNS discovery. Redirects, credential-bearing URLs and endpoint query parameters are refused.

Local-only policies consider device providers only. Offline routing additionally requires an explicit offline capability. Prefer-local and ask-external prefer this device; balanced permits a higher declared quality for course/critique tasks; best-available prioritizes declared quality. Action preferences can override ranking but cannot override capability or privacy constraints. Every route still stops at a request preview. External failure never triggers another provider automatically.

Ollama reasoning can be set to server default, off or on. Support varies by model; this follows [Ollama's documented thinking control](https://docs.ollama.com/capabilities/thinking). Lumen preserves the final answer as educational output, not the model's private reasoning trace. Requests default to a 60-second cancellation limit; local models can be configured for 10–600 seconds. The credential gateway remains capped at 60 seconds. A slow model can time out without losing existing work.

### Explicit remote credential path

Start the optional gateway only after choosing a provider. Supply these environment variables outside portable learner data and Git:

- `LUMEN_AI_UPSTREAM`: HTTPS chat-completions endpoint, without credentials/query/fragment.
- `LUMEN_AI_KEY`: provider credential.
- `LUMEN_AI_MODEL`: exact configured model name.

Run `node scripts/ai-gateway.mjs`. In Settings add a model with gateway protocol, External processing, `http://127.0.0.1:11435/api/chat`, and that same model identifier. Name it after the actual configured upstream provider so the destination is understandable. Permit it explicitly and select a policy that allows external processing. No key is typed into Lumen.

The gateway listens on loopback only, requires the exact browser origin and JSON POST, caps input/output, forwards only the validated previewed payload to its fixed upstream, refuses redirects and never relays raw provider errors, headers or other response metadata. It has no tools, file access, provider selection endpoint or logs of learner requests. A mismatched model is refused. Credentials exist only in the gateway process environment. Provider charges are possible.

## Portable schema and rollback

The workspace and backup remain schema/version 1 with additive optional `ai` and `artifacts` fields, optional card/note artifact IDs, and activity provenance fields. Existing object IDs and study histories are not migrated or recreated. Configuration fallback reads the old local endpoint/model when no new configuration exists. No AI settings are written merely by opening Studio.

All new nested fields are validated during backup import. Unknown configuration fields, embedded credentials, invalid endpoints, unsupported actions/statuses and malformed context are rejected before mutation. Merge refuses artifact conflicts in addition to existing object/card conflicts. Source/note disappearance does not delete artifact history.

Accepted generated objects point back to the artifact containing original output, exact selected context and provider metadata. A subsequent edit of the learner-owned note/card does not overwrite that original. Revision checkpoints can preserve intermediate draft versions. Acceptance is one-time, even if an artifact is later edited or superseded; update the accepted objects through their existing authoring routes.

For a rollback, export a complete backup before switching source/build versions. This change does not change IndexedDB stores or destructively rewrite old data. Older builds do not understand these new fields, so use the new backup validator and keep the complete exported backup; do not treat an export from an old app as proof that it retained new artifacts.

## Verification

- `npm test`: runtime plus AI routing, disclosure, source/ref validation, lifecycle/authority, old/new backup compatibility, retrieval and credential/redirect boundaries.
- `npm run build`: TypeScript, production assets and the existing offline precache.
- `scripts/verify/ai-proof.mjs`: isolated synthetic compatible HTTP fixture, exact payload preview, review/edit/accept, generated deterministic studying, set reuse in a generated numeric course, unsupported-object refusal, failure, assessment disclosure, phone layout, reload and exact fresh-profile backup restoration.
- `scripts/verify/gateway-proof.mjs`: injected upstream transport proving origin/model/field validation, exact forwarding, credential confinement, redirect refusal, UTF-8 and error redaction. No external or paid API call.
- `scripts/verify/browser-proof.mjs`: existing broad study/source/course/offline/backup journey updated to use the new AI controls.
- `scripts/verify/local-model-proof.mjs`: installed Ollama browser request using original synthetic demo material only. Consult `outputs/ai-local-model-verification.json` for the actual result, including a timeout if the installed model does not respond within the limit.

The installed `qwen3.5:4b` model completed a browser generation → review → acceptance → reload smoke check with a 180-second configured limit. The measured end-to-end run took about 119 seconds. Its exact source context and output are saved in `outputs/ai-local-model-verification.json`; that run used a synthetic source heading, so it demonstrates actual model integration, not a substantive teaching-quality evaluation. Earlier 60-second attempts timed out without losing work.

Fixture-generated prose proves transport and persistence only. It does not prove model quality, instructional effectiveness or learning gains. This change is locally built; it is not committed, pushed, deployed, globally installed or human-accepted. The older project's document-intake and general curriculum/interaction gaps remain separate from this AI-layer change.

## Later document-intake slice

PDF and Word (.docx) extraction is now implemented outside the AI boundary. `DOCUMENT-INTAKE.md` owns that workflow, page metadata, verification and limits. Other document formats and the wider curriculum/interaction gaps remain separate. The earlier AI-specific evidence above is unchanged.
