alter table guardian_policies
 add column categories text[] not null default '{leaves,water,sweep}' check(categories <@ array['leaves','water','sweep']),
 add column max_price int not null default 100000 check(max_price between 1 and 100000),
 add column storm_capacity int not null default 1 check(storm_capacity between 0 and 10),
 add column quiet_start int not null default 20 check(quiet_start between 17 and 23),
 add column quiet_end int not null default 7 check(quiet_end between 5 and 12),
 add column local_scope boolean not null default true,
 add column paused boolean not null default false,
 add constraint no_disputed_grants check(not paused or not consent);
alter table jobs add column frozen boolean not null default false;
create table authority_cases(id uuid primary key, child text references users, opened_by text references users,
 evidence jsonb not null, reviewed_by text references users, decision text);
create unique index one_pending_case on authority_cases(child) where reviewed_by is null;
create table text_queue(id uuid primary key,job uuid references jobs,sender text references users,role text not null,
 body text not null check(length(body) between 1 and 240),submitted_at timestamptz default now());
create table text_decisions(submission uuid primary key references text_queue, reviewer text references users, approved boolean not null, decided_at timestamptz default now());
create table thread_reads(job uuid references jobs,reader text references users,seq bigint references job_messages,primary key(job,reader));
create table block_owners(actor text,target text,creator text references users,foreign key(actor,target) references blocks on delete cascade,primary key(actor,target,creator));
create trigger immutable before update or delete on text_queue for each statement execute function protect_history();
create trigger immutable before update or delete on text_decisions for each statement execute function protect_history();
create table notification_preferences(recipient text primary key references users, enabled boolean not null);
create table notification_deliveries(event_id text references outbox_events,recipient text references users,
 channel text default 'in_app' check(channel='in_app'), job uuid references jobs, child text references users,
 topic text not null,attempts int not null default 0, status text not null default 'pending' check(status in ('pending','delivered','suppressed','failed','quiet')),
 retry_at timestamptz not null default now(),primary key(event_id,recipient));
create table notifications(event_id text,recipient text,created_at timestamptz not null,read_at timestamptz,
 primary key(event_id,recipient),foreign key(event_id,recipient) references notification_deliveries);
create view permitted_alerts as
 select d.* from notification_deliveries d join users u on u.id=d.recipient
 join neighborhood_memberships m on m.user_id=u.id and m.neighborhood=u.neighborhood and m.status='active'
 left join jobs j on j.id=d.job
 where (d.child is null or d.child=d.recipient or exists(select from guardian_links where child=d.child and guardian=d.recipient) or j.owner_id=d.recipient)
 and (d.job is null or
 (j.worker is null and (j.owner_id=d.recipient or exists(select from job_invitations where job=j.id and worker=d.recipient and status='pending')))
 or (j.worker=d.child and exists(select from visible_workers where id=j.worker)
 and not exists(select from blocks where (actor=j.worker and target=j.owner_id) or (target=j.worker and actor=j.owner_id))
 and not exists(select from reports r join moderation_actions a on a.report=r.id where r.job=j.id and a.hide)));
