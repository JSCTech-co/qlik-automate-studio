# qlik-automate-studio
Qlik Sense와 LLM을 연계하여 APP 및 Sheet 자동생성 기능 생성

## Qlik Report Studio · VS Code
Windows에서 압축을 풀고 QlikStudio.code-workspace를 VS Code로 여세요. Python 3.10 이상(3.12 권장)과 최초 설치 시 인터넷이 필요합니다.
- 바로 실행하려면 Ctrl+Shift+P → Tasks: Run Task → 정형화 v9.2 실행 또는 자연어 v3.2 실행을 선택합니다.
- 디버깅하려면 Microsoft Python과 Python Debugger 확장을 설치하고 실행 및 디버그에서 버전을 선택한 후 F5를 누릅니다. 각 폴더의 .venv를 자동으로 준비합니다. 필요하면 먼저 환경 준비 작업을 실행하세요.
- 정형화 structured는 http://127.0.0.1:8765, 자연어 natural은 http://127.0.0.1:8767 입니다. 이전 창에서 같은 포트 사용 시 기존 서버를 먼저 종료합니다. 일반 실행은 Ctrl+C, 디버깅은 Shift+F5로 종료합니다.
- 화면은 index.html, app.js, db.js, style.css를 수정합니다. 정형화 차트 편집은 chart-editor.js입니다. 서버는 server.py, DB 연결과 SQL은 db_source.py, GPT 설계는 planner.py, Qlik 오브젝트는 charting.py입니다. 두 폴더는 독립된 복사본입니다.
- 기본 Qlik 서버 qlik.example.com, DB EDU, Qlik 연결 EDU입니다. DB 비밀번호는 현재 Windows 계정에서 두 버전이 공유합니다. GPT는 화면에서 API 키를 입력하거나 VS Code 실행 전에 OPENAI_API_KEY를 설정합니다. 인증 정보를 소스에 넣지 마세요.
- DB는 LIB CONNECT TO 및 SQL SELECT로 재로드합니다. 엑셀과 JSON은 INLINE입니다. 차원만 있는 테이블은 동일한 조합을 한 행으로 표시하고 원본 전체 표는 행 번호로 중복을 유지합니다.

두 버전의 기본 SQL Server 주소와 계정을 지정하려면 프로젝트 최상위 폴더의 `db.local.json`에 `{"host":"sql.example.com","user":"report_reader"}` 형식으로 입력하세요. 이 파일은 Git에서 제외됩니다. 비밀번호는 파일에 넣지 말고 설정 화면에서 입력하세요.

## Windows에서 로컬 서버 다시 시작하기

1. 프로젝트 폴더의 `register-launcher.cmd`를 한 번 실행합니다. 현재 Windows 계정에 `qlik-studio-natural`, `qlik-studio-structured` 두 URL 프로토콜을 등록합니다. 폴더를 옮기면 다시 등록하세요.
2. **서버 상태 확인**을 누르고 연결이 끊겼으면 **서버 실행**을 누릅니다. 브라우저가 묻는 경우 직접 요청한 실행만 허용하세요. 각 프로토콜은 해당 버전의 고정된 시작 파일만 호출합니다.
3. 60초 안에 연결되지 않으면 시작 창에서 설치 진행 상황이나 오류를 확인하고 **서버 상태 확인**을 다시 누릅니다. HTML 파일을 직접 연 경우 서버가 준비되면 기본 로컬 주소로 이동하므로 데이터 입력 전에 연결하세요.

등록을 해제하려면 이 폴더에서 `.\register-launcher.cmd --remove`를 실행합니다. 등록 없이도 각 폴더의 `start.cmd`를 직접 실행할 수 있습니다.
