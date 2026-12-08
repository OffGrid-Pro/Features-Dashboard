import {DEFAULTS,PEOPLE,projectHierarchy,subtaskProgress,normalize,forecast,csv,weeklyHours,monday,changesSince,number,validateReport} from './core.mjs?v=20261208-project-hierarchy';
import {loadProject,loadPublicProject} from './github.mjs?v=20261208-project-hierarchy';
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let settings={...DEFAULTS};try{const saved=JSON.parse(localStorage.getItem('offgrid-settings')||'{}');for(const key of Object.keys(DEFAULTS)){if(typeof saved[key]===typeof DEFAULTS[key])settings[key]=saved[key];}}catch{}
settings.exceptions=[];
let sample=false;
let overrides={}, baseline=null, refreshTimer=null, lastAttempt=0, lastChecked=null, generation=0;
let start=today, data=null,token='',mode='empty',filter='all',rows=[],visible=[],busy=false;
const date=d=>d?new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'2-digit',timeZone:'Europe/London'}):'Not forecast';
const hours=n=>n===null?'—':`${Math.round(n*10)/10}h`;
function notice(message,error=false){$('notice').textContent=message;$('notice').className='notice'+(error?' error':'');}
const expandedBranches=new Set();
function branchHTML(node, scope, matches=null){
 const children=node.children.map(child=>branchHTML(child,scope,matches)).filter(Boolean);
 if(matches&&!matches.has(node.row.id)&&!children.length)return '';
 const row=node.row, summary=node.content?.subIssuesSummary;
 const progress=subtaskProgress(node.content);
 const status=progress!==null?`${progress}% · ${summary.completed} of ${summary.total} subtasks complete`:row.done?'Complete':/^todo$/i.test(row.status)?'To do':row.status;
 const owner=row.owners.length?'Assigned to '+row.owners.map(login=>PEOPLE[login]||login).join(', '):'Unassigned';
 const key=scope+':'+row.id;
 const heading=`<span class="branch-title">${esc(row.title)}</span><span class="branch-meta">${esc(status)}<span>${esc(owner)}</span></span>`;
 const link=/^https:\/\/github\.com\//.test(row.url)?`<a class="issue-link" href="${esc(row.url)}" target="_blank" rel="noopener">Open in GitHub</a>`:'';
 const planning=`<p class="branch-planning">${esc(row.forecast?'Expected finish: '+date(row.forecast):'No finish date recorded')}</p>`;
 if(!node.children.length)return `<li class="task-leaf"><div class="branch-heading">${heading}</div>${link}${planning}</li>`;
 return `<li><details class="task-branch" data-branch="${esc(key)}" ${matches||expandedBranches.has(key)?'open':''}><summary>${heading}<span class="branch-toggle"><span class="when-closed">Show subtasks</span><span class="when-open">Hide subtasks</span></span></summary><div class="branch-body">${link}${planning}<ul class="task-children">${children.join('')}</ul></div></details></li>`;
}
function renderHierarchy(target,scope,matches=null){
 const sections=projectHierarchy(data?.items||[],rows);
 target.innerHTML=sections.map(section=>{
  const children=section.children.map(node=>branchHTML(node,scope,matches)).filter(Boolean);
  if(matches&&!children.length)return '';
  const empty=!section.repo?'No tasks grouped here yet.':`No ${section.name} tasks are available in this feed. This may mean there are no tasks or the sync needs repository access.`;
  const key=scope+':section:'+section.id;
  return `<li class="project-section"><details data-branch="${esc(key)}" ${matches||expandedBranches.has(key)?'open':''}><summary><span class="branch-title">${esc(section.name)}</span><span class="section-count">${section.children.length?section.children.length+' main task'+(section.children.length===1?'':'s'):'No tasks in this feed'}</span><span class="branch-toggle"><span class="when-closed">View section</span><span class="when-open">Close section</span></span></summary>${children.length?`<ul class="task-children">${children.join('')}</ul>`:`<p class="section-empty">${esc(empty)}</p>`}</details></li>`;
 }).join('');
 for(const detail of target.querySelectorAll('details[data-branch]'))detail.addEventListener('toggle',()=>{if(detail.open)expandedBranches.add(detail.dataset.branch);else expandedBranches.delete(detail.dataset.branch);});
}
function renderBrief(){
 $('workSection').hidden=false;
 $('projectSummary').textContent='Fleet management, section by section';
 $('decisionLine').textContent='Choose a section, then open a task to see its subtasks and progress.';
 renderHierarchy($('workHeadlines'),'overview');
}

function render(){
 const tasks=(data?.items||[]).map(i=>normalize(i,settings)).filter(Boolean).map(t=>({...t,...overrides[t.id],localOverride:Boolean(overrides[t.id])}));rows=forecast(tasks,settings,start);
 const complete=rows.filter(t=>t.done).length;const active=rows.filter(t=>!t.done&&/progress|review/i.test(t.status)).length;
 $('projectName').textContent=data?.title || (sample?'Sample project':'OffGrid Fleet management');
 renderBrief();
 $('coverageWarning').hidden=!data?.unavailableItems;
 $('coverageWarning').textContent=data?.unavailableItems?`${data.unavailableItems} project items are missing because the shared feed cannot read them. A maintainer needs to update its GitHub repository access.`:'';
 const attention=rows.filter(t=>t.overrun||t.late).length;
 $('completed').textContent=data?`${complete} / ${rows.length}`:'—';$('completionNote').textContent=data?`${rows.length?Math.round(complete/rows.length*100):0}% of tasks completed`:'Waiting for project data';$('completionBar').style.width=`${rows.length?complete/rows.length*100:0}%`;
 $('inProgress').textContent=data?active:'—';$('attention').textContent=data?attention:'—';$('capacity').innerHTML=`${weeklyHours('MattySolja',settings,start)+weeklyHours('14ellisj',settings,start)}<span> hrs</span>`;
 $('team').innerHTML=Object.entries(PEOPLE).map(([login,name])=>`<div class="person"><span class="avatar">${name[0]}</span><div><b>${name}</b><small>${data?rows.filter(t=>!t.done&&t.owners.includes(login)).length+' open tasks':'@'+login}</small></div><strong>${weeklyHours(login,settings,start)} <span>hrs / week</span></strong></div>`).join('');
 const groups=[['Prototype','Required for prototype'],['Rollout','Required for rollout'],['Future plans','Future Plans']];
 const search=$('search').value.trim().toLowerCase();const owner=$('owner').value;const phase=$('phase').value;
 const phaseLabels=groups.map(([,label])=>label.toLowerCase());
 visible=rows.filter(t=>(phase==='all'||phase==='unset'&&!t.labels.some(label=>phaseLabels.includes(label.toLowerCase()))||t.labels.some(label=>label.toLowerCase()===phase.toLowerCase()))&&(t.title+' #'+(t.number??'')).toLowerCase().includes(search)&&(owner==='all'||owner==='unassigned'&&!t.owners.length||t.owners.includes(owner))&&(filter==='all'||filter==='done'&&t.done||filter==='active'&&!t.done&&/progress|review/i.test(t.status)||filter==='attention'&&(t.overrun||t.late)||filter==='planning'&&!t.done&&!t.forecast));
 $('clearFilters').hidden=!(search || phase!=='all' || owner!=='all' || filter!=='all');
 $('taskCount').textContent=rows.length;
 renderHierarchy($('taskTree'),'tasks',search||phase!=='all'||owner!=='all'||filter!=='all'?new Set(visible.map(t=>t.id)):null);
 $('empty').hidden=Boolean(data && visible.length);
 $('emptyTitle').textContent=data?(rows.length?'No matching tasks':'No visible tasks in this project'):'No tasks loaded';
 $('emptyText').textContent=data?(rows.length?'Try a different search or filter.':'Archived and inaccessible items are excluded.'):'Retry the shared project or explore the dashboard with sample tasks.';
 $('emptyConnect').hidden=Boolean(data);$('demo').hidden=true;
 $('shown').textContent=data?`Showing ${visible.length} of ${rows.length} tasks${sample?' (sample data)':''}`:'No tasks loaded';
 $('export').disabled=!visible.length;
 $('sourceLabel').textContent=mode==='public'?'Published project':mode==='live'?'Direct GitHub connection':mode==='demo'?'Sample data':mode==='snapshot'?'Saved report':'Shared GitHub project';
 $('syncTime').textContent=data?'Updated '+new Date(data.syncedAt).toLocaleString('en-GB',{timeZone:'Europe/London'})+' UK time':'WattSwap project 9';
 $('refresh').disabled=busy;
 $('refresh').textContent=busy?'Checking…':'Refresh';
 $('connectButton').textContent=token?'Connection settings':'Advanced connection';
 $('syncHelp').hidden=Boolean(data && mode!=='public');
 renderChanges();updateFreshness();$('reportExport').disabled=!data;$('baselineReset').disabled=!data;
}
$('showDetails').onchange=()=>{ $('tasks').classList.toggle('expanded', $('showDetails').checked); };
$('clearFilters').onclick=()=>{
 $('search').value=''; $('phase').value='all'; $('owner').value='all';
 document.querySelector('[data-filter="all"]').click();
 $('search').focus();
};
function openConnect(){$('connectionError').textContent='';$('connection').showModal();}
$('connectButton').onclick=openConnect;$('emptyConnect').onclick=()=>syncPublic();
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>$(b.dataset.close).close();
async function sync(candidate){
 if(busy)return;const requestGeneration=generation;busy=true;lastAttempt=Date.now();render();$('load').disabled=true;$('connectionError').textContent='';
 try{const result=await loadProject(candidate);if(requestGeneration!==generation)return;const switching=mode!=='live';if(switching){overrides={};baseline=null;}token=candidate;sample=false;data=result;mode='live';$('token').value='';$('connection').close();notice(`Loaded ${result.title}. Estimates use ${settings.hoursPerDay} hours per day. Local adjustments, if any, remain applied.`);render();if(!baseline)baseline={capturedAt:result.syncedAt,rows:structuredClone(rows)};configureRefresh();}
 catch(error){if(requestGeneration!==generation)return;const message=error.name==='TimeoutError'?'GitHub took too long to respond. Please retry.':error.message||'Unable to connect to GitHub.';$('connectionError').textContent=message;notice(message+(data?' The previously loaded data is still shown.':''),true);}
 finally{busy=false;$('load').disabled=false;render();}
}
async function syncPublic(manual=false){
 if(busy)return;const requestGeneration=generation;busy=true;lastAttempt=Date.now();render();
 try{const result=await loadPublicProject();if(requestGeneration!==generation)return;
 const unchanged=mode==='public'&&data?.syncedAt===result.syncedAt;lastChecked=new Date();
 if(mode!=='public'){overrides={};baseline=null;}token='';sample=false;data=result;mode='public';
 notice(manual?(unchanged?'Checked just now. You are viewing the latest published data; GitHub changes may still be waiting for the next sync.':'Loaded the latest published project data.'):'');render();
 if(!baseline)baseline={capturedAt:result.syncedAt,rows:structuredClone(rows)};
 }catch(error){if(requestGeneration===generation)notice((error.message||'Unable to load the shared project.')+(data?' The previously loaded data is still shown.':''),true);}
 finally{busy=false;configureRefresh();render();}
}
$('connectionForm').onsubmit=e=>{e.preventDefault();sync($('token').value.trim());};$('refresh').onclick=()=>token?sync(token):syncPublic(true);
$('disconnect').onclick=()=>{generation++;token='';data=null;mode='empty';overrides={};baseline=null;configureRefresh();$('token').value='';$('connection').close();notice('Disconnected. Project data has been cleared from this tab.');render();};
$('settingsButton').onclick=()=>{for(const key of Object.keys(DEFAULTS))$('settingsForm').elements[key].value=settings[key];$('start').value=start;renderExceptions();$('settings').showModal();};
$('settingsForm').onsubmit=e=>{e.preventDefault();const form=new FormData(e.target);const exceptions=[];for(const row of $('exceptions').children){const week=monday(row.querySelector('[data-week]').value);if(exceptions.some(e=>e.week===week)){row.querySelector('[data-week]').setCustomValidity('Choose a different week; this week already has an exception.');row.querySelector('[data-week]').reportValidity();return;}exceptions.push({week,MattySolja:Number(row.querySelector('[data-matt]').value),'14ellisj':Number(row.querySelector('[data-jake]').value)});}settings.exceptions=exceptions;for(const key of Object.keys(DEFAULTS))settings[key]=typeof DEFAULTS[key]==='number'?Number(form.get(key)):form.get(key);start=$('start').value;try{localStorage.setItem('offgrid-settings',JSON.stringify(Object.fromEntries(Object.keys(DEFAULTS).map(k=>[k,settings[k]]))));notice('Planning preferences saved. Weekly exceptions and task adjustments stay in this tab; save a report to keep them.');}catch{notice('Forecasts recalculated. This browser could not save your settings.',true);}$('settings').close();configureRefresh();render();};
$('search').oninput=render;$('owner').onchange=render;$('phase').onchange=render;for(const b of document.querySelectorAll('[data-filter]'))b.onclick=()=>{filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',String(x===b));});render();};
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([csv(visible)],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`wattswap-${sample?'sample-':''}development-${today}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('demo').onclick=()=>{generation++;mode='demo';sample=true;token='';overrides={};baseline=null;configureRefresh();const demoTasks=[['Connect screen to live backend','MattySolja','In progress',2,6,25,'Required for prototype'],['Complete on-screen setup','14ellisj','In progress',3,28,70,'Required for prototype'],['Subscription verification','MattySolja','Todo',7,null,null,'Required for rollout'],['Remote monitoring view','14ellisj','Todo',15,null,null,'Required for rollout'],['Device layout refinements','14ellisj','Done',2,12,100,'Required for prototype'],['Explore supplier integrations',null,'Todo',null,null,null,'Future Plans']];data={syncedAt:new Date().toISOString(),items:demoTasks.map(([title,owner,status,estimate,spent,progress,label],i)=>({id:'sample-'+i,content:{title,number:i+1,state:status==='Done'?'CLOSED':'OPEN',assignees:{nodes:owner?[{login:owner}]:[]},labels:{nodes:[{name:label}]}},fieldValues:{nodes:[{field:{name:'Status'},name:status},{field:{name:'Estimate'},number:estimate},{field:{name:'Time spent'},number:spent},{field:{name:'Progress'},number:progress}]}}))};notice('');render();baseline={capturedAt:new Date().toISOString(),rows:structuredClone(rows)};renderChanges();};
function configureRefresh(){clearInterval(refreshTimer);refreshTimer=null;if((token||mode==='public'||mode==='empty')&&settings.refreshMinutes>0)refreshTimer=setInterval(()=>{if(!document.hidden&&!busy)(token?sync(token):syncPublic());},Math.max(1,settings.refreshMinutes)*60000);}
function updateFreshness(){
 const age=data?Math.max(0,Math.floor((Date.now()-Date.parse(data.syncedAt))/60000)):0;
 const stale=data&&age>Math.max(mode==='public'?90:15,settings.refreshMinutes*2);
 const frequency=settings.refreshMinutes?`Checks every ${settings.refreshMinutes} min while this tab is visible.`:'Automatic checks are off.';
 const checked=lastChecked?'Last checked at '+lastChecked.toLocaleTimeString('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'})+' UK time. ':'';
 $('checkInfo').textContent=checked+frequency;
 $('freshness').classList.toggle('error',Boolean(stale && (mode==='public'||mode==='live')));
 $('freshness').textContent=mode==='public'?(stale?'Published data is overdue.':'')
   :mode==='snapshot'?'This report shows data from the time it was saved.'
   :mode==='demo'?'These tasks are examples for exploring the dashboard.'
   :mode==='live'?`${stale?'The last update is overdue. ':''}${frequency}`
   :busy?'Loading published project data…':'';

}
setInterval(updateFreshness,60000);
document.addEventListener('visibilitychange',()=>{updateFreshness();if(!document.hidden&&(token||mode==='public'||mode==='empty')&&settings.refreshMinutes>0&&!busy&&Date.now()-lastAttempt>settings.refreshMinutes*60000)(token?sync(token):syncPublic());});
function renderExceptions(){ $('exceptions').innerHTML='';for(const e of settings.exceptions||[])addException(e); }
function addException(e={week:monday(start),MattySolja:settings.matt,'14ellisj':settings.jake}){
 const row=document.createElement('div');row.className='exception-row';row.innerHTML=`<label>Week containing<input data-week type="date" required value="${esc(e.week)}"></label><label>Matt hours<input data-matt type="number" min="0" max="168" step="0.5" required value="${e.MattySolja}"></label><label>Jake hours<input data-jake type="number" min="0" max="168" step="0.5" required value="${e['14ellisj']}"></label><button type="button" aria-label="Remove week">×</button>`;row.querySelector('button').onclick=()=>row.remove();row.querySelector('[data-week]').oninput=event=>event.target.setCustomValidity('');$('exceptions').append(row);
}
$('addException').onclick=()=>{if($('exceptions').children.length<104)addException();};
function renderChanges(){
 if(!data){$('baselineLabel').textContent='Compare against a saved report from last week.';$('changes').textContent='Load your project to track changes.';return;}
 const planning=rows.filter(t=>!t.done&&!t.forecast);
 const change=baseline?changesSince(baseline.rows,rows):[];
 $('baselineLabel').textContent=baseline?'Compared with '+new Date(baseline.capturedAt).toLocaleString('en-GB',{timeZone:'Europe/London'})+' (includes local edits)':'No baseline yet. Open a previous report to compare.';
 const counts=['Completed','Slipped','Added','Forecast lost'].map(kind=>`<span class="summary-chip">${change.filter(c=>c.kind===kind).length} ${kind.toLowerCase()}</span>`).join('');
 $('changes').innerHTML=`<div class="change-counts">${counts}<span class="summary-chip">${planning.length} need planning</span></div><details ${change.length?'open':''}><summary>${change.length?'Show '+change.length+' changes':'No changes since baseline'}</summary>${change.map(c=>`<p><b>${esc(c.kind)}</b> ${esc(c.title)}${c.detail?'<small>'+esc(c.detail)+'</small>':''}</p>`).join('')}</details><details><summary>${planning.length} tasks need a decision or estimate</summary>${planning.map(t=>`<p><b>${esc(t.title)}</b><small>${esc(t.reason)}</small></p>`).join('')}</details>`;
}
$('baselineReset').onclick=()=>{baseline={capturedAt:new Date().toISOString(),rows:structuredClone(rows)};renderChanges();notice('Comparison baseline set to the current plan. Save a report for next week’s review.');};
function downloadJSON(value,name){const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('reportExport').onclick=()=>{downloadJSON({format:'wattswap-report',version:1,sample,capturedAt:new Date().toISOString(),start,settings,data,overrides,rows},`wattswap-${sample?'sample-':''}report-${today}.json`);notice('Report downloaded. It contains task details and local adjustments, but no token. Share only with intended viewers.');};
$('reportImport').onclick=()=>$('reportFile').click();$('baselineImport').onclick=()=>$('baselineFile').click();
async function readReport(file){if(!file||file.size>10*1024*1024)throw new Error('Choose a WattSwap JSON report smaller than 10 MB.');return validateReport(JSON.parse(await file.text()));}
$('reportFile').onchange=async e=>{try{const report=await readReport(e.target.files[0]);generation++;token='';$('token').value='';mode='snapshot';sample=report.sample;data=report.data;settings=report.settings;start=report.start;overrides=report.overrides;baseline={capturedAt:report.capturedAt,rows:report.rows};configureRefresh();render();notice('Saved '+(sample?'SAMPLE ':'')+'report opened locally. No information was uploaded. Forecast starts '+date(start)+'.');}catch{notice('Could not open that report. Choose an unmodified WattSwap JSON report smaller than 10 MB.',true);}finally{e.target.value='';}};
$('baselineFile').onchange=async e=>{try{const report=await readReport(e.target.files[0]);if(report.sample!==sample)throw new Error('Cannot compare sample and real reports.');baseline={capturedAt:report.capturedAt,rows:report.rows};renderChanges();notice('Comparison baseline loaded. Your current project and planning settings are unchanged.');}catch{notice('Could not use that comparison report. Choose a valid report with the same sample/live data type.',true);}finally{e.target.value='';}};
function updateNavigation(){
 const current=location.hash || '#overview';
 const detailed=current==='#tasks'||current==='#roadmap';
 $('detailView').hidden=!detailed;
 document.querySelector('.project-brief').hidden=detailed;
 if(detailed && !document.body.classList.contains('locked'))$('tasks').scrollIntoView();
 for(const link of document.querySelectorAll('nav a[href^="#"]')){
  if(link.hash===current)link.setAttribute('aria-current','location');
  else link.removeAttribute('aria-current');
 }
}
window.addEventListener('hashchange',updateNavigation);
updateNavigation();
render();
void syncPublic();
