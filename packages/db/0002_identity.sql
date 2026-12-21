alter table users add column password_hash text,
 add column adult_verified boolean not null default false,
 add column fixture boolean not null default false;

create table sessions(
 token_hash text primary key, user_id text not null, role text not null,
 expires_at timestamptz not null,
 foreign key(user_id,role) references user_roles(user_id,role)
);
create index sessions_by_user on sessions(user_id);
create table neighborhood_memberships(
 user_id text references users, neighborhood text references neighborhoods,
 status text not null check(status in ('active','suspended')),
 primary key(user_id,neighborhood)
);
create table verification_requests(
 id uuid primary key, applicant text not null references users,
 neighborhood text not null references neighborhoods,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 reviewer text references users, check(reviewer<>applicant)
);
create unique index one_pending on verification_requests(applicant,neighborhood) where status='pending';

create table guardian_codes(
 child text primary key references users, digest text not null,
 expires_at timestamptz not null, attempts int not null default 0 check(attempts between 0 and 5)
);
create table guardian_links(
 child text references users, guardian text references users, designated boolean not null,
 primary key(child,guardian),check(child<>guardian)
);
create unique index one_approver on guardian_links(child) where designated;
create table guardian_policies(
 child text primary key references users, consent boolean not null default false,
 weekly_hours int not null default 5 check(weekly_hours between 0 and 20),
 curfew_hour int not null default 18 check(curfew_hour between 12 and 20),
 version integer not null default 0
);
create table guardian_consent_history(
 id uuid primary key, child text not null, actor text not null, action text not null,
 snapshot jsonb not null, recorded_at timestamptz not null default now()
);
create trigger immutable before update or delete or truncate on guardian_consent_history
 for each statement execute function protect_history();

create view visible_workers as
 select u.id,u.alias,u.neighborhood from users u
 join user_roles r on r.user_id=u.id and r.role='WORKER'
 join guardian_policies p on p.child=u.id and p.consent
 join guardian_links l on l.child=u.id and l.designated
 join users g on g.id=l.guardian and g.adult_verified
 join neighborhood_memberships gm on gm.user_id=g.id and gm.neighborhood=u.neighborhood and gm.status='active'
 join neighborhood_memberships m on m.user_id=u.id and m.neighborhood=u.neighborhood and m.status='active';
