"""Loopback simulation. All money values are integer cents."""
import json
from datetime import datetime, timedelta

messages=['Can we adjust the time?', 'Please leave the tools by the gate.', 'I can bring gloves.', 'That works for me!', 'I need guardian help.', 'Please check the finished work.']
reviews=['Careful work and great communication.', 'Finished on time.', 'Thanks for helping!', 'Some work was missed.']
closed=['Paid','Refunded','Canceled']
def require(ok):
    if not ok:
        raise ValueError('Unavailable action')

def start(db):
    for uid,name,age,avatar in [(-1,'Leo',15,'🍄'),(-2,'Ari',16,'🌵')]:
        db.execute('INSERT OR IGNORE INTO accounts VALUES(?,?,NULL,"Worker",?,1)',
                   (uid,'demo'+str(uid),json.dumps(dict(name=name,avatar=avatar,skill='Watering',day='Saturday'))))
        db.execute('INSERT OR IGNORE INTO guardians VALUES(3,?)',(uid,))
        db.execute('INSERT OR IGNORE INTO members(id,age,consent) VALUES(?,?,1)',(uid,age))
    db.execute('INSERT OR IGNORE INTO members(id,consent) VALUES(1,1)')
    if not db.execute('SELECT 1 FROM jobs').fetchone():
        day=datetime.now()+timedelta(days=7-datetime.now().weekday()+5)
        job=dict(id=1,owner=2,worker=1,skill='Watering',where='Front garden',minutes=30,
                 tools='Provided',price=2500,date=day.strftime('%Y-%m-%dT10:00'),state='Requested',
                 chat=[],version=1)
        db.execute('INSERT INTO jobs VALUES(1,?)',(json.dumps(job),))
        db.execute("INSERT INTO events(job,actor,kind,amount,worker,owner) VALUES(1,2,'Requested',0,1,2)")

def fee(n):
    return (n+5)//10

def when(date):
    dt=datetime.strptime(date,'%Y-%m-%dT%H:%M')
    require(datetime.now()<dt<datetime.now()+timedelta(days=365))
    return ('Weekdays' if dt.weekday()<5 else dt.strftime('%A'))

def market(db,uid,d=None):
    q=db.execute
    q('INSERT OR IGNORE INTO members(id) SELECT id FROM accounts')
    people={}
    for i,r,p,a,age,c,b,v in q('SELECT accounts.id,role,profile,area,age,consent,paused,requested FROM accounts JOIN members USING(id)'):
        people[i]=dict(json.loads(p),id=i,role=r,area=a,age=age,consent=c,paused=b,requested=v)
    me=people[uid]
    role=me['role']
    admin=role=='Admin'
    parent=role=='Guardian'
    owner=role=='Homeowner'
    kids=[i for i, in q('SELECT child FROM guardians WHERE parent=?',(uid,))]
    rules={k:dict(minimum=m,enabled=e) for k,m,e in q('SELECT * FROM rules')}
    jobs=[json.loads(body) for body, in q('SELECT body FROM jobs ORDER BY id DESC')]
    blocked=list(q('SELECT * FROM blocks'))
    def active(i):
        return people[i]['area']==1 and not people[i]['paused']
    def eligible(i,j):
        person=people[i]
        rule=rules[j['skill']]
        return (person['role']=='Worker' and active(i) and active(j['owner']) and person['consent']
                and rule['enabled'] and person['age']>=rule['minimum'] and j['skill']==person['skill']
                and (i,j['owner']) not in blocked and when(j['date'])==person['day'])
    def participant(j):
        return admin or uid in (j['owner'],j['worker']) or j['worker'] in kids
    def event(kind,n=0,j=None,w=None):
        q('INSERT INTO events(job,actor,kind,amount,worker,owner) VALUES(?,?,?,?,?,?)',
          (j and j['id'],uid,kind,n,j['worker'] if j else w,j and j['owner']))
    def balance(i):
        return sum(n-fee(n) if k=='Released' else -n for k,n in q("SELECT kind,amount FROM events WHERE worker=? AND kind IN ('Released','Withdrawal')",(i,)))
    if d:
        op=d['op']
        target=int(d.get('target') or 0)
        if op=='verify':
            require(not me['area'])
            q('UPDATE members SET requested=1 WHERE id=?',(uid,))
        elif op in ('approve','pause','resume'):
            require(admin and target in people and target!=uid)
            if op=='approve':
                require(people[target]['requested'])
                q('UPDATE accounts SET area=1 WHERE id=?',(target,))
                q('UPDATE members SET requested=0 WHERE id=?',(target,))
                if people[target]['role']=='Worker':
                    q('INSERT OR IGNORE INTO guardians VALUES(3,?)',(target,))
            else:
                q('UPDATE members SET paused=? WHERE id=?',(int(op=='pause'),target))
            event(op,w=target)
        elif op=='rule':
            require(admin and d['skill'] in rules and 12<=int(d['age'])<=16)
            q('UPDATE rules SET minimum=?,enabled=? WHERE skill=?',(int(d['age']),int(d['enabled']=='On'),d['skill']))
            event('Demo rule updated')
        elif op=='resolveReport':
            require(admin)
            q('UPDATE reports SET resolved=1 WHERE id=?',(target,))
            event('Report closed')
        elif op in ('consent','withdraw'):
            require(active(uid) and target in kids)
            if op=='consent':
                q('UPDATE members SET consent=1-consent WHERE id=?',(target,))
                event('Consent changed',w=target)
            else:
                n=balance(target)
                require(n>0 and active(target) and people[target]['consent'])
                event('Withdrawal',n,w=target)
        elif op=='read':
            q('INSERT OR REPLACE INTO seen SELECT ?,coalesce(max(id),0) FROM events',(uid,))
        else:
            require(active(uid))
            if op=='post':
                require(owner and rules[d['skill']]['enabled'] and d['where'] in ['Front garden','Back patio','Side yard']
                        and d['minutes'] in ['15','30','45','60'] and d['tools'] in ['Provided','Bring gloves'])
                when(d['date'])
                price=int(d['price'])*100
                require(100<=price<=50000)
                j=dict(id=(jobs[0]['id']+1 if jobs else 1),owner=uid,worker=None,state='Posted',version=0,
                       price=price,chat=[],**{k:d[k] for k in ['skill','where','minutes','tools','date']})
            else:
                j=next((x for x in jobs if x['id']==int(d['id'])),None)
                require(j and participant(j) and j['version']==int(d['version']))
                s=j['state']
                w,h=j['worker'],j['owner']
                party=uid in (w,h)
                guard=w in kids
                if op=='invite':
                    require(uid==h and s=='Posted' and target in people and eligible(target,j))
                    j.update(worker=target,state='Requested')
                elif op=='accept':
                    require(uid==w and s=='Requested' and eligible(w,j))
                    j['state']='Guardian review'
                elif op=='decline':
                    require((uid==w and s=='Requested') or (guard and s=='Guardian review'))
                    event('Declined',j=j)
                    j.update(worker=None,state='Posted')
                elif op=='allow':
                    require(guard and s=='Guardian review' and eligible(w,j))
                    j.update(state='Negotiating',votes=[])
                elif op in ('offer','agree'):
                    require((party or guard) and s in ['Negotiating','Awaiting payment','Scheduled'])
                    if op=='offer':
                        require(party)
                        price=int(d['price'])*100
                        require(100<=price<=50000 and (not j.get('funded') or price==j['price']))
                        j.update(price=price,date=d['date'],votes=[uid],state='Negotiating')
                        j['chat'].append([me['name'],'Proposed $%d · %s'%(price//100,j['date'])])
                    else:
                        require(uid not in j['votes'])
                        j['votes'].append(uid)
                        if len(j['votes'])==3:
                            j['state']='Scheduled' if j.get('funded') else 'Awaiting payment'
                    require(eligible(w,j))
                elif op=='message':
                    require((party or guard) and s in ['Negotiating','Awaiting payment','Scheduled','Working','Confirm completion']
                            and (w,h) not in blocked and people[w]['consent'] and d['text'] in messages)
                    j['chat'].append([me['name'],d['text']])
                elif op=='pay':
                    require(uid==h and s=='Awaiting payment' and eligible(w,j))
                    j.update(funded=True,state='Scheduled')
                    event('Prepaid',j['price'],j)
                elif op=='start':
                    require(uid==w and s=='Scheduled' and people[w]['consent'] and active(h) and (w,h) not in blocked)
                    require(rules[j['skill']]['enabled'] and people[w]['age']>=rules[j['skill']]['minimum'])
                    j['state']='Working'
                elif op=='finish':
                    require(uid==w and s=='Working')
                    j['state']='Confirm completion'
                elif op=='dispute':
                    require((party or guard) and s in ['Working','Confirm completion'])
                    j['state']='Disputed'
                elif op in ('release','settle'):
                    require((uid==h and s=='Confirm completion' and op=='release') or (admin and s=='Disputed' and op=='settle'))
                    n=j['price'] if op=='release' else int(d['amount'])*100
                    require(0<=n<=j['price'])
                    if n<j['price']: event('Refund',j['price']-n,j)
                    if n: event('Released',n,j)
                    j.update(state='Paid' if n else 'Refunded',paid=n)
                elif op=='cancel':
                    require((party or guard or admin) and s in ['Posted','Requested','Guardian review','Negotiating','Awaiting payment','Scheduled'])
                    j['state']='Canceled'
                    if j.get('funded'):
                        event('Refund',j['price'],j)
                        j['state']='Refunded'
                elif op=='review':
                    require(uid==h and s=='Paid' and not j.get('stars') and 1<=int(d['stars'])<=5 and d['text'] in reviews)
                    j.update(stars=int(d['stars']),review=d['text'])
                elif op in ('report','block'):
                    require(w and (party or guard))
                    q('INSERT INTO reports(job,source) VALUES(?,?)',(j['id'],uid))
                    if op=='block':
                        q('INSERT OR IGNORE INTO blocks VALUES(?,?)',(w,h))
                        if s in ['Working','Confirm completion']: j['state']='Disputed'
                elif op=='hide':
                    require(admin)
                    j.update(chat=[],review='',stars=0)
                else: raise ValueError
            j['version']+=1
            q('INSERT OR REPLACE INTO jobs VALUES(?,?)',(j['id'],json.dumps(j)))
            event(op,j=j)
        return market(db,uid)
    if not active(uid):
        return dict(member=me,jobs=[],people=[],events=[],rules={},reports=[])
    visible=[]
    for j in jobs:
        matches=[]
        if j['state']=='Posted':
            try:
                matches=[i for i in people if eligible(i,j)]
            except ValueError:
                pass
        if participant(j) or uid in matches:
            if owner: j['matches']=matches
            j['blocked']=(j['worker'],j['owner']) in blocked
            visible.append(j)
    roster=[]
    for i,p in people.items():
        if admin or i==uid or i in kids or (owner and p['role']=='Worker' and active(i) and p['consent'] and (i,uid) not in blocked):
            done=[j for j in jobs if j['worker']==i and j['state']=='Paid']
            ratings=[j['stars'] for j in done if j.get('stars')]
            p.update(count=len(done),rating=round(sum(ratings)/len(ratings),1) if ratings else 0)
            if i in kids or i==uid: p['balance']=balance(i)
            if owner and i!=uid:
                for key in ['age','requested','paused','consent']: p.pop(key,None)
            roster.append(p)
    seen=q('SELECT last FROM seen WHERE id=?',(uid,)).fetchone()
    events=[dict(id=i,job=j,kind=k,amount=n,worker=w,stamp=t,unread=a!=uid and i>(seen or [0])[0])
            for i,j,a,k,n,w,h,t in q('SELECT * FROM events ORDER BY id DESC')
            if admin or uid in (w,h) or w in kids]
    reports=list(q('SELECT id,job FROM reports WHERE resolved=0')) if admin else []
    return dict(member=me,jobs=visible,people=roster,events=events,rules=rules,reports=reports,
                messages=messages,reviews=reviews)
