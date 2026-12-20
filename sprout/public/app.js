const brand='BowTon Jobs', tagline='Small jobs. Big opportunities.'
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
 <section id="faq"><h2>Common questions</h2>${[['Can I book someone today?','No. This local preview uses sample jobs and fictional people.'],['How do fees work?','The planned commission is 10%. On a $50 job the worker would earn $45. No money moves here.'],['Which jobs are allowed?','Only fictional tasks are enabled. Live posting awaits safety and legal review.']].map(([q,a])=>'<details><summary>'+q+'</summary>'+a+'</details>').join('')}</section><footer>${brand} · ${tagline}</footer>`
}
const select=(label,key,values,current)=>`<label>${label}<select name="${key}">${values.map(v=>`<option ${current===v?'selected':''}>${v}</option>`).join('')}</select></label>`
function show(action){
 mode=action
 const demo=action==='Switch demo'
 modal.innerHTML=`<h2>${action}</h2><p>Local demo only. Use invented details and a unique test password. Never enter personal information.</p>
 ${demo?[...roles,'Leo','Ari'].map(r=>button(r,'open '+r,'green')).join(''):`<form><label>Fictional alias (4–20 letters)<input name="alias" required pattern="[A-Za-z]{4,20}"></label><label>Test password (12+ characters)<input name="password" type="password" required minlength="12" maxlength="128"></label>${action==='Sign up'?select('Preview role','role',roles.slice(0,3)):''}<button class="green">${action}</button></form>${button('Switch demo')}`}
 <output></output>${button('Close')}`
 modal.showModal()
}
function scheduleGrid(items){
 if(!items.length)return '<p>No confirmed dates yet.</p>'
 const months=[...new Set(items.map(j=>j.date.slice(0,7)))]
 return months.map(month=>{
   const start=new Date(month+'-01T12:00')
   const size=new Date(start.getFullYear(),start.getMonth()+1,0).getDate()
   const cells=Array.from({length:size},(_,i)=>{
     const date=month+'-'+String(i+1).padStart(2,'0')
     const count=items.filter(j=>j.date.startsWith(date)).length
     return count?'<mark aria-label="'+count+' scheduled">'+(i+1)+'</mark>':'<span>'+(i+1)+'</span>'
   })
   return '<article><h3>'+start.toLocaleDateString('en-US',{month:'long',year:'numeric'})+'</h3><div class="calendar">'+
   [...'SMTWTFS'].map(d=>'<b>'+d+'</b>').join('')+'<span></span>'.repeat(start.getDay())+cells.join('')+'</div></article>'
 }).join('')
}
let sort='Rating',notice='',busy=false
const money=n=>'$'+(n/100).toFixed(2)
const fee=n=>Math.floor((n+5)/10)
const act=(op,label,target='',style='green')=>button(label,'do '+op+' '+target,style)
const input=(label,key,type,value,min,max)=>`<label>${label}<input type="${type}" name="${key}" value="${value}" min="${min}" max="${max}" required></label>`
const form=(op,title,fields)=>`<form data-op="${op}">${fields}<button class="green">${title}</button></form>`
const terms=(price,date)=>input('Offer · whole dollars','price','number',price,1,500)+input('Local date and time','date','datetime-local',date,'','')
const split=n=>money(n)+' total · '+money(fee(n))+' fee · '+money(n-fee(n))+' earned'
function job(j){
 const {member:m,people,messages,reviews}=user
 const h=m.id===j.owner,w=m.id===j.worker,g=m.role==='Guardian',admin=m.role==='Admin'
 const s=j.state,open=!['Paid','Canceled','Refunded'].includes(s)
 const person=people.find(p=>p.id===j.worker)
 const a=(op,label)=>act(op,label)
 let controls=''
 if(s==='Posted'&&h){
   const candidates=people.filter(p=>j.matches.includes(p.id))
   candidates.sort((a,b)=>sort==='Experience'?b.count-a.count:sort==='Availability'?a.day.localeCompare(b.day):b.rating-a.rating)
   controls='<h3>Matching helpers</h3>'+select('Sort by','sort',['Rating','Experience','Availability'],sort)+(candidates.map(p=>`<p>${p.avatar} ${p.name} · ${p.day} · ${p.rating||'New'} ★ · ${p.count} jobs ${act('invite','Request',p.id)}</p>`).join('')||'No matches. Check skills, availability, consent and simulation rules.')
 }
 if(s==='Posted'&&!h&&!admin)controls='Matches your profile. The homeowner sends the request.'
 if(s==='Requested')controls=w?a('accept','Accept')+a('decline','Decline'):'Waiting for worker · '
 if(s==='Guardian review')controls=g?a('allow','Allow conversation')+a('decline','Decline'):'Waiting for guardian'
 const talk=['Negotiating','Awaiting payment','Scheduled','Working','Confirm completion'].includes(s)
 if(j.chat.length||talk){
   controls+='<h3>Job conversation</h3>'+j.chat.map(([name,text])=>`<p class="bubble"><strong>${name}</strong> · ${text}</p>`).join('')
   if(talk&&!admin&&!j.blocked)controls+=form('message','Send',select('Safe replies','text',messages))
 }
 if(['Negotiating','Awaiting payment','Scheduled'].includes(s)){
   controls+='<h3>Terms · '+j.votes.length+'/3 approvals</h3>'+split(j.price)+'<p>'+j.date.replace('T',' at ')+'</p>'
   if(!admin&&!j.votes.includes(m.id))controls+=a('agree','Approve price & time')
   if(h||w)controls+='<details><summary>Suggest a change</summary>'+form('offer','Send proposal',j.funded?input('Locked amount','price','number',j.price/100,j.price/100,j.price/100)+input('New time','date','datetime-local',j.date,'',''):terms(j.price/100,j.date))+'</details>'
 }
 if(s==='Awaiting payment')controls+=h?a('pay','Simulate prepayment'):'Waiting for homeowner payment'
 if(s==='Scheduled'&&w)controls+=a('start','Simulate start')
 if(s==='Working'&&w)controls+=a('finish','Mark finished')
 if(s==='Confirm completion'&&h)controls+=a('release','Confirm & release')
 if(['Working','Confirm completion'].includes(s)&&!admin)controls+=a('dispute','Open dispute')
 if(s==='Disputed'&&admin)controls+=form('settle','Resolve & refund remainder',input('Gross award · dollars','amount','number',0,0,j.price/100))
 if(s==='Paid'){
   controls+='<p>'+split(j.paid)+'</p>'
   if(j.stars)controls+='<p>★ '+j.stars+' · '+j.review+'</p>'
   else if(h)controls+=form('review','Publish review',select('Stars','stars',[5,4,3,2,1])+select('Review','text',reviews))
   if(h)controls+=button('Hire again','repeat '+j.id,'gold')
 }
 if(open&&!['Working','Confirm completion','Disputed'].includes(s)&&(h||w||g||admin))controls+=act('cancel',j.funded?'Cancel & refund':'Cancel','','')
 if(j.worker&&!admin)controls+='<details><summary>Safety & reporting</summary>'+a('report','Report job or content')+(j.blocked?'Blocked':a('block','Block contact & report'))+'</details>'
 if(admin)controls+=act('hide','Remove chat & review','','')
 const steps=['Posted','Requested','Guardian review','Negotiating','Awaiting payment','Scheduled','Working','Confirm completion','Paid']
 return `<article class="job" data-id="${j.id}" data-version="${j.version}"><small>#${j.id} · ${s} ${person?' · '+person.name:''}</small><h3>${j.skill} · ${j.where} <mark>${money(j.price)}</mark></h3><p>${j.date.replace('T',' · ')} · ${j.minutes} min · Equipment: ${j.tools}</p><progress aria-label="Job progress" max="9" value="${steps.indexOf(s)+1}"></progress>${controls}</article>`
}
function dashboard(){
 const {role,profile:p,member:m,jobs,events,people,rules,reports}=user
 const menu=menus[role].split('|')
 if(!menu.includes(page))page=menu[0]
 const worker=role==='Worker',owner=role==='Homeowner',admin=role==='Admin',guardian=role==='Guardian'
 const list=items=>items.map(job).join('')||'<p>Nothing here yet.</p>'
 const kids=people.filter(x=>x.role==='Worker')
 const funds=events.filter(e=>e.amount)
 const total=kind=>funds.filter(e=>e.kind===kind).reduce((n,e)=>n+e.amount,0)
 const earned=funds.filter(e=>e.kind==='Released')
 const fees=earned.reduce((n,e)=>n+fee(e.amount),0)
 const pending=jobs.filter(j=>j.funded&&!['Paid','Refunded'].includes(j.state)).reduce((n,j)=>n+j.price-fee(j.price),0)
 const log=items=>items.map(e=>`<p class="log">${e.unread?'● ':''}${e.job?'#'+e.job+' · ':''}${e.kind} ${e.amount?money(e.amount):''} <small>${e.stamp} UTC</small></p>`).join('')||'No activity yet.'
 const history='<h2>Simulated transactions</h2>'+log(funds)
 const earnings=group('Earnings',['Available',money(kids.reduce((n,x)=>n+x.balance,0))],['Pending',money(pending)],['Lifetime',money(total('Released')-fees)],['Commission',money(fees)])+
 (guardian?kids.map(x=>x.balance?act('withdraw','Simulate withdrawal · '+x.name+' '+money(x.balance),x.id):'').join(''):'<p>Withdrawals are simulated through the guardian dashboard.</p>')+
 '<h3>Payment history</h3>'+earned.map(e=>e.stamp.slice(0,10)+' · '+money(e.amount-fee(e.amount))+'<progress max="'+Math.max(...earned.map(x=>x.amount))+'" value="'+e.amount+'"></progress>').join('')+history
 const profile=`<h2>${p.avatar} ${p.name} · ${role}</h2><form id="profile">${select('Avatar','avatar',['🌻','🌱','🍄','🌵'],p.avatar)}${select(worker?'Skill':'Preferred task','skill',['Watering','Sweeping','Raking'],p.skill)}${select('Availability','day',['Saturday','Sunday','Weekdays'],p.day)}<button class="green">Save profile</button></form>`
 const directory=group(guardian?'Linked helpers':'Neighborhood helpers',...kids.map(x=>[x.name,x.skill+' · '+x.day+'<br>★ '+(x.rating||'New')+' · '+x.count+' completed'+(guardian?'<br>'+act('consent',x.consent?'Pause consent':'Give demo consent',x.id):''),x.avatar]))
 const users='<h2>Membership</h2>'+people.map(x=>`<article>#${x.id} · ${x.name} · ${x.role} · ${x.area?'Maple Grove':'Unverified'} ${x.requested?act('approve','Verify demo',x.id):''}${x.id!==m.id?act(x.paused?'resume':'pause',x.paused?'Resume':'Suspend',x.id,''):''}</article>`).join('')
 const settings='<h2>Simulation rules</h2><p>Fictional thresholds only. All real categories remain blocked.</p>'+Object.entries(rules).map(([skill,r])=>form('rule','Update '+skill,select('Category','skill',[skill])+select('Minimum demo age','age',[12,13,14,15,16],r.minimum)+select('Enabled','enabled',['On','Off'],r.enabled?'On':'Off'))).join('')
 const moderation='<h2>Open reports</h2>'+reports.map(([id,j])=>act('resolveReport','Close report #'+id+' · Job '+j,id)+list(jobs.filter(x=>x.id===j))).join('')
 const requests=jobs.filter(j=>['Guardian review','Negotiating','Requested','Awaiting payment'].includes(j.state))
 const agenda=jobs.filter(j=>j.state==='Scheduled').sort((a,b)=>a.date.localeCompare(b.date))
 const calendar='<h2>Upcoming schedule</h2>'+scheduleGrid(agenda)+agenda.map(j=>'<article>'+(Math.abs(new Date(j.date)-Date.now())<86400000?'Due within a day · ':'')+j.date.replace('T',' · ')+' — '+j.skill+' #'+j.id+'</article>').join('')
 const board='<h2>Job board</h2>'+list(jobs)
 const messages='<h2>Conversations</h2>'+list(jobs.filter(j=>j.votes))
 const disputes='<h2>Disputes</h2>'+list(jobs.filter(j=>j.state==='Disputed'))
 const stats=group('Maple Grove',['Accounts',people.length],['Active jobs',jobs.filter(j=>!['Paid','Refunded','Canceled'].includes(j.state)).length],['Completed',earned.length],['Volume',money(total('Released'))],['Commission',money(fees)],['Reports',reports.length])
 const alerts='<h2>Activity · '+events.filter(e=>e.unread).length+' new</h2>'+act('read','Mark read','','')+log(events.slice(0,8))
 const guide=jobs.find(j=>!['Paid','Canceled','Refunded'].includes(j.state))
 const next=guide&&({'Requested':'Switch to Worker to accept, then Guardian to allow the conversation.','Guardian review':'Guardian can now allow the conversation.','Negotiating':'Worker, Homeowner and Guardian each approve the same terms.','Awaiting payment':'Homeowner simulates prepayment.','Scheduled':'Worker can simulate starting the task.','Working':'Worker marks the task finished.','Confirm completion':'Homeowner confirms and releases payment.','Disputed':'Admin assigns the award in Disputes.','Posted':'Homeowner can choose a matching helper.'})[guide.state]
 const tip=next?'<article class="tip"><small>TRY THE DEMO · JOB #'+guide.id+'</small><p>'+next+'</p></article>':''
 const home=tip+(admin?stats+disputes:worker?group('My progress',['Available',money(m.balance||0)],['Pending',money(pending)],['Completed',m.count],['Rating',m.rating||'New']):guardian?directory:categories)+alerts+calendar+board+(owner?directory+history:guardian?earnings:'')
 const views={Home:home,Dashboard:home,Profile:profile,'Find Jobs':list(jobs.filter(j=>j.state==='Posted')),'My Jobs':list(jobs.filter(j=>!worker||j.worker===m.id)),Messages:messages,Earnings:earnings,'Post a Job':posting(),'Find Workers':directory,Payments:history,'Linked Accounts':directory,Approvals:list(requests),Jobs:board,'Safety Settings':directory+profile,Users:users,Neighborhoods:'<h2>Maple Grove · Single demo area</h2>'+users,Transactions:history,Disputes:disputes,Moderation:moderation,Settings:settings}
 main.innerHTML=`<header>${logo}<div class="row">${button('Switch demo')}${button('Log out')}</div></header><div class="layout"><aside aria-label="Sections">${menu.map(k=>button(k,k,k===page?'active':'')).join('')}</aside><section class="panel"><div class="hero"><small>${role} · Fictional preview</small><h1>${page===menu[0]?'Hello, '+p.name+' '+p.avatar:page}</h1>${page===menu[0]?button(menu[1],menu[1],'green'):''}</div><p>Simulation only · No real jobs or money. Cancel before starting for a full refund. After starting, open a dispute for admin review.</p><output role="status">${notice}</output>${m.paused?'Account suspended':!m.area?m.requested?'Awaiting demo admin verification':act('verify','Request Maple Grove verification'):views[page]}</section></div>`
}
function posting(old={}){
 const options=Object.keys(user.rules).filter(k=>user.rules[k].enabled)
 if(!options.length)return '<form>All tasks paused</form>'
 const day=new Date()
 day.setDate(day.getDate()+7-day.getDay()+6)
 const date=[day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-')+'T10:00'
 return '<h2>Plan a fictional task</h2><p>Use Saturday and Watering for the default helpers. Profile skills and days must match.</p>'+form('post','Post demo job',select('Required skill','skill',options,old.skill)+select('Location','where',['Front garden','Back patio','Side yard'],old.where)+select('Minutes','minutes',['15','30','45','60'],String(old.minutes))+select('Equipment','tools',['Provided','Bring gloves'],old.tools)+terms(old.price/100||25,date))
}
async function request(path,data={}){
 if(busy)return
 busy=true
 try{
 const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const result=await res.json()
 if(result?.error) throw Error(path==='act'?'Action unavailable. Check the current step, future date, matching skill, day and guardian consent.':result.error)
 user=result
 modal.close()
 notice=path==='act'?'Updated · '+data.op:''
 if(!['save','act'].includes(path))page=null
 if(data.op==='post')page='My Jobs'
 user?dashboard():landing()
 if(path==='save') main.querySelector('output').textContent='Saved'
 if(path!=='act'||data.op==='post')window.scrollTo(0,0)
 }catch(e){const out=document.querySelector('dialog[open] output')||main.querySelector('output');if(out){out.textContent=e.message;out.scrollIntoView({block:'center'})}else alert(e.message)}finally{busy=false}
}
document.onclick=e=>{
 const a=e.target.dataset.action
 if(!a)return
 if(a.startsWith('do ')){
   const [,op,target]=a.split(' ')
   if(['cancel','hide','block','withdraw','release'].includes(op)&&!confirm('Confirm '+op+' in the simulation?'))return
   return request('act',{op,target,...e.target.closest('.job')?.dataset})
 }
 if(a.startsWith('repeat ')){
   page='Post a Job';dashboard()
   main.querySelector('.panel form').outerHTML=posting(user.jobs.find(j=>j.id===Number(a.split(' ')[1])))
   window.scrollTo(0,0);return
 }
 notice=''
 if(a==='Close')return modal.close()
 if(a==='public')return landing()
 if(a==='Log out')return request('logout')
 if(roles.includes(a)||a.startsWith('open '))return request('demo',{role:a.replace('open ','')})
 if(['Log in','Sign up','Switch demo'].includes(a))return show(a)
 page=a;dashboard();window.scrollTo(0,0)
}
document.onsubmit=e=>{
 e.preventDefault()
 const op=e.target.dataset.op
 if(op)return request('act',{op,...e.target.closest('.job')?.dataset,...Object.fromEntries(new FormData(e.target))})
 request(e.target.id==='profile'?'save':mode==='Sign up'?'signup':'login',Object.fromEntries(new FormData(e.target)))
}
request('me')
document.onchange=e=>{
 if(e.target.name==='sort'){sort=e.target.value;dashboard()}
}
setInterval(async()=>{
 if(!user||busy||modal.open||!main.querySelector('.panel')||document.hidden)return
 const current=user
 try{
 const res=await fetch('/me',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
 const next=await res.json()
 if(current!==user||busy||modal.open||!main.querySelector('.panel'))return
 if(!next){user=null;landing();return}
 if(JSON.stringify(next)!==JSON.stringify(user)){
   if(main.querySelector('form:focus-within,details[open]')||page==='Post a Job')return
   user=next;dashboard()
 }
 }catch{}
},5000)
