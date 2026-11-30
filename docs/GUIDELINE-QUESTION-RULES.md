# Guideline questions and public-bank absorption

October 26, 2026. Operational content rules extending [question generation](QUESTION-GENERATION-RULES.md). These govern authoring and review using the existing Lumen fields and an accompanying review ledger. They do not implement a guideline registry, automatic update monitoring or new scoring.

## G1 Authority and source roles

A question bank supplies candidate items, not automatic clinical authority. Keep these roles distinct: clinical recommendation, education standard, examination blueprint, law, adopted local protocol, device instructions and item publisher. An official sample can illustrate format without establishing a universal clinical key. National guidance does not by itself authorize a Virginia EMT intervention.

For a clinical key, locate the primary recommendation and read its conditions and exceptions. Compare every alternative, including the strongest competitor. An excerpt that merely contains a topic word is insufficient. Hashes and exact excerpt bindings establish source identity, not semantic correctness. Agent source review must remain identified as agent review, without instructor, clinician or learner attestation.

## G2 Recommendation-specific record

For each item, preserve:

| Field | Required evidence |
| --- | --- |
| Identity | Issuer, document title, edition/release, primary URL, retrieval date and precise section/table/recommendation locator |
| Applicability | Age group, setting, responder level, findings, timing, exclusions, exceptions and the question's requested action |
| Wording | Whether the action is recommended, reasonable, optional, unsupported or harmful; record class/level of evidence when available, otherwise say not specified |
| Local authority | Jurisdiction, effective legal text, agency protocol version/adoption and OMD direction when needed; unknown adoption stays unknown |
| Review | Key origin, source role, reviewer/date, alternative-by-alternative reasoning, numeric/unit check, conflict disposition and linked item revision |
| Use | Rights/source-use status, copied versus newly authored wording, source-family links and compatible scoring rule |

Keep release, retrieval, legal effective date and agency adoption separate. Newer publication does not prove local adoption. Do not turn a conditional or permissive recommendation into an unconditional requirement.

Lumen currently stores provenance, currency, source links and review fingerprints. Additional recommendation metadata belongs in a private sidecar ledger and source/review notes until a schema change is separately designed and authorized. A review card must explicitly identify authored paraphrases. Binding a paraphrase to an item is not binding the item directly to the original guideline. Preserve the external locator and inspect the primary page during review.

## G3 Authoring and explanations

Write a fresh scenario for one defined decision. State enough conditions for one defensible answer and remove clues from collection titles, hints and option length. Vary answer position. Do not invent missing patient facts or medication authority to rescue a weak key.

Explain the decisive findings, why the recommendation applies, each wrong option's specific error, and the change in conditions that would make the strongest competing branch appropriate. For calculations, show quantities, units, method and a reverse/unit check. For clinical actions, distinguish recognition, immediate care, escalation and definitive treatment. A short rationale can be complete without repeating the full algorithm.

Current clinical guidance, historical textbook answers and instructor grading expectations may differ. Preserve each claim with its source. Keep unresolved items blocked; create a clearly labeled new derivative when a sound correction is possible. Never silently replace an old key or rewrite frozen attempts.

## G4 Scoring and genre gates

| Genre | Absorption gate |
| --- | --- |
| Single choice | One answer is defensible under the stated conditions; no overlapping alternatives |
| Multiple response | Confirm whether scoring is all required, any one accepted, partial credit or penalties; do not coerce OR acceptance into Lumen's exact-set scoring |
| Ordering/build list | Establish whether several orders are valid, actions occur in parallel or timing changes with condition |
| Numeric/dose | Confirm units, concentration, route, weight basis, rounding, allowable range, contraindications and local authority; hold unresolved differences |
| Written/case | Provide a rubric accepting equivalent supported reasoning; no exact-text or automatic clinical approval |
| Image/audio/ECG | Confirm media fidelity, rights, accessible alternative and whether the alternative discloses the answer |
| Physical/communication skills | Knowledge questions cannot establish observed technique, teamwork or patient-care competence |
| CS/math/language | Use the relevant language/version, conventions, course methods and exact-output or rubric contract; clinical authority rules do not substitute for subject-specific validation |

Record the source's scoring semantics before adapting the display. If the existing engine cannot express them faithfully, keep a blocked original or author a transparently different question. Mechanical import validation is not a clinical review.

## G5 Admission and update rules

Use stages: discovered → provenance captured → extracted/aligned → semantic review → runnable or held. Hold reasons should distinguish missing evidence, ambiguity, outdated guidance, transcription error, scope conflict and unsupported scoring. Public access is not public-domain status; retain rights information and distinguish private study from redistribution.

On a guideline change, use the recommendation locator to find affected items and derivatives. Recheck the whole decision and alternatives, then create a new item revision and source review. Do not automatically change earlier performance evidence. Recalculate whether the skill demand is still comparable. Agent review fingerprints detect certain edits; they do not monitor websites, prove currency or comprehensively invalidate every printed-key edit.

Check arithmetic and units even in primary publications. The live 2024 first-aid hypoglycemia background contains a potentially inconsistent mg/dL/mmol/L pairing. This is a reason to hold a conversion question pending resolution, not a confirmed publisher erratum or grounds to discard the separate swallowing recommendation.

Imported content, viewed rationales and synthetic tests create no independent learner mastery. Keep answers and answer-revealing source access deferred in test mode. Related variants should not be counted as independent coverage merely because wording differs.

## G6 Public sources checked

These are bounded page inspections on October 26, 2026, not a clinical audit of each provider's bank.

| Source | Useful role | Admission decision |
| --- | --- | --- |
| [NREMT EMR/EMT resources](https://nremt.org/Pages/Examinations/EMR-and-EMT-Certification-Examinations) and [EMT sample packet](https://nremt.org/getmedia/e9aef682-a401-4d47-a6d9-586580b25d02/emt_sample_packet_final-11-25-2024) | Official public format examples | Prefer for format literacy; do not infer a full current calibrated bank or an absent official key |
| [North Carolina OEMS item-development samples](https://oems.nc.gov/how-are-the-north-carolina-office-of-ems-state-credentialing-examination-items-questions-developed/) | Public agency examples across several provider levels | Filter scope and review every clinical key. Its multiple-answer example accepts any one of several alternatives, which differs from select-all exact-set scoring. No medication sample was imported |
| [SmartMedic](https://smartmedic.com/) | Public independent practice candidates | The sampled landing question lacked recommendation-level/version support; no bulk admission |
| [FreeEMTTest](https://freeemttest.org/) | Advertises free practice and explanations | Quality/verification claims remain provider claims; underlying keys were not audited or imported |
| [Fisdap study tools](https://www.fisdap.net/study-tools) | Product information and possible separately authorized access | Public marketing is not an exportable public bank. No purchase, account change or secure exam extraction |

Do not use untraceable answer-dump pages as key authority. Original questions built from a checked guideline often cost less review time than repairing a bank item with missing context.

## G7 Useful next considerations

| ID | Priority | Consideration and boundary |
| --- | --- | --- |
| O6 | First | Repair held outdated families using fresh recommendation-specific questions, especially seizure urgency and infant techniques. Preserve the original hold and link the derivative when that mapping is explicit |
| O7 | First | Use actual independent wrong-answer patterns to choose the next set. More bank volume alone does not improve coverage or learning |
| O8 | Later | Add a recommendation-to-item index and update queue after its ownership and revision behavior are specified. This pass supplies operational rules, not automated monitoring |
| O9 | Later | Get independent clinical review for disputed or high-consequence medication/protocol questions; a self-reviewed agent batch is not clinical endorsement |
| O10 | Later | Trial unfamiliar formats with a small supported sample before scaling. Verify scoring, accessibility and delayed feedback first |

## Primary references for this pilot

[AHA 2025 adult BLS](https://cpr.heart.org/en/resuscitation-science/cpr-and-ecc-guidelines/adult-basic-life-support), [AHA/AAP 2025 pediatric BLS](https://cpr.heart.org/en/resuscitation-science/cpr-and-ecc-guidelines/pediatric-basic-life-support), [AHA/AAP 2025 neonatal resuscitation](https://cpr.heart.org/en/resuscitation-science/cpr-and-ecc-guidelines/neonatal-resuscitation), [AHA/Red Cross 2024 first aid](https://cpr.heart.org/en/resuscitation-science/2024-first-aid-guidelines), [Virginia 12VAC5-31-1050](https://law.lis.virginia.gov/admincode/title12/agency5/chapter31/section1050/), and [CDC TB infection control](https://www.cdc.gov/tb-healthcare-settings/hcp/infection-control/). The private per-item ledger supplies exact locators. No affiliated agency protocol was supplied.

## Applied repair batch

[Set 2 delivery and repair map](GUIDELINE-REPAIRS-SET2-2026-10-26.md) records twelve additional original questions, explicit held-item relationships and software/desktop evidence. Narrow replacements do not resolve or unblock whole original items.

## D13 Current EMT format priority, October 26, 2026

User correction: written responses are low priority; drag-and-drop is higher priority. This supersedes the earlier O13 recommendation to prioritize expanding written rubrics. Retain existing written material as optional teaching/course support, without deleting it or treating it as an NREMT examination format.

The [official EMT examination specifications](https://nremt.org/getmedia/4cb170ab-35fa-4ec0-a76c-634847005bc4/EMT-Test-Plan_Public), Item Types on printed pages 5–6, enumerate multiple choice, multiple response, options table, build list and drag-and-drop. They do not include essay/free-text response. The [EMR/EMT examination page](https://www.nremt.org/Pages/Examinations/EMR-and-EMT-Certification-Examinations) distinguishes build-list ordering from drag-and-drop category/classification placement. Checked October 26, 2026. These are EMT sources, not inferred AEMT/paramedic format rules.

| ID | Priority | Current direction and acceptance boundary |
| --- | --- | --- |
| D14 | First | Guideline-backed drag-and-drop classification. Establish explicit category definitions and unique placement for every token; explain each wrong placement after checking. Do not force overlapping symptoms into mutually exclusive diagnoses |
| D15 | Next | Build-list sequencing and options-table practice. Only demand one exact sequence when the source supports it; do not impose a single order on parallel care or omit consequential branch conditions |
| D16 | Ongoing | Continue sound MC/MR practice and content-domain coverage. Added format practice must not crowd out clinical reasoning. Do not invent official proportions for the different item formats |
| D17 | Low | New written-response rubrics, optional teaching only unless the course specifically needs them |

**F18 Existing implementation gap:** `src/assessment.ts` defines `ordering` and `build-list` as exact sequences. `src/emt.ts` labels `ordering` as “Drag-and-drop ordering,” and `src/QuizRunner.tsx` asks learners to put every step in order. This does not establish support for the NREMT category-sorting interaction. Options tables provide classification practice but are not evidence of a matching drag-and-drop renderer. Implementation and its backup/scoring contract need a bounded change; this priority correction does not claim it is delivered.

**O16 Account for the next batch:** use official public samples to check category mechanics, token reuse and unplaced-token rules; derive clinical keys from the relevant guideline. Test full-credit/incorrect outcomes, save/resume, deferred feedback, backup restoration, keyboard and touch alternatives. The EMT specifications state no partial credit; component explanations may teach the mistake without awarding a partial exam score. No unsupported answer-category mapping should become runnable just to fill a format quota.

Documentation-only priority update. No question, app source, schema, learner record or preference changed in this correction.

## Assessment scope and reusable intake owner

[Assessment-targeted preparation and long-term intake](ASSESSMENT-INTAKE-STANDARDS.md) owns the saved cross-subject rule: verify target content, formats and scoring before scaling practice; keep optional writing separate. Category sorting implementation and this batch are recorded in [delivery](CATEGORY-SORT-2026-10-26.md). The earlier F18 gap is historical; current verification belongs to that delivery record.
