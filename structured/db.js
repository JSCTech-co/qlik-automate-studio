const dbDefaults = Object.fromEntries(['name','host','port','database','user'].map(key =>
  [key, $('db_' + key).defaultValue]
));
const profiles = JSON.parse(localStorage.getItem('dbProfiles') || '[]');
const eduIndex = profiles.findIndex(p => Object.keys(dbDefaults).every(k => p[k] === dbDefaults[k]));
if (eduIndex < 0) profiles.unshift(dbDefaults);
else profiles.unshift(profiles.splice(eduIndex, 1)[0]);

let dbRevision = 0;
async function dbCredentialStatus() {
  const revision = ++dbRevision;
  const {host, port, database, user} = profile();
  $('dbPassword').placeholder = 'DB 비밀번호 입력';
  if (!token || !host || !port || !database || !user) return false;
  try {
    const response = await fetch('/api/db', {
      method: 'POST',
      headers: {'Content-Type':'application/json', 'X-Studio-Token':token},
      body: JSON.stringify({action:'status', host, port, database, user})
    });
    if (!response.ok || !(await response.json()).saved || revision !== dbRevision) return false;
    $('dbPassword').placeholder = '********';
    return true;
  } catch { return false; }
}
let metadata,selection,query;
function statusDB(msg){$('dbMessage').textContent=msg;$('dbSettingsStatus').textContent=msg}
function clearSQL(){query='';$('sqlView').textContent='';$('readDB').disabled=true}
function resetList(){
 metadata=null;$('dbSearch').value='';$('dbSearch').disabled=true;$('dbCount').textContent='';
 $('dbTables').replaceChildren();$('listStatus').textContent='DB 비밀번호를 입력하거나 저장된 비밀번호를 사용해 위의 ‘연결 및 테이블 조회’를 눌러주세요.';
}
function updateList(){
 const term=$('dbSearch').value.trim().toLowerCase();let shown=0;
 for(const el of $('dbTables').children){el.hidden=!el.firstChild.textContent.toLowerCase().includes(term);if(!el.hidden)shown++}
 $('dbCount').textContent='  ·  전체 '+metadata.tables.length+'개  /  선택 '+picked().length+'개';
 $('listStatus').textContent=!metadata.tables.length?'조회 가능한 테이블이 없습니다. 데이터베이스와 조회 권한을 확인하세요.':shown?'체크박스로 선택하고 테이블명을 누르면 열과 키 정보를 볼 수 있습니다.':'검색 결과가 없습니다. 다른 이름으로 검색하세요.';
}
$('dbSearch').oninput=updateList;
function clearDB(){dbRevision++;$('dbPassword').placeholder='DB 비밀번호 입력';clearSQL();resetList();$('dbPassword').value='';statusDB('연결 후 테이블을 선택하세요.')}
function profile(){return Object.fromEntries(Object.keys(dbDefaults).map(k=>[k,$('db_'+k).value.trim()]))}
function useProfile(p){$('qlikLib').value=p.lib||p.database||'';clearDB();for(const k in dbDefaults)$('db_'+k).value=p[k]||''}
function optionsDB(){ $('profiles').replaceChildren(...profiles.map((p,i)=>new Option(p.name,i))) }
optionsDB();useProfile(profiles[0]);
$('profiles').onchange=()=>{useProfile(profiles[$('profiles').value]);dbCredentialStatus()};
for(const k in dbDefaults)if(k!='name')$('db_'+k).oninput=()=>{clearDB();if(k!='user')$('qlikLib').value='';dbCredentialStatus()};
$('newDB').onclick=()=>{useProfile({port:'1433'});$('profiles').selectedIndex=-1};
$('saveDB').onclick=()=>{const p=profile();if(Object.values(p).some(x=>!x))return statusDB('연결 정보를 모두 입력하세요.');p.lib=$('qlikLib').value.trim();let i=profiles.findIndex(x=>x.name===p.name);if(i<0)i=profiles.length;profiles[i]=p;localStorage.setItem('dbProfiles',JSON.stringify(profiles));optionsDB();$('profiles').value=i;statusDB('연결 설정을 이 브라우저에 저장했습니다.')};
$('toggleDB').onclick = async () => {
  const panel = $('dbPanel');
  panel.hidden = !panel.hidden;
  if (panel.hidden || metadata || $('dbControls').disabled) return;
  const current = profile();
  const saved = await dbCredentialStatus();
  if (saved && !panel.hidden && !$('dbControls').disabled && !$('dbPassword').value &&
      Object.keys(dbDefaults).every(k => current[k] === dbDefaults[k])) {
    await dbAction('list');
  }
};
function picked(){return [...$('dbTables').querySelectorAll('input:checked')].map(el=>Number(el.value))}
async function dbAction(action){
 const b={connection:$('qlikLib').value.trim(),...profile(),password:$('dbPassword').value,remember:$('dbRemember').checked,action};
 if(action==='auto'){b.ids=picked();b.request=$('dbNeed').value.trim();if(!b.request)return statusDB('분석 요청을 입력하세요.');b.key=$('apiKey').value;b.model=$('model').value}
 if(action==='preview'){selection=picked().map(id=>({id}));if(!selection.length)return statusDB('테이블을 선택하세요.')}
 if(action==='preview'||action==='load')Object.assign(b,{selection,sql:query});
 if(action!=='load')clearSQL();
 if(action==='list'){resetList();$('listStatus').textContent='테이블을 조회하고 있습니다…'}
 $('dbSettings').disabled=$('dbControls').disabled=true;statusDB('처리 중…');
 try{
 const r=await fetch('/api/db',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify(b)});
 const result=await r.json();if(!r.ok)throw Error(result.error);
 if(b.password && b.remember && action!=='forget'){$('dbPassword').value='';dbCredentialStatus()}
 if(action==='forget'){clearDB();return statusDB('저장된 DB 비밀번호를 삭제했습니다.')}
 if(action==='list'){
 metadata=result;$('dbTables').replaceChildren();
 for(const t of result.tables){
 const el=document.createElement('details'),head=document.createElement('summary'),cb=document.createElement('input');
 cb.type='checkbox';cb.value=t.id;cb.onchange=()=>{clearSQL();updateList()};
 head.append(cb,document.createTextNode(' '+t.name+' · '+(t.description||'')+' ('+t.columns.length+')'));
 const info=document.createElement('div');info.textContent=t.columns.map(c=>c.name+' · '+c.type+(c.pk?' · PK':'')+' '+(c.description||'')).join('\n')+'\n'+result.links.filter(l=>l.child===t.id).map(l=>'FK '+l.pairs.map(pair=>pair[0]+' → '+result.tables.find(q=>q.id===l.parent).name+'.'+pair[1]).join(', ')).join('\n');el.append(head,info);$('dbTables').append(el)}
 $('dbSearch').disabled=!result.tables.length;updateList();
 return statusDB(result.tables.length+'개 테이블 · FK '+result.links.length+'개. 펼치면 열 설명이 보입니다.')}
 if(result.sql){selection=result.selection||selection;query=result.sql;$('sqlView').textContent=query;$('readDB').disabled=false;return statusDB('조회할 SQL을 확인하세요. 여러 행이 연결되면 원본 값이 반복될 수 있습니다.')}
 apply(result);$('rows').dispatchEvent(new Event('input'));
 if($('prompt'))$('prompt').value=$('dbNeed').value;
 else{$('chartPrompt').value=$('dbNeed').value;charts=[{title:'Ⅰ',kind:'table',description:'전체 원본 데이터 표시',measures:[]}];renderCharts()}
 $('dataStatus').textContent='';
 statusDB(result.rows.length+'행을 미리 봅니다. '+($('prompt')?'다음을 눌러 GPT로 설계하세요.':'전체 표로 시작합니다. GPT 차트 구성을 적용하거나 직접 편집하세요.'))
  }catch(e){if(action==='list')$('listStatus').textContent='조회 실패 · '+e.message;statusDB(e.message)}finally{$('dbSettings').disabled=$('dbControls').disabled=false}
}
for(const el of document.querySelectorAll('[data-db]'))el.onclick=()=>dbAction(el.dataset.db);
$('dbNeed').oninput=clearSQL;
$('dbCharts').onclick = async () => {
  const request = $('chartPrompt').value.trim();
  const input = $('rows').value;
  const status = $('chartStatus');
  if (!request) { status.textContent = '보고서 요청을 입력하세요.'; return; }
  $('dbCharts').disabled = true;
  status.textContent = '차트를 구성하고 있습니다…';
  try {
    const response = await fetch('/api/plan', {
      method:'POST', headers:{'Content-Type':'application/json','X-Studio-Token':token},
      body:JSON.stringify({rows:rows(),prompt:request,model:$('model').value,apiKey:$('apiKey').value,structured:true})
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    if (input !== $('rows').value || request !== $('chartPrompt').value.trim()) throw Error('입력이 변경되었습니다. 다시 구성하세요.');
    charts = result.charts;
    $('appName').value = result.appName;
    $('sheetName').value = result.sheetName;
    renderCharts();
    status.textContent = '차트 구성을 검토한 뒤 보고서 배포로 이동하세요.';
  } catch (error) { status.textContent = error.message; }
  finally { $('dbCharts').disabled = false; }
};
