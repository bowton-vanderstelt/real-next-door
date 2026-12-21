create table jobs (
 id uuid primary key, owner_id text not null references users, worker text references worker_profiles,
 neighborhood text not null references neighborhoods, skill text not null references service_categories,
 service_date date not null, hour int not null check(hour between 9 and 15),
 cents int not null check(cents between 1 and 100000),
 version int not null default 1, revision int not null default 0,
 state text not null default 'Posted' check(state in ('Posted','Requested','Guardian review','Negotiating','Awaiting payment','Scheduled','Working','Confirm completion','Disputed','Paid','Refunded','Canceled')),
 payment text not null default 'UNFUNDED' check(payment in ('UNFUNDED','CAPTURED','RELEASED','REFUNDED')),
 created_at timestamptz not null default now(), finished_at timestamptz,
 check(worker<>owner_id),
 check(worker is not null or state in ('Posted','Requested','Canceled')),
 check(state not in ('Scheduled','Working','Confirm completion','Disputed') or payment='CAPTURED')
);
create table job_invitations(
 job uuid references jobs, worker text references worker_profiles,
 status text not null check(status in ('pending','accepted','declined','invalidated')),
 primary key(job,worker)
);
create unique index one_accept on job_invitations(job) where status='accepted';
create table job_terms(
 job uuid references jobs, revision int check(revision>0), owner_id text not null references users,
 worker text not null references users, guardian text not null references users,
 cents int not null check(cents between 1 and 100000), snapshot jsonb not null,
 primary key(job,revision), check(owner_id<>guardian and worker<>guardian and worker<>owner_id)
);
create table job_votes(
 job uuid, revision int, role text check(role in ('HOMEOWNER','WORKER','GUARDIAN')),
 voter text not null references users, primary key(job,revision,role),unique(job,revision,voter),
 foreign key(job,revision) references job_terms
);
create function validate_vote() returns trigger language plpgsql as $$
begin
 if not exists(select from job_terms where job=new.job and revision=new.revision and
 case new.role when 'WORKER' then worker when 'HOMEOWNER' then owner_id else guardian end=new.voter)
 then raise exception 'invalid voter'; end if;
 return new;
end $$;
create trigger role_vote before insert on job_votes for each row execute function validate_vote();
create table job_messages(
 seq bigint generated always as identity primary key, job uuid not null references jobs,
 sender text not null references users, role text not null, preset text not null,
 created_at timestamptz not null default now()
);
create table job_reviews(job uuid references jobs, reviewer text references users, stars int not null check(stars between 1 and 5), preset text not null,primary key(job,reviewer));
create table reports(
 id uuid primary key,job uuid not null references jobs, reporter text not null references users,
 reason text not null, evidence jsonb not null,created_at timestamptz not null default now()
);
create table moderation_actions(
 report uuid primary key references reports,admin_id text not null references users,hide boolean not null,created_at timestamptz not null default now()
);
create table disputes(
 job uuid primary key references jobs, actor text not null references users,reason text not null,
 opened_at timestamptz not null default now(), deadline timestamptz not null default now()+interval '72 hours'
);
create table dispute_settlements(
 job uuid primary key references disputes,admin_id text not null references users,
 award int not null check(award>=0),reason text not null,created_at timestamptz not null default now()
);
create table ledger_transactions(
 id uuid primary key, operation text not null unique,job uuid references jobs,
 kind text not null check(kind in ('capture','release','refund','settlement','withdrawal')),
 currency text not null default 'USD' check(currency='USD'),
 created_at timestamptz not null default now(), writer xid8 not null default pg_current_xact_id(),
 check((kind='withdrawal')=(job is null))
);
create unique index one_payment on ledger_transactions(job) where kind='capture';
create unique index one_result on ledger_transactions(job) where kind in ('release','refund','settlement');
create table ledger_entries(
 header uuid references ledger_transactions, account text, cents int not null check(cents<>0),
 primary key(header,account)
);
create function check_postings() returns trigger language plpgsql as $$
begin
 if (select coalesce(sum(cents),1) from ledger_entries where header=new.id)<>0
 then raise exception 'unbalanced transaction'; end if;
 return null;
end $$;
create constraint trigger ledger_balance after insert on ledger_transactions
 deferrable initially deferred for each row execute function check_postings();
create function open_header() returns trigger language plpgsql as $$
begin
 if not exists(select from ledger_transactions where id=new.header and writer=pg_current_xact_id())
 then raise exception 'sealed transaction'; end if;
 return new;
end $$;
create trigger seal before insert on ledger_entries for each row execute function open_header();
do $$
declare tab text;
begin
 foreach tab in array array['job_terms','job_votes','job_messages','job_reviews','reports','moderation_actions','disputes','dispute_settlements','ledger_transactions','ledger_entries']
 loop
 execute format('create trigger immutable before update or delete on %I for each statement execute function protect_history()',tab);
 end loop;
end $$;
