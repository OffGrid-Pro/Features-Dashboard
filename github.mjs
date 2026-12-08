const query=`query($cursor:String){organization(login:"OffGrid-Pro"){projectV2(number:9){title url items(first:50,after:$cursor){pageInfo{hasNextPage endCursor} nodes{id isArchived fieldValues(first:100){nodes{... on ProjectV2ItemFieldNumberValue{number field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldDateValue{date field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2FieldCommon{name}}}}} content{... on Issue{id parent{url} subIssuesSummary{completed total} title number url state assignees(first:100){nodes{login}} labels(first:100){nodes{name}}} ... on PullRequest{title number url state assignees(first:100){nodes{login}} labels(first:100){nodes{name}}} ... on DraftIssue{title assignees(first:100){nodes{login}}}}}}}}}`;
const subIssueQuery=`query($id:ID!,$cursor:String){node(id:$id){... on Issue{subIssues(first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{id title number url state parent{url} subIssuesSummary{completed total} assignees(first:100){nodes{login}} labels(first:100){nodes{name}}}}}}}`;
export async function loadProject(token,fetcher=fetch) {
 async function request(query,variables){
  const response=await fetcher('https://api.github.com/graphql',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error(response.status===401?'GitHub rejected the token. Check it and try again.':response.status===403?'GitHub access denied or rate limit reached. Check project access and try later.':`GitHub request failed (${response.status}). Try again.`);
  const result=await response.json();
  if(result.errors?.length)throw new Error('GitHub could not read the complete project. Check project permissions and organisation access.');
  return result.data;
 }
 function nextPage(connection){
  const {hasNextPage,endCursor}=connection.pageInfo;
  if(hasNextPage&&!endCursor)throw new Error('GitHub returned an incomplete page. Please retry.');
  return hasNextPage?endCursor:null;
 }
 let cursor=null,items=[],title='',url='',unavailableItems=0;
 do {
  const result=await request(query,{cursor});
  const project=result?.organization?.projectV2;
  if(!project)throw new Error('Project 9 is unavailable. Check that your token can read the WattSwap project.');
  items.push(...project.items.nodes);title=project.title;url=project.url;
  cursor=nextPage(project.items);
 }while(cursor);
 unavailableItems=items.filter(i=>!i.isArchived&&!i.content?.title).length;
 // Project views show nested issues even when they are not project items.
 // Fetch those descendants explicitly so their assignees and state are included.
 const known=new Set(items.map(i=>i.content?.url).filter(Boolean));
 const visited=new Set();
 for(let index=0;index<items.length;index++){
  const item=items[index],issue=item.content;
  if(item.isArchived||!issue?.id||!issue.subIssuesSummary?.total||visited.has(issue.id))continue;
  visited.add(issue.id);cursor=null;
  do {
   const result=await request(subIssueQuery,{id:issue.id,cursor});
   const connection=result?.node?.subIssues;
   if(!connection)throw new Error('GitHub could not read project subtasks. Check repository issue permissions.');
   for(const child of connection.nodes){
    if(!child?.url){unavailableItems++;continue;}
    if(known.has(child.url))continue;
    known.add(child.url);
    items.push({id:'issue:'+child.id,content:child,fieldValues:{nodes:[]}});
   }
   cursor=nextPage(connection);
  }while(cursor);
 }
 return {items,title,url,unavailableItems,syncedAt:new Date().toISOString()};
}

// Only explicitly approved dashboard fields are included in the public snapshot.
export function publicProject(project) {
 const allowed=new Set(['Status','Priority','Estimate','Time spent','Remaining','Progress','Depends on','Target date','Due date']);
 const items=project.items.filter(i=>!i.isArchived&&i.content?.title);
 const urls=new Set(items.map(i=>i.content.url).filter(Boolean));
 return {title:project.title,url:project.url,syncedAt:project.syncedAt,unavailableItems:project.unavailableItems||0,items:items.map(i=>({
  id:i.id,content:{title:i.content.title,number:i.content.number,url:i.content.url,state:i.content.state,
   ...(i.content.parent?.url && urls.has(i.content.parent.url)?{parent:{url:i.content.parent.url}}:{}),
   ...(i.content.subIssuesSummary?{subIssuesSummary:{completed:i.content.subIssuesSummary.completed,total:i.content.subIssuesSummary.total}}:{}),
   assignees:{nodes:(i.content.assignees?.nodes||[]).map(a=>({login:a.login}))},labels:{nodes:(i.content.labels?.nodes||[]).map(l=>({name:l.name}))}},
  fieldValues:{nodes:(i.fieldValues?.nodes||[]).filter(v=>allowed.has(v.field?.name)).map(v=>({field:{name:v.field.name},...Object.fromEntries(['number','name','date','text'].filter(k=>v[k]!==undefined).map(k=>[k,v[k]]))}))}
 }))};
}
export async function loadPublicProject(fetcher=fetch) {
 const response=await fetcher('./project-data.json',{cache:'no-store',signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error('The shared project feed is not available yet. The repository owner needs to finish the GitHub Pages setup.');
 const result=await response.json();
 if(!Array.isArray(result.items)||!Number.isFinite(Date.parse(result.syncedAt)))throw new Error('The shared project feed is invalid. Please try again later.');
 return result;
}
