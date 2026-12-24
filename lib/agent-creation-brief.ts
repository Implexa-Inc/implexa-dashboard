export type GithubProjectSource={contractVersion:'github-project-source.v1';owner:string;repository:string;commit:string;
 license:string;licensePath:string;files:Array<{path:string;sha256:string}>;
 selection?:{label:string;defaultOption:string;repositoryOption:string}};
export type EvaluationCase={step:number;check:number;setup:string;fact:string;expected:string;changedFact:string;changedExpected:string;missingExpected:string};
export type PlaybookPlan={steps:string[];decisions?:PlanDecision[];evaluations?:EvaluationCase[];operations?:string[];localRuntime?:'none'|'python-image-processing.v1'|'python-map-render.v1'|'blender-render.v1'|'github-visual.v1'|'github-documents.v1'|'github-matting.v1'|'hub-local.v1';githubSource?:GithubProjectSource|null;runInputs?:Array<{key:string;label:string;collection:'start'|'after_review';kind:string;required?:boolean}>;reviewAfterStep?:number;reviewPoints?:Array<{afterStep:number;question:string}>;sources:Array<{name:string;purpose:string;domain:string;routes:string[];browserRead?:{url:string;visibleText:string[]}}>;checks:string[]};
export const discoveryKeys={method:'methods',repository:'repositories',model:'models',space:'spaces',curated:'curated',mcp:'mcp'} as const;
type Credit={kind:keyof typeof discoveryKeys;author:string;url:string;version:string;license:string|null};
type Metadata={planningOnly:true;version:string;license:string|null;restriction:'license_unknown'|'license_review';provenance:Credit[]};
export type PublicReference={name:string;author:string;description:string;url:string} & Partial<Metadata> & (
 | {kind:'method';digest:string}
 | {kind:'repository';license:string;stars:number;commit:string}
 | ({kind:'curated';license:string;stars:number;commit:string}&Metadata)
 | ({kind:'model'|'space'|'mcp'}&Metadata)
);
export type SuggestedReference=PublicReference & {receipt:string};
type SourceStatus='ok'|'unavailable'|'skipped';
export type SourceResults={ok:true;methods:SourceStatus;repositories:SourceStatus;items:SuggestedReference[];
 models?:SourceStatus;spaces?:SourceStatus;mcp?:SourceStatus;curated?:SourceStatus;
 observed?:PublicReference[];withheld?:Array<Credit & {name:string;restriction:'gated'}>};
export type PlanDecision={step:number;appliesWhen?:string;practice?:{sample:string;compare:string};requires:string;when:string;then:string;otherwise:string;unknown:string;check:number};
type GuideEvidence={path:string|null;digest:string;uses:{line:number;step:number;check:number}[]};
export type CreationBrief={name:string;goal:string;inputs:string[];outputs:string[];plan?:PlaybookPlan;publicReferences?:Array<PublicReference & {step:number;evidence?:GuideEvidence}>;tools:Array<{name:string;requirement:'required'|'preferred'}>};
export type CreationDraftBinding={draftId:string;replyId:string;replyDigest:string};
export type CreationEngine = 'claude' | 'codex';
export type CreationPlanner = {engine:CreationEngine;model:string|null};
export type CreationTurn={turnId:string;message:string;mode?:'playbook';baseReplyId:string|null;baseDraftId?:string|null;createdAt:string;status:'pending'|'answered'|'failed';
 requestedBaseReplyId?:string|null;requestedBaseDraftId?:string|null;planner?:CreationPlanner;
 replyId:string|null;replyDigest:string|null;reply:string|null;brief:CreationBrief|null;trainingNotes:string[];questions:string[];answerOptions?:string[];
 buildIntent:string|null;toolPreferences:string[];tools:Array<{name:string;requirement:'required'|'preferred';supported:boolean;purpose?:string;method?:string;routes?:string[]}>;model:string|null;reason:string|null};
export type CreationDraftRead={ok:true;contractVersion:'agent-creation-brief.v1';draftId:string;turns:CreationTurn[];totalTurns:number;buildRequestId:string|null;buildCanRetry?:boolean;withdrawn?:boolean;recentDrafts?:Array<{draft_id:string;updated_at:string;withdrawn:boolean}>};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const text=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length<=n;
const strings=(v:unknown,n:number):v is string[]=>Array.isArray(v)&&v.every(x=>text(x,n));
const indexedLink=(url:string)=>/^https:\/\/(?:github\.com|(?:www\.)?skills\.sh|agentskills\.io)\/[a-zA-Z0-9_./@-]+$/.test(url);
function metadataLink(item:any){
 const {name,author,kind,url,version}=item;
 if(![name,author].every(v=>/^[a-z0-9_][a-z0-9_.-]*$/i.test(v))||!text(url,320)||url.includes('..'))return false;
 return kind==='mcp'?/^[a-z0-9][a-z0-9.+_-]{0,63}$/i.test(version)
   &&url==='https://registry.modelcontextprotocol.io/v0.1/servers/'+author+'%2F'+name+'/versions/'+version:
   (kind==='model'||kind==='space')&&/^[a-f0-9]{40}$/.test(version)
   &&url==='https://huggingface.co/'+(kind==='space'?'spaces/':'')+author+'/'+name+'/tree/'+version;
}
function validPublicReferences(items:any):items is PublicReference[] {
 if(!Array.isArray(items))return false;
 for(const item of items){
  if(!item||!text(item.name,120)||!item.name.trim()||!text(item.author,80)||!item.author.trim()||
    !text(item.description,200)||!item.description.trim()||!text(item.url,320)||item.url.includes('..'))return false;
  if(item.planningOnly===true){
   if(!text(item.version,64)||!item.version.trim()||(item.license!==null&&!text(item.license,80))||
     item.restriction!==(item.license?'license_review':'license_unknown')||
     !Array.isArray(item.provenance)||!item.provenance.length||item.provenance.length>48||
     !item.provenance.some((p:any)=>p?.url===item.url&&p.kind===item.kind&&p.author===item.author&&p.license===item.license)||
     !item.provenance.every((p:any)=>p&&p.version===item.version&&text(p.author,80)&&text(p.url,320)&&!p.url.includes('..')
       &&(p.license===null||text(p.license,80))&&(p.kind==='method'&&item.kind==='method'?indexedLink(p.url):
        p.url===item.url&&p.author===item.author&&(p.kind===item.kind||
          ['repository','curated'].includes(item.kind)&&['repository','curated'].includes(p.kind)))))return false;
  }else if(item.planningOnly!==undefined||item.provenance!==undefined||item.restriction!==undefined||
     !['method','repository'].includes(item.kind))return false;
  if(item.kind==='method'){
   if(!indexedLink(item.url)||!text(item.digest,64)||!/^[a-f0-9]{64}$/.test(item.digest)||item.planningOnly&&item.version!==item.digest)return false;
  }else if(item.kind==='repository'||item.kind==='curated'){
   if(!indexedLink(item.url)||!text(item.commit,40)||!/^[a-f0-9]{40}$/.test(item.commit)||item.planningOnly&&item.version!==item.commit||
     item.url!=='https://github.com/'+item.author+'/'+item.name+'/tree/'+item.commit||
     !Number.isSafeInteger(item.stars)||item.stars<0||!text(item.license,80)||!item.license.trim())return false;
  }else if(!metadataLink(item))return false;
 }
 return new Set(items.map(item=>item.url)).size===items.length;
}
function signed(items:any):items is SuggestedReference[]{
 return validPublicReferences(items)&&items.every((item:any)=>typeof item.receipt==='string'&&/^[A-Za-z0-9_-]{100,4096}$/.test(item.receipt));
}
export function isSourceResults(value:any,scope='all'):value is SourceResults{
 const extended=['expanded','models','spaces','curated','mcp'].includes(scope);
 if(value?.ok!==true||!signed(value.items)||extended!==Array.isArray(value.withheld))return false;
 if(extended){
  if(value.items.length>8||value.withheld.length>8||!value.withheld.every((r:any)=>r?.kind==='model'&&r.restriction==='gated'
   &&!r.receipt&&text(r.name,120)&&text(r.author,80)&&text(r.version,40)&&metadataLink(r)&&(r.license===null||text(r.license,80))))return false;
  if(value.observed!==undefined&&(!validPublicReferences(value.observed)||value.items.length||!Object.values(value).includes('unavailable')))return false;
 }
 const providers=extended?Object.values(discoveryKeys):['methods','repositories'];
 return providers.every(k=>['ok','unavailable','skipped'].includes(value[k])&&((scope==='expanded'||scope==='all'||scope===k)===(value[k]!=='skipped')))
   &&value.items.every((item:SuggestedReference)=>!!item.planningOnly===extended&&value[discoveryKeys[item.kind]]==='ok');
}
export type PrivatePlan={selectedProject?:string;draftId:string;brief:string;topic:string;items:SuggestedReference[]};
export function isPrivatePlan(value:any):value is PrivatePlan{
 return id(value?.draftId)&&text(value.brief,2000)&&!!value.brief.trim()&&!value.brief.includes(appendix)
  &&text(value.topic,99)&&/^[a-z][a-z0-9]+( [a-z0-9]+)*$/.test(value.topic)
  &&signed(value.items)&&value.items.length>0&&value.items.every((i:SuggestedReference)=>!!i.planningOnly===!!value.items[0].planningOnly)
  &&(value.selectedProject===undefined||(typeof value.selectedProject==='string'
    &&/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_][a-z0-9_.-]{0,99}$/i.test(value.selectedProject)
    &&!value.selectedProject.includes('..')&&value.items.some((i:SuggestedReference)=>i.kind==='repository'
      &&(i.author+'/'+i.name).toLowerCase()===value.selectedProject.toLowerCase())))
  &&appendReferences(value.brief,value.items).length<=20000;
}
// Keep the signed appendix on the wire for retries. It never belongs in display text.
const appendix='\n\nTukido public references v1 ';
export function appendReferences(message:string,items:SuggestedReference[]|null,readGuides=false){
 if(message.includes(appendix))throw Error('Remove the reserved public references line and use Find public sources.');
 if(!items)return message;
 return message+appendix+(items.length?(readGuides&&!items.some(item=>item.planningOnly)?'guide.':'')+items.map(item=>item.receipt).join('.'):'clear');
}
export function visibleCreationMessage(message:string){
 const start=message.lastIndexOf(appendix);
 if(start<0)return message;
 const suffix=message.slice(start+appendix.length);
 return suffix==='clear'||/^(?:guide\.)?[A-Za-z0-9_-]{100,4096}(?:\.[A-Za-z0-9_-]{100,4096})*$/.test(suffix)?message.slice(0,start):message;
}
// A clarifying question has no brief. Follow that branch back to the last
// selection so it is still possible to clear it before sending an answer.
export function hasPublicReferences(data:CreationDraftRead|null,turn:CreationTurn|null){
 if(!data)return false;
 for(let i=0;turn&&i<data.turns.length;i++){
  if(turn.brief)return !!turn.brief.publicReferences?.length;
  if(turn.message.includes(appendix))return !turn.message.endsWith(appendix+'clear');
  if(!turn.baseReplyId||(turn.baseDraftId&&turn.baseDraftId!==data.draftId))break;
  const parent:string=turn.baseReplyId;
  turn=data.turns.find(item=>item.replyId===parent)||null;
 }
 return false;
}
const plannerModel=(value:unknown)=>typeof value==='string'&&(value==='claude-haiku-5-5'||/^(?:claude|codex):[a-z0-9][a-z0-9._-]{0,63}$/.test(value));
const reviewPoints=(value:unknown)=>value===undefined||Array.isArray(value)&&value.length<=6&&value.every(point=>
 point&&Number.isSafeInteger(point.afterStep)&&point.afterStep>0&&text(point.question,140));
function validGithubSource(value:any) {
 return value==null||value.contractVersion==='github-project-source.v1'
  &&text(value.owner,39)&&text(value.repository,100)&&text(value.license,80)&&text(value.licensePath,512)
  &&typeof value.commit==='string'&&/^[a-f0-9]{40}$/.test(value.commit)
  &&Array.isArray(value.files)&&value.files.length>=2&&value.files.length<=128
  &&value.files.every((file:any)=>file&&text(file.path,512)&&typeof file.sha256==='string'&&/^[a-f0-9]{64}$/.test(file.sha256))
  &&value.files.some((file:any)=>file.path===value.licensePath)
  &&(value.selection===undefined||validGithubSelection(value.selection));
}
function validGithubSelection(value:any) {
 const label=(entry:unknown,max:number)=>text(entry,max)&&entry.length>0&&entry===entry.trim()&&!/[\x00-\x1f\x7f]/.test(entry);
 return !!value&&Object.keys(value).length===3&&label(value.label,100)&&label(value.defaultOption,120)
  &&label(value.repositoryOption,120)&&value.defaultOption!==value.repositoryOption;
}
function validEvaluations(plan:PlaybookPlan){
 const rows=plan.evaluations;
 if(rows===undefined)return plan.decisions===undefined;
 if(plan.decisions&&rows?.length!==Math.max(1,plan.decisions.length))return false;
 if(!Array.isArray(rows)||!rows.length||rows.length>plan.steps.length*plan.checks.length||new Set(rows.map(r=>r?.step+"/"+r?.check)).size!==rows.length)return false;
 const norm=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[\s.!?]+/g,'');
 return rows.every(r=>Number.isSafeInteger(r?.step)&&r.step>0&&r.step<=plan.steps.length
  &&Number.isSafeInteger(r.check)&&r.check>0&&r.check<=plan.checks.length
  &&[r.setup,r.fact,r.expected,r.changedFact,r.changedExpected,r.missingExpected].every(v=>text(v,180)&&/[\p{L}\p{N}]/u.test(v)&&!/\p{C}/u.test(v))
  &&r.setup.split('[VALUE]').length===2&&![r.fact,r.expected,r.changedFact,r.changedExpected,r.missingExpected].some(v=>v.includes('[VALUE]'))
  &&norm(r.fact)!=='unknown'&&norm(r.changedFact)!=='unknown'
  &&norm(r.fact)!==norm(r.changedFact)&&norm(r.expected)!==norm(r.changedExpected))
  &&(plan.decisions||[]).every(d=>rows.some(row=>row.step===d.step&&row.check===d.check));
}
function validDecisions(plan:PlaybookPlan){
 const rules=plan.decisions;
 return rules===undefined||Array.isArray(rules)&&rules.length<=plan.steps.length*plan.checks.length&&new Set(rules.map(r=>r?.step+"/"+r?.check)).size===rules.length
  &&rules.every(r=>Number.isSafeInteger(r?.step)&&r.step>0&&r.step<=plan.steps.length
   &&Number.isSafeInteger(r.check)&&r.check>0&&r.check<=plan.checks.length
   &&(r.appliesWhen===undefined||text(r.appliesWhen,200)&&r.appliesWhen.trim())
   &&(r.practice===undefined||!!r.practice&&Object.keys(r.practice).length===2
    &&[r.practice.sample,r.practice.compare].every(t=>text(t,200)&&/\p{L}/u.test(t)&&!/\p{C}/u.test(t)))
   &&[r.requires,r.when,r.then,r.otherwise,r.unknown].every(t=>text(t,200)&&t.trim()));
}
function validEvidence(ref:any,plan:PlaybookPlan){
 const e=ref.evidence;
 if(e===undefined)return true;
 if(ref.planningOnly)return false;
 if(!e||!text(e.digest,64)||!/^[a-f0-9]{64}$/.test(e.digest))return false;
 if(ref.kind==='method'){
  if(e.path!==null||e.digest!==ref.digest)return false;
 }else if(!text(e.path,200)||e.path.includes('..')||!/^(?:[a-z0-9_-][a-z0-9_.-]*\/)*[a-z0-9_-][a-z0-9_.-]*\.md$/i.test(e.path))return false;
 return Array.isArray(e.uses)&&e.uses.length>0&&e.uses[0]?.step===ref.step&&e.uses.every((use:any)=>
   Number.isSafeInteger(use?.line)&&use.line>0&&Number.isSafeInteger(use.step)&&use.step>0&&use.step<=plan.steps.length
   &&plan.decisions?.some(d=>d.appliesWhen&&d.step===use.step&&d.check===use.check));
}
export function isCreationBrief(v:any):v is CreationBrief{return !!v&&typeof v==='object'&&text(v.name,80)&&text(v.goal,1200)&&strings(v.inputs,240)&&strings(v.outputs,240)
 &&(v.plan===undefined||(v.plan&&(v.plan.operations===undefined||strings(v.plan.operations,40))&&(v.plan.runInputs===undefined||(Array.isArray(v.plan.runInputs)&&v.plan.runInputs.every((f:any)=>f&&text(f.key,48)&&text(f.label,100)&&['start','after_review'].includes(f.collection))))&&strings(v.plan.steps,400)&&strings(v.plan.checks,200)&&Array.isArray(v.plan.sources)&&v.plan.sources.every((s:any)=>s&&text(s.name,60)&&text(s.purpose,160)&&text(s.domain,253)&&strings(s.routes,30)&&(s.browserRead===undefined||(/^https:\/\//.test(s.browserRead?.url||'')&&text(s.browserRead.url,512)&&strings(s.browserRead.visibleText,64))))))
 &&(!v.plan||validDecisions(v.plan)&&validEvaluations(v.plan))&&reviewPoints(v.plan?.reviewPoints)&&validGithubSource(v.plan?.githubSource)
 &&(v.publicReferences===undefined||(validPublicReferences(v.publicReferences)&&v.publicReferences.every((r:any)=>
   Number.isSafeInteger(r.step)&&r.step>0&&r.step<=v.plan?.steps.length&&validEvidence(r,v.plan))))
 &&(!v.plan?.decisions||v.plan.decisions.every((d:PlanDecision)=>!d.appliesWhen||
   v.publicReferences?.some((r:{evidence?:GuideEvidence})=>r.evidence?.uses.some(use=>use.step===d.step&&use.check===d.check))))
 &&Array.isArray(v.tools)&&v.tools.every((t:any)=>text(t.name,80)&&['required','preferred'].includes(t.requirement));}
export function isCreationDraftRead(v:any,draftId:string):v is CreationDraftRead{
 return v?.ok===true&&v.contractVersion==='agent-creation-brief.v1'&&v.draftId===draftId&&Number.isSafeInteger(v.totalTurns)&&v.totalTurns>=0
 &&(v.buildRequestId===null||id(v.buildRequestId))&&Array.isArray(v.turns)&&v.turns.every((t:any)=>id(t.turnId)&&text(t.message,t.mode==='playbook'?20000:2000)
  &&['pending','answered','failed'].includes(t.status)&&(t.brief===null||isCreationBrief(t.brief))&&strings(t.questions,300)&&(t.answerOptions===undefined||(strings(t.answerOptions,160)&&t.answerOptions.length<=3))&&strings(t.trainingNotes,400)
  &&strings(t.toolPreferences,100)&&Array.isArray(t.tools)
  &&(t.status!=='answered'||(id(t.replyId)&&typeof t.replyDigest==='string'&&/^[a-f0-9]{64}$/.test(t.replyDigest)&&text(t.reply,2000)
   &&plannerModel(t.model)&&(t.brief===null||(text(t.buildIntent,12000)&&t.buildIntent.trim().length>0)))));
}


/** A suggested answer sends its value as written; manual choice focuses the composer. */
export function creationQuestionChoices(answers: string[] = []) {
 const choices=answers.map((answer,index)=>{
   const value=answer.replace(/\s*\(recommended\)\s*$/i,'').trim();
   return {label:index===0 ? value+' (Recommended)' : value,value};
 });
 return [...choices,{label:'Type manually',value:''}];
}

// Display metadata only. The server checks the retained signed selection,
// and the signed Desktop supplies the hashes and fixed commands.
export const reviewedHubSources = [
 {kind:'model',license:'apache-2.0',label:'onnxmodelzoo/MNIST-12 · Apache-2.0',
  url:'https://huggingface.co/onnxmodelzoo/mnist-12/tree/1cd752f4a3d818fa215aa621c78b8a10a4a1a3a5'},
 {kind:'space',license:'mit',label:'NIML/Color Palette Generator · MIT',
  url:'https://huggingface.co/spaces/NIML/color-palette-generator/tree/06c55f28bb3ba15192d417f8689e7c443c03d014'},
] as const;
export function hasReviewedHubSource(refs?:PublicReference[]){
 return refs?.some(ref=>ref.planningOnly===true&&reviewedHubSources.some(tool=>
  tool.kind===ref.kind&&tool.url===ref.url&&tool.license===ref.license&&tool.url.endsWith('/'+ref.version)));
}
