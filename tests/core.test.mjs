import {test} from 'node:test';import assert from 'node:assert/strict';import {forecast,DEFAULTS,normalize,csv,workDate} from '../core.mjs';import {loadProject} from '../github.mjs';
const task=(x={})=>({title:'Task',owners:['14ellisj'],estimate:24,spent:null,remaining:null,done:false,status:'Todo',priority:'',...x});
test('24h weekly capacity completes 3 estimated days on Friday, with independent owner queues',()=>{const rows=forecast([task(),task({owners:['MattySolja']}),task()],DEFAULTS,'2026-10-19');assert.deepEqual(rows.map(r=>r.forecast),['2026-10-23','2026-10-23','2026-10-30']);});
test('weekends and fractional working days',()=>{assert.equal(workDate('2026-10-23',1.5),'2026-10-26');assert.equal(workDate('2026-10-24',1),'2026-10-26');});
test('missing estimate is excluded without delaying either developer',()=>{const rows=forecast([task({estimate:null}),task(),task({owners:['MattySolja']})],DEFAULTS,'2026-10-19');assert.equal(rows[0].reason,'Estimate needed');assert.equal(rows[0].forecast,null);assert.equal(rows[1].forecast,'2026-10-23');assert.equal(rows[1].cautious,'2026-10-27');assert.equal(rows[2].forecast,'2026-10-23');});
test('overruns need remaining effort; spent is not inferred from calendar age',()=>{let r=forecast([task({spent:25})],DEFAULTS,'2026-10-19')[0];assert.equal(r.overrun,true);assert.equal(r.forecast,null);r=forecast([task({spent:25,remaining:4})],DEFAULTS,'2026-10-19')[0];assert.equal(r.forecast,'2026-10-19');assert.equal(r.overrun,true);});
test('zero capacity, multiple and unknown owners are never silently scheduled',()=>{for(const t of [task({owners:[]}),task({owners:['someone']}),task({owners:['14ellisj','MattySolja']})])assert.equal(forecast([t],DEFAULTS,'2026-10-19')[0].forecast,null);assert.equal(forecast([task()],{...DEFAULTS,jake:0},'2026-10-19')[0].reason,'No weekly capacity');});
test('in-progress takes precedence and closed tasks consume no capacity',()=>{const r=forecast([task({title:'later'}),task({title:'active',status:'In progress'}),task({done:true})],DEFAULTS,'2026-10-19');assert.equal(r[0].title,'active');assert.equal(r[1].forecast,'2026-10-30');assert.equal(r[2].forecast,null);});
test('normalisation distinguishes missing from zero, converts days, and ignores archived content',()=>{const item={id:'x',content:{title:'Example',state:'OPEN'},fieldValues:{nodes:[{field:{name:'Estimate'},number:2},{field:{name:'Time spent'},number:0}]}};const t=normalize(item,DEFAULTS);assert.equal(t.estimate,16);assert.equal(t.spent,0);assert.equal(t.progress,null);assert.equal(normalize({...item,isArchived:true},DEFAULTS),null);});
test('CSV escapes formulas, quotes and multiline titles',()=>{const result=csv([task({title:'=HYPERLINK("x")\nnext',reason:''})]);assert.ok(result.includes('"\'=HYPERLINK(""x"")\nnext"'));});
test('GitHub fetch paginates and never returns partial data on errors',async()=>{let call=0;const mock=async(url,options)=>{call++;assert.equal(url,'https://api.github.com/graphql');assert.equal(JSON.parse(options.body).variables.cursor,call===1?null:'next');return {ok:true,json:async()=>({data:{organization:{projectV2:{title:'Project',items:{nodes:[{id:call}],pageInfo:{hasNextPage:call===1,endCursor:'next'}}}}}})};};const p=await loadProject('test',mock);assert.equal(p.items.length,2);await assert.rejects(loadProject('test',async()=>({ok:true,json:async()=>({errors:[{message:'denied'}]})})),/permissions/);});
import {monday,weeklyHours,changesSince,validateReport} from '../core.mjs';
test('capacity exceptions can pause a week without losing queued effort',()=>{const settings={...DEFAULTS,exceptions:[{week:'2026-10-19',MattySolja:24,'14ellisj':0}]};assert.equal(monday('2026-10-25'),'2026-10-19');assert.equal(weeklyHours('14ellisj',settings,'2026-10-22'),0);assert.equal(forecast([task()],settings,'2026-10-19')[0].forecast,'2026-10-30');});
test('reduced weekly capacity and cautious buffer affect completion',()=>{const r=forecast([task()],{...DEFAULTS,exceptions:[{week:'2026-10-19',MattySolja:24,'14ellisj':12}]},'2026-10-19')[0];assert.equal(r.forecast,'2026-10-28');assert.equal(r.cautious,'2026-10-29');});
test('dependencies schedule prerequisites before dependent tasks across owners',()=>{const r=forecast([task({id:'b',dependencies:['a']}),task({id:'a',owners:['MattySolja']})],DEFAULTS,'2026-10-19');assert.equal(r.find(t=>t.id==='a').forecast,'2026-10-23');assert.equal(r.find(t=>t.id==='b').forecast,'2026-10-30');assert.equal(r.find(t=>t.id==='b').cautious,'2026-11-05');});
test('cycles, missing dependencies, and blocked tasks never receive a date',()=>{for(const list of [[task({id:'a',dependencies:['b']}),task({id:'b',dependencies:['a'],owners:['MattySolja']})],[task({id:'a',dependencies:['absent']})],[task({blocked:true})]])assert.ok(forecast(list,DEFAULTS,'2026-10-19').every(t=>t.forecast===null));});
test('completed dependencies do not delay delivery',()=>{const r=forecast([task({id:'b',dependencies:['a']}),task({id:'a',done:true})],DEFAULTS,'2026-10-19');assert.equal(r.find(t=>t.id==='b').forecast,'2026-10-23');});
test('changes distinguish completion, slips, additions and removals',()=>{const old=[task({id:'1',forecast:'2026-10-23'}),task({id:'2',forecast:'2026-10-23'}),task({id:'3'})];const now=[task({id:'1',done:true}),task({id:'2',forecast:'2026-10-26'}),task({id:'4'})];assert.deepEqual(changesSince(old,now).map(x=>x.kind),['Completed','Slipped','Added','Removed from view']);});
test('report validation rejects nonreports and out-of-range capacities',()=>{assert.throws(()=>validateReport({}),/valid WattSwap/);const r={format:'wattswap-report',version:1,capturedAt:'2026-10-21T12:00:00Z',start:'2026-10-21',data:{syncedAt:'2026-10-21T12:00:00Z',items:[]},rows:[],settings:{...DEFAULTS,exceptions:[]},overrides:{}};assert.equal(validateReport(r).settings.matt,24);assert.throws(()=>validateReport({...r,settings:{...r.settings,matt:-1}}));});

test('public snapshot excludes credentials, unrelated fields and archived items', async()=>{
 const {publicProject}=await import('../github.mjs');
 const item={id:'one',content:{title:'Task',body:'private body',assignees:{nodes:[{login:'Jake',email:'private'}]}},fieldValues:{nodes:[{field:{name:'Estimate'},number:3},{field:{name:'Private notes'},text:'secret'}]}};
 const result=publicProject({title:'WattSwap',url:'https://github.com/orgs/OffGrid-Pro/projects/9',syncedAt:new Date().toISOString(),token:'credential',items:[item,{...item,id:'archived',isArchived:true}]});
 assert.equal(result.items.length,1);assert.equal(result.items[0].fieldValues.nodes.length,1);
 for(const value of ['credential','private body','Private notes','email'])assert.equal(JSON.stringify(result).includes(value),false);
});
test('public feed uses a relative uncached URL and rejects unavailable or invalid snapshots',async()=>{
 const {loadPublicProject}=await import('../github.mjs');
 const snapshot={items:[],syncedAt:new Date().toISOString()};
 assert.deepEqual(await loadPublicProject(async(url,options)=>{assert.equal(url,'./project-data.json');assert.equal(options.cache,'no-store');return {ok:true,json:async()=>snapshot};}),snapshot);
 await assert.rejects(()=>loadPublicProject(async()=>({ok:false})),/not available/);
 await assert.rejects(()=>loadPublicProject(async()=>({ok:true,json:async()=>({items:[]})})),/invalid/);
});

test('unplanned prerequisites still block dependants but not unrelated work',()=>{
 const rows=forecast([task({id:'a',estimate:null}),task({id:'b',dependencies:['a']}),task({id:'c'})],DEFAULTS,'2026-10-19');
 assert.equal(rows[1].reason,'Dependency needs planning');assert.equal(rows[1].forecast,null);assert.equal(rows[1].cautious,null);
 assert.equal(rows[2].forecast,'2026-10-23');assert.equal(rows[2].cautious,'2026-10-27');
});
test('blocked and overrun tasks without remaining effort do not consume capacity',()=>{
 const rows=forecast([task({blocked:true}),task({spent:25}),task()],DEFAULTS,'2026-10-19');
 assert.equal(rows[0].forecast,null);assert.equal(rows[1].forecast,null);assert.equal(rows[2].forecast,'2026-10-23');
});

import {subtaskProgress} from '../core.mjs';
import {publicProject} from '../github.mjs';
test('headline percentages match GitHub and keep actual assignees',()=>{
 for(const [completed,expected] of [[27,77],[29,82],[31,88],[26,74]]){
  const item={id:'app',content:{title:'App',state:'OPEN',subIssuesSummary:{completed,total:35},assignees:{nodes:[{login:'14ellisj'}]}},fieldValues:{nodes:[]}};
  const row=normalize(item,DEFAULTS);assert.equal(row.progress,expected);assert.deepEqual(row.owners,['14ellisj']);assert.equal(row.done,false);
 }
 assert.equal(subtaskProgress({subIssuesSummary:{completed:2,total:0}}),null);
 assert.equal(subtaskProgress({subIssuesSummary:{completed:4,total:3}}),null);
 assert.equal(subtaskProgress({subIssuesSummary:{completed:0,total:3}}),0);
});
const connection=(nodes,hasNextPage=false,endCursor=null)=>({nodes,pageInfo:{hasNextPage,endCursor}});
const issueContent=(id,children=0,owner='MattySolja')=>({id,url:'https://github.com/org/repo/issues/'+id,title:'Task '+id,state:'OPEN',subIssuesSummary:{completed:0,total:children},assignees:{nodes:[{login:owner}]}});
test('loads paginated descendants outside the project, preserving owners and project fields',async()=>{
 const root=issueContent('root',2),child=issueContent('child',1),grandchild=issueContent('grandchild',0,'14ellisj'),existing=issueContent('existing');
 let calls=0;
 const result=await loadProject('test',async(url,options)=>{
  calls++;const {variables}=JSON.parse(options.body);let data;
  if(!variables.id)data={organization:{projectV2:{title:'Project',items:connection([{id:'p1',content:root},{id:'p2',content:existing,fieldValues:{nodes:[{field:{name:'Estimate'},number:2}]}}])}}};
  else if(variables.id==='root'&&!variables.cursor)data={node:{subIssues:connection([{...child,parent:{url:root.url}}],true,'next')}};
  else if(variables.id==='root')data={node:{subIssues:connection([{...existing,parent:{url:root.url}}])}};
  else data={node:{subIssues:connection([{...grandchild,parent:{url:child.url}}])}};
  return {ok:true,json:async()=>({data})};
 });
 assert.equal(calls,4);assert.equal(result.items.length,4);
 assert.equal(result.items.find(i=>i.content.id==='existing').fieldValues.nodes[0].number,2);
 const snapshot=publicProject(result);
 assert.equal(snapshot.items.find(i=>i.content.title==='Task child').content.assignees.nodes[0].login,'MattySolja');
 assert.equal(snapshot.items.find(i=>i.content.title==='Task grandchild').content.parent.url,child.url);
});
test('inaccessible project items remain visible as an explicit coverage count',async()=>{
 const result=await loadProject('test',async()=>({ok:true,json:async()=>({data:{organization:{projectV2:{title:'Project',items:connection([{id:'hidden',content:null},{id:'archived',content:null,isArchived:true}])}}}})}));
 assert.equal(publicProject(result).unavailableItems,1);assert.equal(publicProject(result).items.length,0);
});
test('subtask fetch errors cannot publish a silently truncated tree',async()=>{
 let calls=0;await assert.rejects(()=>loadProject('test',async()=>({ok:true,json:async()=>++calls===1?{data:{organization:{projectV2:{title:'Project',items:connection([{id:'p',content:issueContent('root',1)}])}}}}:{errors:[{message:'denied'}]}})),/permissions/);
});


import {projectHierarchy} from '../core.mjs';
test('project sections retain nested relationships and do not mix repositories',()=>{
 const item=(id,repo,parent)=>({id,content:{title:id,url:`https://github.com/OffGrid-Pro/${repo}/issues/${id}`,parent:parent?{url:parent}:undefined}});
 const root=item('1','WattSwap-App'),child=item('2','WattSwap-App',root.content.url),grand=item('3','WattSwap-App',child.content.url),cloud=item('4','Wattswap-cloud-service');
 const items=[root,child,grand,cloud];const sections=projectHierarchy(items,items.map(i=>({id:i.id})));
 assert.deepEqual(sections.map(s=>s.name),['Cloud','Hub','App','Fleet management Website','Workflow / experience','Modules']);
 assert.equal(sections[0].children[0].row.id,'4');assert.equal(sections[2].children.length,1);
 assert.equal(sections[2].children[0].children[0].children[0].row.id,'3');
 assert.equal(sections[1].children.length,0);
});
test('cross-repository descendants stay with their project parent and cycles do not recurse',()=>{
 const a={id:'a',content:{url:'https://github.com/OffGrid-Pro/Wattswap-cloud-service/issues/1'}},b={id:'b',content:{url:'https://github.com/OffGrid-Pro/WattSwap-App/issues/1',parent:{url:a.content.url}}};
 let sections=projectHierarchy([a,b],[{id:'a'},{id:'b'}]);
 assert.equal(sections[0].children[0].children[0].row.id,'b');assert.equal(sections[2].children.length,0);
 a.content.parent={url:b.content.url};sections=projectHierarchy([a,b],[{id:'a'},{id:'b'}]);
 assert.equal(sections[0].children[0].children.length,0);
 assert.doesNotThrow(()=>JSON.stringify(sections));
});
