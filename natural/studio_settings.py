"""Shared per-user preferences. Secret values are never returned to the UI."""
import json
import os
import re
from credentials import CredentialStore, STORE, DB_STORE, API_STORE, api_key

PREFERENCES = CredentialStore(STORE.path.with_name('preferences.bin'))
COOKIES = CredentialStore(STORE.path.with_name('sessions.bin'))
PREF_KEY = ('https://localhost', 'studio')
API_KEY = ('https://api.openai.com', 'responses')


def db_scope(profile):
    host = profile['host']
    port = int(profile['port'])
    if not re.fullmatch(r'[a-zA-Z0-9.-]+', host) or not 1 <= port <= 65535:
        raise ValueError('SQL Server 주소와 포트를 확인하세요.')
    if not profile['database'] or not profile['user']:
        raise ValueError('DB 이름과 사용자를 확인하세요.')
    return f"https://{host}:{port}/{profile['database']}", profile['user']


def save(body):
    prefs = {k: body[k].strip() for k in ('serverUrl', 'username', 'authMode', 'model', 'loadMode')}
    for flag in ('rememberPassword', 'rememberCookie'):
        prefs[flag] = body[flag] is True
    if prefs['authMode'] not in ('ntlm', 'cookie') or prefs['loadMode'] not in ('fk','manual','associate','gpt'):
        raise ValueError('인증 방식과 로드 방식을 확인하세요.')
    profiles = []
    for p in body['profiles']:
        item = {k: p.get(k, '').strip() for k in ('name','host','port','database','user','lib')}
        item['remember'] = p.get('remember', True) is True
        profiles.append(item)
    index = body['selected']
    if type(index) is not int or not 0 <= index < len(profiles):
        raise ValueError('저장할 DB 연결을 선택하세요.')
    prefs.update(profiles=profiles, selected=index)
    db = profiles[index]
    server = prefs['serverUrl']
    if server:
        STORE.key(server, 'check')
    changes = []
    if db['remember'] and body.get('dbPassword'):
        changes.append((DB_STORE, db_scope(db), body['dbPassword']))
    if body.get('apiKey'):
        changes.append((API_STORE, API_KEY, body['apiKey'].strip()))
    if prefs['rememberPassword'] and body.get('password'):
        changes.append((STORE, (server, prefs['username']), body['password']))
    if prefs['rememberCookie'] and body.get('cookie'):
        changes.append((COOKIES, (server, 'session'), body['cookie'].strip()))
    for store, key, value in changes:
        store.key(*key)
        if not isinstance(value, str) or not value.strip():
            raise ValueError('인증 값을 확인하세요.')
    for store, key, value in changes:
        store.set(*key, value)
    PREFERENCES.set(*PREF_KEY, json.dumps(prefs))


def settings_request(body):
    action = body['action']
    if action == 'save':
        save(body)
    elif action == 'deleteApiKey':
        API_STORE.set(*API_KEY, '')
    elif action == 'deleteCookie':
        COOKIES.set(body['serverUrl'], 'session', '')
    elif action not in ('read', 'status'):
        raise ValueError('지원하지 않는 설정 작업입니다.')
    result = {'apiSaved': bool(api_key()), 'apiEnv': bool(os.getenv('OPENAI_API_KEY'))}
    if action == 'read':
        result['preferences'] = json.loads(PREFERENCES.get(*PREF_KEY) or 'null')
    if body.get('serverUrl'):
        result['cookieSaved'] = bool(COOKIES.get(body['serverUrl'], 'session'))
    return result
