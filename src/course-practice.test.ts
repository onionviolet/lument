import { describe, expect, it } from "vitest";
import { blank, newCard, newSet, type Card, type Course, type Workspace } from "./model";
import { blankFor, newItem, saveCollection, setItemMeta, startRun, answerRun, checkPractice } from "./assessment";
import { saveCourseGraph } from "./course-graph";
import { courseGlossary, coursePractice, practiceRunGlossary } from "./course-practice";
import { reviewedObjectiveLink } from "./emt-objectives";
import { termsIn } from "./MedicalTerms";
import { exportBackup, readBackup } from "./backup";

export function fixture() {
  let w = blank();
  const fire = "Synthetic firefighting module: identify scene hazards before entry.";
  const code = "Synthetic programming module: trace loop output exactly.";
  w.sources = [["fire-source",fire],["code-source",code]].map(([id,text]) => ({id,title:id,location:"",author:"",kind:"text",current:"r1",missing:false,revisions:[{id:"r1",text,original:text,name:"synthetic.txt",created:1,modified:1}]}));
  const fireCourse: Course = {id:"fire-course",title:"Synthetic firefighting",subject:"Fire",description:"Fixture only",objectives:[]};
  const codeCourse: Course = {id:"code-course",title:"Synthetic programming",subject:"Programming",description:"Fixture only",objectives:[]};
  w.courses = [fireCourse,codeCourse];
  w.sets.push({ ...newSet(), id:"fire-glossary", title:"Synthetic glossary", cards:[{...newCard(),id:"fire-term",term:"scene hazards",definition:"Fixture: potentially unsafe conditions at a scene.",sourceId:"fire-source",sourceRevision:"r1",tags:"glossary",authorship:"learner"}] });
  const src = (id:string,text:string) => ({id,revision:"r1",title:id,excerpt:text});
  const f = {...newItem(src("fire-source",fire)),id:"fire-q",prompt:"Identify scene hazards before entry",options:[{id:"a",text:"Identify scene hazards",rationale:"Fixture answer"},{id:"b",text:"Ignore hazards",rationale:"Fixture distractor"}],key:["a"],explanation:"Synthetic explanation."};
  const c = {...blankFor("exact-text",src("code-source",code)),id:"code-q",prompt:"Trace loop output exactly",options:[{id:"answer",text:"0\n1",rationale:"Fixture answer"}],key:["answer"],explanation:"Synthetic trace."};
  w=saveCollection(w,{id:"fire-set",title:"Fire practice",items:[f],updated:1});
  w=saveCollection(w,{id:"code-set",title:"Code practice",items:[c],updated:1});
  for (const [course,oid,title,sid] of [[fireCourse,"fire-objective","Identify scene hazards","fire-source"],[codeCourse,"code-objective","Trace loop output","code-source"]] as const)
    w=saveCourseGraph(w,course,{units:[{id:`${oid}-unit`,title:"Module 1",objectiveIds:[oid]}],objectives:[{id:oid,title,sourceId:sid,sourceRevision:"r1"}],prerequisites:{},artifacts:{}});
  return { w, fireCourse, codeCourse };
}
function confirm(w: Workspace, course: Course) {
  const o=coursePractice(w,course)[0].objectives[0]; const p=o.suggested[0];
  return setItemMeta(w,p.q.id,{objectiveLinks:[reviewedObjectiveLink(p,o.objective,o.source!.id,o.revision!.id)]});
}
describe("shared course-to-practice flow", () => {
  it("scopes and reviews firefighting and programming questions with their own formats", () => {
    let {w,fireCourse,codeCourse}=fixture();
    const f=coursePractice(w,fireCourse)[0].objectives[0], c=coursePractice(w,codeCourse)[0].objectives[0];
    expect(f.suggested.map(p=>p.q.id)).toEqual(["fire-q"]);
    expect(c.suggested.map(p=>p.q.id)).toEqual(["code-q"]);
    expect(f.confirmed).toHaveLength(0); expect(c.confirmed).toHaveLength(0);
    w=confirm(confirm(w,fireCourse),codeCourse);
    expect(coursePractice(w,fireCourse)[0].objectives[0].confirmed[0].q.format).toBe("single-choice");
    expect(coursePractice(w,codeCourse)[0].objectives[0].confirmed[0].q.format).toBe("exact-text");
  });
  it("invalidates links after source or question changes and preserves frozen response history", async () => {
    let {w,fireCourse,codeCourse}=fixture(); w=confirm(w,codeCourse);
    const p=coursePractice(w,codeCourse)[0].objectives[0].confirmed[0];
    const collection=w.questionCollections!.find(x=>x.id===p.collectionId)!;
    w=startRun(w,collection,"practice",[p.q]);const run=w.assessmentRuns!.at(-1)!.id;
    w=answerRun(w,run,p.q.id,["0\n1"]);w=checkPractice(w,run,p.q.id);
    const before=structuredClone(w.questionAttempts);
    const saved=await readBackup((await exportBackup(w,async()=>undefined)).blob);expect(saved.version).toBe(4);
    expect(saved.workspace.questionAttempts).toEqual(before);
    const changed=structuredClone(saved.workspace);changed.sources.find(s=>s.id==="code-source")!.current="r2";
    changed.sources.find(s=>s.id==="code-source")!.revisions.push({id:"r2",text:"new",original:"new",name:"v2",created:2,modified:2});
    expect(coursePractice(changed,codeCourse)[0].objectives[0].confirmed).toHaveLength(0);
    expect(changed.questionAttempts).toEqual(before);
    expect(coursePractice(changed,fireCourse)[0].objectives[0].suggested[0].q.id).toBe("fire-q");
  });
  it("preserves unrelated questions, runs and review history when another course is linked", () => {
    let {w,codeCourse}=fixture();const fire=w.questionCollections!.find(c=>c.id==="fire-set")!;
    w=startRun(w,fire,"practice",fire.items);const id=w.assessmentRuns!.at(-1)!.id;
    w=answerRun(w,id,fire.items[0].id,["a"]);w=checkPractice(w,id,fire.items[0].id);
    const before=structuredClone({fire:w.questionCollections!.find(c=>c.id==="fire-set"),runs:w.assessmentRuns,attempts:w.questionAttempts,reviews:w.reviews,evidence:w.evidence});
    w=confirm(w,codeCourse);
    expect({fire:w.questionCollections!.find(c=>c.id==="fire-set"),runs:w.assessmentRuns,attempts:w.questionAttempts,reviews:w.reviews,evidence:w.evidence}).toEqual(before);
  });
  it("uses only explicit current learner glossary cards and omits conflicting meanings", () => {
    const {w, codeCourse}=fixture();
    const c: Card={...newCard(),term:"C++",definition:"A programming language",sourceId:"code-source",sourceRevision:"r1",authorship:"learner" as const,tags:"glossary"};
    const set={...newSet(),cards:[c],title:"Course vocabulary"};w.sets.push(set);
    expect(courseGlossary(w,codeCourse)).toHaveLength(1);
    expect(termsIn("Read C++ output",courseGlossary(w,codeCourse))[0].term).toBe("C++");
    set.cards.push({...c,id:"other",definition:"Different meaning"});expect(courseGlossary(w,codeCourse)).toHaveLength(0);
    set.cards=[{...c,sourceRevision:"old"}];expect(courseGlossary(w,codeCourse)).toHaveLength(0);
    set.cards=[{...c,authorship:"AI draft"}];expect(courseGlossary(w,codeCourse)).toHaveLength(0);
  });
  it("restores the course glossary when a run resumes globally and avoids a medical fallback for a removed course", () => {
    const {w,fireCourse}=fixture();
    expect(practiceRunGlossary(w,`course-practice:${fireCourse.id}`)?.[0].term).toBe("scene hazards");
    expect(practiceRunGlossary(w,`quiz:learner-course:${fireCourse.id}`)?.[0].term).toBe("scene hazards");
    expect(practiceRunGlossary(w,"course-practice:missing")).toEqual([]);
    expect(practiceRunGlossary(w,"other-run")).toBeUndefined();
  });
  it("parses generated programming exact-output drafts without applying EMT-only formats", async () => {
    const {parseAssessmentDraft}=await import("./assessment");
    const context=[{kind:"source" as const,id:"code-source",title:"Code",text:"print(1)",revision:"r1"}];
    const d=parseAssessmentDraft({title:"Output",items:[{prompt:"What is the exact output?",format:"exact-text",rule:"exact-text-v1",options:[{id:"a",text:"1",rationale:"Prints 1"}],key:["a"],explanation:"It prints 1.",hints:[],sourceId:"code-source"}]},context,"draft");
    expect(d.items[0].format).toBe("exact-text");expect(d.items[0].meta?.status).toBe("draft");
  });
  it("does not automatically accept unrelated questions or stale metadata", () => {
    let {w,codeCourse}=fixture();w=confirm(w,codeCourse);
    const q=w.questionCollections!.find(c=>c.id==="code-set")!.items[0];q.prompt+=" changed";
    expect(coursePractice(w,codeCourse)[0].objectives[0].confirmed).toHaveLength(0);
    expect(coursePractice(w,codeCourse)[0].objectives[0].linked).toHaveLength(1);
  });
});
