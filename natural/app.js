const $=id=>document.getElementById(id);let charts=[],token='',busy=false;
let activeSource=null;
function sourceMode(source,script){
 if(source&&$('loadMode')&&$('loadMode').value!==(source.mode||'fk')){
  $('loadMode').value=source.mode||'fk';refreshMode();
 }
 activeSource=source?{dbSource:source,script}:null;
 $('scriptPanel').hidden=!source;
 $('scriptPreview').textContent=script||'';
 $('editRows').hidden=!!source;
 $('datahint').textContent=source?'DB에서 가져온 최대 200행입니다. 배포 시 전체 데이터를 조회합니다.':'배포 시 입력한 데이터를 Qlik 서버로 전송합니다.';
}
$('exitDb').onclick=()=>{sourceMode(null);showSource('직접 입력');setView(true);$('rows').value='[]';$('rows').dispatchEvent(new Event('input'));message('직접 입력 모드입니다. 데이터를 입력하세요.')};
function message(text,error=false){$('message').textContent=text;$('message').className=error?'error':'';}
function rows(){const r=JSON.parse($('rows').value);if(!Array.isArray(r)||!r.length||!r.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))throw Error('데이터는 JSON 객체 배열로 입력하세요.');return r;}
let page = 0;
let pageSize = 8;
const tableWrap = $('dataTable').parentElement;
new ResizeObserver(() => {
  if (!tableWrap.clientHeight || !$('dataTable').tHead) return;
  const headHeight = $('dataTable').tHead.offsetHeight;
  const rowHeight = $('dataTable').rows[1]?.offsetHeight;
  if (!rowHeight) return;
  const size = Math.max(1, Math.floor((tableWrap.clientHeight - headHeight) / rowHeight));
  if (size === pageSize) return;
  const first = page * pageSize;
  pageSize = size;
  table(Math.floor(first / size));
}).observe(tableWrap);
let selectedColumn = -1;

function setView(edit) {
  $('jsonView').hidden = !edit;
  $('tableView').hidden = $('pager').hidden = edit;
  $('editRows').setAttribute('aria-pressed', String(edit));
  $('viewTable').setAttribute('aria-pressed', String(!edit));
  if (edit) $('rows').focus();
  else table(page);
}

$('viewTable').onclick = () => setView(false);
$('editRows').onclick = () => setView(true);
$('pagePrev').onclick = () => table(page - 1);
$('pageNext').onclick = () => table(page + 1);

function highlightColumn(index) {
  selectedColumn = index;
  const grid = $('dataTable');
  for (const row of grid.rows) {
    for (const cell of row.cells) cell.classList.toggle('selected', cell.cellIndex === index + 1);
  }
  for (const button of $('fields').children) {
    button.setAttribute('aria-pressed', String(button === $('fields').children[index]));
  }
  const header = grid.rows[0].cells[index + 1];
  const wrap = grid.parentElement;
  wrap.scrollLeft = header.offsetLeft - (wrap.clientWidth - header.offsetWidth) / 2;
}

function table(requestedPage) {
  const grid = $('dataTable');
  grid.replaceChildren();
  $('fields').replaceChildren();
  const paging = Number.isInteger(requestedPage);
  if (!paging) selectedColumn = -1;
  let records;
  try { records = rows(); } catch { records = []; }
  const keys = Object.keys(records[0] || {});
  const pages = Math.max(1, Math.ceil(records.length / pageSize));
  page = paging ? Math.max(0, Math.min(requestedPage, pages - 1)) : 0;
  $('pageNumber').textContent = (page + 1) + ' / ' + pages;
  $('pagePrev').disabled = page === 0;
  $('pageNext').disabled = page === pages - 1;
  $('emptyTable').hidden = !!keys.length;
  $('rowCount').textContent = keys.length
    ? records.length.toLocaleString() + '행  ·  ' + keys.length + '개 필드'
    : '데이터를 확인하세요';
  if (!keys.length) return;
  const start = page * pageSize;
  const visible = records.slice(start, start + pageSize);
  const head = grid.createTHead().insertRow();
  const body = grid.createTBody();
  const labels = ['#', ...keys];
  for (const name of labels) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = name;
    head.append(cell);
  }
  visible.forEach((record, i) => {
    const row = body.insertRow();
    row.insertCell().textContent = start + i + 1;
    for (const key of keys) {
      const cell = row.insertCell();
      cell.textContent = record[key] ?? '';
      if (typeof record[key] === 'number') cell.className = 'numeric';
    }
  });
  keys.forEach((key, i) => {
    const field = document.createElement('button');
    const type = document.createElement('small');
    type.textContent = typeof records[0][key] === 'number' ? '#' : 'Aa';
    type.setAttribute('aria-hidden', 'true');
    field.append(type, key);
    field.title = key;
    field.setAttribute('aria-pressed', 'false');
    field.onclick = () => highlightColumn(i);
    $('fields').append(field);
  });
  grid.parentElement.scrollTop = 0;
  if (selectedColumn >= 0 && selectedColumn < keys.length) {
    highlightColumn(selectedColumn);
    $('fields').children[selectedColumn].scrollIntoView({block:'nearest', inline:'nearest'});
  }
  else {
    grid.parentElement.scrollLeft = 0;
    if (!paging) $('fields').scrollTo(0, 0);
  }
}

function showSource(name) {
  $('sourceName').textContent = name;
  $('excelOptions').hidden = $('dbPanel').hidden = true;
  $('toggleDB').setAttribute('aria-expanded', 'false');
  $('data').querySelector('.stage-body').scrollTop = 0;
  if (!$('jsonView').hidden) setView(false);
}

function selectSettings(id) {
  for (const tab of document.querySelectorAll('.settings-tabs button')) {
    const target = tab.getAttribute('aria-controls');
    tab.setAttribute('aria-pressed', String(target === id));
    $(target).hidden = target !== id;
  }
  document.querySelector('.settings-grid').scrollTop = 0;
}

for (const tab of document.querySelectorAll('.settings-tabs button')) {
  tab.onclick = () => selectSettings(tab.getAttribute('aria-controls'));
}
for (const link of document.querySelectorAll('[data-connection]')) {
  link.onclick = () => {
    selectSettings(link.dataset.connection);
    goToStage('server');
  };
}


const reportLayout=$('reportLayout');
function previewLayout(items=[]){
  const dashboard=reportLayout.value==='dashboard';
  $('dashboardPreview').hidden=!dashboard;
  const grid=$('dashboardGrid');
  grid.replaceChildren();
  if(!dashboard)return;
  const slots=['구성비','기간별 추이','상세 내역','항목별 비교','분석 내역','관리 현황'];
  const kinds=['donut','line','table','grouped','table','table'];
  const ready=items.length===14;
  for(let i=0;i<14;i++){
    const tile=document.createElement('div');
    const c=ready?items[i]:null;
    tile.className=i<4?'primaryMetric':i<8?'summaryMetric':'analysisPanel';
    const title=document.createElement('strong');
    title.textContent=c?.title||(i<4?'핵심 지표 '+(i+1):i<8?'요약 '+(i-3):slots[i-8]);
    title.title=title.textContent;
    tile.append(title);
    const icon=document.createElement('span');
    icon.dataset.kind=c?.kind||(i<8?'kpi':kinds[i-8]);
    icon.setAttribute('aria-hidden','true');
    tile.append(icon);
    grid.append(tile);
  }
}
let plan=null;
reportLayout.onchange=resetPlan;
function resetPlan(){plan=null;previewLayout();$('preview').replaceChildren();$('plan').value='';$('feedback').textContent='요청을 작성하고 설계하기를 눌러주세요.'}
function showPlan(x){
 resetPlan();
 if(!x?.sheets?.length)throw Error('시트가 없습니다.');
 reportLayout.value=x.layout==='dashboard'?'dashboard':'standard';previewLayout(x.sheets[0].charts);$('appName').value=x.appName;
 for(const page of x.sheets){
 const card=document.createElement('div');card.className='chartcard';
 const name=document.createElement('input');name.value=page.name;name.oninput=()=>{page.name=name.value;$('plan').value=JSON.stringify(x,null,2)};card.append(name);
 for(const c of page.charts){const line=document.createElement('p');line.textContent=[c.title,c.kind,c.dimensions.join(' · ')||(c.kind==='table'&&!c.measures.length?'전체 열 · 집계 없음':'전체'),...c.measures.map(m=>m.label+' ('+m.aggregation+' '+m.field+')'+(m.filterField?' '+m.filterField+' = '+m.filterValue:''))].join(' / ');card.append(line)}
 $('preview').append(card)}
 plan=x;$('plan').value=JSON.stringify(x,null,2);$('feedback').textContent=x.sheets.length+'개 시트 · 구성을 확인한 후 QVF를 생성하세요.';
}
function apply(p){if(p.rows)sourceMode(p.dbSource,p.script);resetPlan();if(p.rows)$('rows').value=JSON.stringify(p.rows,null,2);if(p.server&&p.server!==$('serverUrl').value){$('serverUrl').value=p.server;$('serverUrl').dispatchEvent(new Event('input'))}table();if(p.plan)showPlan(p.plan);if(p.prompt)$('prompt').value=p.prompt}
async function loadSample(){apply({rows:(await (await fetch('sample.json')).json()).rows});showSource('디지털새싹 예제');message('예제 데이터를 불러왔습니다. 보고서 요청을 확인하세요.')}
function config(){if(activeSource&&$('loadMode').value!==(activeSource.dbSource.mode||'fk'))throw Error('로드 방식을 변경했습니다. 스크립트를 다시 적용하세요.');if(!plan)throw Error('먼저 GPT 설계안을 생성하거나 불러오세요.');plan.appName=$('appName').value.trim();return {plan,appName:plan.appName,sheetName:plan.sheets[0].name,server:$('serverUrl').value.trim(),prompt:$('prompt').value,...activeSource,rows:rows()}}
$('rows').oninput=()=>{table();resetPlan()};$('prompt').oninput=resetPlan;
$('sample').onclick=()=>loadSample().then(() => $('dataStatus').textContent = '').catch(e=>dataError(e));$('authMode').onchange=()=>{$('cookieFields').hidden=$('authMode').value!=='cookie';$('ntlmFields').hidden=$('authMode').value!=='ntlm'};
$('revise').onclick=()=>{try{showPlan(JSON.parse($('plan').value))}catch(e){message(e.message,true)}};
$('analyze').onclick=async()=>{resetPlan();$('analyze').disabled=true;$('feedback').textContent='GPT가 구성을 설계하고 있습니다…';
try{const input=$('rows').value,request=$('prompt').value,layout=reportLayout.value;if(!request.trim()&&layout!=='dashboard')throw Error('보고서 요청을 입력하세요.');
const res=await fetch('/api/plan',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify({layout,prompt:request,rows:rows(),sample:$('share').checked,apiKey:$('apiKey').value.trim(),model:$('model').value.trim()})});const out=await res.json();if(!res.ok)throw Error(out.error);if(layout!==reportLayout.value||input!==$('rows').value||request!==$('prompt').value)throw Error('입력이 변경되어 다시 분석해야 합니다.');showPlan(out.plan)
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
 importing(true);$('dbPanel').hidden=true;$('excelOptions').hidden=true;excelFile=null;
 if(/\.xlsx?$/i.test(file.name)){
  if(file.size>10*1024*1024)throw Error('엑셀 파일은 10MB 이하여야 합니다.');
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('파일 읽기 실패'));reader.readAsDataURL(file)});
  excelFile={filename:file.name,data};const result=await excelRequest();
  $('excelSheet').replaceChildren(...result.sheets.map(name=>{const o=document.createElement('option');o.value=name;o.textContent=name;return o}));
  $('excelHeader').value=1;$('excelFilename').textContent=file.name;$('excelStatus').textContent='시트와 열 제목 행을 선택한 후 불러오세요.';$('excelOptions').hidden=false;
  message('엑셀 파일을 읽었습니다. 시트와 열 제목 행을 선택하세요.');
 }else{
  if(!/\.json$/i.test(file.name))throw Error('.xlsx, .xls 또는 .json 파일을 선택하세요.');
  if(file.size>4e6)throw Error('JSON은 4MB 이하로 선택하세요.');const p=JSON.parse(await file.text());apply(Array.isArray(p)?{rows:p}:p);showSource(file.name);message('JSON을 불러왔습니다.');$('dataStatus').textContent='';
 }
}catch(e){dataError(e)}finally{importing(false);$('upload').value=''}};
$('importExcel').onclick=async()=>{if(busy||importBusy||!excelFile)return;try{
 importing(true);$('excelStatus').textContent='데이터를 읽고 있습니다…';
 const headerRow=Number($('excelHeader').value);if(!Number.isInteger(headerRow)||headerRow<1||headerRow>1000)throw Error('제목 행 번호는 1~1,000 사이 정수로 입력하세요.');
 const result=await excelRequest({sheet:$('excelSheet').value,headerRow});
 if(new TextEncoder().encode(JSON.stringify(result.rows)).length>3500000)throw Error('변환 데이터가 너무 큽니다. 엑셀의 행 또는 열을 줄여주세요.');
 apply({rows:result.rows});showSource(excelFile.filename+' · '+result.sheet);const text=`${result.sheet}: ${result.rows.length}행 · ${Object.keys(result.rows[0]).length}개 필드를 불러왔습니다. 새 데이터에 맞는 보고서를 요청하세요.`;
 $('excelStatus').textContent=text;message(text);$('dataStatus').textContent='';
}catch(e){$('excelStatus').textContent=e.message;message(e.message,true)}finally{importing(false)}};
$('save').onclick=()=>{try{const blob=new Blob([JSON.stringify(config(),null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='qlik-report-config.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);message('인증 정보를 제외한 구성을 저장했습니다.')}catch(e){message(e.message,true)}};
function setBusy(v){busy=v;$('run').disabled=v||importBusy||!token;$('importExcel').disabled=v||importBusy;$('run').textContent=v?'보고서를 생성하고 있습니다…':'QVF 생성 및 가져오기';for(const id of ['sample','analyze','upload'])$(id).disabled=v;}
async function watch(id){let failures=0;while(true){try{const r=await fetch('/api/jobs/'+id);if(!r.ok)throw Error('작업 조회 실패');const j=await r.json();failures=0;$('progress').value=j.stage;$('logs').replaceChildren(...j.events.map(e=>{const d=document.createElement('div');d.textContent=e.time+'  '+e.message;return d}));if(j.download){$('result').hidden=false;$('download').href=j.download;$('download').download='report.qvf'}$('openApp').hidden=j.status!=='done';$('appLink').hidden=j.status!=='done';$('copyLink').hidden=j.status!=='done';if(j.status==='done'){$('openApp').href=j.appUrl;$('appLink').value=j.appUrl;message(j.cleanupWarning || '완료했습니다. QVF 다운로드와 앱 조회가 가능합니다.');setBusy(false);return}if(j.status==='error'){message(j.error+(j.buildId?' 작업용 앱 ID: '+j.buildId:''),true);setBusy(false);return}}catch(e){if(++failures>=5){message('상태 조회가 끊겼습니다. 중복 실행하지 말고 연동 서버를 확인하세요. 작업 ID: '+id,true);return}}await new Promise(r=>setTimeout(r,1500))}}
$('run').onclick=async()=>{if(busy)return;markStage('execution');try{const p=config();p.authMode=$('authMode').value;p.username=$('username').value;p.password=$('password').value;p.cookie=$('cookie').value;p.rememberCookie=$('rememberCookie').checked;p.rememberPassword=$('rememberPassword').checked;if(p.authMode==='ntlm'&&!p.password&&!p.rememberPassword)throw Error('비밀번호를 입력하세요.');if(p.authMode==='cookie'&&!p.cookie&&!p.rememberCookie)throw Error('Qlik 세션 쿠키를 입력하세요.');if(!p.appName||!p.sheetName)throw Error('앱과 시트 이름을 입력하세요.');setBusy(true);$('result').hidden=true;$('logs').replaceChildren();$('progress').hidden=false;message('서버에 연결하고 있습니다.');const res=await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify(p)});const result=await res.json();if(!res.ok)throw Error(result.error);$('cookie').value='';await watch(result.id);await credentialStatus()}catch(e){message(e.message,true);setBusy(false)}};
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
    $('connection').dataset.status = 'online';
    $('connection').textContent = '로컬 서버 연결됨';
    if (changed && typeof loadSettings === 'function') loadSettings();
    return true;
  } catch {
    token = '';
    $('run').disabled = true;
    return false;
  }
}

async function refreshServer(launch = false) {
  $('health').disabled = $('startServer').disabled = true;
  $('connection').dataset.status = 'checking';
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
    $('connection').dataset.status = 'offline';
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
 $('credentialStatus').textContent=data.saved && $('rememberPassword').checked?'이 서버·계정의 비밀번호가 저장되어 있습니다. 비워 두면 저장된 값을 사용합니다.':'설정 저장 또는 로그인 성공 시 암호화합니다.';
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
  $('stageTitle').textContent = document.querySelector('.steps a[href="#' + id + '"]').textContent;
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
  if (!activeSource) $('sourceName').textContent = '직접 입력';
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
for (const link of document.querySelectorAll('nav a, .steps a, a.settings-link')) {
  link.onclick = event => {
    event.preventDefault();
    const id = link.hash.slice(1);
    if (link.classList.contains('settings-link')) selectSettings('dbSettings');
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
