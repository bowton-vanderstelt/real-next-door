const brand='Sprout', tagline='Small jobs. Big opportunities.'
const main=document.querySelector('main'), modal=document.querySelector('dialog')
const menus={
 Worker:'Home|Find Jobs|My Jobs|Messages|Earnings|Profile',
 Homeowner:'Home|Post a Job|Find Workers|My Jobs|Messages|Payments|Profile',
 Guardian:'Home|Linked Accounts|Approvals|Jobs|Messages|Earnings|Safety Settings',
 Admin:'Dashboard|Users|Neighborhoods|Jobs|Transactions|Disputes|Moderation|Settings'
}
const roles=Object.keys(menus)
let user, page, mode
const button=(label,action=label,style='')=>`<button type="button" class="${style}" data-action="${action}">${label}</button>`
const logo=button('🌱 '+brand,'public','brand')
const cards=items=>'<div class="grid">'+items.map(([title,body,icon=''])=>`<article><b>${icon}</b><h3>${title}</h3>${body}</article>`).join('')+'</div>'
const group=(title,...items)=>'<h2>'+title+'</h2>'+cards(items)
const categories=group('Popular around the block',['Raking leaves','From $20','🍂'],['Watering plants','From $12','🪴'],['Sweeping patios','From $15','🧹'],['Picking up sticks','From $10','🌳'])
const workers=group('Meet fictional helpers',['Maya M.','Watering · Sat<br>★ 4.9 · 12 jobs','🌻'],['Leo T.','Sweeping · Sun<br>★ 5 · 7 jobs','🍄'],['Ari J.','Raking · Sat<br>★ 4.8 · 9 jobs','🌵'])
function landing(){
 main.innerHTML=`<header>${logo}<nav><a href="#how">How it works</a><a href="#safety">Safety</a><a href="#faq">FAQ</a></nav><div class="row">${user?button('Back to dashboard','back','green'):button('Log in')+button('Sign up','Sign up','green')}</div></header>
 <section class="hero"><div><small>${tagline.toUpperCase()}</small><h1>Good neighbors.<br>Great opportunities.</h1><p>Local yard work for ages 12–16. Find a first job close to home or get a helping hand from around the corner.</p>
 <div class="row">${button('Find Work →','Worker','green')}${button('Hire Local Help','Homeowner','gold')}</div>
 ${button('Explore all four demos ↗','Switch demo')}<br><small>Fictional preview · No live jobs</small></div><img src="/garden.svg" alt="A sunny neighborhood garden"></section>
 ${categories}<section id="how">${group('How it works',['01 · Post a task','Describe the work, time and budget.'],['02 · Agree together','Choose a helper and confirm plans with a guardian.'],['03 · Wrap up','Confirm the finished job and leave a review.'])}</section>
 ${workers}<section id="safety"><h2>Built around families</h2><p>Our plan is to verify neighborhood membership, require guardian consent and keep conversations visible to guardians. These checks are still in development. Only fictional examples appear here.</p></section>
 <section id="faq"><h2>Common questions</h2>${[['Can I book someone today?','No. This local preview uses sample jobs and fictional people.'],['How do fees work?','The planned commission is 10%. On a $50 job the worker would earn $45. No money moves here.'],['Which jobs are allowed?','All categories are examples pending safety and legal review. Live posting is disabled.']].map(([q,a])=>'<details><summary>'+q+'</summary>'+a+'</details>').join('')}</section><footer>${brand} · ${tagline}</footer>`
}
const select=(label,key,values,current)=>`<label>${label}<select name="${key}">${values.map(v=>`<option ${current===v?'selected':''}>${v}</option>`).join('')}</select></label>`
function show(action){
 mode=action
 const demo=action==='Switch demo'
 modal.innerHTML=`<h2>${action}</h2><p>Local demo only. Use invented details and a unique test password. Never enter personal information.</p>
 ${demo?roles.map(r=>button(r,'open '+r,'green')).join(''):`<form><label>Fictional alias (4–20 letters)<input name="alias" required pattern="[A-Za-z]{4,20}"></label><label>Test password (12+ characters)<input name="password" type="password" required minlength="12" maxlength="128"></label>${action==='Sign up'?select('Preview role','role',roles.slice(0,3)):''}<button class="green">${action}</button></form>${button('Switch demo')}`}
 <output></output>${button('Close')}`
 modal.showModal()
}
function dashboard(){
 const {role,profile:p,demo,users,child}=user
 const menu=menus[role].split('|')
 if(!menu.includes(page)) page=menu[0]
 const worker=role==='Worker',owner=role==='Homeowner',admin=role==='Admin'
 const profile=`<h2>${p.avatar} ${p.name} · ${role}</h2><p>${demo?'Maple Grove · Demo membership':'Unverified · Preview only'}</p><form id="profile">${select('Avatar','avatar',['🌻','🌱','🍄','🌵'],p.avatar)}${select(worker?'Favorite skill':'Preferred task','skill',['Watering','Sweeping','Raking'],p.skill)}${select('Availability','day',['Saturday','Sunday','Weekdays'],p.day)}<button class="green">Save profile</button><output></output></form>`
 const jobs=group('Upcoming',['Water the garden','Saturday · 10 am · 30 min<br>Scheduled · $20'],['Sweep the patio','Sunday · 2 pm · 45 min<br>Scheduled · $30'])
 const inbox=group('Messages · 1 unread',['Water the garden','Sam · “The watering can is by the gate.”'],['Sweep the patio','Maya · “See you Sunday!”'])
 const earnings=group('Earnings',['Available','$63.00'],['Pending','$45.00'],['Lifetime','$153.00'])+'<article><h3>Monthly earnings</h3>'+[36,54,63].map((n,i)=>['Sep','Oct','Nov'][i]+' · $'+n+'<progress value="'+n+'" max="70"></progress>').join('')+'Withdrawal · $90 · Simulated</article>'
 const approvals=group('Pending approval',['Rake leaves','Monday · 4 pm · $25'])
 const links=group('Linked accounts',[child?.[0]||'No linked account','Guardian preview'])
 const transactions=group('Transactions',['Garden care','$50 paid · $45 worker · $5 fee'])
 const active=group('My jobs',['Rake leaves','Active · $25 · Request pending'],['Sweep steps','Awaiting completion confirmation · $15'])
 const find=group('Suggested jobs',[p.skill,p.day+' · 30 min · $18'],['Collect sticks','Sunday · 20 min · $12'])
 const reviews=group('Recent reviews · 4.9 ★ · 12 jobs',['★★★★★ · Sam','“Left the patio spotless!”'])
 const disputes=group('Disputes',['1 pending','Partial completion · $18'])
 const moderation=group('Moderation',['2 reports','1 account · 1 message'])
 const accounts=group('Users',[users+' local accounts','Includes four demo roles'],['Verification queue','3 sample requests'])
 const areas=group('Neighborhoods',['Maple Grove','1 demo neighborhood'])
 const safety=group('Safety settings',['Preview only','No live chat, contact sharing or booking. Guardian controls are planned.'])
 const home=worker?earnings+approvals.replace('Pending approval','Incoming request')+jobs+inbox+find+reviews:
 owner?active+jobs+inbox+categories+workers+transactions+group('Previous hires',['Maya','Rebooking coming in Phase 2']):
 admin?accounts+areas+group('Marketplace',['8 active jobs','24 completed'],['$800 volume','$80 commission'])+transactions+disputes+moderation:
 links+approvals+jobs+inbox+earnings+safety
 const views={Home:home,Dashboard:home,Profile:profile,'Find Jobs':find,'My Jobs':(owner?active:approvals.replace('Pending approval','Incoming request'))+jobs,Messages:inbox,Earnings:earnings,'Post a Job':'<h2>Posting opens in Phase 2</h2>All categories await review.'+categories,'Find Workers':workers,Payments:transactions,'Linked Accounts':links,Approvals:approvals,Jobs:jobs,'Safety Settings':safety,Users:accounts,Neighborhoods:areas,Transactions:transactions,Disputes:disputes,Moderation:moderation,Settings:profile+safety}
 main.innerHTML=`<header>${logo}<div class="row">${button('Switch demo')}${button('Log out')}</div></header><div class="layout"><aside aria-label="Sections">${menu.map(m=>button(m,m,m===page?'active':'')).join('')}</aside><section class="panel"><div class="hero"><small>${role} · Fictional preview</small><h1>${page===menu[0]?'Hello, '+p.name+' '+p.avatar:page}</h1>${page===menu[0]?button(menu[1],menu[1],'green'):''}</div><p>Sample activity only · Jobs, messages and payments are read-only.</p>${views[page]}</section></div>`
}
async function request(path,data={}){
 try{
 const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const result=await res.json()
 if(result?.error) throw Error(result.error)
 user=result
 modal.close()
 if(path!=='save') page=null
 user?dashboard():landing()
 if(path==='save') main.querySelector('output').textContent='Saved'
 window.scrollTo(0,0)
 }catch(e){const out=document.querySelector('dialog[open] output')||main.querySelector('output');if(out)out.textContent=e.message;else alert(e.message)}
}
document.onclick=e=>{
 const a=e.target.dataset.action
 if(!a)return
 if(a==='Close')return modal.close()
 if(a==='public')return landing()
 if(a==='Log out')return request('logout')
 if(roles.includes(a)||a.startsWith('open '))return request('demo',{role:a.replace('open ','')})
 if(['Log in','Sign up','Switch demo'].includes(a))return show(a)
 page=a;dashboard();window.scrollTo(0,0)
}
document.onsubmit=e=>{
 e.preventDefault()
 request(e.target.id==='profile'?'save':mode==='Sign up'?'signup':'login',Object.fromEntries(new FormData(e.target)))
}
request('me')
