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
  if (!$('dbRemember').checked || !token || !host || !port || !database || !user) return false;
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
 $('joinPairs').replaceChildren();metadata=null;$('dbSearch').value='';$('dbSearch').disabled=true;$('dbCount').textContent='';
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
function useProfile(p){$('dbRemember').checked=p.remember!==false;$('qlikLib').value=p.lib??p.database??'';clearDB();for(const k in dbDefaults)$('db_'+k).value=p[k]||''}
function optionsDB(){ $('profiles').replaceChildren(...profiles.map((p,i)=>new Option(p.name,i))) }
optionsDB();useProfile(profiles[0]);
$('profiles').onchange=()=>{useProfile(profiles[$('profiles').value]);dbCredentialStatus()};
for(const k in dbDefaults)if(k!='name')$('db_'+k).oninput=()=>{clearDB();if(k==='database')$('qlikLib').value=$('db_database').value;dbCredentialStatus()};
$('newDB').onclick=()=>{useProfile({port:'1433'});$('profiles').selectedIndex=-1};
$('toggleDB').onclick = async () => {
  const panel = $('dbPanel');
  panel.hidden = !panel.hidden;
  $('toggleDB').setAttribute('aria-expanded', String(!panel.hidden));
  if (!panel.hidden) $('excelOptions').hidden = true;
  if (panel.hidden || metadata || $('dbControls').disabled) return;
  const current = profile();
  const saved = await dbCredentialStatus();
  if (saved && !panel.hidden && !$('dbControls').disabled && !$('dbPassword').value &&
      Object.keys(dbDefaults).every(k => current[k] === dbDefaults[k])) {
    await dbAction('list');
  }
};
function picked(){return [...$('dbTables').querySelectorAll('input:checked')].map(el=>Number(el.value))}
const modeHelp={
 associate:'선택한 테이블을 각각 로드합니다. 이름이 같은 필드는 Qlik이 연결합니다. 미리보기는 테이블별 표본이며 조인 결과가 아닙니다.',
 fk:'SQL Server에 등록된 외래키를 따라 첫 테이블 기준으로 LEFT JOIN합니다.',
 manual:'연결할 열을 지정하세요. 같은 테이블 쌍의 여러 조건은 AND로 결합합니다. 첫 테이블 기준 LEFT JOIN입니다.',
 gpt:'선택한 모든 테이블의 구조·설명·키와 분석 요청을 OpenAI에 보내 LEFT JOIN 조건을 추천받습니다. API 비용이 발생할 수 있습니다. SQL을 검토한 후 적용하세요.'
};
const modePicker=$('loadMode'), linkBox=$('joinPairs');
const previewBtn=document.querySelector('[data-db="preview"]'), autoBtn=document.querySelector('[data-db="auto"]');
let modelLinks=[];
function addPair(){
 const tables=(metadata?.tables||[]).filter(t=>picked().includes(t.id));
 if(tables.length<2)return statusDB('먼저 테이블을 두 개 이상 선택하세요.');
 const row=document.createElement('div');
 row.style.cssText='display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin:10px 0';
 for(let side=0;side<2;side++){
  const group=document.createElement('div'),table=document.createElement('select'),col=document.createElement('select');
  table.setAttribute('aria-label',side?'오른쪽 테이블':'왼쪽 테이블');col.setAttribute('aria-label',side?'오른쪽 열':'왼쪽 열');
  tables.forEach(t=>table.add(new Option(t.name,t.id)));
  table.selectedIndex=side;
  table.onchange=()=>{col.replaceChildren(...tables[table.selectedIndex].columns.map(c=>new Option(c.name,c.name)));clearSQL()};
  table.onchange();col.onchange=clearSQL;group.append(table,col);row.append(group);
 }
 const remove=document.createElement('button');remove.type='button';remove.className='textbutton';remove.textContent='삭제';
 remove.onclick=()=>{row.remove();clearSQL()};row.append(remove);linkBox.append(row);
}
function manualPairs(){
 return [...linkBox.children].map(row=>{
 const [a,x,b,y]=[...row.querySelectorAll('select')].map(s=>s.value);
 return {child:Number(a),parent:Number(b),pairs:[[x,y]]};
 });
}
function refreshMode(){
 clearSQL();linkBox.replaceChildren();modelLinks=[];
 const m=modePicker.value;
 $('loadHelp').textContent=modeHelp[m];$('manualPanel').hidden=m!=='manual';
 previewBtn.hidden=m==='gpt';autoBtn.hidden=m==='manual';
 autoBtn.textContent=m==='gpt'?'GPT로 연결 조건 추천 및 SQL 보기':'GPT로 테이블·열 선택';
 if(m==='manual'&&picked().length>=2)addPair();
}
$('addPair').onclick=addPair;
modePicker.onchange=()=>{refreshMode();statusDB('선택한 방식으로 SQL을 확인하고 스크립트를 다시 적용하세요.')};
refreshMode();
async function dbAction(action){
 const b={mode:modePicker.value,links:modePicker.value==='manual'?manualPairs():modelLinks,connection:$('qlikLib').value.trim(),...profile(),password:$('dbPassword').value,remember:$('dbRemember').checked,action};
 if(action==='auto'){b.ids=picked();b.request=$('dbNeed').value.trim();if(b.mode==='gpt'&&!b.request)b.request='선택한 테이블의 연결 키를 추천하세요.';if(!b.request)return statusDB('분석 요청을 입력하세요.');b.key=$('apiKey').value;b.model=$('model').value}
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
 cb.type='checkbox';cb.value=t.id;cb.onchange=()=>{refreshMode();updateList()};
 head.append(cb,document.createTextNode(' '+t.name+' · '+(t.description||'')+' ('+t.columns.length+')'));
 const info=document.createElement('div');info.textContent=t.columns.map(c=>c.name+' · '+c.type+(c.pk?' · PK':'')+' '+(c.description||'')).join('\n')+'\n'+result.links.filter(l=>l.child===t.id).map(l=>'FK '+l.pairs.map(pair=>pair[0]+' → '+result.tables.find(q=>q.id===l.parent).name+'.'+pair[1]).join(', ')).join('\n');el.append(head,info);$('dbTables').append(el)}
 $('dbSearch').disabled=!result.tables.length;updateList();
 return statusDB(result.tables.length+'개 테이블 · FK '+result.links.length+'개. 펼치면 열 설명이 보입니다.')}
 if(result.sql){modelLinks=result.links||[];selection=result.selection||selection;query=result.sql;$('sqlView').textContent=query;$('readDB').disabled=false;if(b.mode==='associate')return statusDB(result.notice||'개별 SQL을 검토하고 적용하세요.');return statusDB('조회할 SQL을 확인하세요. 여러 행이 연결되면 원본 값이 반복될 수 있습니다.')}
 apply(result);showSource('SQL Server · '+b.database);$('rows').dispatchEvent(new Event('input'));
 if($('prompt'))$('prompt').value=$('dbNeed').value;
 else{$('chartPrompt').value=$('dbNeed').value;charts=[{title:'Ⅰ',kind:'table',description:'전체 원본 데이터 표시',measures:[]}];renderCharts()}
 $('dataStatus').textContent='';
 statusDB((b.mode==='associate'?'개별 표본 합계 · ':'')+result.rows.length+'행을 미리 봅니다. '+($('prompt')?'다음을 눌러 GPT로 설계하세요.':'전체 표로 시작합니다. GPT 차트 구성을 적용하거나 직접 편집하세요.'))
  }catch(e){if(action==='list')$('listStatus').textContent='조회 실패 · '+e.message;statusDB(e.message)}finally{$('dbSettings').disabled=$('dbControls').disabled=false}
}
for(const el of document.querySelectorAll('[data-db]'))el.onclick=()=>dbAction(el.dataset.db);
$('dbNeed').oninput=clearSQL;
$('dbCharts').onclick = async () => {
  const layout = reportLayout.value;
  const request = $('chartPrompt').value.trim();
  const input = $('rows').value;
  const status = $('chartStatus');
  if (!request && layout!=='dashboard') { status.textContent = '보고서 요청을 입력하세요.'; return; }
  $('dbCharts').disabled = true;
  status.textContent = '차트를 구성하고 있습니다…';
  try {
    const response = await fetch('/api/plan', {
      method:'POST', headers:{'Content-Type':'application/json','X-Studio-Token':token},
      body:JSON.stringify({layout,rows:rows(),prompt:request,model:$('model').value,apiKey:$('apiKey').value,structured:true})
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    if (layout !== reportLayout.value || input !== $('rows').value || request !== $('chartPrompt').value.trim()) throw Error('입력이 변경되었습니다. 다시 구성하세요.');
    charts = result.charts;
    $('appName').value = result.appName;
    $('sheetName').value = result.sheetName;
    renderCharts();
    status.textContent = '차트 구성을 검토한 뒤 보고서 배포로 이동하세요.';
  } catch (error) { status.textContent = error.message; }
  finally { $('dbCharts').disabled = false; }
};

let settingsLoaded = false;
let settingsEdited = false;
const settingsMessage = $('settingsStatus');

async function settingsRequest(action, values = {}) {
  if (!token) throw Error('로컬 서버에 연결한 뒤 저장하세요.');
  const response = await fetch('/api/settings', {
    method: 'POST',
    headers: {'Content-Type':'application/json', 'X-Studio-Token':token},
    body: JSON.stringify({action, ...values})
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '설정을 처리하지 못했습니다.');
  return result;
}

function showKeyStatus(result) {
  $('apiKey').placeholder = result.apiSaved ? '********' : result.apiEnv ? '환경변수 사용' : 'API 키 입력';
  $('forgetApiKey').hidden = !result.apiSaved;
}

async function cookieStatus() {
  const url = $('serverUrl').value.trim();
  $('cookie').placeholder = 'X-Qlik-Session=…';
  $('forgetCookie').hidden = true;
  if (!url || !token) return;
  try {
    const result = await settingsRequest('status', {serverUrl:url});
    if (url !== $('serverUrl').value.trim()) return;
    $('forgetCookie').hidden = !result.cookieSaved;
    if (result.cookieSaved && $('rememberCookie').checked) $('cookie').placeholder = '********';
  } catch { /* The URL may still be incomplete. */ }
}

async function loadSettings() {
  if (settingsLoaded || !token) return;
  settingsLoaded = true;
  try {
    const result = await settingsRequest('read');
    showKeyStatus(result);
    const saved = result.preferences;
    if (saved && !settingsEdited) {
      profiles.splice(0, profiles.length, ...saved.profiles);
      optionsDB();
      $('profiles').selectedIndex = saved.selected;
      useProfile(profiles[saved.selected]);
      for (const id of ['model','serverUrl','username','authMode','loadMode']) $(id).value = saved[id];
      for (const id of ['rememberPassword','rememberCookie']) $(id).checked = saved[id];
      $('authMode').onchange();
      refreshMode();
    }
    await Promise.all([credentialStatus(), dbCredentialStatus(), cookieStatus()]);
  } catch (error) {
    settingsLoaded = false;
    settingsMessage.textContent = '설정을 불러오지 못했습니다. ' + error.message;
  }
}

async function saveSettings() {
  if ($('dbControls').disabled) {
    settingsMessage.textContent = 'DB 작업이 끝난 뒤 저장하세요.';
    return;
  }
  const current = {...profile(), lib:$('qlikLib').value.trim(), remember:$('dbRemember').checked};
  const updated = profiles.slice();
  let selected = $('profiles').selectedIndex;
  if (selected < 0) selected = updated.length;
  if (!current.name || updated.some((p,i) => i !== selected && p.name === current.name)) {
    selectSettings('dbSettings');
    settingsMessage.textContent = '중복되지 않는 연결 이름을 입력하세요.';
    $('db_name').focus();
    return;
  }
  updated[selected] = current;
  const values = {profiles:updated, selected};
  for (const id of ['model','serverUrl','username','authMode','loadMode','dbPassword','apiKey','password','cookie']) {
    values[id] = $(id).value;
  }
  for (const id of ['rememberPassword','rememberCookie']) values[id] = $(id).checked;
  $('saveSettings').disabled = true;
  $('server').querySelector('.settings-grid').inert = true;
  settingsMessage.textContent = '저장 중…';
  try {
    const result = await settingsRequest('save', values);
    profiles.splice(0, profiles.length, ...updated);
    optionsDB();
    $('profiles').selectedIndex = selected;
    if (current.remember) $('dbPassword').value = '';
    if (values.rememberPassword) $('password').value = '';
    if (values.rememberCookie) $('cookie').value = '';
    $('apiKey').value = '';
    settingsLoaded = true;
    settingsEdited = false;
    showKeyStatus(result);
    await Promise.all([credentialStatus(), dbCredentialStatus(), cookieStatus()]);
    settingsMessage.textContent = '전체 설정을 저장했습니다.';
  } catch (error) {
    settingsMessage.textContent = '저장 실패 · ' + error.message;
  } finally {
    $('server').querySelector('.settings-grid').inert = false;
    $('saveSettings').disabled = false;
  }
}

function markSettingsEdited() {
  settingsEdited = true;
  settingsMessage.textContent = '저장하지 않은 변경 사항이 있습니다.';
}
$('server').addEventListener('input', markSettingsEdited);
$('newDB').addEventListener('click', markSettingsEdited);
$('saveSettings').onclick = saveSettings;
$('dbRemember').onchange = dbCredentialStatus;
$('rememberCookie').onchange = cookieStatus;
$('serverUrl').addEventListener('input', () => {
  $('cookie').value = '';
  cookieStatus();
});
$('forgetApiKey').onclick = async () => {
  try {
    showKeyStatus(await settingsRequest('deleteApiKey'));
    $('apiKey').value = '';
    settingsMessage.textContent = '저장된 API 키를 삭제했습니다.';
  } catch (error) { settingsMessage.textContent = error.message; }
};
$('forgetCookie').onclick = async () => {
  try {
    await settingsRequest('deleteCookie', {serverUrl:$('serverUrl').value.trim()});
    $('cookie').value = '';
    await cookieStatus();
    settingsMessage.textContent = '저장된 쿠키를 삭제했습니다.';
  } catch (error) { settingsMessage.textContent = error.message; }
};
if (token) loadSettings();
