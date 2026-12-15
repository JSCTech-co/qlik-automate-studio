const $=id=>document.getElementById(id);let charts=[],token='',busy=false;
let activeSource=null;
function sourceMode(source,script){
 if(source&&$('loadMode')&&$('loadMode').value!==(source.mode||'fk')){
  $('loadMode').value=source.mode||'fk';refreshMode();
 }
 activeSource=source?{dbSource:source,script}:null;
 $('scriptPanel').hidden=!source;
 $('scriptPreview').textContent=script||'';
 $('rows').hidden=!!source;$('rows').style.display=source?'none':'';
 $('datahint').hidden=!!source;
 document.querySelector('label[for="rows"]').hidden=!!source;
}
$('exitDb').onclick=()=>{sourceMode(null);$('rows').value='[]';$('rows').dispatchEvent(new Event('input'));message('직접 입력 모드입니다. 데이터를 입력하세요.')};
function message(text,error=false){$('message').textContent=text;$('message').className=error?'error':'';}
function rows(){const r=JSON.parse($('rows').value);if(!Array.isArray(r)||!r.length||!r.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))throw Error('데이터는 JSON 객체 배열로 입력하세요.');return r;}
function table(){try{const r=rows(),keys=Object.keys(r[0]);$('rowCount').textContent=`${r.length}행 · ${keys.length}개 필드`;$('dataTable').replaceChildren();const head=document.createElement('tr');for(const k of keys){const el=document.createElement('th');el.textContent=k;head.append(el)}$('dataTable').append(head);for(const row of r.slice(0,6)){const tr=document.createElement('tr');for(const k of keys){const td=document.createElement('td');td.textContent=row[k];tr.append(td)}$('dataTable').append(tr)}}catch(e){$('rowCount').textContent='JSON 형식 확인 필요';$('dataTable').replaceChildren();}}
let plan=null;
function resetPlan(){plan=null;$('preview').replaceChildren();$('plan').value='';$('feedback').textContent='요청을 작성하고 설계하기를 눌러주세요.'}
function showPlan(x){
 resetPlan();
 if(!x?.sheets?.length)throw Error('시트가 없습니다.');
 $('appName').value=x.appName;
 for(const page of x.sheets){
 const card=document.createElement('div');card.className='chartcard';
 const name=document.createElement('input');name.value=page.name;name.oninput=()=>{page.name=name.value;$('plan').value=JSON.stringify(x,null,2)};card.append(name);
 for(const c of page.charts){const line=document.createElement('p');line.textContent=[c.title,c.kind,c.dimensions.join(' · ')||(c.kind==='table'&&!c.measures.length?'전체 열 · 집계 없음':'전체'),...c.measures.map(m=>m.label+' ('+m.aggregation+' '+m.field+')'+(m.filterField?' '+m.filterField+' = '+m.filterValue:''))].join(' / ');card.append(line)}
 $('preview').append(card)}
 plan=x;$('plan').value=JSON.stringify(x,null,2);$('feedback').textContent=x.sheets.length+'개 시트 · 구성을 확인한 후 QVF를 생성하세요.';
}
function apply(p){if(p.rows)sourceMode(p.dbSource,p.script);resetPlan();if(p.rows)$('rows').value=JSON.stringify(p.rows,null,2);if(p.server&&p.server!==$('serverUrl').value){$('password').value='';$('serverUrl').value=p.server;credentialStatus()}table();if(p.plan)showPlan(p.plan);if(p.prompt)$('prompt').value=p.prompt}
async function loadSample(){apply({rows:(await (await fetch('sample.json')).json()).rows});message('예제 데이터를 불러왔습니다. 보고서 요청을 확인하세요.')}
function config(){if(activeSource&&$('loadMode').value!==(activeSource.dbSource.mode||'fk'))throw Error('로드 방식을 변경했습니다. 스크립트를 다시 적용하세요.');if(!plan)throw Error('먼저 GPT 설계안을 생성하거나 불러오세요.');plan.appName=$('appName').value.trim();return {plan,appName:plan.appName,sheetName:plan.sheets[0].name,server:$('serverUrl').value.trim(),prompt:$('prompt').value,...activeSource,rows:rows()}}
$('rows').oninput=()=>{table();resetPlan()};$('prompt').oninput=resetPlan;
$('sample').onclick=()=>loadSample().then(() => $('dataStatus').textContent = '').catch(e=>dataError(e));$('authMode').onchange=()=>{$('cookieFields').hidden=$('authMode').value!=='cookie';$('ntlmFields').hidden=$('authMode').value!=='ntlm'};
$('revise').onclick=()=>{try{showPlan(JSON.parse($('plan').value))}catch(e){message(e.message,true)}};
$('analyze').onclick=async()=>{resetPlan();$('analyze').disabled=true;$('feedback').textContent='GPT가 구성을 설계하고 있습니다…';
try{const input=$('rows').value,request=$('prompt').value;if(!request.trim())throw Error('보고서 요청을 입력하세요.');
const res=await fetch('/api/plan',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify({prompt:request,rows:rows(),sample:$('share').checked,apiKey:$('apiKey').value.trim(),model:$('model').value.trim()})});const out=await res.json();if(!res.ok)throw Error(out.error);if(input!==$('rows').value||request!==$('prompt').value)throw Error('입력이 변경되어 다시 분석해야 합니다.');showPlan(out.plan)
}catch(e){$('feedback').textContent=e.message}finally{$('analyze').disabled=false}};
let excelFile=null, importBusy=false;
async function excelRequest(extra={}){
 if(!token)throw Error('로컬 연동 서버가 준비된 후 다시 시도하세요.');
 const response=await fetch('/api/excel',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify({...excelFile,...extra})});
 const result=await response.json();if(!response.ok)throw Error(result.error);return result;
}
function importing(value){importBusy=value;$('upload').disabled=value||busy;$('importExcel').disabled=value||busy;$('run').disabled=value||busy||!token;}
$('upload').onchange=async e=>{if(busy||importBusy)return;try{
 const file=e.target.files[0];if(!file)return;
 importing(true);$('excelOptions').hidden=true;excelFile=null;
 if(/\.xlsx?$/i.test(file.name)){
  if(file.size>10*1024*1024)throw Error('엑셀 파일은 10MB 이하여야 합니다.');
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('파일 읽기 실패'));reader.readAsDataURL(file)});
  excelFile={filename:file.name,data};const result=await excelRequest();
  $('excelSheet').replaceChildren(...result.sheets.map(name=>{const o=document.createElement('option');o.value=name;o.textContent=name;return o}));
  $('excelHeader').value=1;$('excelFilename').textContent=file.name;$('excelStatus').textContent='시트와 열 제목 행을 선택한 후 불러오세요.';$('excelOptions').hidden=false;
  message('엑셀 파일을 읽었습니다. 시트와 열 제목 행을 선택하세요.');
 }else{
  if(!/\.json$/i.test(file.name))throw Error('.xlsx, .xls 또는 .json 파일을 선택하세요.');
  if(file.size>4e6)throw Error('JSON은 4MB 이하로 선택하세요.');const p=JSON.parse(await file.text());apply(Array.isArray(p)?{rows:p}:p);message('JSON을 불러왔습니다.');$('dataStatus').textContent='';
 }
}catch(e){dataError(e)}finally{importing(false);$('upload').value=''}};
$('importExcel').onclick=async()=>{if(busy||importBusy||!excelFile)return;try{
 importing(true);$('excelStatus').textContent='데이터를 읽고 있습니다…';
 const headerRow=Number($('excelHeader').value);if(!Number.isInteger(headerRow)||headerRow<1||headerRow>1000)throw Error('제목 행 번호는 1~1,000 사이 정수로 입력하세요.');
 const result=await excelRequest({sheet:$('excelSheet').value,headerRow});
 if(new TextEncoder().encode(JSON.stringify(result.rows)).length>3500000)throw Error('변환 데이터가 너무 큽니다. 엑셀의 행 또는 열을 줄여주세요.');
 apply({rows:result.rows});const text=`${result.sheet}: ${result.rows.length}행 · ${Object.keys(result.rows[0]).length}개 필드를 불러왔습니다. 새 데이터에 맞는 보고서를 요청하세요.`;
 $('excelStatus').textContent=text;message(text);$('dataStatus').textContent='';
}catch(e){$('excelStatus').textContent=e.message;message(e.message,true)}finally{importing(false)}};
$('save').onclick=()=>{try{const blob=new Blob([JSON.stringify(config(),null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='qlik-report-config.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);message('인증 정보를 제외한 구성을 저장했습니다.')}catch(e){message(e.message,true)}};
function setBusy(v){busy=v;$('run').disabled=v||importBusy||!token;$('importExcel').disabled=v||importBusy;$('run').textContent=v?'보고서를 생성하고 있습니다…':'QVF 생성 및 가져오기';for(const id of ['sample','analyze','upload'])$(id).disabled=v;}
async function watch(id){let failures=0;while(true){try{const r=await fetch('/api/jobs/'+id);if(!r.ok)throw Error('작업 조회 실패');const j=await r.json();failures=0;$('progress').value=j.stage;$('logs').replaceChildren(...j.events.map(e=>{const d=document.createElement('div');d.textContent=e.time+'  '+e.message;return d}));if(j.download){$('result').hidden=false;$('download').href=j.download;$('download').download='report.qvf'}$('openApp').hidden=j.status!=='done';$('appLink').hidden=j.status!=='done';$('copyLink').hidden=j.status!=='done';if(j.status==='done'){$('openApp').href=j.appUrl;$('appLink').value=j.appUrl;message(j.cleanupWarning || '완료했습니다. QVF 다운로드와 앱 조회가 가능합니다.');setBusy(false);return}if(j.status==='error'){message(j.error+(j.buildId?' 작업용 앱 ID: '+j.buildId:''),true);setBusy(false);return}}catch(e){if(++failures>=5){message('상태 조회가 끊겼습니다. 중복 실행하지 말고 연동 서버를 확인하세요. 작업 ID: '+id,true);return}}await new Promise(r=>setTimeout(r,1500))}}
$('run').onclick=async()=>{if(busy)return;markStage('execution');try{const p=config();p.authMode=$('authMode').value;p.username=$('username').value;p.password=$('password').value;p.cookie=$('cookie').value;p.rememberPassword=$('rememberPassword').checked;if(p.authMode==='ntlm'&&!p.password&&!p.rememberPassword)throw Error('비밀번호를 입력하세요.');if(p.authMode==='cookie'&&!p.cookie)throw Error('Qlik 세션 쿠키를 입력하세요.');if(!p.appName||!p.sheetName)throw Error('앱과 시트 이름을 입력하세요.');setBusy(true);$('result').hidden=true;$('logs').replaceChildren();$('progress').hidden=false;message('서버에 연결하고 있습니다.');const res=await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify(p)});const result=await res.json();if(!res.ok)throw Error(result.error);$('cookie').value='';await watch(result.id);await credentialStatus()}catch(e){message(e.message,true);setBusy(false)}};
$('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText($('appLink').value);message('앱 경로를 복사했습니다.')}catch{$('appLink').select();message('주소를 선택했습니다. Ctrl+C로 복사하세요.')}};
const studioUrl = 'http://127.0.0.1:8767/';
const filePreview = location.protocol === 'file:';

function probePreview() {
  return new Promise(resolve => {
    const image = new Image();
    const timer = setTimeout(() => resolve(false), 4000);
    image.onload = image.onerror = () => {
      clearTimeout(timer);
      resolve(image.naturalWidth > 0);
    };
    image.src = studioUrl + 'health.svg';
  });
}

async function checkServer() {
  if (filePreview) {
    if (!await probePreview()) return false;
    location.assign(studioUrl);
    return true;
  }
  try {
    const response = await fetch('/api/bootstrap', {
      cache: 'no-store', signal: AbortSignal.timeout(4000)
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    if (typeof data.token !== 'string' || !data.token) throw Error();
    const changed = token !== data.token;
    token = data.token;
    if (data.hasApiKey) $('apiKey').placeholder = '저장된 API 키 사용';
    $('run').disabled = busy || importBusy;
    $('connection').textContent = '로컬 서버 정상 · ' + new Date().toLocaleTimeString();
    if (changed) {
      credentialStatus();
      if (typeof dbCredentialStatus === 'function') dbCredentialStatus();
    }
    return true;
  } catch {
    token = '';
    $('run').disabled = true;
    return false;
  }
}

async function refreshServer(launch = false) {
  $('health').disabled = $('startServer').disabled = true;
  $('connection').textContent = launch ? '서버 시작 대기 중' : '로컬 서버 확인 중';
  try {
    if (launch) {
      location.href = 'qlik-studio-natural://start';
    }
    const deadline = Date.now() + (launch ? 60000 : 0);
    do {
      if (launch) await new Promise(resolve => setTimeout(resolve, 2000));
      if (await checkServer()) {
        $('startServer').hidden = true;
        return;
      }
    } while (Date.now() < deadline);
    $('connection').textContent = '로컬 서버 연결 안 됨';
    $('startServer').hidden = false;
  } finally {
    $('health').disabled = $('startServer').disabled = false;
  }
}

$('health').onclick = () => refreshServer();
$('startServer').onclick = () => refreshServer(true);
if (filePreview) {
  message('로컬 서버에서 보고서를 만들 수 있습니다.');
  refreshServer();
} else {
  loadSample().catch(() => message('예제 데이터를 불러오지 못했습니다.', true));
  refreshServer();
}

async function credentialRequest(action){
 const r=await fetch('/api/credentials/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify({server:$('serverUrl').value.trim(),username:$('username').value.trim()})});
 const data=await r.json();if(!r.ok)throw Error(data.error);return data;
}
let credentialRevision=0;
async function credentialStatus(){
 const revision=++credentialRevision;if(!token)return;
 try{const data=await credentialRequest('status');if(revision!==credentialRevision)return;
 $('credentialStatus').textContent=data.saved?'이 서버·계정의 비밀번호가 저장되어 있습니다. 비워 두면 저장된 값을 사용합니다.':'로그인 성공 후 비밀번호를 암호화하여 저장합니다.';
 $('password').placeholder=data.saved && $('rememberPassword').checked?'********':'실행 시 사용할 비밀번호';
 }catch(e){if(revision===credentialRevision)$('credentialStatus').textContent=e.message;}
}
$('rememberPassword').onchange=credentialStatus;
for(const id of ['serverUrl','username'])$(id).addEventListener('input',()=>{$('password').value='';$('password').placeholder='실행 시 사용할 비밀번호';credentialStatus()});
$('forgetPassword').onclick=async()=>{try{await credentialRequest('delete');$('password').value='';await credentialStatus();message('이 서버·계정의 저장된 비밀번호를 삭제했습니다.')}catch(e){message(e.message,true)}};

function markStage(id) {
  for (const link of document.querySelectorAll('nav a, .steps a')) {
    const selected = link.hash === '#' + id;
    if (link.closest('nav')) link.classList.toggle('active', selected);
    else link.parentElement.classList.toggle('current', selected);
    if (selected) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  }
}

function goToStage(id) {
  if (id === 'server') {
    $('server').showModal();
    return;
  }
  for (const panel of document.querySelectorAll('main > .card')) {
    panel.hidden = panel.id !== id;
  }
  markStage(id);
  $(id).focus({preventScroll:true});
}

$('showSettings').onclick = () => goToStage('server');
$('closeSettings').onclick = () => $('server').close();
$('backData').onclick = () => goToStage('data');
$('backDesign').onclick = () => goToStage('screen');

function dataError(error) {
  $('dataStatus').textContent = error instanceof SyntaxError ? 'JSON 형식을 확인하세요.' : error.message;
}

function finishData() {
  try {
    const records = rows();
    const fields = Object.keys(records[0]);
    if (!fields.length) throw Error('데이터에 필드가 없습니다.');
    $('sourceSummary').textContent = records.length + '행 · ' + fields.length + '개 필드  |  ' +
      fields.slice(0, 6).join(', ') + (fields.length > 6 ? ' …' : '');
    $('dataStatus').textContent = '';
    $('designStatus').textContent = '';
    goToStage('screen');
  } catch (error) { dataError(error); }
}

$('rows').addEventListener('input', () => {
  $('sourceSummary').textContent = $('dataStatus').textContent = '';
  markStage('data');
});
$('finishData').onclick = finishData;
$('finishDesign').onclick = () => {
  try {
    config();
    if (!charts.length && !$('prompt')) throw Error('차트를 한 개 이상 구성하세요.');
    $('designStatus').textContent = '';
    goToStage('execution');
  } catch (error) { $('designStatus').textContent = error.message; }
};
for (const link of document.querySelectorAll('nav a, .steps a, .settings-link')) {
  link.onclick = event => {
    event.preventDefault();
    const id = link.hash.slice(1);
    if (id === 'screen' && !$('data').hidden) return finishData();
    if (id === 'execution' && !$('execution').hidden) return;
    if (id === 'execution') {
      if (!$('data').hidden) finishData();
      if (!$('screen').hidden) $('finishDesign').click();
      return;
    }
    goToStage(id);
  };
}
