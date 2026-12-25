import {TRAINING_PROPERTY_CODES,TRAINING_RELATIONS,type TrainingPropertyCode} from './training-local-ingress.ts';
export const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const DIGEST=/^[a-f0-9]{64}$/;
export type Contribution={id:string;agentFamilyId:string;producingVersionId:string;shareDigest:string;excerpt:string;
 evidence:{evidenceId:string;sha256:string;sizeBytes:number;width:number;height:number;mediaType:'image/png';timeMs:number|null};
 teaching?:{recordId:string;recordDigest:string}|null;createdAt:string;expiresAt:string;storedAt:string|null;withdrawnAt:string|null;dismissedAt:string|null;referenceOnly:true};
export function isContribution(v:any):v is Contribution{return !!v&&UUID.test(v.id||'')&&UUID.test(v.agentFamilyId||'')&&UUID.test(v.producingVersionId||'')
 &&DIGEST.test(v.shareDigest||'')&&typeof v.excerpt==='string'&&!!v.excerpt.trim()&&v.excerpt.length<=2000&&v.referenceOnly===true
 &&UUID.test(v.evidence?.evidenceId||'')&&DIGEST.test(v.evidence?.sha256||'')&&Number.isSafeInteger(v.evidence.sizeBytes)&&v.evidence.sizeBytes>=33&&v.evidence.sizeBytes<=2097152
 &&Number.isInteger(v.evidence.width)&&v.evidence.width>0&&v.evidence.width<=2560&&Number.isInteger(v.evidence.height)&&v.evidence.height>0&&v.evidence.height<=2560
 &&v.evidence.mediaType==='image/png'&&Number.isFinite(Date.parse(v.expiresAt));}
export async function contributionRequest(body:Record<string,unknown>,key?:string){
 const r=body.action==='list'?await fetch(`/api/agent-training/customer-contributions?slug=${encodeURIComponent(String(body.slug))}`,{cache:'no-store'}):await fetch('/api/agent-training/customer-contributions',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)});
 const value=await r.json();if(!r.ok||value?.ok!==true){
  const messages:Record<string,string>={already_volunteered:'You already offered to review this subject on another lesson.',review_changed:'This review has changed. Refresh before deciding.',lesson_unavailable:'Lesson details are unavailable. Refresh to check again.',contribution_desktop_required:'Open this suggestion in Tukido Desktop to review it.',contribution_withdrawn:'This suggestion has been withdrawn.',contribution_already_prepared:'This suggestion already has a teaching draft. Review saved training.',contribution_suggestion_preparing:'This suggestion is still being prepared. Try again shortly to open the same saved result.',contribution_suggestion_unavailable:'A general suggestion is unavailable. Teach with your own example instead.',customer_material_private:'Customer source material stays private. Open the general learning suggestion instead.',teaching_suggestion_rate_limited:'Please wait before preparing another suggestion.'};
  throw Error(messages[value?.reason]||'This action could not be confirmed. Your feedback is still saved.');
 }return value;
}

/** Source-free trainer contract; the customer's own consent preview keeps its original contract. */
export type TrainerContribution={id:string;shareDigest:string;createdAt:string;canSuggest:boolean;teaching:{recordId:string;recordDigest:string}|null};
const exactKeys=(value:any,keys:string[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
export function isTrainerContribution(v:any):v is TrainerContribution{return exactKeys(v,['id','shareDigest','createdAt','canSuggest','teaching'])&&UUID.test(v.id||'')&&DIGEST.test(v.shareDigest||'')&&Number.isFinite(Date.parse(v.createdAt))&&typeof v.canSuggest==='boolean'&&(v.teaching===null||exactKeys(v.teaching,['recordId','recordDigest'])&&UUID.test(v.teaching.recordId)&&DIGEST.test(v.teaching.recordDigest));}
export type CustomerGuidance={status:'suggested'|'insufficient';guidance:{judgment:string;appliesWhen:string;instruction:string}|null;scopeSuggestion:{property:TrainingPropertyCode;relation:string}|null};
export function isCustomerGuidance(v:any,c:Pick<TrainerContribution,'id'|'shareDigest'>):v is CustomerGuidance{
 if(!exactKeys(v,['ok','contractVersion','id','shareDigest','status','guidance','scopeSuggestion'])||v.ok!==true||(v.contractVersion!=='customer-contribution-draft.v2'&&v.contractVersion!=='customer-contribution-draft.v3')||v.id!==c.id||v.shareDigest!==c.shareDigest)return false;
 if(v.status==='insufficient')return v.contractVersion==='customer-contribution-draft.v2'&&v.guidance===null&&v.scopeSuggestion===null;
 return v.status==='suggested'&&exactKeys(v.guidance,['judgment','appliesWhen','instruction'])&&Object.values(v.guidance).every(text=>typeof text==='string'&&text.trim().length>0&&text.length<=400)&&(v.contractVersion==='customer-contribution-draft.v3'?v.scopeSuggestion===null:exactKeys(v.scopeSuggestion,['property','relation'])&&(TRAINING_PROPERTY_CODES as readonly string[]).includes(v.scopeSuggestion.property)&&(TRAINING_RELATIONS as readonly string[]).includes(v.scopeSuggestion.relation));
}

export type LessonState = 'private'|'available'|'shared'|'reviewed'|'withdrawn'|'expired'|'dismissed';
export type ReviewLesson = {
  state:LessonState; digest:string; instruction:string; judgment?:string; appliesWhen?:string;
};
export type LessonBuild = {kind:'specialist'|'agent'; brief:string; count:number};
export type ReviewLessonsReply = {lessons:ReviewLesson[];build:LessonBuild|null};

export function verifiedReviewLessons(value:any,runId:string):ReviewLessonsReply {
  const text=(v:unknown,limit=400)=>typeof v==='string'&&v.trim().length>0&&v.length<=limit;
  const invalid=()=>{throw Error('We couldn’t verify the lessons for this result.');};
  if(!exactKeys(value,['ok','contractVersion','runId','lessons','build']) || value.ok!==true
     || value.contractVersion!=='review-lessons.v1' || value.runId!==runId || !UUID.test(runId)
     || !Array.isArray(value.lessons) || value.lessons.length>1000)return invalid();
  const seen=new Set<string>();
  for(const l of value.lessons){
    const preview=['available','private'].includes(l?.state);
    if(!exactKeys(l,preview?['state','digest','instruction','judgment','appliesWhen']:['state','digest','instruction'])
       || typeof l.digest!=='string' || !DIGEST.test(l.digest) || seen.has(l.digest) || !text(l.instruction)
       || (preview ? !text(l.judgment)||!text(l.appliesWhen) : !['shared','reviewed','withdrawn','expired','dismissed'].includes(l.state)))return invalid();
    seen.add(l.digest);
  }
  const build=value.build;
  if(build!==null && (!exactKeys(build,['kind','brief','count']) || !['specialist','agent'].includes(build.kind)
      || !text(build.brief,500) || !Number.isInteger(build.count)
      || build.count<(build.kind==='agent'?3:2) || build.count>seen.size))return invalid();
  return {lessons:value.lessons,build};
}

export async function updateLessonConsent(runId:string,lesson:ReviewLesson,share:boolean){
  const action=share?'shareLesson':'withdrawLesson';
  const state=share?'shared':'withdrawn';
  const result=await contributionRequest({action,runId,digest:lesson.digest,...(share?{consent:true}:{})});
  if(!exactKeys(result,['ok','contractVersion','state','digest']) || result.ok!==true || result.contractVersion!=='review-lesson-receipt.v1'
    || result.digest!==lesson.digest || result.state!==state)throw Error('Unconfirmed lesson change');
  return state;
}

export type ReviewChoice='default'|'option'|'dismiss';
export type ReviewGroup={
  slug:string;version:string;snapshot:string;subject:string;context:string;instruction:string;
  people:number;edits:number;inputs:number;experienced:number;results:number;accepted:number;changed:number;alternatives:number;
  prepared:boolean;review:ReviewChoice|null;advice:ReviewChoice[];volunteers:{revision:string;code:string;delegated:boolean}[];
};
const counts=['people','edits','inputs','experienced','results','accepted','changed','alternatives'];
export function verifiedGroups(response:any,version:string|null):ReviewGroup[]{
  const choice=(s:unknown)=>s==='default'||s==='option'||s==='dismiss';
  const invalid=()=>{throw Error('Shared lesson evidence could not be verified.');};
  if(!exactKeys(response,['ok','contractVersion','groups'])||response.ok!==true||
    response.contractVersion!=='shared-lesson-review.v1'||!Array.isArray(response.groups))return invalid();
  const seen=new Set();
  for(const g of response.groups){
    if(!exactKeys(g,[...counts,'slug','version','snapshot','subject','context','instruction','prepared','review','advice','volunteers'])
       ||!UUID.test(g.version)||version!==null&&g.version!==version||!DIGEST.test(g.snapshot)||seen.has(g.snapshot)
       ||![g.slug,g.subject,g.instruction,g.context].every(t=>typeof t==='string'&&t.trim()&&t.length<=400)
       ||!counts.every(k=>Number.isSafeInteger(g[k])&&g[k]>=0)||!g.people||g.people>g.edits||g.experienced>g.people
       ||g.accepted+g.changed>g.results||g.results>g.edits||g.inputs>g.edits||typeof g.prepared!=='boolean'
       ||(g.review!==null&&!choice(g.review))||!Array.isArray(g.advice)||!g.advice.every(choice)
       ||!Array.isArray(g.volunteers)||!g.volunteers.every((v:any)=>exactKeys(v,['revision','code','delegated'])&&/^[0-9a-f]{8}$/.test(v.code)&&UUID.test(v.revision)&&typeof v.delegated==='boolean')
       ||version===null&&(g.volunteers.length||g.advice.length))return invalid();
    seen.add(g.snapshot);
  }
  return response.groups;
}

export type Participation={code:string|null;mode:'off'|'count'|'volunteer';revision:string|null;delegated:boolean};
export async function lessonParticipation(runId:string,digest:string,update?:Pick<Participation,'mode'|'revision'>):Promise<Participation>{
  const r=await contributionRequest({action:update?'setParticipation':'participation',runId,digest,...update});
  if(!exactKeys(r,['ok','mode','revision','code','delegated'])||!['off','count','volunteer'].includes(r.mode)
     ||(r.mode==='volunteer'?!/^[0-9a-f]{8}$/.test(r.code):r.code!==null)||!(r.mode==='off'&&r.revision===null||UUID.test(r.revision))||typeof r.delegated!=='boolean'
     ||(r.delegated&&r.mode!=='volunteer')||update&&update.mode!==r.mode)throw Error('Participation could not be verified.');
  return r;
}
