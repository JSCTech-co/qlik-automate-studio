"""Native Qlik chart definitions and an explicit, local Korean intent parser.

No LLM service is called. Unsupported requests must not silently become charts.
"""
import copy
import hashlib
import json
import re

TYPES = {
    'grouped': ('그룹 막대 · 세로', 'combochart', 1, 8),
    'stacked': ('누적 막대 · 가로', 'combochart', 1, 8),
    'line': ('꺾은선 차트', 'linechart', 1, 8),
    'area': ('영역 차트', 'linechart', 1, 8),
    'combo': ('콤보 · 막대와 선', 'combochart', 2, 8),
    'pie': ('원형 차트', 'piechart', 1, 1),
    'donut': ('도넛 차트', 'piechart', 1, 1),
    'treemap': ('트리맵', 'treemap', 1, 1),
    'scatter': ('산점도', 'scatterplot', 2, 3),
    'kpi': ('KPI', 'kpi', 1, 2),
    'table': ('테이블', 'table', 0, 8),
}
COLORS = ['#90aaca', '#4267cc', '#e49b00', '#087e68', '#d7878b', '#8364b6', '#3b9fa8', '#b58716']

def row_field(fields):
    name='__StudioRowNumber'
    while name in fields: name+='_' 
    return name

def data_key(rows):
    return hashlib.sha256(json.dumps(rows,ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def mentions(text, fields):
    # Match long field names first so '평균점수' does not also match '점수'.
    spans=[]
    for f in sorted(fields,key=len,reverse=True):
        for m in re.finditer(re.escape(f),text):
            if not any(m.start()<end and m.end()>start for start,end,_ in spans):
                spans.append((m.start(),m.end(),f))
    return sorted(spans)

def check_chart(c,fields):
    kind=c.get('kind')
    if kind not in TYPES: raise ValueError('지원하지 않는 차트 유형입니다.')
    if kind=='table' and c.get('tableMode')=='raw':
        c['columns']=list(fields)
        c['dimension']=None
        c['measures']=[]
        c.pop('max',None)
        return c
    if kind=='table':
        c.setdefault('measures',[])
        if any(f not in fields for f in c.get('extraDims',[])):raise ValueError('표의 열 이름을 확인하세요.')
    if kind!='kpi' and c.get('dimension') not in fields:
        raise ValueError('설계안에서 차트의 차원을 결정하지 못했습니다. 데이터와 설계 JSON을 확인하세요.')
    ms=c.get('measures',[])
    lo,hi=TYPES[kind][2:]
    if not isinstance(ms,list) or not lo<=len(ms)<=hi:
        raise ValueError(f'{TYPES[kind][0]}의 측정값은 {lo}~{hi}개여야 합니다. 설명 또는 측정값을 조정하세요.')
    for m in ms:
        if not isinstance(m,dict) or not isinstance(m.get('expression'),str) or not m['expression'].strip():
            raise ValueError('측정값 수식이 비어 있습니다.')
    c.pop('max',None)
    return c

def interpret(rows, source):
    if not isinstance(rows,list) or not rows or not isinstance(rows[0],dict):
        raise ValueError('먼저 JSON 데이터를 입력하세요.')
    if len(rows)>10000: raise ValueError('최대 10,000행까지 해석할 수 있습니다.')
    fields=list(rows[0])
    if any(not isinstance(f,str) or not f or any(ch in f for ch in '[]\r\n') or '$(' in f for f in fields):
        raise ValueError('필드명에 대괄호, 줄바꿈 또는 변수 확장을 사용할 수 없습니다.')
    if any(not isinstance(r,dict) or set(r)!=set(fields) for r in rows):
        raise ValueError('모든 데이터 행의 필드가 같아야 합니다.')
    c=copy.deepcopy(source)
    text=c.get('description','').strip()
    if not text: raise ValueError('차트 상세 설명을 입력하세요.')
    if len(text)>4000: raise ValueError('설명은 4,000자 이하로 입력하세요.')
    if c.get('kind') not in TYPES: raise ValueError('차트 유형을 선택하세요.')
    c.pop('extraDims',None)
    if c['kind']=='table':
        matches=mentions(text,fields)
        prose=text
        for a,b,f in reversed(matches):prose=prose[:a]+prose[b:]
        if matches and not re.search('합계|평균|총합|건수|개수|최대|최소|최댓|최솟|제외|필터|정렬|내림|오름|조건|만 포함|[=<>]|전체 데이터|모든 데이터',prose):
            names=list(dict.fromkeys(f for a,b,f in matches))
            c.pop('tableMode',None);c.pop('sortExpression',None)
            c.update(dimension=names[0],extraDims=names[1:],measures=[],sortDirection='load',resolvedDescription=text,resolvedData=data_key(rows),resolvedKind='table',interpretation='차원만 표시 · '+', '.join(names)+' · 동일한 조합은 한 행으로 표시')
            return check_chart(c,fields)
    if c['kind']=='table' and re.search(r'전체|모든|전부|원본|원시|그대로',text) and not re.search(r'합계|평균|건수|개수|별로|별\s|참조선|만\s*포함|제외|내림차순|오름차순',text):
        c.update({'tableMode':'raw','columns':fields,'dimension':None,'measures':[],
            'resolvedDescription':text,'resolvedData':data_key(rows),'resolvedKind':'table',
            'interpretation':f'원본 전체 테이블 · {len(rows)}행 · {len(fields)}개 데이터 열 · 집계/필터 없음 · 입력 순서 유지 · 중복 행 보존용 행 번호 포함'})
        c.pop('sortExpression',None)
        return check_chart(c,fields)
    c.pop('tableMode',None)
    if re.search(r'상위\s*\d|하위\s*\d|이동평균|누적합|전년|증감률|중앙값|백분위|예측|제외|빼고',text):
        raise ValueError('순위 제한·기간 계산·제외 조건 등은 현재 자동 해석 범위 밖입니다. 기본 집계로 설명을 바꾸거나 고급 정의에서 수식을 작성하세요.')
    spans=mentions(text,fields)
    dims=[]
    for start,end,f in spans:
        if re.match(r'[\]”"\s]*별로?\s*(?:나누|구분)',text[end:]): continue
        if re.match(r'[\]”"\s]*(?:별|기준|단위|(?:을|를)?\s*기준)',text[end:]):
            if f not in dims: dims.append(f)
    if c['kind']=='kpi': dim=None
    elif len(dims)==1: dim=dims[0]
    else: raise ValueError('분류 기준을 하나 지정하세요. 예: “지역별”, “효과지표별”. 사용 가능한 필드: '+', '.join(fields))
    numeric=[f for f in fields if all(isinstance(r[f],(int,float)) and not isinstance(r[f],bool) for r in rows)]
    metrics=list(dict.fromkeys(f for _,_,f in spans if f in numeric and f!=dim))
    # Aggregation words must be outside field names (평균점수 alone is not Avg).
    prose=list(text)
    for a,b,_ in spans: prose[a:b]=' '*(b-a)
    prose=''.join(prose)
    aggs=[]
    for word,fn in [('평균','Avg'),('합계','Sum'),('총합','Sum'),('최솟값','Min'),('최소값','Min'),('최댓값','Max'),('최대값','Max'),('건수','Count'),('개수','Count')]:
        if word in prose and fn not in aggs: aggs.append(fn)
    if len(aggs)!=1:
        raise ValueError('하나의 집계 방식을 명시하세요: 합계, 평균, 최솟값, 최댓값, 건수. 서로 다른 집계는 고급 수식 편집을 사용하세요.')
    agg=aggs[0]
    if agg=='Count' and not metrics: metrics=[fields[0]]
    if not metrics: raise ValueError('집계할 숫자 필드명을 설명에 넣어주세요. 숫자 필드: '+', '.join(numeric))
    filters={}
    explicit_splits={}
    for f in fields:
        match=re.search(re.escape(f)+r'[\]”"\s]*(?:은|는|이|가|=|:)\s*',text)
        if not match: continue
        tail=text[match.end():]
        values=sorted({str(r[f]) for r in rows},key=len,reverse=True)
        if re.match(r'(?:전체|모든)(?:\s|$)',tail):
            continue
        # A list such as "시점은 사전, 사후를 구분" is a series
        # definition, not an equality filter for the first listed value.
        clause=re.split(r'[.。\n]|(?:구분|나누)',tail,maxsplit=1)[0]
        listed=[v for v in values if v and v in clause]
        if len(listed)>=2 and re.search(r'구분|나누',tail[:len(clause)+8]):
            explicit_splits[f]=listed
            continue
        value=next((v for v in values if re.match(r'[\'"“]?'+re.escape(v)+r'[\'"”]?\s*(?:만|인\s|으로|이고|이고,|,|\.|$)',tail)),None)
        if value is None: raise ValueError(f'{f} 조건 값을 확인하세요. 사용 가능한 값: '+', '.join(values[:8])+f'. 전체를 포함하려면 “{f}은 전체”로 입력하세요.')
        if '$(' in value or any(ch in value for ch in '\r\n'):raise ValueError('조건 값에 변수 확장이나 줄바꿈을 사용할 수 없습니다.')
        filters[f]=value
    split=None
    split_values=[]
    if re.search(r'나누|구분|각각|시리즈',text):
        candidates=list(explicit_splits.items())
        for f in fields:
            if explicit_splits: break
            if f==dim or f in metrics or f in filters or f in numeric: continue
            values=list(dict.fromkeys(str(r[f]) for r in rows))
            selected=[v for v in values if v and v in text]
            if 2<=len(values)<=8 and (f in [x[2] for x in spans] or len(selected)>=2):
                candidates.append((f,selected if len(selected)>=2 else values))
        if len(candidates)!=1:raise ValueError('나눌 항목의 필드명을 하나 명시하세요. 예: “시점별로 나누어”.')
        split,split_values=candidates[0]
    if '참조선' in text:
        raise ValueError('사전·사후 구분은 인식했습니다. 다만 최대·최소 참조선 자동 생성은 아직 지원하지 않습니다. “각각의 최대,최저값을 참조선으로 만들어” 부분을 제거해 주세요. 두 값을 모두 막대로 보려면 그룹 막대를 선택하세요.')
    if split in dims and split!=dim: raise ValueError('분류 기준은 하나만 사용하세요.')
    def expression(field,extra):
        conditions={**filters,**extra}
        clause=','.join('['+k+"]={'"+v.replace("'","''")+"'}" for k,v in conditions.items())
        return agg+'('+('{<'+clause+'>} ' if clause else '')+'['+field+'])'
    measures=[]
    for f in metrics:
        for v in (split_values if split else [None]):
            measures.append({'label':(v+' · ' if v else '')+f+' '+{'Sum':'합계','Avg':'평균','Count':'건수','Min':'최소','Max':'최대'}[agg],
                'expression':expression(f,{split:v} if split else {}),'color':COLORS[len(measures)%len(COLORS)],'format':'#,##0' if agg=='Count' else '#,##0.00'})
    c['dimension']=dim;c['measures']=measures
    c.pop('sortExpression',None)
    c['sortDirection']='desc' if '내림차순' in text else 'asc' if '오름차순' in text else 'load'
    c['resolvedDescription']=text;c['resolvedData']=data_key(rows);c['resolvedKind']=c['kind']
    c['interpretation']='분류: '+(dim or '전체 KPI')+' / 측정값: '+', '.join(m['label'] for m in measures)
    if filters: c['interpretation']+=' / 조건: '+', '.join(k+' = '+v for k,v in filters.items())
    c['interpretation']+=' / 정렬: '+{'asc':'첫 측정값 오름차순','desc':'첫 측정값 내림차순','load':'데이터 순서'}[c['sortDirection']]
    c['interpretation']+=' / 축 범위 자동'
    return check_chart(c,fields)

def resolve(rows,c):
    if c.get('description') and (c.get('description','').strip()!=c.get('resolvedDescription') or c.get('resolvedData')!=data_key(rows) or c.get('resolvedKind')!=c.get('kind')):
        return interpret(rows,c)
    return check_chart(c,list(rows[0]))

def validate_dashboard(charts):
    if len(charts)!=14 or any((c['kind']=='kpi') != (i<8) for i,c in enumerate(charts)):
        raise ValueError('대시보드형은 앞에 KPI 8개, 뒤에 차트·표 6개가 필요합니다. 자동 구성을 다시 실행하세요.')


def dashboard_cells(charts):
    cells=[]
    for i,chart in enumerate(charts):
        if i<4:
            x,y,w,h=i*6,0,6,3
        elif i<8:
            x,y,w,h=24+(i-4)*3,0,3,3
        else:
            row,col=divmod(i-8,3)
            x,y,w,h=col*12,3+row*12,12,12
        cells.append(dict(name=chart['qInfo']['qId'],type=chart['visualization'],
                          col=x,row=y,colspan=w,rowspan=h,
                          bounds=dict(x=x*100/36,y=y*100/27,width=w*100/36,height=h*100/27)))
    return cells


def definitions(p):
    dashboard=p.get('layout')=='dashboard'
    if dashboard:validate_dashboard(p['charts'])
    charts=[]
    for i,source in enumerate(p['charts']):
        c=resolve(p['rows'],source)
        kind=c['kind'];vis=TYPES[kind][1]
        if kind=='table' and c.get('tableMode')=='raw':
            fields=list(p['rows'][0]); numbered=[row_field(fields)]+fields
            dims=[{'qDef':{'qFieldDefs':[f],'qFieldLabels':['행 번호' if j==0 else f],
                'qSortCriterias':[{'qSortByNumeric':1} if j==0 else {'qSortByLoadOrder':1}],
                'autoSort':False,'cId':f'column-{j}'},'qNullSuppression':False} for j,f in enumerate(numbered)]
            width=len(dims)
            charts.append({'qInfo':{'qId':f'chart-{i+1}','qType':'table'},'qMetaDef':{},'visualization':'table',
                'showTitles':True,'title':c.get('title','전체 데이터'),'subtitle':'전체 원본 데이터 · 행 번호 순서','totals':{'show':False},
                'qHyperCubeDef':{'qDimensions':dims,'qMeasures':[],'qMode':'S','qInterColumnSortOrder':list(range(width)),
                    'columnOrder':list(range(width)),'columnWidths':[-1]*width,'qSuppressMissing':False,'qSuppressZero':False,
                    'qInitialDataFetch':[{'qTop':0,'qLeft':0,'qWidth':width,'qHeight':min(100,10000//width)}]}})
            continue
        measures=[]
        for j,m in enumerate(c['measures']):
            d={'qDef':m['expression'],'qLabel':m.get('label','값'),'qNumFormat':{'qType':'F','qFmt':m.get('format','0.00'),'qDec':'.'},'cId':f'm{j}','autoSort':False}
            if vis=='combochart':d.update({'series':{'type':'line' if kind=='combo' and j>0 else 'bar','axis':0},'color':{'on':True,'mode':'primary','paletteColor':{'index':-1,'color':m.get('color',COLORS[j%8]),'alpha':1}}})
            measures.append({'qDef':d})
        dims=[]
        if kind!='kpi':
            sort={'qSortByLoadOrder':1}
            if c.get('sortExpression'):sort={'qSortByExpression':1,'qExpression':{'qv':c['sortExpression']}}
            if measures and c.get('sortDirection') in ['asc','desc']:sort={'qSortByExpression':1 if c['sortDirection']=='asc' else -1,'qExpression':{'qv':c['measures'][0]['expression']}}
            dims=[{'qDef':{'qFieldDefs':[c['dimension']],'qSortCriterias':[sort],'autoSort':False,'cId':'dimension'},'qNullSuppression':True}]
        if kind=='table':
            for n,f in enumerate(c.get('extraDims',[])):
                dims.append({'qDef':{'qFieldDefs':[f],'cId':f'col{n}'}})
            for dim in dims:dim['qNullSuppression']=False
        width=len(dims)+len(measures)
        chart={'qInfo':{'qId':f'chart-{i+1}','qType':vis},'qMetaDef':{},'visualization':vis,
            'showTitles':True,'title':c.get('title','차트'),'subtitle':c.get('subtitle',''),'footnote':'',
            'qHyperCubeDef':{'qDimensions':dims,'qMeasures':measures,'qInterColumnSortOrder':list(range(width)),'qInitialDataFetch':[{'qTop':0,'qLeft':0,'qWidth':width,'qHeight':100}],'qSuppressMissing':True,'qSuppressZero':False},
            'legend':{'show':True,'dock':'bottom','showTitle':False},'color':{'auto':True},'tooltip':{'auto':True}}
        if vis=='combochart':chart.update({'barGrouping':{'grouping':'stacked' if kind=='stacked' else 'grouped'},'orientation':'horizontal' if kind=='stacked' else 'vertical',
            'dataPoint':{'showBarLabels':True,'showBarSegmentLabels':True,'showLineLabels':True},'dimensionAxis':{'show':'labels'},'measureAxes':[{'show':'labels','autoMinMax':True},{'show':'none','autoMinMax':True}]})
        elif vis=='linechart':chart.update({'lineType':'area' if kind=='area' else 'line','stackedArea':False,'preferContinuousAxis':False,'dataPoint':{'show':True,'showLabels':True},'measureAxis':{'autoMinMax':True,'show':'labels'},'dimensionAxis':{'show':'labels'}})
        elif vis=='piechart':chart.update({'donut':{'showAsDonut':kind=='donut'},'dataPoint':{'auto':False,'labelMode':'share'}})
        elif vis=='scatterplot':chart.update({'measureAxis':{'autoMinMax':True},'dimensionAxis':{'autoMinMax':True}})
        elif vis=='table':
            chart['qHyperCubeDef']['qSuppressMissing']=False
            chart['qHyperCubeDef']['qInitialDataFetch'][0]['qHeight']=min(100,10000//width)
            chart['qHyperCubeDef'].update({'columnOrder':list(range(width)),'columnWidths':[-1]*width})
        elif vis=='treemap':
            chart['qHyperCubeDef'].update({'qMode':'K','qNoOfLeftDims':-1,'qAlwaysFullyExpanded':True,'qMaxStackedCells':10000})
            chart.update({'labels':{'auto':False,'headers':True,'overlay':True,'leaves':True,'values':True},
                'color':{'auto':False,'mode':'byDimension','dimensionScheme':'12','persistent':False}})
        charts.append(chart)
    nrows=(len(charts)+1)//2
    cells=[{'name':c['qInfo']['qId'],'type':c['visualization'],'col':(i%2)*18,'row':(i//2)*9,'colspan':18,'rowspan':9,
        'bounds':{'x':(i%2)*50,'y':(i//2)*100/nrows,'width':50,'height':100/nrows}} for i,c in enumerate(charts)]
    if dashboard:
        cells=dashboard_cells(charts)
        nrows=3
    return {'qInfo':{'qId':'report','qType':'sheet'},'qMetaDef':{'title':p['sheetName']},'rank':0,'columns':36,'rows':9*nrows,'gridResolution':'large','qChildListDef':{'qData':{'title':'/title'}},'cells':cells},charts
