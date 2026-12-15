# qlik-automate-studio
Qlik Sense와 LLM을 연계하여 APP 및 Sheet 자동생성 기능 생성

## Qlik Report Studio · VS Code
Windows에서 압축을 풀고 QlikStudio.code-workspace를 VS Code로 여세요. Python 3.10 이상(3.12 권장)과 최초 설치 시 인터넷이 필요합니다.
- 바로 실행하려면 Ctrl+Shift+P → Tasks: Run Task → 정형화 v9.2 실행 또는 자연어 v3.2 실행을 선택합니다.
- 디버깅하려면 Microsoft Python과 Python Debugger 확장을 설치하고 실행 및 디버그에서 버전을 선택한 후 F5를 누릅니다. 각 폴더의 .venv를 자동으로 준비합니다. 필요하면 먼저 환경 준비 작업을 실행하세요.
- 정형화 structured는 http://127.0.0.1:8765, 자연어 natural은 http://127.0.0.1:8767 입니다. 이전 창에서 같은 포트 사용 시 기존 서버를 먼저 종료합니다. 일반 실행은 Ctrl+C, 디버깅은 Shift+F5로 종료합니다.
- 화면은 index.html, app.js, db.js, style.css를 수정합니다. 정형화 차트 편집은 chart-editor.js입니다. 서버는 server.py, DB 연결과 SQL은 db_source.py, GPT 설계는 planner.py, Qlik 오브젝트는 charting.py입니다. 두 폴더는 독립된 복사본입니다.
- 기본 Qlik 서버 qlik.example.com, DB EDU_DEV, Qlik 연결 EDU입니다. DB 비밀번호는 새 폴더에서 다시 입력하세요. GPT는 화면에서 API 키를 입력하거나 VS Code 실행 전에 OPENAI_API_KEY를 설정합니다. 인증 정보를 소스에 넣지 마세요.
- DB는 LIB CONNECT TO 및 SQL SELECT로 재로드합니다. 엑셀과 JSON은 INLINE입니다. 차원만 있는 테이블은 동일한 조합을 한 행으로 표시하고 원본 전체 표는 행 번호로 중복을 유지합니다.

Set the actual Qlik and SQL Server connection details before use. The included hostnames and users are examples.
