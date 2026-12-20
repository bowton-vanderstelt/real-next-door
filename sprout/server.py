import market
import hashlib, secrets, json, sqlite3, time, re, os
from http.server import BaseHTTPRequestHandler, HTTPServer
from http.cookies import SimpleCookie
from pathlib import Path

root = Path(__file__).resolve().parent
roles = ['Worker','Homeowner','Guardian','Admin']
db = sqlite3.connect(os.getenv('SPROUT_DB', str(root/'local.db')))
db.execute('PRAGMA foreign_keys=ON')
db.executescript((root/'001.sql').read_text())
with db:
    for i, name in enumerate(['Maya','Sam','Alex','Jordan'],1):
        db.execute('INSERT OR IGNORE INTO accounts VALUES(?,?,NULL,?,?,1)',
                   (i,'demo'+str(i),roles[i-1],json.dumps(dict(name=name,avatar='🌻',skill='Watering',day='Saturday'))))
    db.execute('INSERT OR IGNORE INTO guardians VALUES(3,1)')

db.executescript((root/'002.sql').read_text())
with db:
    market.start(db)

def digest(password,salt):
    return hashlib.pbkdf2_hmac('sha256',password.encode(),bytes.fromhex(salt),600000).hex()

def lookup(token):
    return db.execute('SELECT id,role,profile FROM accounts JOIN sessions ON account=id WHERE token=? AND expires>?',(token,time.time())).fetchone()

class App(BaseHTTPRequestHandler):
    def reply(self,data,status=200,cookie=None,mime='application/json'):
        self.send_response(status)
        self.send_header('Content-Type',mime+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
        if cookie is not None:
            self.send_header('Set-Cookie','sid='+cookie+'; HttpOnly; SameSite=Strict; Path=/')
        self.end_headers()
        self.wfile.write(data if isinstance(data,bytes) else json.dumps(data).encode())

    def do_GET(self):
        file={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/garden.svg':'garden.svg'}.get(self.path)
        if file:
            return self.reply((root/'public'/file).read_bytes(),mime=dict(html='text/html',css='text/css',js='text/javascript',svg='image/svg+xml')[file.split('.')[1]])
        self.reply({},404)

    def do_POST(self):
        host=self.headers.get('Host')
        if host not in [f'{h}:{self.server.server_port}' for h in ('localhost','127.0.0.1')] or self.headers.get('Origin')!='http://'+host or self.headers.get('Content-Type')!='application/json':
            return self.reply({},403)
        try:
            size=int(self.headers['Content-Length'])
            if not 0<size<=2048: raise ValueError
            data=json.loads(self.rfile.read(size))
            if not isinstance(data,dict) or any(type(v)!=str for v in data.values()): raise ValueError
            sid=SimpleCookie(self.headers.get('Cookie','')).get('sid')
            token=sid.value if sid else ''
            with db:
                self.action(data,token)
        except (ValueError,TypeError,KeyError,sqlite3.IntegrityError):
            self.reply({'error':'Check your entries or try another alias.'},400)

    def action(self,d,t):
        q=db.execute
        row=lookup(t)
        path=self.path
        if path=='/logout':
            q('DELETE FROM sessions WHERE token=?',(t,))
            return self.reply(None,cookie='')
        if path in ('/demo','/signup','/login'):
            if path=='/demo':
                uid={'Leo':-1,'Ari':-2}.get(d['role']) or roles.index(d['role'])+1
            else:
                alias=d['alias'].lower()
                pw=d['password']
                if not re.fullmatch('[a-z]{4,20}',alias) or not 12<=len(pw)<=128: raise ValueError
                if path=='/signup':
                    if d['role'] not in roles[:3]: raise ValueError
                    salt=secrets.token_hex(16)
                    uid=q('INSERT INTO accounts(handle,secret,role,profile) VALUES(?,?,?,?)',(alias,salt+digest(pw,salt),d['role'],json.dumps(dict(name='River',avatar='🌱',skill='Sweeping',day='Sunday')))).lastrowid
                else:
                    user=q('SELECT id,secret FROM accounts WHERE handle=?',(alias,)).fetchone()
                    if not user or not secrets.compare_digest(user[1][32:],digest(pw,user[1][:32])):
                        return self.reply({'error':'Invalid alias or password.'},401)
                    uid=user[0]
            q('DELETE FROM sessions WHERE token=? OR expires<=?',(t,time.time()))
            t=secrets.token_urlsafe()
            q('INSERT INTO sessions VALUES(?,?,?)',(t,uid,time.time()+28800))
            row=lookup(t)
        if not row: return self.reply(None,401)
        uid,role,raw=row
        p=json.loads(raw)
        if path=='/save':
            for key,options in dict(avatar=['🌻','🌱','🍄','🌵'],skill=['Watering','Sweeping','Raking'],day=['Saturday','Sunday','Weekdays']).items():
                if d[key] not in options: raise ValueError
                p[key]=d[key]
            q('UPDATE accounts SET profile=? WHERE id=?',(json.dumps(p),uid))
        elif path not in ('/me','/demo','/signup','/login','/act'): return self.reply({},404)
        extra=market.market(db,uid,d if path=='/act' else None)
        if role=='Guardian':
            extra['child']=[json.loads(r[0])['name'] for r in q('SELECT profile FROM accounts JOIN guardians ON child=id WHERE parent=?',(uid,))]
        if role=='Admin':
            extra['users']=q('SELECT count(*) FROM accounts').fetchone()[0]
        self.reply(dict(role=role,profile=p,demo=uid<=4,**extra),cookie=t)

if __name__=='__main__':
    HTTPServer(('127.0.0.1',int(os.getenv('PORT','8042'))),App).serve_forever()
