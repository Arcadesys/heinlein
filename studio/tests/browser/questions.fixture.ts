import '../../src/fonts.bundle';
import '../../src/style.css';
import {EditorView} from '@codemirror/view';
import {mountStudio} from '../../src/studio';
import type {LocalCore, ProposalReview, QuestionRequest, QuestionRevisionAnswer, ReviewRequest, ReviewResult, ReviewProgress} from '../../src/localCore';
const session = {id:'fixture',name:'capture-project',manifests:[]};
let source = '# The Last Train\n\nThe station clock stopped at midnight.\n\nMara crossed the empty platform.\nRain tapped the glass roof.\n\nShe waited by the final carriage.\n';
const original = source; const path = 'sample-scene.md';
let otherSource = '# Next scene\n\nA fresh page waits for Mara.\n';
const hash = async(text:string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const documentFor = async()=>({path,text:source,contentHash:await hash(source),sizeBytes:new TextEncoder().encode(source).length,frontmatter:null,generatedCompatibility:false});
const origin = {kind:'nativeOpenAi' as const,sessionId:'',clientLabel:'',identityAssurance:'unverifiedProviderMetadata' as const,provider:'openai' as const,model:'synthetic',requestId:'synthetic'};
let request: QuestionRequest | null = null, finish: ((answer:QuestionRevisionAnswer)=>void) | null = null;
let progress: ((text:string)=>void) | undefined;
let reviewProgress:((event:ReviewProgress)=>void)|undefined;
let reviewRequest:ReviewRequest|null=null,reviewFinish:((result:ReviewResult)=>void)|null=null,reviewCalls=0;
let proposal: ProposalReview | null = null; let applied = 0, canceled = 0, rejected = 0, sent = 0, reviewed = 0;
const core = {
  available:()=>true,pickRepository:async()=>session,recentRepositories:async()=>[],listDirectory:async()=>[{path,name:path,kind:'file',sizeBytes:source.length}],readDocument:async(_repo:string,target:string)=>target==='next-scene.md'?{...(await documentFor()),path:target,text:otherSource,contentHash:await hash(otherSource)}:documentFor(),loadManuscript:async()=>null,
  saveDocument:async(_repo:string,target:string,_hash:string,text:string)=>{if(target==='next-scene.md'){otherSource=text;return {...(await documentFor()),path:target,text:otherSource,contentHash:await hash(otherSource)};}source=text;return documentFor();},loadDrafting:async()=>null,readRecovery:async()=>null,stageRecovery:async(_repo:string,target:string,baseHash:string,text:string)=>({id:'recovery',path:target,baseHash,text,updatedAt:0}),discardRecovery:async()=>{},setUnsavedChanges:async()=>{},requestClose:async()=>{},onCloseRequested:async()=>()=>{},listSystemFonts:async()=>[],
  questionStatus:async()=>({configured:true,model:'synthetic',selectedModel:'synthetic',models:[{slug:'synthetic',displayName:'Synthetic'}],accounts:[{id:'account',label:'Synthetic',signedIn:true,planEnabled:true}],activeAccountId:'account',generation:1,usageLimited:false,signInPending:false,message:'Ready'}),
  askQuestion:async(r:QuestionRequest,_connection:unknown,onProgress?:(text:string)=>void)=>{sent++;request=r;progress=onProgress;return new Promise<QuestionRevisionAnswer>(resolve=>{finish=resolve;});},
  suggestQuestionRevision:async(r:QuestionRequest)=>{sent++;request=r;return new Promise<QuestionRevisionAnswer>(resolve=>{finish=resolve;});},
  requestReview:async(r:ReviewRequest,_connection:unknown,onProgress?:(event:ReviewProgress)=>void)=>{reviewProgress=onProgress;reviewCalls++;reviewRequest=r;return new Promise<ReviewResult>(resolve=>{reviewFinish=resolve;});},
  cancelQuestion:async()=>{canceled++;return true;},
  listProposals:async()=>({pending:[],receipts:[]}),
  reviewProposal:async()=>{reviewed++;if(!proposal)throw new Error('No proposal');return proposal;},
  reviewProposalRevert:async()=>{throw new Error('No revert');},
  cancelProposalReview:async()=>{},
  applyProposalReview:async()=>{applied++;source=proposal!.replacementText;return {receipt:{id:'apply-receipt',kind:'apply',status:'completed',proposalId:proposal!.proposalId,path,baseHash:proposal!.baseHash,replacementHash:proposal!.replacementHash,diffHash:proposal!.diffHash,origin,parentReceiptId:null,message:null,createdAtMs:Date.now(),revertAvailable:false},warning:null};},
  rejectProposal:async(_repo:string,proposalId:string)=>{rejected++;return {id:'reject-receipt',kind:'reject',status:'rejected',proposalId,path,origin};},
} as unknown as LocalCore;
// ?claude: the same fixture with Claude as the active provider (synthetic key, no network).
if (new URLSearchParams(location.search).has('claude')) {
  const models=[{slug:'claude-opus-5-5',displayName:'Claude Opus 5.5'},{slug:'claude-sonnet-5-5',displayName:'Claude Sonnet 5.5'}];
  const claudeStatus={configured:true,model:'claude-opus-5-5',selectedModel:'claude-opus-5-5',models,accounts:[{id:'anthropic-0123abcd',label:'Claude · key ending 1a2b',signedIn:true,planEnabled:true}],activeAccountId:'anthropic-0123abcd',generation:1,usageLimited:false,signInPending:false,message:'Connected to Claude (Claude Opus 5.5). Requests use your Anthropic API key and are billed to your Anthropic account.',provider:'anthropic' as const,claude:{configured:true,active:true,keyHint:'1a2b',models,selectedModel:'claude-opus-5-5'}};
  Object.assign(core,{questionStatus:async()=>claudeStatus,connectClaudeKey:async()=>claudeStatus,selectQuestionProvider:async()=>claudeStatus,selectClaudeModel:async()=>claudeStatus,refreshClaudeModels:async()=>claudeStatus,removeClaudeKey:async()=>claudeStatus});
}
// ?claude-setup: nothing connected yet, on a host that supports Claude keys (no network).
if (new URLSearchParams(location.search).has('claude-setup')) {
  const none={configured:false,model:null,selectedModel:null,models:[],accounts:[],activeAccountId:null,generation:0,usageLimited:false,signInPending:false,message:'Connect Claude or ChatGPT to ask Heinlein.',provider:'openAi' as const,claude:{configured:false,active:false,keyHint:null,models:[],selectedModel:null}};
  Object.assign(core,{questionStatus:async()=>none,connectClaudeKey:async()=>none,selectQuestionProvider:async()=>none,selectClaudeModel:async()=>none,refreshClaudeModels:async()=>none,removeClaudeKey:async()=>none});
}
// Synthetic Appearance preferences match the supplied dark, high-contrast reference.
localStorage.setItem('heinlein-studio-appearance-v1', JSON.stringify({theme:'contrast',accent:'gold',width:'wide',leading:'airy',fade:false,focus:false}));
localStorage.setItem('heinlein-studio-fonts-v1', JSON.stringify({text:'JetBrains Mono'}));
const app = mountStudio(document.querySelector<HTMLElement>('#app')!,core);
const ready = app.selectRepository(async()=>session).then(()=>app.showDocument(path));
Object.assign(window,{questionsFixture:{
  ready,
  finishReviewInvalid(){if(!reviewFinish)throw new Error('No review');reviewFinish({schemaVersion:999} as unknown as ReviewResult);reviewFinish=null;},
  showNextScene:()=>app.showDocument('next-scene.md'),
  reviewStep(){if(!reviewRequest)throw new Error('No review');reviewProgress?.({requestId:reviewRequest.requestId,completedCalls:1,totalCalls:2,reviewer:0,sourceIndex:0,chunkIndex:2,status:'receiving',receivedBytes:120,suggestions:1});},
  finishReviewWithFeedback(withEdits=true) {
    if(!reviewRequest||!reviewFinish)throw new Error('No review');
    const suggestions = [
      ['The station clock stopped at midnight.', 'The station clock had stopped, its hands fixed at midnight.', 'Clarify that the clock is stopped when Mara arrives.'],
      ['Mara crossed the empty platform.', 'Mara hurried across the empty platform.', 'Give Mara’s movement more urgency.'],
      ['Rain tapped the glass roof.', 'Rain drummed against the glass roof.', 'Make the rain sound more forceful.'],
    ];
    const edits = suggestions.map(([text,replacement,reason],index) => {
      const fromUtf8=new TextEncoder().encode(source.slice(0,source.indexOf(text))).length;
      return {id:`diff-${index+1}`,path,fromUtf8,toUtf8:fromUtf8+new TextEncoder().encode(text).length,original:text,replacement,reason,role:'editor' as const,status:'pending' as const,proposalId:null};
    });
    reviewFinish({schemaVersion:1,reviewId:'synthetic-review',requestId:reviewRequest.requestId,model:'synthetic',scope:reviewRequest.scope,
      readingFeedback:[{path,reviewer:'Editor',feedback:{overview:'A clear, atmospheric scene. Mara’s quiet wait builds tension around the final carriage.',
        strengths:['The stopped clock establishes an unsettling mood.','Rain against the glass roof gives the station a distinct sound.','The final carriage gives Mara’s waiting a clear focus.'],
        improvements:suggestions.map((suggestion,index)=>({text:suggestion[2],editIds:[`diff-${index+1}`]}))}}],
      edits:withEdits?edits:[]});
    reviewFinish=null;
  },
  finishReview(){if(!reviewRequest||!reviewFinish)throw new Error('No review');reviewFinish({schemaVersion:1,reviewId:'synthetic-review',requestId:reviewRequest.requestId,model:'synthetic',scope:reviewRequest.scope,edits:[]});reviewFinish=null;},
  progress(text:string) {progress?.(text);},
  finishStructuredAnswer() {
    if(!request||!finish)throw new Error('No pending request');
    finish({requestId:request.requestId,model:'synthetic',incomplete:false,text:JSON.stringify({schemaVersion:2,answer:'A stronger verb would make the rain more immediate.',strengths:['A clear station setting.'],findings:[{text:'Consider the sound of the rain.',evidence:'Rain tapped the glass roof.',editIds:['e1']}],edits:[{id:'e1',sceneIndex:0,original:'Rain tapped the glass roof.',replacement:'Rain drummed against the glass roof.',reason:'A stronger sound.',role:'editor'}]})});finish=null;
  },
  finishConsolidatedReview() {
    if(!reviewRequest||!reviewFinish)throw new Error('No review');
    reviewFinish({schemaVersion:1,reviewId:'consolidated-review',requestId:reviewRequest.requestId,model:'synthetic',scope:reviewRequest.scope,edits:[],readingFeedback:[
      {coverageId:'mechanical',path,reviewer:'Mechanical review',feedback:{overview:'No mechanical errors found.',strengths:[],improvements:[]}},
      {coverageId:'contextual',path,reviewer:'Story and clarity review',feedback:{overview:'The station atmosphere builds tension around Mara’s wait.',strengths:['Rain gives the station a distinct sound.'],improvements:[{text:'Consider echoing the rain image later.',evidence:'Rain tapped the glass roof.',editIds:[]}]}},
      {coverageId:'consolidation',path:'Selected review scope',reviewer:'Consolidated review',feedback:{overview:'The scene has a clear setting and a focused wait. The reviewers agree the prose reads cleanly; the story reviewer sees one optional opportunity.',assessment:{strengths:'The stopped clock and rain establish an unsettled station, while the final carriage gives Mara’s waiting a clear focus.',improvements:'Consider echoing the rain image at the carriage’s arrival. This is an optional story choice; the mechanical reviewer found no correction needed.'},strengths:[],improvements:[]}}
    ]});reviewFinish=null;
  },
  finishGroundedReview(count:number) {
    if(!reviewRequest||!reviewFinish)throw new Error('No review');
    reviewFinish({schemaVersion:1,reviewId:'grounded-review',requestId:reviewRequest.requestId,model:'synthetic',scope:reviewRequest.scope,edits:[],readingFeedback:[{path,reviewer:'Editor',feedback:{overview:'A clear, atmospheric scene.',strengths:['The station has a distinct sound.'],improvements:Array.from({length:count},()=>({text:'Consider echoing this image later.',evidence:'Rain tapped the glass roof.',editIds:[]}))}}]});reviewFinish=null;
  },
  finishAnswer() {if(!request||!finish)throw new Error('No pending request');finish({requestId:request.requestId,text:'Validated final answer.',model:'synthetic',incomplete:false});finish=null;},
  select(text='Rain tapped the glass roof.') {const view=EditorView.findFromDOM(document.querySelector('.cm-content')!)!;const from=view.state.doc.toString().indexOf(text);view.dispatch({selection:{anchor:from,head:from+text.length},scrollIntoView:true});view.focus();},
  async finish() {if(!request||!finish)throw new Error('No pending request');const replacement='Rain drummed against the glass roof.';proposal={id:'native-review',kind:'apply',proposalId:request.requestId,path,baseHash:await hash(source),replacementHash:await hash(source.replace('Rain tapped the glass roof.',replacement)),diffHash:'synthetic-diff',baseText:source,replacementText:source.replace('Rain tapped the glass roof.',replacement),origin,expiresAtMs:Date.now()+300000,parentReceiptId:null};finish({requestId:request.requestId,text:'One possible revision, ready for your review.',model:'synthetic',incomplete:false,proposalId:request.requestId,replacementText:replacement});finish=null;},
  state:()=>({source,original,applied,canceled,rejected,sent,reviewed,reviewCalls,request}),
}});
