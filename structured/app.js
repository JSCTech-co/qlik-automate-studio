const $=id=>document.getElementById(id);let charts=[],token='',busy=false;
let activeSource=null;
function sourceMode(source,script){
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
const romanTitles=['Ⅰ','Ⅱ','Ⅲ','Ⅳ','Ⅴ','Ⅵ','Ⅶ','Ⅷ'];
function nextChartTitle(){return romanTitles.slice(charts.length).find(t=>!charts.some(c=>c.title===t))||romanTitles.find(t=>!charts.some(c=>c.title===t))||'새 차트';}
function syncCharts(){$('chartJson').value=JSON.stringify(charts,null,2)}
async function loadSample(){const p=await (await fetch('sample.json')).json();apply(p);message('디지털새싹 예제를 불러왔습니다. 인증 정보를 입력한 후 실행하세요.');}
function apply(p){if(p.rows)sourceMode(p.dbSource,p.script);if(p.rows)$('rows').value=JSON.stringify(p.rows,null,2);if(p.charts)charts=p.charts;for(const [key,id]of [['server','serverUrl'],['appName','appName'],['sheetName','sheetName']])if(p[key])$(id).value=p[key];table();renderCharts();}
function config(){return{server:$('serverUrl').value.trim().replace(/\/$/,''),appName:$('appName').value.trim(),sheetName:$('sheetName').value.trim(),...activeSource,rows:rows(),charts:structuredClone(charts)}}
$('rows').oninput=table;$('sample').onclick=()=>loadSample().catch(e=>message(e.message,true));$('authMode').onchange=()=>{$('cookieFields').hidden=$('authMode').value!=='cookie';$('ntlmFields').hidden=$('authMode').value!=='ntlm'};
$('addChart').onclick=()=>{try{if(charts.length>=8)return message('최대 8개까지 추가할 수 있습니다.',true);charts.push({title:nextChartTitle(),kind:'grouped',description:'',measures:[]});renderCharts()}catch(e){message(e.message,true)}};
$('applyCharts').onclick=()=>{try{const c=JSON.parse($('chartJson').value);if(!Array.isArray(c)||!c.length||c.length>8||c.some(x=>!Array.isArray(x.measures)))throw Error('1~8개의 차트와 measures 배열을 입력하세요.');charts=c;renderCharts();message('차트 정의를 적용했습니다.')}catch(e){message(e.message,true)}};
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
  if(file.size>4e6)throw Error('JSON은 4MB 이하로 선택하세요.');const p=JSON.parse(await file.text());apply(Array.isArray(p)?{rows:p}:p);message('JSON을 불러왔습니다.');
 }
}catch(e){message(e.message,true)}finally{importing(false);$('upload').value=''}};
$('importExcel').onclick=async()=>{if(busy||importBusy||!excelFile)return;try{
 importing(true);$('excelStatus').textContent='데이터를 읽고 있습니다…';
 const headerRow=Number($('excelHeader').value);if(!Number.isInteger(headerRow)||headerRow<1||headerRow>1000)throw Error('제목 행 번호는 1~1,000 사이 정수로 입력하세요.');
 const result=await excelRequest({sheet:$('excelSheet').value,headerRow});
 if(new TextEncoder().encode(JSON.stringify(result.rows)).length>3500000)throw Error('변환 데이터가 너무 큽니다. 엑셀의 행 또는 열을 줄여주세요.');
 apply({rows:result.rows});const text=`${result.sheet}: ${result.rows.length}행 · ${Object.keys(result.rows[0]).length}개 필드를 불러왔습니다. 차트 설명을 새 필드에 맞게 설정하세요.`;
 $('excelStatus').textContent=text;message(text);
}catch(e){$('excelStatus').textContent=e.message;message(e.message,true)}finally{importing(false)}};
$('save').onclick=()=>{try{const blob=new Blob([JSON.stringify(config(),null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='qlik-report-config.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);message('인증 정보를 제외한 구성을 저장했습니다.')}catch(e){message(e.message,true)}};
function setBusy(v){busy=v;$('run').disabled=v||importBusy||!token;$('importExcel').disabled=v||importBusy;$('run').textContent=v?'보고서를 생성하고 있습니다…':'QVF 생성 및 가져오기';for(const id of ['sample','addChart','applyCharts','upload'])$(id).disabled=v;}
async function watch(id){let failures=0;while(true){try{const r=await fetch('/api/jobs/'+id);if(!r.ok)throw Error('작업 조회 실패');const j=await r.json();failures=0;$('progress').value=j.stage;$('logs').replaceChildren(...j.events.map(e=>{const d=document.createElement('div');d.textContent=e.time+'  '+e.message;return d}));document.querySelectorAll('.steps li').forEach((el,i)=>el.classList.toggle('current',i===Math.min(j.stage,4)));if(j.download){$('result').hidden=false;$('download').href=j.download;$('download').download='report.qvf'}$('openApp').hidden=j.status!=='done';$('appLink').hidden=j.status!=='done';$('copyLink').hidden=j.status!=='done';if(j.status==='done'){$('openApp').href=j.appUrl;$('appLink').value=j.appUrl;message(j.cleanupWarning || '완료했습니다. QVF 다운로드와 앱 조회가 가능합니다.');setBusy(false);return}if(j.status==='error'){message(j.error+(j.buildId?' 작업용 앱 ID: '+j.buildId:''),true);setBusy(false);return}}catch(e){if(++failures>=5){message('상태 조회가 끊겼습니다. 중복 실행하지 말고 연동 서버를 확인하세요. 작업 ID: '+id,true);return}}await new Promise(r=>setTimeout(r,1500))}}
$('run').onclick=async()=>{if(busy)return;try{const p=config();p.authMode=$('authMode').value;p.username=$('username').value;p.password=$('password').value;p.cookie=$('cookie').value;p.rememberPassword=$('rememberPassword').checked;if(p.authMode==='ntlm'&&!p.password&&!p.rememberPassword)throw Error('비밀번호를 입력하세요.');if(p.authMode==='cookie'&&!p.cookie)throw Error('Qlik 세션 쿠키를 입력하세요.');if(!p.appName||!p.sheetName)throw Error('앱과 시트 이름을 입력하세요.');setBusy(true);$('result').hidden=true;$('logs').replaceChildren();$('progress').hidden=false;message('서버에 연결하고 있습니다.');const res=await fetch('/api/jobs',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify(p)});const result=await res.json();if(!res.ok)throw Error(result.error);$('cookie').value='';await watch(result.id);await credentialStatus()}catch(e){message(e.message,true);setBusy(false)}};
$('copyLink').onclick=async()=>{try{await navigator.clipboard.writeText($('appLink').value);message('앱 경로를 복사했습니다.')}catch{$('appLink').select();message('주소를 선택했습니다. Ctrl+C로 복사하세요.')}};
(async()=>{try{await loadSample();const r=await fetch('/api/bootstrap');if(!r.ok)throw Error();const boot=await r.json();token=boot.token;if(boot.hasApiKey)$('apiKey').placeholder='저장된 API 키 사용';$('connection').textContent='로컬 연동 준비됨';$('run').disabled=false;await credentialStatus();}catch{$('connection').textContent='연동 서버 필요';message('start.cmd로 실행한 뒤 http://127.0.0.1:8765에서 열어주세요.',true)}})();

async function credentialRequest(action){
 const r=await fetch('/api/credentials/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify({server:$('serverUrl').value.trim(),username:$('username').value.trim()})});
 const data=await r.json();if(!r.ok)throw Error(data.error);return data;
}
let credentialRevision=0;
async function credentialStatus(){
 const revision=++credentialRevision;if(!token)return;
 try{const data=await credentialRequest('status');if(revision!==credentialRevision)return;
 $('credentialStatus').textContent=data.saved?'이 서버·계정의 비밀번호가 저장되어 있습니다. 비워 두면 저장된 값을 사용합니다.':'로그인 성공 후 비밀번호를 암호화하여 저장합니다.';
 $('password').placeholder=data.saved?'저장된 비밀번호 사용 (변경 시 입력)':'실행 시 사용할 비밀번호';
 }catch(e){if(revision===credentialRevision)$('credentialStatus').textContent=e.message;}
}
for(const id of ['serverUrl','username'])$(id).addEventListener('input',()=>{$('password').value='';credentialStatus()});
$('forgetPassword').onclick=async()=>{try{await credentialRequest('delete');$('password').value='';await credentialStatus();message('이 서버·계정의 저장된 비밀번호를 삭제했습니다.')}catch(e){message(e.message,true)}};
