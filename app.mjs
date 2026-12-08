import {DEFAULTS,PEOPLE,normalize,forecast,csv,weeklyHours,monday,changesSince,number,validateReport} from './core.mjs?v=20261208-clear-controls';
import {loadProject,loadPublicProject} from './github.mjs';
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
function renderBrief(){
 const list=$('workHeadlines');
 list.replaceChildren();
 $('workSection').hidden=!rows.length;
 $('decisionLine').textContent='';
 if(!rows.length){
  $('projectSummary').textContent=data?'No work items are visible in this project.':busy?'Loading project headlines…':'Project data is unavailable. Try Refresh.';
  return;
 }
 const content=new Map(data.items.map(item=>[item.id,item.content]));
 const urls=new Set(rows.map(row=>row.url).filter(Boolean));
 const headlines=rows.filter(row=>!urls.has(content.get(row.id)?.parent?.url));
 const open=rows.filter(row=>!row.done);
 const dates=open.map(row=>row.forecast).filter(Boolean).sort();
 if(!open.length)$('projectSummary').textContent='All project work is marked complete.';
 else if(!dates.length)$('projectSummary').textContent='There’s no delivery forecast yet.';
 else if(dates.length<open.length)$('projectSummary').textContent='Only part of the work has a finish date.';
 else $('projectSummary').textContent='The current forecast runs to '+date(dates.at(-1))+'.';
 const progressed=headlines.filter(row=>row.done || content.get(row.id)?.subIssuesSummary?.completed>0);
 let delivery='';
 if(open.length && progressed.length){
  delivery=$('projectSummary').textContent+' ';
  $('projectSummary').textContent=`${progressed.length} of ${headlines.length} work areas show completed work.`;
 }
 const flagged=open.filter(row=>row.blocked||row.overrun||row.late);
 const missingOwner=open.filter(row=>!row.owners.length).length;
 const missingEstimate=open.filter(row=>row.estimate===null && row.remaining===null).length;
 const planning=[];
 if(missingOwner)planning.push('assign owners');
 if(missingEstimate)planning.push('estimate the remaining work');
 if(flagged.length)$('decisionLine').textContent='Review '+flagged.map(row=>row.title).join(', ')+'. '+(planning.length?'Then '+planning.join(' and ')+'.':'');
 else if(planning.length)$('decisionLine').textContent='Next planning step: '+planning.join(' and ')+'.';
 else if(dates.length && dates.length<open.length)$('decisionLine').textContent='Review the undated tasks before setting a project finish date.';
 $('decisionLine').textContent=(delivery+$('decisionLine').textContent).trim();
 for(const row of headlines){
  const summary=content.get(row.id)?.subIssuesSummary;
  const hasCounts=Number.isInteger(summary?.total)&&summary.total>0&&Number.isInteger(summary.completed)&&summary.completed>=0&&summary.completed<=summary.total;
  const li=document.createElement('li');
  const title=document.createElement('strong');
  title.textContent=row.title;
  const status=document.createElement('span');
  status.textContent=hasCounts?`${summary.completed} of ${summary.total} subtasks complete`:row.done?'Complete':/^todo$/i.test(row.status)?'To do':row.status;
  li.append(title,status);
  list.append(li);
 }
}
function render(){
 const tasks=(data?.items||[]).map(i=>normalize(i,settings)).filter(Boolean).map(t=>({...t,...overrides[t.id],localOverride:Boolean(overrides[t.id])}));rows=forecast(tasks,settings,start);
 const complete=rows.filter(t=>t.done).length;const active=rows.filter(t=>!t.done&&/progress|review/i.test(t.status)).length;
 $('projectName').textContent=data?.title || (sample?'Sample project':'OffGrid Fleet management');
 renderBrief();
 const attention=rows.filter(t=>t.overrun||t.late).length;
 $('completed').textContent=data?`${complete} / ${rows.length}`:'—';$('completionNote').textContent=data?`${rows.length?Math.round(complete/rows.length*100):0}% of tasks completed`:'Waiting for project data';$('completionBar').style.width=`${rows.length?complete/rows.length*100:0}%`;
 $('inProgress').textContent=data?active:'—';$('attention').textContent=data?attention:'—';$('capacity').innerHTML=`${weeklyHours('MattySolja',settings,start)+weeklyHours('14ellisj',settings,start)}<span> hrs</span>`;
 $('team').innerHTML=Object.entries(PEOPLE).map(([login,name])=>`<div class="person"><span class="avatar">${name[0]}</span><div><b>${name}</b><small>${data?rows.filter(t=>!t.done&&t.owners.includes(login)).length+' open tasks':'@'+login}</small></div><strong>${weeklyHours(login,settings,start)} <span>hrs / week</span></strong></div>`).join('');
 const groups=[['Prototype','Required for prototype'],['Rollout','Required for rollout'],['Future plans','Future Plans']];
 $('outlook').innerHTML=data?groups.map(([name,label])=>{const group=rows.filter(t=>t.labels.includes(label));const open=group.filter(t=>!t.done);const unknown=open.filter(t=>!t.forecast).length;const last=open.map(t=>t.forecast).filter(Boolean).sort().at(-1);const cautious=open.map(t=>t.cautious).filter(Boolean).sort().at(-1);const done=group.filter(t=>t.done).length;return `<div class="roadmap-row"><div>${name}<small>${done} / ${group.length} completed${unknown?', '+unknown+' excluded from forecast':''}</small></div><div class="track"><i style="width:${group.length?done/group.length*100:0}%"></i></div><b>${!group.length?'No tasks':!open.length?'Complete':!last?'No planned tasks':date(last)+' to '+date(cautious)}</b></div>`;}).join(''):'<div class="empty-small">Load project data to see roadmap dates.</div>';
 const search=$('search').value.trim().toLowerCase();const owner=$('owner').value;const phase=$('phase').value;
 const phaseLabels=groups.map(([,label])=>label.toLowerCase());
 visible=rows.filter(t=>(phase==='all'||phase==='unset'&&!t.labels.some(label=>phaseLabels.includes(label.toLowerCase()))||t.labels.some(label=>label.toLowerCase()===phase.toLowerCase()))&&(t.title+' #'+(t.number??'')).toLowerCase().includes(search)&&(owner==='all'||owner==='unassigned'&&!t.owners.length||t.owners.includes(owner))&&(filter==='all'||filter==='done'&&t.done||filter==='active'&&!t.done&&/progress|review/i.test(t.status)||filter==='attention'&&(t.overrun||t.late)||filter==='planning'&&!t.done&&!t.forecast));
 $('clearFilters').hidden=!(search || phase!=='all' || owner!=='all' || filter!=='all');
 $('taskCount').textContent=rows.length;$('taskRows').innerHTML=visible.map(t=>{
 const link=/^https:\/\/github\.com\//.test(t.url)?`<a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.title)}</a>`:`<b>${esc(t.title)}</b>`;
 const pct=t.progress===null?null:Math.min(100,t.progress);
 const phases=groups.filter(([,label])=>t.labels.some(value=>value.toLowerCase()===label.toLowerCase())).map(([name])=>name);
 const phaseCell=phases.length?phases.map(name=>`<span class="badge">${esc(name)}</span>`).join(' '):'<span class="muted">Not set</span>';
 return `<tr><td>${link}<small>${t.number?'#'+esc(t.number):''}${t.priority?' '+esc(t.priority):''}${t.localOverride?', local adjustment':''}${t.overrun?' <span class="badge warn">Over estimate</span>':''}${t.late?' <span class="badge warn">Past target</span>':''}</small></td><td data-label="Phase">${phaseCell}</td><td data-label="Assigned to">${esc(t.owners.map(o=>PEOPLE[o]||o).join(', ')||'Unassigned')}</td><td data-label="Status"><span class="badge ${t.done?'done':/progress|review/i.test(t.status)?'active':''}">${esc(/^todo$/i.test(t.status)?'To do':t.status)}</span></td><td data-label="Estimate / spent">${hours(t.estimate)} <span class="muted">/ ${hours(t.spent)}</span><small>${t.estimate===null?'Estimate needed':(t.estimate/settings.hoursPerDay).toLocaleString('en-GB')+' days estimated'}</small></td><td data-label="Progress">${pct===null?'<span class="muted">Not recorded</span>':`<div class="task-progress">${pct}%<div class="track"><i style="width:${pct}%"></i></div></div>`}</td><td data-label="Expected finish">${t.done?'Complete':t.forecast?date(t.forecast)+(t.cautious&&t.cautious!==t.forecast?'<small class="planning-note">With buffer: '+date(t.cautious)+'</small>':''):'No date yet'}<small class="${t.forecast?'planning-note':''}">${esc(t.reason|| (t.remaining!==null?'Updated remaining effort':t.spent===null&&!t.done?'Assumes full estimate remains':''))}</small></td></tr>`;
 }).join('');
 $('empty').hidden=Boolean(data && visible.length);
 $('emptyTitle').textContent=data?(rows.length?'No matching tasks':'No visible tasks in this project'):'No tasks loaded';
 $('emptyText').textContent=data?(rows.length?'Try a different search or filter.':'Archived and inaccessible items are excluded.'):'Retry the shared project or explore the dashboard with sample tasks.';
 $('emptyConnect').hidden=$('demo').hidden=Boolean(data);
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
 if(detailed && !document.body.classList.contains('locked'))document.querySelector(current).scrollIntoView();
 for(const link of document.querySelectorAll('nav a[href^="#"]')){
  if(link.hash===current)link.setAttribute('aria-current','location');
  else link.removeAttribute('aria-current');
 }
}
window.addEventListener('hashchange',updateNavigation);
updateNavigation();
render();
void syncPublic();
