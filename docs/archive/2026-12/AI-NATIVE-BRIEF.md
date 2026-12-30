# Make Lumen AI-native without making learning dependent on AI

Lumen should be designed from the beginning as an AI-capable learning environment, while remaining useful, inspectable and learner-owned without any AI provider.

Do not treat AI as a chatbot bolted onto the side of the application.

AI should be capable of participating throughout the learning system where it adds genuine value:

**source understanding → course construction → lesson design → explanation → questioning → practice generation → hinting → feedback → synthesis → review → adaptation → knowledge organization**

But AI must not become the authoritative source for:

- deterministic grading;
- historical learner evidence;
- mastery state;
- review history;
- file ownership;
- source provenance;
- assessment submission;
- scheduling rules;
- or learner-authored work.

The learner owns the educational system. Models are interchangeable capabilities inside it.

---

# Support local, remote and hybrid AI

Design a provider-independent model layer.

Lumen should be capable of working with:

### No AI

Every essential learning workflow remains usable.

### Local AI

Models running entirely on the learner's machine or local network.

Potential capabilities may include:

- local language models;
- local embeddings;
- local rerankers;
- local OCR/document understanding where available;
- local speech recognition;
- local text-to-speech;
- local vision models;
- local code models;
- local image understanding;
- local multimodal models.

Do not architect the application around one specific local runtime.

Use a provider/capability abstraction so compatible local model servers and future runtimes can be added without redesigning the learning system.

### Cloud AI

Allow explicitly configured external providers where the learner wants greater capability.

Credentials remain outside portable learning data where appropriate.

Never silently transmit learner material.

### Hybrid AI

Allow different capabilities to use different providers.

For example:

**local embeddings  
+ local source search  
+ local speech recognition  
+ larger remote model for difficult explanation  
+ deterministic local grader  
+ local review scheduler**

The learner should not have to choose one global "AI provider" for everything.

---

# Model capabilities, not model brands

Lumen should request capabilities rather than assume that every model can do every task.

Represent useful capabilities such as:

- text generation;
- structured generation;
- long-context reasoning;
- embedding;
- reranking;
- vision;
- document understanding;
- image generation;
- speech recognition;
- text-to-speech;
- code reasoning;
- tool use;
- mathematical reasoning;
- low-latency tutoring;
- offline execution.

Providers and models advertise what they support.

A learning activity requests what it needs.

Example:

A source-search operation might require:

**embedding + retrieval**

A diagram explanation might require:

**vision + text generation**

A live pronunciation activity might require:

**speech recognition + pronunciation evaluation**

A course-building operation might benefit from:

**long context + structured output + retrieval**

A basic flashcard session requires:

**no AI at all**

This prevents the product architecture from being coupled to whichever model happens to be fashionable today.

---

# Add intelligent model routing

Where several models are available, Lumen may select among them according to:

- privacy;
- task complexity;
- latency;
- context length;
- modality;
- learner preference;
- cost;
- offline availability;
- quality requirements;
- structured-output reliability.

Allow policies such as:

**Local only**

Never send learning data outside the machine.

**Prefer local**

Use local models unless the learner explicitly approves escalation.

**Balanced**

Use local models for ordinary work and stronger configured models for difficult requests.

**Best available**

Prefer capability where the learner has explicitly permitted the corresponding provider.

**Ask before external**

Show what would leave the machine before using a remote model.

The learner should be able to understand why a particular provider is being used.

---

# Make AI context visible

Before consequential AI operations, make relevant context inspectable.

The learner should be able to see what Lumen intends to provide, such as:

- selected passage;
- surrounding text;
- relevant notes;
- learning objective;
- previous attempts;
- current question;
- requested action.

Avoid sending entire courses, vaults or folders when a small relevant context is sufficient.

Use retrieval and context selection deliberately.

Provide controls such as:

**Use this passage only**

**Include my notes**

**Include previous mistakes**

**Include related sources**

**Do not use personal notes**

**Local processing only**

Privacy should be an interaction model, not merely a privacy-policy paragraph.

---

# Make AI output durable when useful

AI output should not disappear into chat history.

Useful output can become:

- explanation;
- note;
- flashcard;
- question;
- worked example;
- diagram;
- lesson activity;
- comparison;
- study guide;
- course objective;
- glossary entry;
- source summary;
- practice set;
- project scaffold.

Preserve:

- source relationships;
- model/provider metadata;
- generation time;
- prompt/action type where appropriate;
- learner edits;
- review state.

AI output becomes learner-owned material once accepted.

---

# Distinguish generation from acceptance

Generated educational material should have lifecycle states such as:

**generated draft  
reviewed  
accepted  
learner edited  
superseded  
rejected**

Do not make freshly generated questions indistinguishable from trusted material.

For high-consequence assessment, require stronger review than for casual practice.

The system should be able to prefer reviewed material when constructing important assessments.

---

# Let AI help construct courses from existing material

AI should function partly as a curriculum compiler.

When the learner asks:

**"Help me learn this class."**

Lumen should first inspect authorized material.

Possible process:

1. inventory sources;
2. identify syllabus structure where present;
3. identify explicit instructor priorities;
4. discover existing learner notes;
5. discover existing cards/questions;
6. identify concepts;
7. identify prerequisites;
8. map relationships;
9. identify gaps;
10. propose learning objectives;
11. select learning treatments;
12. reuse good existing material;
13. create missing material;
14. assemble a course;
15. expose the result for learner revision.

Do not begin by generating a generic textbook about the subject.

---

# Let AI choose among learning treatments

Do not assume every objective needs an explanation followed by questions.

For each objective, determine what intellectual operation the learner needs to perform.

Possible treatments include:

- original reading;
- guided reading;
- explanation;
- analogy;
- visualization;
- worked example;
- partial worked example;
- interactive manipulation;
- prediction;
- retrieval;
- classification;
- comparison;
- sequencing;
- estimation;
- calculation;
- proof;
- derivation;
- debugging;
- code execution;
- simulation;
- source analysis;
- argument construction;
- evidence selection;
- timeline construction;
- map interpretation;
- diagram labeling;
- case analysis;
- oral explanation;
- pronunciation;
- listening comprehension;
- drawing;
- modeling;
- project work;
- research;
- writing;
- teach-back;
- assessment;
- spaced retrieval.

AI can recommend treatments, but implemented activities must have real interaction and persistence contracts.

---

# Stay open to fundamentally different forms of learning

Do not design Lumen around a fixed inventory of "flashcard, multiple choice, lesson."

Build a general learning-activity architecture capable of accommodating new interaction types over time.

Possible families include:

## Retrieval learning

- flashcards;
- typed recall;
- image recall;
- reverse recall;
- cloze;
- free recall;
- spaced retrieval;
- cumulative recall.

## Problem solving

- numerical problems;
- symbolic mathematics;
- derivations;
- proofs;
- word problems;
- estimation;
- optimization;
- multi-step reasoning.

## Visual learning

- diagrams;
- labeling;
- spatial manipulation;
- graphs;
- geometric construction;
- maps;
- process diagrams;
- timelines;
- concept maps.

## Simulation

Allow learners to manipulate systems.

Examples:

- physics variables;
- chemical relationships where safely modeled;
- economic systems;
- probability;
- population models;
- algorithms;
- political/institutional models;
- circuits;
- statistics.

A simulation should expose relationships the learner can investigate, not merely animate an explanation.

## Programming

Possible activities:

- predict output;
- trace execution;
- complete code;
- debug;
- refactor;
- implement;
- test;
- explain code;
- compare approaches;
- inspect program state.

Use safe execution environments when execution is supported.

## Writing and argument

Possible activities:

- thesis construction;
- evidence selection;
- outline building;
- counterargument;
- paragraph revision;
- source integration;
- comparative analysis;
- document-based questions;
- essay planning.

AI feedback remains advisory unless a human settles subjective assessment.

## Reading

Possible activities:

- close reading;
- annotation;
- argument extraction;
- evidence identification;
- definitions;
- contextual explanation;
- comparison across passages;
- author-position mapping.

## Language learning

Possible activities:

- listening;
- pronunciation;
- transcription;
- vocabulary retrieval;
- grammar production;
- contextual dialogue;
- translation;
- sentence construction;
- reading comprehension.

## Oral learning

Where speech capability exists:

- spoken recall;
- oral exam simulation;
- teach-back;
- pronunciation;
- presentation rehearsal;
- Socratic questioning.

Preserve transcripts where the learner wants them.

## Inquiry learning

Present a phenomenon or question before the explanation.

Allow:

**observe → hypothesize → test → revise → explain**

This can be especially valuable in science, mathematics and data-oriented subjects.

## Case-based learning

Present realistic cases requiring learners to determine:

- relevant information;
- competing explanations;
- decisions;
- evidence;
- consequences.

Useful for law, medicine-oriented study, politics, economics, business and other applied fields where appropriate.

## Project-based learning

A learning objective may be best demonstrated through producing something.

Examples:

- program;
- essay;
- research memo;
- model;
- presentation;
- data analysis;
- design;
- experiment plan.

Allow projects to have milestones, sources, artifacts, feedback and reflection.

## Teach-back

Ask the learner to explain the concept.

AI may:

- ask follow-up questions;
- identify omitted components;
- test apparent understanding;
- request examples;
- request counterexamples.

Do not convert fluent language automatically into demonstrated mastery.

---

# Support multimodal learning

Do not assume text is the universal medium.

Where capabilities and source material permit, allow learning involving:

- text;
- images;
- diagrams;
- handwriting;
- mathematical notation;
- code;
- audio;
- speech;
- video;
- slides;
- tables;
- charts;
- spatial layouts.

Examples:

A learner can point at part of a diagram and ask:

**"Why does this move?"**

A learner can select an equation symbol and ask:

**"What does this represent here?"**

A learner can speak an explanation and receive follow-up questions.

A learner can inspect a chart and predict what changing a variable should do.

A learner can pause a lecture transcript and turn the relevant section into practice.

Use multimodality where it improves understanding, not merely because a model supports it.

---

# AI-generated interactive learning should produce real software objects

A powerful model may determine that the best treatment is an interactive activity.

Do not respond with prose describing what the interaction could be.

Where the activity system supports it, allow AI to instantiate safe declarative learning objects from approved primitives.

For example:

```text
type: parameter_exploration
objective: supply_and_demand_shift
controls:
  - demand
  - supply
visualization:
  - equilibrium_graph
questions:
  - prediction
  - explanation
```

Or:

```text
type: argument_map
objective: evaluate_author_claim
nodes:
  - claim
  - evidence
  - assumption
  - counterargument
```

Generated activities must conform to validated schemas.

Do not permit arbitrary generated executable code to become trusted application code.

---

# Create a learning primitive registry

The system should know which learning primitives are actually implemented.

Each primitive should declare capabilities such as:

- learner input type;
- deterministic grading support;
- AI feedback support;
- accessibility fallback;
- persisted state;
- source linkage;
- mobile support;
- export representation;
- required runtime capabilities.

AI course generation must choose from the actual available registry.

Never generate an activity the runtime cannot execute.

---

# Allow capabilities to grow over time

Design extension boundaries so future learning primitives can be added without rebuilding the entire course system.

For example:

Today:

- flashcards;
- MCQ;
- typed answer;
- sorting;
- diagrams;
- code trace.

Later:

- circuit simulation;
- interactive molecular visualization;
- music notation;
- geographic map exploration;
- virtual laboratory;
- advanced proof checking.

Courses should degrade gracefully if an optional capability is unavailable.

---

# Consider AI-generated micro-tools

When existing primitives are insufficient, Lumen may eventually support safe temporary learning tools generated for a particular lesson.

Examples:

- interactive graph;
- probability simulator;
- timeline explorer;
- conjugation trainer;
- binary-search visualizer;
- supply/demand sandbox.

Keep this distinct from unrestricted model-generated application code.

Use a constrained sandbox and declarative interfaces.

Persist the educational artifact when useful.

---

# Use AI as a Socratic tutor when appropriate

AI tutoring should not default to answer generation.

Possible tutoring actions include:

- ask what the learner already knows;
- request a prediction;
- request justification;
- isolate a subproblem;
- ask for supporting evidence;
- offer a hint;
- expose an intermediate representation;
- present a counterexample;
- ask the learner to compare cases;
- ask them to explain the concept back;
- challenge an unsupported claim.

The tutoring policy should understand whether the learner is:

**learning  
practicing  
being assessed  
reviewing  
researching**

During assessment, disclosure rules must become stricter.

---

# Allow multiple tutoring styles

Different learners and contexts may need different instructional behavior.

Offer pedagogical preferences rather than fictional AI personalities.

Examples:

### Guided

Frequent hints and scaffolding.

### Socratic

Primarily questions and prompts.

### Concise

Minimal intervention.

### Worked

More examples and explicit reasoning.

### Challenge

Less assistance and harder transfer.

### Exam

Restricted hints and realistic testing conditions.

These alter instructional policy, not model identity.

Do not build a cast of fake teachers as the primary interface.

---

# Adapt to evidence, not engagement

AI may adapt:

- difficulty;
- amount of scaffolding;
- practice selection;
- explanation depth;
- representation;
- sequencing;
- review timing.

Adaptation should use actual learning evidence.

Do not optimize for:

- time in app;
- number of interactions;
- streak preservation;
- chat length.

The objective is improved learning and learner agency.

---

# Separate the learner model from the AI model

Lumen should maintain its own inspectable learner state.

The learner model can include evidence such as:

- material encountered;
- attempts;
- correct responses;
- incorrect responses;
- hints used;
- confidence;
- latency where meaningful;
- retained retrievals;
- prerequisite relationships;
- source exposure;
- assessment results.

AI may interpret this evidence.

AI does not own it.

Replacing the AI provider must not erase the learner model.

---

# Let the learner inspect adaptation

Expose explanations such as:

**This problem was selected because you missed two prerequisite questions.**

**This lesson includes a visual example because your previous symbolic attempts were unsuccessful.**

**This card returned because its review interval expired.**

**This reading is recommended because tomorrow's topic lists it as a prerequisite.**

Allow recommendations to be dismissed or overridden.

---

# Add a personal AI learning memory without creating an opaque profile

The system may retain useful educational context such as:

- learner-created terminology;
- preferred notation;
- course conventions;
- recurring sources;
- instructional preferences;
- previously accepted explanations;
- known accommodations or interface preferences when explicitly configured.

Keep these inspectable and editable.

Do not create hidden psychological profiles.

Do not infer sensitive personal characteristics unnecessarily.

---

# Make local AI especially powerful for private learning material

Lumen should take advantage of local execution where available.

Local models can make it practical to work with:

- personal notes;
- unpublished writing;
- private course material;
- local PDFs;
- source libraries;
- old assignments;
- long-term learning history;

without sending them to a third party.

The product should make this privacy advantage understandable.

A learner might choose:

**Keep all source indexing local.**

Then selectively allow:

**Send only this selected passage to the configured remote model for a stronger explanation.**

This hybrid workflow should be a first-class design goal.

---

# Make indexing and retrieval provider-independent

The learner's knowledge index should not become unusable because one AI provider disappears.

Preserve:

- extracted source text;
- chunks/passages;
- metadata;
- relationships;
- indexes where portable;
- source identifiers;
- learner annotations.

Embeddings may be regenerated when model families change.

Do not use opaque provider-hosted vector stores as the sole copy of the learner's knowledge structure.

---

# Build a semantic learning layer over the filesystem

External files are not merely documents.

Lumen can gradually derive relationships such as:

```text
source
↓
passage
↓
concept
↓
objective
↓
lesson
↓
question
↓
attempt
↓
mistake
↓
review
```

And horizontally:

```text
concept ↔ concept
source ↔ source
note ↔ source
question ↔ objective
course ↔ prerequisite
```

This semantic layer remains separate from the underlying files.

Original files stay original.

---

# Let AI discover reusable prior work

Before generating anything substantial, search authorized learner material.

When a learner asks:

**"Teach me constructivism."**

Lumen might discover:

- textbook chapter;
- lecture slides;
- existing handwritten/transcribed notes;
- old flashcards;
- previous essay;
- syllabus objective;
- missed exam question.

The system could then say:

**You already have useful material for most of this objective. I found four relevant sources and two existing study sets. The major uncovered area is norm cascades.**

Then build from that.

Reuse should be preferred over unnecessary generation.

---

# Allow AI to find gaps

AI can be especially useful for examining the learner's existing material and asking:

- Which objective has no explanation?
- Which concept has no practice?
- Which prerequisite is assumed but never taught?
- Which reading has never been used?
- Which exam objective has little evidence?
- Which concept appears repeatedly in lecture notes but nowhere in practice?
- Which questions all test recognition but never production?
- Which material has not been reviewed after delay?
- Which source has changed since dependent material was created?

Present these as recommendations with evidence.

---

# Support AI-assisted curriculum critique

Allow Lumen to examine a course and identify issues such as:

- excessive passive reading;
- repeated question format;
- missing prerequisite;
- no transfer practice;
- no cumulative assessment;
- no delayed retrieval;
- unsupported difficulty jump;
- duplicate explanations;
- objectives unsupported by source material.

Do not automatically rewrite the course.

Allow the learner to inspect and accept suggested changes.

---

# Let AI improve existing material instead of constantly replacing it

Useful actions include:

**Make this explanation more intuitive**

**Give me another example**

**Turn this into retrieval practice**

**Create a harder version**

**Add a visual representation**

**Find supporting evidence**

**Create a counterexample**

**Make this appropriate for exam practice**

**Convert these notes into structured objectives**

**Find gaps in this lesson**

**Compare this explanation with the textbook**

These operations should transform or extend durable objects while preserving previous versions where important.

---

# Support learning paths that emerge dynamically

Not every learning path needs to be pre-authored.

A learner may begin with a question.

Lumen can:

1. determine relevant sources;
2. determine prerequisite concepts;
3. assess what the learner already knows where appropriate;
4. construct a short learning path;
5. teach;
6. practice;
7. reassess;
8. retain useful resulting material.

This can coexist with carefully authored fixed courses.

---

# Support microlearning and deep learning equally

Some tasks should take two minutes.

Others may take several hours across multiple sessions.

Examples:

### Micro

**Remind me what opportunity cost means.**

### Medium

**Teach me this week's calculus topic.**

### Deep

**Prepare me for the final using the syllabus, textbook, lectures, study guide and everything I have practiced this semester.**

The architecture should handle all three without creating separate applications.

---

# Allow learning to begin anywhere

Entry points may include:

- a course;
- a source;
- a selected passage;
- a question;
- a failed problem;
- a flashcard;
- a concept;
- a search result;
- an external file;
- a note;
- a syllabus objective;
- an upcoming assessment;
- a spoken question.

The system should be capable of constructing the appropriate learning context from that starting point.

---

# Consider continuous course evolution

A course should not necessarily be frozen when initially generated.

As the learner adds:

- new lecture slides;
- new chapters;
- new notes;
- returned assignments;
- instructor study guides;
- new practice evidence;

Lumen can identify consequences.

Examples:

**A new lecture appears to introduce two objectives not currently represented in the course.**

**The professor's study guide emphasizes three topics currently receiving little practice.**

**A newly returned exam reveals a prerequisite weakness.**

Offer explicit updates rather than silently rebuilding the course.

---

# Use returned work as learning evidence

Where the learner imports marked assignments, quizzes or instructor feedback, allow Lumen to connect them with the learner model.

Potentially identify:

- objective;
- question;
- learner response;
- instructor mark;
- instructor feedback;
- related source;
- follow-up practice.

Human grading remains authoritative where present.

AI extraction must remain reviewable.

---

# Support learning from the web without making the web the owner

Where web research is explicitly enabled, allow external sources to supplement learner material.

Preserve:

- URL;
- title;
- author where known;
- retrieval date;
- quoted/derived passages;
- citation relationship.

Prefer durable source records over transient search results.

Clearly distinguish:

**learner-owned source**

**external web source**

**AI-generated explanation**

**learner-authored note**

---

# Consider collaborative learning later without requiring it

The architecture should not prevent future workflows such as:

- shared study sets;
- collaborative notes;
- peer review;
- instructor-provided course material;
- shared question banks;
- study-group practice.

But the core product must remain excellent for a single learner using local data.

Do not introduce mandatory accounts or cloud collaboration merely to prepare for this possibility.

---

# Make the system extensible to specialized learning engines

Some subjects benefit from specialized engines more than general AI.

Potential future integrations include:

- symbolic mathematics;
- theorem/proof checking;
- code execution;
- static analysis;
- unit conversion;
- graphing;
- statistics;
- spaced-repetition schedulers;
- pronunciation scoring;
- music notation;
- map/geographic tools;
- chemistry visualization;
- circuit simulation.

Lumen should orchestrate these alongside AI rather than asking a language model to approximate every capability.

Use the strongest available authority for the task.

---

# Use deterministic tools whenever they are better than AI

Examples:

Arithmetic should use a calculator/runtime.

Code should use an actual execution environment where safe.

Spaced repetition should use an explicit scheduler.

Unit answers should use unit-aware comparison.

Graph values should come from the underlying function.

Dates should come from structured data.

AI should explain these results rather than fabricate them.

---

# Allow compound learning experiences

The most interesting learning activities may combine several systems.

Example calculus lesson:

**read objective  
→ predict graph  
→ manipulate function  
→ derive relationship  
→ calculate answer  
→ deterministic check  
→ AI explanation of error  
→ similar problem  
→ harder transfer problem  
→ delayed review**

Example politics lesson:

**read source  
→ annotate claim  
→ classify evidence  
→ compare authors  
→ construct argument map  
→ AI challenges unsupported inference  
→ write response  
→ advisory rubric feedback  
→ save revision  
→ later retrieval of key concepts**

Example programming lesson:

**predict output  
→ execute code  
→ inspect trace  
→ identify bug  
→ modify program  
→ run tests  
→ explain why repair works  
→ later solve a related problem**

This is more powerful than reducing every subject to generated text plus multiple-choice questions.

---

# Build toward a learning operating system

Lumen's long-term conceptual model should be broader than "course app."

It is a personal learning operating system connecting:

**FILES**

what the learner owns

↓

**SOURCES**

what those files mean

↓

**KNOWLEDGE**

concepts and relationships

↓

**CURRICULUM**

what the learner is trying to learn

↓

**TEACHING**

how each concept should be encountered

↓

**ACTIVITY**

what the learner actually does

↓

**EVIDENCE**

what happened

↓

**ADAPTATION**

what should happen next

↓

**RETENTION**

what must return later

↓

**KNOWLEDGE LIBRARY**

what remains useful years afterward

AI can help connect every layer.

AI must not become the only layer.

---

# Final AI design principles

### AI should increase possibility

It should enable learning interactions that would otherwise be impractical to author.

### AI should reduce duplication

It should discover and reuse material before generating replacements.

### AI should remain replaceable

Changing models should not destroy the learner's environment.

### AI should understand context

It should operate on the relevant objective, source and learner state.

### AI should remain inspectable

The learner should know what information was used and what was generated.

### AI should respect provenance

Generated claims must remain distinct from original sources.

### AI should use tools

Do not ask a language model to pretend to calculate, execute, schedule or verify when deterministic systems exist.

### AI should adapt teaching, not manipulate engagement

Optimize for understanding, capability and retention.

### AI should work locally whenever practical

Private local learning material should not require cloud processing.

### AI should permit escalation

A local-first architecture should still allow stronger external models when explicitly wanted.

### AI should never be required for ownership

The learner can still open, read, study, search, export and recover their material without a functioning AI provider.

---

# Final possibility test

For every new capability, ask:

**Could this enable a genuinely different way of learning?**

If yes, determine whether the existing learning primitives can express it.

If not, determine whether the primitive system should be extended.

Do not restrict future learning simply because today's interface has only cards, questions and lessons.

At the same time, do not accumulate speculative buttons.

A new capability should become visible when there is a functioning learner workflow behind it.

Lumen should remain open-ended in capability while concrete and reliable in implementation.