# Teaching guidance and worked explanation structure

Accepted user requirements, October 21, 2026. This document owns the requested teaching style and explanation structure for Lumen lessons, study explanations, worked examples and reviewed practice rationales. It refines the existing product briefs and AI09 pedagogical preferences. It records requirements, not an implemented prompt, renderer or runtime guarantee. The later T1-T5 authorization in `PROJECT.md` permits the bounded worked-example extension; the broader implementation hold remains in effect.

## Teach before asking for an answer

Explain the idea and model a complete example before inviting a prediction, intermediate step or teach-back. Do not make a cold attempt the price of receiving instruction. When the learner requests hints, independent practice or assessment mode, respect that choice and the existing disclosure policy.

Show the question together with its explanation. A formula sheet, answer key or list of question families alone does not satisfy a request to teach the techniques. Define unfamiliar terms when they first matter, use plain concrete language, and connect each operation to the thing it counts or establishes.

Use the method that the learner finds clearest for that problem. A drawing, listing, table, slots, chosen positions or ordering argument can be the main method. Do not force one representation across every family or insist on multiple solutions unless the prompt requires them. Explain one useful comparison or check when it resolves confusion.

Under time pressure, lead with the question and the shortest complete worked method. Put scope inventories and optional extensions after the explanation. Compress repetition and the number of examples, not the step that explains where a number came from.

## Required explanation structure

The structure describes content, not a fixed UI or schema. Keep headings compact when a short example can express several parts together.

| Step | Required content |
| --- | --- |
| T1 Question and conditions | State the actual study question or a fresh practice example before solving. Name the given information, requested result and consequential assumptions. Distinguish exact, at least and up to; order, repetition and replacement; movement length/direction; points, intervals and locations. |
| T2 Meaning and intuitive model | Say what one outcome or target claim is. Show a small concrete picture, list, table or slot model when helpful. Explain what each symbol, position or quantity represents before substituting numbers. |
| T3 Method and reason | Identify the operation or argument and why it applies. For counting, explain why the cases cover every outcome exactly once, why choices form stages, or why a complement/overlap is removed. For other subjects, expose the corresponding inference or mechanism. |
| T4 Worked steps | Show each consequential calculation or inference in solvable steps. For every substituted number, state where it came from. Expand a compact expression when its cases, denominator, remaining choices or conditions are not obvious. Give the result with its interpretation or units. |
| T5 Check and participation | Offer a small listing, diagram, reverse calculation or other appropriate check. Then invite one intermediate step or changed-number transfer if useful. A second method is a check, not an automatic extra requirement. A request for justification must still receive an argument, not just arithmetic or a bare sketch. |

## Make mathematical shorthand explainable

For a choose count, explicitly say “choose these k objects or positions from these n available ones.” Identify what is selected and what becomes fixed afterward. Distinguish choosing a group from ordering distinct actions. Explain division as removing duplicate naming orders, rather than presenting a factorial formula without meaning.

Prefer an equivalent smaller choice when it improves clarity. Selecting six one positions among seven is equivalent to selecting the remaining zero position. Show both descriptions before using symmetry. Name the actual remainder, not merely “use the complement.”

Split variable selection sizes into disjoint cases. Show the zero case explicitly when allowed. Separate addition within alternatives from multiplication across stages. Explain why a shared outcome or forbidden pairing is subtracted and how many such outcomes there are.

Do not choose an operation from the words “and” or “or” alone. Check the outcome structure and available continuations. Do not call disjoint cases statistically independent. A shortcut that assumes two unit-step directions must not silently carry over to longer rook slides, diagonal moves or backtracking.

## Reference examples for reviewing the structure

These are generic mathematical examples of the required granularity, not imported learner attempts, assessment items or a claim about a course cutoff.

### G1 Up to two distinct selections from five

**Question:** How many selections contain up to two distinct cheeses from five choices?

“Up to two” allows zero, one or two. Each size is a separate case:

| Case | Meaning | Work |
| --- | --- | --- |
| Zero | Select the empty group | C(5,0)=1 because there is one empty selection |
| One | Select one of five labels | C(5,1)=5/1=5 |
| Two | Select an unordered pair of different labels | C(5,2)=(5×4)/(2×1)=20/2=10 |

For two selections, AB and BA name the same pair. The product 5×4 counts both, so divide by two. No selection has two different sizes at once, so add the cases: 1+5+10=16. A listing of the ten pairs checks the two-selection case. If another stage independently selects toppings with the stated same continuations for each choice, multiply the stage counts afterward.

### G2 Six ones in seven remaining positions

**Question:** How many seven-bit strings have exactly six ones?

Seven positions containing six ones leave exactly one zero. Choose the position of that zero: C(7,1)=7/1=7. Every other position must be one. Equivalently, choose the six one positions: C(7,6)=C(7,1)=7. The seven possible zero locations provide a direct listing check.

If this is the forbidden portion of a larger constrained question, separately explain the total being counted and why these seven objects are exactly the ones to subtract. Do not replace that reasoning with an unexplained number 7.

### G3 Distinct actions versus selected positions

**Question:** Four distinct bits each flip from zero to one once. How many flip orders exist?

There are four choices for the first flip, then three unflipped positions, then two, then one: 4×3×2×1=24. Choosing all four positions with C(4,4)=1 identifies their group but does not count different orders. In an ordinary route with repeated identical R and U moves, choosing the U move positions instead fully specifies the route. Choose the representation that describes the actual outcome.

## Requirement-first explanation for property and proof questions

Accepted user requirements, November 17, 2026, from a graph-theory review sheet. They extend T1-T5 to questions that ask whether an object has a property (bipartite, tree, planar, Eulerian, Hamiltonian, matching, proper coloring) or ask for a definition, witness or proof. They record requirements, not an implemented renderer. The implementation hold in `PROJECT.md` still applies.

**R1 Show the requirement beside the question and the answer.** Put the conditions where the learner can see them while working, not only inside the revealed answer. Use three labeled parts:

| Part | Content |
| --- | --- |
| Must hold | The conditions the property or answer actually needs. |
| Doesn’t matter | Things learners wrongly assume are required (equal group sizes, connectedness, a particular drawing). |
| Kills it | The single obstruction or slip that breaks the answer (an odd cycle, one odd degree, a missing closing edge). |

**R2 Pair every answer with a failure that differs by one change.** Show a graph that works and a graph that fails, built so that exactly one requirement is the visible difference (a path versus the same path with a chord that closes a triangle). A failing example that differs in several ways does not teach which requirement broke.

**R3 End with a verdict that cites the requirement.** “Fails the second Must hold item at edge AC”, not “not bipartite”.

**R4 Separate a test from a witness.** Say whether the property has a clean test (bipartite: no odd cycle; Eulerian: connected with all degrees even; tree: connected with n − 1 edges) or needs a witness or obstruction (Hamiltonian route, planar drawing, minimal coloring). Do not let a degree test stand in for a Hamiltonian question.

**R5 Keep neighboring properties apart.** Include the cases where properties disagree: even degrees but not bipartite (C₅), two odd degrees but bipartite (a path on four vertices), Eulerian but not planar (K₅), planar but not bipartite (a triangle). State the independence explicitly.

**R6 Define the family, then apply every property to it.** When a named family keeps recurring (K<sub>n</sub>, C<sub>n</sub>, K<sub>a,b</sub>, trees, the cube, the wheel, the Petersen graph), give its definition once, then a property-by-property table with a reason for each cell, and a link back to the questions that use it. “Spanning” is defined the same way: it means the subgraph contains every vertex, says nothing about edges, and the Must hold list names the three conditions (only original edges, all vertices, a tree).

**R7 Define terms where they first matter and wherever they recur.** A term gets a short definition on hover, focus or tap in the reading surface, and the same definition in the lesson text. Notation like K<sub>n</sub> gets a hover every time, with the numbers filled in for the specific n. Do not define a term with a wrong simplification: a bare “path” definition must not be shown next to “Eulerian path”, which may repeat vertices.

**R8 Prefer a live checker to a worked answer when the question asks the learner to build something.** For a spanning tree, route, coloring or drawing, a representation where the learner makes the object and a checklist mirroring Must hold turns green or red teaches the requirement directly. Provide an “undo”, a way to see why it failed (the odd cycle, the two pieces after deleting a tree edge, the one cycle after adding an edge), and a lower-bound or obstruction view for minimality claims. This is a proposed representation for a future artifact; today a Markdown lesson gets the same effect through R1-R6 and a short “try this” listing.

**R9 Graded work gate.** While an assignment is open and unsubmitted, an exact assigned homework problem does not receive a full solution, answer or route in a study artifact. Use a sufficiently different example that exercises the same method, and state that the course policy gates the exact problem. Once the learner says the assignment is submitted, a full worked solution of it is ordinary review material and the gate no longer applies; the learner decides when that is, not a due date or a missing receipt. This is the MATH 1400 rule as updated November 17, 2026; check each course’s own policy before transferring it.

**R10 Use the instructor’s wording for each question.** The question heading is the source wording, word for word. A separate “In plain words” line beneath it says what it means. Do not add requirements the source lacks (an example question is not a “show both claims” question, though a complete answer should still justify the example), and do not drop ones it has (“state whether”, “verify”, “does X ≤ Y hold”). Open each answer with a direct reply in the question’s own terms: “No, K₅ is not bipartite”, “χ(W₆) = 3”, “Yes, χ(G) ≤ Δ(G) holds (3 ≤ 3)”. Quote notation as the source writes it (the review writes n for the vertex count) and say when another letter means the same thing.

**R11 Define the working vocabulary of a condition before using it.** For Hall’s condition that means member (a vertex of the chosen subset S), neighbor (a vertex joined to at least one member, counted once) and N(S), then the condition |N(S)| ≥ |S| for every S, why it is necessary (more members than partners) and why it is enough (Hall’s theorem), with a one-change pass and fail pair.

**R12 Maximum and minimum questions have two halves.** Exhibit an object that reaches the number, then show nothing does better. List the matching bound for each kind of question (matching and cover, coloring clique and odd-cycle bounds, edge coloring from Δ, planar edge bounds), and say when a bound needs a hypothesis such as bipartite.

Review gates, in addition to G4-G8:

6. **G9** Must hold, Doesn’t matter and Kills it appear with the question and stay visible while the answer is open.
7. **G10** Each pass and fail example differs by one stated change, and the verdict names the failed requirement.
8. **G11** Defined terms and family notation have definitions that survive the neighboring term: no definition is correct alone and wrong beside another.
9. **G12** Any interactive checker was run on both a passing and a failing input before use, and the odd-cycle, two-piece and one-cycle witnesses were checked against a hand-worked case.
10. **G13** Each heading matches the source wording, and each answer’s first sentence replies to that wording directly.

Reader limits for this section: the folder reader renders Markdown, so the interactive checkers and hover glossary cannot ship as lessons today. A lesson file carries R1-R6 and a static family table. The hover glossary and live checkers are a candidate for the artifact workbench in the course-graph roadmap, not an implemented feature.

## Sources and scope

Ground a course lesson in the selected current source revisions, slide/page references, class records and applicable course resource policy. Keep confirmed source material, prior-work exposure, a peer's estimate, planned coverage and inferred transfer questions distinct. A question bank covers families and variations; it is not a prediction of an assessment's exact questions.

Use fresh examples for private study when needed. Follow the course-specific boundary for collected work and the learner's stated tutoring mode. An explicit request to save this guidance does not authorize submitting coursework, importing real learner files, sending model context or modifying an active assessment.

## Evidence and acceptance

Reading a worked answer, seeing a hint, accepting generated content or following along does not establish independent mastery. Preserve Lumen's existing assisted/disclosed versus independent evidence distinction and feedback-deferred assessment restrictions. This teaching guidance does not reopen those product contracts.

Review a representative explanation against these five gates:

1. **G4** The question, conditions and meaning of an outcome or claim appear before the worked answer.
2. **G5** Each consequential symbol and number has a stated meaning or derivation; variable-size cases and empty selections are explicit when relevant.
3. **G6** The chosen method is explained in plain language, including why it counts or establishes the result correctly.
4. **G7** The learner receives a complete model before optional participation; one clear main method suffices unless the task asks for more.
5. **G8** Source and scope labels are accurate, and displayed explanations are not recorded as independent learning evidence.

These are content-review examples and acceptance requirements. No automated teaching-quality validator or application preference was added by saving them.
