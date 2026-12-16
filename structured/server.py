from studio_settings import settings_request, COOKIES
from db_source import load_script
from db_source import dispatch
from planner import suggest
"""Loopback-only Qlik report builder with opt-in Windows DPAPI storage."""
import csv, io, json, os, secrets, threading, uuid, time
from pathlib import Path
from urllib.parse import urlsplit, urljoin, quote
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import requests
import websocket
from requests_ntlm import HttpNtlmAuth
from charting import validate_dashboard, definitions, resolve, interpret, row_field
from credentials import STORE,import_local_setup,api_key
from excel_import import import_excel

ROOT = Path(__file__).resolve().parent
FILES = ROOT / 'generated'
JOBS = {}
LOCK = threading.Lock()
TOKEN = secrets.token_urlsafe(32)
PORT = int(os.environ.get('QLIK_STUDIO_PORT', '8765'))

def validate(p):
    u = urlsplit(p.get('server', ''))
    if u.scheme != 'https' or not u.hostname or u.username or u.password or u.query or u.fragment:
        raise ValueError('서버는 인증 정보 없는 HTTPS 주소를 입력하세요.')
    if not p.get('appName', '').strip() or not p.get('sheetName', '').strip():
        raise ValueError('앱과 시트 이름이 필요합니다.')
    rows = p.get('rows')
    if not isinstance(rows, list) or not 1 <= len(rows) <= 10000 or not isinstance(rows[0], dict):
        raise ValueError('데이터는 1~10,000행의 JSON 객체 배열이어야 합니다.')
    fields = list(rows[0])
    if 'dbSource' in p and load_script(p['dbSource'],fields)!=p.get('script'):raise ValueError('DB 스크립트와 선택 항목이 다릅니다. 다시 조회하세요.')
    if not fields or len(fields) > 100 or any(not isinstance(k,str) or not k.strip() or '$(' in k or any(c in k for c in '\r\n[]') for k in fields):
        raise ValueError('필드명은 비어 있지 않아야 하며 대괄호와 줄바꿈을 사용할 수 없습니다.')
    for row in rows:
        if not isinstance(row,dict) or set(row) != set(fields):
            raise ValueError('모든 행의 필드가 같아야 합니다.')
        for v in row.values():
            if v is None or not isinstance(v,(str,int,float)) or isinstance(v,bool):
                raise ValueError('데이터 값에는 문자열 또는 숫자를 사용하세요. null은 빈 문자열로 바꾸세요.')
            if 'dbSource' not in p and any(c in str(v) for c in ['\r','\n','[',']','$(']):
                raise ValueError('인라인 값에 줄바꿈, 대괄호, 변수 확장 구문은 사용할 수 없습니다.')
    charts = p.get('charts')
    dashboard=p.get('layout')=='dashboard'
    limit=14 if dashboard else 8
    if not isinstance(charts,list) or not 1 <= len(charts) <= limit:
        raise ValueError(f'차트를 1~{limit}개 정의하세요.')
    for i,c in enumerate(charts):
        if not isinstance(c,dict): raise ValueError('차트 정의는 JSON 객체여야 합니다.')
        charts[i] = resolve(rows,c)
    if dashboard:validate_dashboard(charts)
    return p

def inline(rows):
    out = io.StringIO(newline='')
    writer = csv.writer(out, lineterminator='\n')
    writer.writerow(list(rows[0]))
    writer.writerows([[r[k] for k in rows[0]] for r in rows])
    return "SET DecimalSep='.';\nSET ThousandSep=',';\nReportData:\nLOAD RecNo() AS [" + row_field(list(rows[0])) + "], *;\nLOAD * INLINE [\n" + out.getvalue() + "] (txt, utf8, embedded labels, delimiter is ',', msq);\n"

class Qlik:
    def __init__(self,p):
        self.base=p['server'].rstrip('/')
        self.origin='{0.scheme}://{0.netloc}'.format(urlsplit(self.base))
        self.s=requests.Session()
        self.s.headers.update({'User-Agent':'Windows','x-qlik-xrfkey':'0123456789abcdef'})
        self.ws=None
        if p.get('authMode')=='ntlm':
            if not p.get('username') or not p.get('password'): raise ValueError('Windows 계정과 비밀번호가 필요합니다.')
            self.s.auth=HttpNtlmAuth(p['username'],p['password'])
        else:
            cookie=p.get('cookie','').strip()
            if not cookie: raise ValueError('Qlik 세션 쿠키가 필요합니다.')
            for item in cookie.split(';'):
                k,sep,v=item.strip().partition('=')
                if not sep: raise ValueError('쿠키는 이름=값 형식이어야 합니다.')
                self.s.cookies.set(k,v)
    def request(self,method,path,**kw):
        url=path if path.startswith('https://') else self.base+path
        self.check_origin(url)
        r=self.s.request(method,url,timeout=120,allow_redirects=False,**kw)
        if 300<=r.status_code<400:
            if method.upper()!='GET':
                raise ValueError('작업 중 로그인 세션이 만료되었습니다. 중복 실행 전 서버의 앱 생성 여부를 확인하세요.')
            # Qlik Windows authentication starts with a redirect, then an NTLM
            # challenge. Keep cookies and auth on the same HTTPS origin only.
            for _ in range(10):
                if not 300<=r.status_code<400: break
                location=r.headers.get('Location')
                if not location: raise ValueError('로그인 이동 주소가 없습니다.')
                target=urljoin(r.url,location)
                self.check_origin(target)
                r=self.s.request('GET',target,timeout=120,allow_redirects=False)
                r.raise_for_status()
            if 300<=r.status_code<400:
                raise ValueError('로그인 이동이 반복됩니다. Windows 도메인\\계정 또는 Qlik 세션 쿠키를 확인하세요.')
            r.raise_for_status()
            # The authentication destination may be a hub HTML page. Always
            # retry the original read request, with its original query params.
            r=self.s.request(method,url,timeout=120,allow_redirects=False,**kw)
            if 300<=r.status_code<400:
                raise ValueError('로그인 후에도 Qlik 세션이 생성되지 않았습니다. DOMAIN\\example_user 형식 또는 Qlik 세션 쿠키를 사용하세요.')
        r.raise_for_status()
        if 'text/html' in r.headers.get('Content-Type','').lower():
            raise ValueError('Qlik API 대신 로그인 HTML이 반환되었습니다. 이 서버가 폼/SSO 인증이면 Qlik 세션 쿠키 방식을 사용하세요.')
        return r
    def check_origin(self,url):
        u=urlsplit(url)
        if u.scheme!='https' or u.netloc.lower()!=urlsplit(self.base).netloc.lower() or u.username or u.password:
            raise ValueError('다른 서버 또는 HTTP 주소로 인증 정보를 전달하지 않았습니다. SSO 서버라면 Qlik 세션 쿠키 방식을 사용하세요.')
    def api(self,method,path,**kw):
        params=kw.pop('params',{})
        params['xrfkey']='0123456789abcdef'
        return self.request(method,path,params=params,**kw)
    def connect(self,appid='engineData'):
        if self.ws: self.ws.close()
        r=self.request('GET','/qps/csrftoken')
        csrf=r.headers.get('qlik-csrf-token','')
        cookie='; '.join(k+'='+v for k,v in self.s.cookies.get_dict().items())
        self.ws=websocket.create_connection(self.base.replace('https:','wss:',1)+'/app/'+quote(appid,safe='')+'?qlik-csrf-token='+quote(csrf),
            cookie=cookie,origin=self.origin,header=['User-Agent: Windows','qlik-csrf-token: '+csrf],timeout=120)
        self.seq=0
    def call(self,h,method,params=None):
        self.seq+=1
        self.ws.send(json.dumps({'jsonrpc':'2.0','id':self.seq,'handle':h,'method':method,'params':params or []}))
        while True:
            r=json.loads(self.ws.recv())
            if r.get('id')==self.seq:
                if 'error' in r: raise ValueError('Qlik '+method+' 실패: '+str(r['error'].get('message','오류'))[:200])
                return r.get('result',{})
    def close(self):
        if self.ws: self.ws.close()
        self.s.close()

def cleanup_build(q,build,appid,name,jid):
    target=str(uuid.UUID(str(build)))
    if target==str(uuid.UUID(str(appid))):
        raise ValueError('최종 앱 보호')
    path='/qrs/app/'+target
    current=q.api('GET',path).json()
    if (current.get('id','').lower()!=target or current.get('name')!=name+'__build_'+jid[:8]
            or current.get('published') or current.get('stream')):
        raise ValueError('임시 앱 정보 불일치')
    response=q.api('DELETE',path)
    if response.status_code not in (200,204):raise ValueError('처리 확인 실패')

def run_job(jid,p,factory=Qlik):
    job=JOBS[jid]
    q=None
    def step(stage,message):
        with LOCK:
            job['stage']=stage;job['events'].append({'time':time.strftime('%H:%M:%S'),'message':message})
    try:
        validate(p);step(0,'데이터와 차트 정의를 확인했습니다.')
        q=factory(p)
        name=p['appName'].strip()
        existing=q.api('GET','/qrs/app',params={'filter':"name eq '"+name.replace("'","''")+"'"}).json()
        if existing: raise ValueError('같은 이름의 앱이 있습니다. 다른 이름을 입력하세요. 기존 앱은 변경하지 않았습니다.')
        q.connect()
        if p.get('authMode')=='ntlm' and p.get('rememberPassword') and p.get('password'):
            STORE.set(p['server'],p['username'],p['password'])
        build=q.call(-1,'CreateApp',[name+'__build_'+jid[:8]])['qAppId']
        job['buildId']=build
        step(1,'Qlik 데이터 연결로 DB를 로드합니다.' if 'dbSource' in p else '인라인 데이터를 로드합니다.')
        q.connect(build);a=q.call(-1,'OpenDoc',[build])['qReturn']['qHandle']
        script=load_script(p['dbSource'],list(p['rows'][0])) if 'dbSource' in p else inline(p['rows']);q.call(a,'SetScript',[script])
        if not q.call(a,'DoReload').get('qReturn'): raise ValueError('데이터 로드 실패: Qlik 데이터 로드 로그를 확인하세요.')
        sheet,charts=definitions(p)
        sh=q.call(a,'CreateObject',[sheet])['qReturn']['qHandle']
        for c in charts: q.call(sh,'CreateChild',[c])
        q.call(a,'DoSave');step(2,'시트와 차트를 저장했습니다. QVF를 내보냅니다.')
        exp=q.api('POST',f'/qrs/app/{build}/export/{uuid.uuid4()}',params={'skipData':'false'}).json()
        download=urljoin(q.origin,exp['downloadPath'])
        b=q.request('GET',download).content
        if len(b)<1024: raise ValueError('QVF 다운로드 결과가 올바르지 않습니다.')
        FILES.mkdir(exist_ok=True)
        (FILES/(jid+'.qvf')).write_bytes(b)
        job['download']='/download/'+jid
        step(3,'QVF를 생성했습니다. 같은 서버로 가져옵니다.')
        imported=q.api('POST','/qrs/app/upload',params={'name':name,'keepdata':'true'},headers={'Content-Type':'application/vnd.qlik.sense.app'},data=b).json()
        appid=imported['id'];job['appId']=appid
        job['appUrl']=q.base+'/sense/app/'+quote(appid,safe='')+'/sheet/report/state/analysis'
        step(4,'가져온 앱의 시트, 차트 데이터, 스크립트를 검증합니다.')
        q.connect(appid);a=q.call(-1,'OpenDoc',[appid])['qReturn']['qHandle']
        if q.call(a,'GetScript')['qScript']!=script: raise ValueError('가져온 데이터 스크립트가 일치하지 않습니다.')
        h=q.call(a,'GetObject',['report'])['qReturn']['qHandle']
        if q.call(h,'GetProperties')['qProp']['qMetaDef']['title']!=p['sheetName']: raise ValueError('시트 이름 검증에 실패했습니다.')
        for c in charts:
            h=q.call(a,'GetObject',[c['qInfo']['qId']])['qReturn']['qHandle']
            cube=q.call(h,'GetLayout')['qLayout']['qHyperCube']
            if cube.get('qError') or any(x.get('qError') for x in cube.get('qMeasureInfo',[])) or cube.get('qSize',{}).get('qcy',0)==0:
                raise ValueError('차트 데이터 검증 실패: '+c['title'])
            if 'dbSource' not in p and c['visualization']=='table' and not c['qHyperCubeDef']['qMeasures'] and c['qHyperCubeDef']['qDimensions'][0]['qDef']['qFieldDefs']==[row_field(list(p['rows'][0]))] and cube['qSize']['qcy']!=len(p['rows']):
                raise ValueError('전체 테이블의 행 수가 원본과 다릅니다: '+c['title'])
        try:
            cleanup_build(q,build,appid,name,jid)
        except Exception:
            job['cleanupWarning']='최종 앱 검증 완료. 임시 앱을 삭제하지 못했습니다. Qlik 삭제 권한과 앱 상태를 확인하세요.'
            step(5,job['cleanupWarning'])
        else:
            step(5,'임시 앱 삭제 및 검증 완료. 앱 열기 버튼으로 보고서를 확인하세요.')
        job['status']='done'
    except Exception as e:
        job['status']='error'
        if isinstance(e,requests.exceptions.SSLError): msg='서버 인증서를 확인할 수 없습니다. 인증서에 맞는 도메인과 신뢰 체인을 확인하세요.'
        elif isinstance(e,requests.exceptions.HTTPError): msg=f'Qlik HTTP {e.response.status_code}: 인증 정보와 QRS 앱 생성·내보내기·가져오기 권한을 확인하세요.'
        elif isinstance(e,ValueError): msg=str(e)
        else: msg='Qlik 연결 또는 처리 실패 ('+type(e).__name__+'). 서버 연결 및 인증 상태를 확인하세요.'
        step(job.get('stage',0),msg);job['error']=msg
    finally:
        if q: q.close()
        p.pop('password',None);p.pop('cookie',None)

def index_page():
    from html import escape
    page = (ROOT / 'index.html').read_text(encoding='utf-8')
    path = ROOT.parent / 'db.local.json'
    if path.is_file():
        try:
            profile = json.loads(path.read_text(encoding='utf-8-sig'))
            for field, default in [('host', 'sql.example.com'), ('user', 'report_reader')]:
                value = profile.get(field) if isinstance(profile, dict) else None
                if isinstance(value, str) and value.strip():
                    page = page.replace(f'id="db_{field}" value="{default}"',
                                        f'id="db_{field}" value="{escape(value.strip())}"')
        except (OSError, ValueError):
            print('Cannot read db.local.json. Using example settings.', flush=True)
    return page.encode('utf-8')

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def send(self,status,data,kind='application/json; charset=utf-8'):
        if isinstance(data,dict): data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status);self.send_header('Content-Type',kind);self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.end_headers();self.wfile.write(data)
    def do_GET(self):
        if self.headers.get('Host') not in [f'127.0.0.1:{PORT}',f'localhost:{PORT}']: return self.send(403,{'error':'Invalid host'})
        if self.path=='/dashboard.html':
            return self.send(200,(ROOT.parent/'dashboard.html').read_bytes(),'text/html; charset=utf-8')
        if self.path=='/health.svg':
            # File previews can probe readiness without exposing the bootstrap token.
            return self.send(200,b'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>','image/svg+xml')
        if self.path=='/api/bootstrap': return self.send(200,{'token':TOKEN,'hasApiKey':bool(os.getenv('OPENAI_API_KEY') or api_key())})
        if self.path.startswith('/api/jobs/'):
            with LOCK: j=dict(JOBS.get(self.path.rsplit('/',1)[-1],{}))
            return self.send(200 if j else 404,j)
        if self.path.startswith('/download/'):
            jid=self.path.rsplit('/',1)[-1]
            if jid not in JOBS or not JOBS[jid].get('download'): return self.send(404,{'error':'파일 없음'})
            return self.send(200,(FILES/(jid+'.qvf')).read_bytes(),'application/vnd.qlik.sense.app')
        name={'/db.js':'db.js','/':'index.html','/index.html':'index.html','/chart-editor.js':'chart-editor.js','/app.js':'app.js','/style.css':'style.css','/sample.json':'sample.json'}.get(self.path)
        if name == 'index.html': return self.send(200,index_page(),'text/html; charset=utf-8')
        if not name:return self.send(404,{'error':'Not found'})
        return self.send(200,(ROOT/name).read_bytes(),{'html':'text/html','js':'text/javascript','css':'text/css','json':'application/json'}[name.rsplit('.',1)[-1]]+'; charset=utf-8')
    def do_POST(self):
        if self.headers.get('Host') not in [f'127.0.0.1:{PORT}',f'localhost:{PORT}'] or self.headers.get('X-Studio-Token')!=TOKEN:
            return self.send(403,{'error':'이 화면을 새로 고친 후 다시 실행하세요.'})
        if self.headers.get('Origin') not in [f'http://127.0.0.1:{PORT}',f'http://localhost:{PORT}']:
            return self.send(403,{'error':'허용되지 않은 요청 출처입니다.'})
        if self.path not in ['/api/settings','/api/db','/api/plan','/api/jobs','/api/interpret','/api/excel','/api/credentials/status','/api/credentials/delete']:return self.send(404,{'error':'Not found'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            limit=15_000_000 if self.path=='/api/excel' else 4_000_000
            if size<1 or size>limit:raise ValueError('요청 크기 제한을 초과했습니다.')
            body=json.loads(self.rfile.read(size))
            if self.path=='/api/settings':
                try:
                    return self.send(200,settings_request(body))
                except OSError:
                    return self.send(500,{'error':'Windows 설정 파일을 읽거나 저장할 수 없습니다.'})
            if self.path=='/api/db':return self.send(200,dispatch(body))
            if self.path=='/api/plan':return self.send(200,suggest(dict(body,structured=True)))
            if self.path=='/api/excel':
                try: return self.send(200,import_excel(body))
                except ValueError: raise
                except Exception: raise ValueError('엑셀을 읽지 못했습니다. 암호·파일 형식을 확인하고 Excel에서 다시 저장하세요.') from None
            if self.path=='/api/interpret':
                return self.send(200,{'chart':interpret(body.get('rows'),body.get('chart',{}))})
            if self.path.startswith('/api/credentials/'):
                server,user=body.get('server',''),body.get('username','')
                if self.path.endswith('/delete'): STORE.set(server,user,'')
                return self.send(200,{'saved':bool(STORE.get(server,user))})
            p=validate(body)
            if p.get('authMode')=='cookie' and p.get('rememberCookie') and not p.get('cookie'):
                p['cookie']=COOKIES.get(p['server'], 'session')
                if not p['cookie']: raise ValueError('세션 쿠키를 입력하세요.')
            if p.get('authMode')=='ntlm' and not p.get('password'):
                p['password']=STORE.get(p['server'],p.get('username','')) if p.get('rememberPassword') else ''
                if not p['password']: raise ValueError('비밀번호를 입력하세요.')
            with LOCK:
                if any(j['status']=='running' for j in JOBS.values()):return self.send(409,{'error':'실행 중인 작업이 있습니다.'})
                jid=uuid.uuid4().hex;JOBS[jid]={'status':'running','stage':0,'events':[]}
            threading.Thread(target=run_job,args=(jid,p),daemon=True).start()
            return self.send(202,{'id':jid})
        except (ValueError,KeyError,TypeError,AttributeError) as e:return self.send(400,{'error':str(e)})

if __name__=='__main__':
    try:
        import_local_setup()
    except Exception:
        print('인증 정보 이전 실패. Windows 계정과 저장소를 확인하세요.',flush=True)
    httpd = ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    print(f'Qlik Report Studio: http://127.0.0.1:{PORT}',flush=True)
    if os.environ.get('QLIK_STUDIO_OPEN_BROWSER') == '1':
        import webbrowser
        threading.Timer(0.5,lambda:webbrowser.open(f'http://127.0.0.1:{PORT}')).start()
    httpd.serve_forever()
