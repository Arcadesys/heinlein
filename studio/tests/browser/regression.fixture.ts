// Core-flow regression host. Test entry only; never imported by production.
// The project, its chapters and scenes live in sessionStorage, so a reload is a
// real "quit and reopen". The AI provider is a recording mock: no network, no account.
import {EditorView} from '@codemirror/view';
import {mountStudio} from '../../src/studio';
import {installTooltips} from '../../src/tooltip';
import {syntheticProjects,type ProjectSeed} from '../projectBridge';
import {sha256Hex} from '../sha256';
import type {ProposalBinding,ProposalReceipt,ProposalReview,QuestionRequest,QuestionRevisionTarget} from '../../src/localCore';
import '../../src/fonts.bundle';import '../../src/style.css';

const key='heinlein-regression-v1';
let seed:ProjectSeed|undefined;try{seed=JSON.parse(sessionStorage.getItem(key)??'null')??undefined;}catch{}
// Real SHA-256, so revision proposals pass the renderer's whole-file lineage check.
const fixture=syntheticProjects(seed,state=>sessionStorage.setItem(key,JSON.stringify(state)),{hash:sha256Hex});
if(!fixture.manuscripts['local-a']){
 fixture.seedMovement();
 // Readable prose with two paragraphs, so selection, notes and revision have something real to work on.
 fixture.documents['local-a']['ms/arrival.md']='The ferry came in late, as it always did.\n\nMarlo counted the crates twice.\n';
 sessionStorage.setItem(key,JSON.stringify(fixture.state()));
}
if(new URLSearchParams(location.search).has('save-failure'))fixture.setFailSave(true);

type ProviderCall={kind:'ask'|'revise';question:string;context:string;notesOnly:boolean;target?:QuestionRevisionTarget};
const providerCalls:ProviderCall[]=[];
const model='mock-model';
// ?no-ai: no AI account is connected (signed out), so AI actions should stay out of the way.
const signedIn=!new URLSearchParams(location.search).has('no-ai');
fixture.core.questionStatus=async()=>({configured:true,model,selectedModel:model,models:[{slug:model,displayName:'Mock model'}],accounts:[{id:'mock-account',label:'Mock account',signedIn,planEnabled:true}],activeAccountId:'mock-account',generation:1,usageLimited:false,signInPending:false,message:signedIn?'Mock provider: no live model':'Not signed in'});
fixture.core.askQuestion=async(request:QuestionRequest,_connection,onProgress)=>{
 providerCalls.push({kind:'ask',question:request.question,context:request.context,notesOnly:Boolean(request.notesOnly)});
 onProgress?.('MOCK');
 const text=JSON.stringify({schemaVersion:2,answer:'MOCK ANSWER: the passage reads clearly.',strengths:['Concrete detail.'],findings:[],edits:[]});
 return{requestId:request.requestId,model,text,incomplete:false};
};
fixture.core.cancelQuestion=async()=>true;
// Suggest revision: the mock upper-cases the selected passage (and drops notes in a
// notes-only request, with their {== ==} marks, as the native crate does when a note is addressed).
const origin={kind:'nativeOpenAi' as const,sessionId:'',clientLabel:'',identityAssurance:'unverifiedProviderMetadata' as const,provider:'openai' as const,model,requestId:'mock'};
const proposals=new Map<string,ProposalReview>();const receipts:ProposalReceipt[]=[];
const utf8=new TextEncoder(),utf8Out=new TextDecoder();
const revise=(text:string,notesOnly:boolean)=>(notesOnly?text.replace(/\s*\{>>[\s\S]*?<<\}/g,'').replace(/\{==([\s\S]*?)==\}/g,'$1'):text).toUpperCase();
fixture.core.suggestQuestionRevision=async(request:QuestionRequest,_connection,target:QuestionRevisionTarget)=>{
 const notesOnly=Boolean(request.notesOnly);
 providerCalls.push({kind:'revise',question:request.question,context:request.context,notesOnly,target});
 const base=fixture.documents['local-a'][target.path],bytes=utf8.encode(base);
 const replacement=revise(target.selectedText,notesOnly);
 const replacementText=utf8Out.decode(bytes.slice(0,target.fromUtf8))+replacement+utf8Out.decode(bytes.slice(target.toUtf8));
 const proposalId=`mock-proposal-${providerCalls.length}`;
 proposals.set(proposalId,{id:`review-${proposalId}`,kind:'apply',proposalId,path:target.path,baseHash:fixture.hash(base),replacementHash:fixture.hash(replacementText),diffHash:'mock-diff',baseText:base,replacementText,origin,expiresAtMs:Date.now()+300_000,parentReceiptId:null});
 return{requestId:request.requestId,model,text:'MOCK REVISION ready for your review.',proposalId,replacementText:replacement,incomplete:false};
};
const receipt=(p:ProposalReview,kind:'apply'|'reject',status:ProposalReceipt['status']):ProposalReceipt=>{const r:ProposalReceipt={id:`receipt-${receipts.length+1}`,kind,proposalId:p.proposalId,path:p.path,baseHash:p.baseHash,replacementHash:p.replacementHash,diffHash:p.diffHash,origin,parentReceiptId:null,status,message:null,createdAtMs:Date.now(),revertAvailable:false};receipts.unshift(r);return r;};
Object.assign(fixture.core,{
 listProposals:async()=>({pending:[],receipts:structuredClone(receipts)}),
 reviewProposal:async(_id:string,proposalId:string)=>{const p=proposals.get(proposalId);if(!p)throw Error('Mock proposal missing');return structuredClone(p);},
 reviewProposalRevert:async()=>{throw Error('Mock revert unavailable');},
 cancelProposalReview:async()=>{},
 applyProposalReview:async(_id:string,binding:ProposalBinding)=>{const p=proposals.get(binding.proposalId)!;if(fixture.hash(fixture.documents['local-a'][p.path])!==p.baseHash)throw Error('Mock source changed');fixture.documents['local-a'][p.path]=p.replacementText;sessionStorage.setItem(key,JSON.stringify(fixture.state()));proposals.delete(p.proposalId);return{receipt:receipt(p,'apply','completed'),warning:null};},
 rejectProposal:async(_id:string,proposalId:string)=>{const p=proposals.get(proposalId)!;proposals.delete(proposalId);return receipt(p,'reject','rejected');},
});
// Same start-up as main.ts: mount, then readable tooltips.
const app=mountStudio(document.querySelector<HTMLElement>('#app')!,fixture.core);
installTooltips();
// Select exact text in the open editor the way a drag would, then focus it.
const select=(text:string)=>{const view=EditorView.findFromDOM(document.querySelector('.cm-content')!)!;const from=view.state.doc.toString().indexOf(text);if(from<0)throw Error(`Text not in editor: ${text}`);view.dispatch({selection:{anchor:from,head:from+text.length},scrollIntoView:true});view.focus();};
Object.assign(window,{regression:{fixture,app,providerCalls,select}});
