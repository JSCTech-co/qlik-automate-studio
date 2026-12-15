"""Per-Windows-user DPAPI storage. Passwords never leave the local backend."""
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import threading
from urllib.parse import urlsplit

_lock = threading.RLock()

def protect(data, decrypt=False):
    if os.name != 'nt':
        raise ValueError('비밀번호 저장은 Windows에서 지원합니다.')
    class Blob(ctypes.Structure):
        _fields_ = [('size', wintypes.DWORD), ('data', ctypes.POINTER(ctypes.c_ubyte))]
    buf = ctypes.create_string_buffer(data)
    src = Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte)))
    dst = Blob()
    dll = ctypes.WinDLL('crypt32', use_last_error=True)
    fn = dll.CryptUnprotectData if decrypt else dll.CryptProtectData
    fn.argtypes = [ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.POINTER(Blob), ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(Blob)]
    fn.restype = wintypes.BOOL
    if not fn(ctypes.byref(src), None, None, None, None, 1, ctypes.byref(dst)):
        raise ValueError('저장된 비밀번호를 처리하지 못했습니다. 삭제 후 다시 입력하세요.')
    free = ctypes.WinDLL('kernel32').LocalFree
    free.argtypes = [ctypes.c_void_p]
    free.restype = ctypes.c_void_p
    try:
        return ctypes.string_at(dst.data, dst.size)
    finally:
        free(dst.data)

class CredentialStore:
    def __init__(self, path=None):
        self.path = Path(path) if path else Path(os.environ.get('LOCALAPPDATA', str(Path.home()))) / 'QlikReportStudio' / 'credentials.bin'

    def key(self, server, username):
        u = urlsplit(server)
        if u.scheme != 'https' or not u.hostname or u.username or u.password or u.query or u.fragment or not username.strip():
            raise ValueError('HTTPS 서버 주소와 사용자 계정을 입력하세요.')
        scope = u.scheme + '://' + u.netloc.lower() + u.path.rstrip('/') + '\n' + username.strip().casefold()
        return hashlib.sha256(scope.encode()).hexdigest()

    def read(self):
        return json.loads(protect(self.path.read_bytes(), True)) if self.path.exists() else {}

    def get(self, server, username):
        with _lock:
            return self.read().get(self.key(server, username), '')

    def set(self, server, username, password):
        with _lock:
            data = self.read()
            key = self.key(server, username)
            if password:
                data[key] = password
            else:
                data.pop(key, None)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix('.tmp')
            tmp.write_bytes(protect(json.dumps(data).encode()))
            tmp.replace(self.path)

STORE = CredentialStore()

DB_STORE = CredentialStore(STORE.path.with_name('database.bin'))
API_STORE = CredentialStore(STORE.path.with_name('openai.bin'))

def api_key():
    return API_STORE.get('https://api.openai.com','responses')

def import_local_setup():
    # The one-time encrypted setup is provisioned outside the source tree.
    path = STORE.path.with_name('setup-v1.bin')
    if not path.exists():
        return
    values=json.loads(protect(path.read_bytes(),True))
    records=[(STORE,os.environ['QLIK_SETUP_SERVER'],os.environ['QLIK_SETUP_USER']),
             (DB_STORE,os.environ['QLIK_SETUP_DB_SCOPE'],os.environ['QLIK_SETUP_DB_USER']),
             (API_STORE,'https://api.openai.com','responses')]
    if len(values)!=len(records): raise ValueError('인증 정보 형식 오류')
    for (store,host,user),secret in zip(records,values):
        store.set(host,user,secret)
        if store.get(host,user)!=secret: raise ValueError('처리 확인 실패')
    path.unlink(missing_ok=True)
