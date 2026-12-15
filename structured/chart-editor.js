const chartTypes = [
  ['grouped','그룹 막대 · 세로'],['stacked','누적 막대 · 가로'],
  ['line','꺾은선 차트'],['area','영역 차트'],['combo','콤보 · 막대와 선'],
  ['pie','원형 차트'],['donut','도넛 차트'],['treemap','트리맵'],
  ['scatter','산점도'],['kpi','KPI'],['table','테이블']
];
const chartHelp = {
  grouped:'분류 기준 1개 · 측정값 1~8개',stacked:'분류 기준 1개 · 측정값 1~8개',
  line:'분류 기준 1개 · 측정값 1~8개',area:'분류 기준 1개 · 측정값 1~8개',
  combo:'분류 기준 1개 · 측정값 2~8개 (첫 번째는 막대, 나머지는 선)',
  pie:'분류 기준 1개 · 측정값 1개',donut:'분류 기준 1개 · 측정값 1개',
  treemap:'분류 기준 1개 · 측정값 1개',scatter:'분류 기준 1개 · 측정값 2~3개 (X, Y, 크기 순)',
  kpi:'전체 집계 · 측정값 1~2개',table:'차원만 표시 가능 · 측정값 0~8개 · 전체 원본 또는 선택 열'
};

function renderCharts(){
  const wrap=$('chartCards');wrap.replaceChildren();
  charts.forEach((c,i)=>{
    delete c.max;
    const card=document.createElement('div');card.className='chartcard';
    const h=document.createElement('div');h.className='charthead';
    const title=document.createElement('b');title.textContent=c.title;
    const del=document.createElement('button');del.className='textbutton';del.textContent='삭제';
    del.onclick=()=>{charts.splice(i,1);renderCharts()};h.append(title,del);card.append(h);
    const grid=document.createElement('div');grid.className='chartgrid';
    const titleLabel=document.createElement('label');titleLabel.textContent='제목';
    const titleInput=document.createElement('input');titleInput.value=c.title||'';
    titleInput.oninput=()=>{c.title=titleInput.value;title.textContent=c.title;syncCharts()};titleLabel.append(titleInput);grid.append(titleLabel);
    const typeLabel=document.createElement('label');typeLabel.textContent='차트 유형';
    const sel=document.createElement('select');chartTypes.forEach(([v,t])=>sel.add(new Option(t,v)));sel.value=c.kind;
    typeLabel.append(sel);grid.append(typeLabel);card.append(grid);
    const help=document.createElement('p');help.className='hint';help.textContent=chartHelp[c.kind]||'차트 유형을 선택하세요.';card.append(help);
    const descriptionLabel=document.createElement('label');descriptionLabel.textContent='차트 상세 설명';
    const desc=document.createElement('textarea');desc.className='chart-description';desc.maxLength=4000;
    desc.value=c.description||'';desc.placeholder=c.kind==='table'?'예: 보유한 모든 데이터를 테이블로 표출해.':'예: 지역별 매출 합계를 보여줘. 연도로 나누어 비교하고 매출 내림차순으로 정렬해줘.';
    descriptionLabel.append(desc);card.append(descriptionLabel);
    const hint=document.createElement('p');hint.className='hint';
    function helpText(){hint.textContent=c.kind==='table'?'전체 표: “보유한 모든 데이터를 테이블로 표출해”. 모든 데이터 열과 행을 집계 없이 표시하며 중복 행도 유지합니다.':'데이터의 필드명을 사용해 분류 기준, 집계 방식, 조건을 설명하세요. 예: 효과지표별 평균점수 평균을 시점으로 나누어 비교해줘.';}
    helpText();card.append(hint);
    const fields=document.createElement('details');const fieldsSummary=document.createElement('summary');fieldsSummary.textContent='사용할 수 있는 데이터 필드';
    const fieldText=document.createElement('p');fieldText.className='field-list';try{fieldText.textContent=Object.keys(rows()[0]).join(' · ')}catch{fieldText.textContent='먼저 데이터를 입력하세요.'}fields.append(fieldsSummary,fieldText);card.append(fields);
    const status=document.createElement('div');status.className='interpretation';status.setAttribute('role','status');
    status.textContent=c.interpretation||'설명을 작성하고 해석 결과를 확인하세요. 기존 수식은 고급 설정에서 유지됩니다.';
    function pending(){status.textContent='설명이 변경되었습니다. “설명 해석 및 적용”으로 결과를 확인하세요.';status.classList.remove('error');syncCharts()}
    desc.oninput=()=>{c.description=desc.value;pending()};
    sel.onchange=()=>{c.kind=sel.value;help.textContent=chartHelp[c.kind];helpText();desc.placeholder=c.kind==='table'?'예: 보유한 모든 데이터를 테이블로 표출해.':'예: 지역별 매출 합계를 보여줘.';pending()};
    const applyButton=document.createElement('button');applyButton.className='secondary';applyButton.textContent='설명 해석 및 적용';
    applyButton.onclick=async()=>{
      try{
        if(!token)throw Error('start.cmd로 연동 서버를 실행한 뒤 사용하세요.');
        applyButton.disabled=true;status.textContent='입력한 데이터와 설명을 확인하고 있습니다…';
        const snapshot=JSON.stringify(c),data=rows();
        const res=await fetch('/api/interpret',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-Token':token},body:JSON.stringify({rows:data,chart:c})});
        const result=await res.json();if(!res.ok)throw Error(result.error);
        if(JSON.stringify(c)!==snapshot||JSON.stringify(rows())!==JSON.stringify(data))throw Error('입력이 변경되었습니다. 다시 해석해 주세요.');
        charts[i]=result.chart;renderCharts();message('설명을 차트 구성에 적용했습니다. 해석 결과와 측정값을 확인하세요.');
      }catch(e){status.textContent=e.message;status.classList.add('error')}finally{applyButton.disabled=false}
    };
    card.append(applyButton,status);
    for(const m of c.measures||[]){const span=document.createElement('span');span.className='chip';const sw=document.createElement('span');sw.className='swatch';sw.style.backgroundColor=m.color;span.append(sw,document.createTextNode(m.label));card.append(span)}
    const d=document.createElement('details');const s=document.createElement('summary');s.textContent='고급: 측정값 수식·색상 편집';
    const ta=document.createElement('textarea');ta.value=JSON.stringify(c.measures||[],null,2);ta.setAttribute('aria-label',c.title+' 측정값');
    const b=document.createElement('button');b.className='secondary';b.textContent='측정값 적용';
    b.onclick=()=>{try{const m=JSON.parse(ta.value);if(!Array.isArray(m)||(c.kind!=='table'&&!m.length)||m.some(x=>!x.expression))throw Error('측정값 배열과 expression이 필요합니다.');
      if(c.description&&(c.description.trim()!==c.resolvedDescription||c.kind!==c.resolvedKind))throw Error('변경한 설명을 먼저 해석한 후 측정값을 편집하세요.');
      c.measures=m;if(!m.length)c.interpretation='차원만 표시';c.interpretation=(c.interpretation||'기존 차트 정의')+' · 측정값 수동 수정';renderCharts();message('측정값을 적용했습니다.');
    }catch(e){message(e.message,true)}};
    d.append(s,ta,b);if(c.tableMode!=='raw')card.append(d);wrap.append(card);
  });syncCharts();
}
