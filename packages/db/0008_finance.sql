create table payment_attempts(
 id uuid primary key,kind text not null check(kind in ('capture','refund','transfer','payout')),
 job uuid references jobs,worker text not null references users,actor text not null references users,
 cents integer not null check(cents>0), currency text not null default 'USD' check(currency='USD'),
 job_version int,revision int,parent uuid references payment_attempts,
 status text not null default 'pending' check(status in ('pending','unknown','succeeded','failed')),
 created_at timestamptz not null default now(),retry_at timestamptz not null default now(),
 check((job is null)=(kind in ('transfer','payout')))
);
create unique index open_capture on payment_attempts(job) where kind='capture' and status in ('pending','unknown','succeeded');
create unique index one_followup on payment_attempts(parent,kind) where parent is not null;
create table withdrawal_reservations(
 operation uuid primary key references payment_attempts,worker text not null references users,
 cents int not null check(cents>0),status text not null default 'held' check(status in ('held','released','consumed'))
);
create table mock_results(operation uuid primary key references payment_attempts, cents int not null check(cents>0),success boolean not null);
create table webhook_receipts(event_id text primary key, operation uuid not null references payment_attempts, success boolean not null,received_at timestamptz not null default now());
create table reconciliation_records(
 id uuid primary key default gen_random_uuid(),operation uuid references payment_attempts,job uuid references jobs,
 reason text not null,expected int not null,observed int not null,
 created_at timestamptz not null default now(),reviewer text references users,reviewed_at timestamptz,
 unique nulls not distinct(operation,job,reason)
);
alter table ledger_transactions drop constraint ledger_transactions_kind_check,drop constraint ledger_transactions_check,
 add column provider_operation uuid references payment_attempts,
 add column reverses uuid unique references ledger_transactions,
 add check(kind in ('capture','release','refund','settlement','withdrawal','refund_paid','chargeback','loss','reversal','late_capture','fee','failed_transfer')),
 add check((job is null)=(kind in ('withdrawal','failed_transfer'))),
 add check((kind='reversal')=(reverses is not null));
create unique index provider_effect on ledger_transactions(provider_operation,kind) where provider_operation is not null;
create trigger immutable before update or delete on mock_results for each statement execute function protect_history();
create trigger immutable before update or delete on webhook_receipts for each statement execute function protect_history();
alter table jobs add column funding_deadline timestamptz;
create table financial_deadlines(
 job uuid references jobs,kind text check(kind in ('expire','release','remind24','remind48','escalate')),
 due_at timestamptz not null,processed_at timestamptz,primary key(job,kind)
);
create function schedule_finance() returns trigger language plpgsql as $$
begin
 insert into outbox_events(id,kind,payload,due_at) values(gen_random_uuid()::text,'finance.due',jsonb_build_object('job',new.job,'task',new.kind),new.due_at);
 return new;
end $$;
create trigger publish_deadline after insert or update of due_at on financial_deadlines for each row execute function schedule_finance();
create function job_timer() returns trigger language plpgsql as $$
begin
 if new.state='Awaiting payment' then
 insert into financial_deadlines(job,kind,due_at) values(new.id,'expire',least(new.funding_deadline,(new.service_date+make_time(new.hour,0,0)) at time zone 'America/Denver'))
 on conflict(job,kind) do update set due_at=excluded.due_at,processed_at=null;
 elsif new.state='Confirm completion' then
 insert into financial_deadlines(job,kind,due_at) values(new.id,'release',new.finished_at+interval '48 hours') on conflict do nothing;
 end if;
 return new;
end $$;
create trigger job_clock after insert or update of state,funding_deadline on jobs for each row execute function job_timer();
create function dispute_timer() returns trigger language plpgsql as $$
begin
 insert into financial_deadlines(job,kind,due_at) values
 (new.job,'remind24',new.opened_at+interval '24 hours'),(new.job,'remind48',new.opened_at+interval '48 hours'),(new.job,'escalate',new.deadline);
 return new;
end $$;
create trigger dispute_clock after insert on disputes for each row execute function dispute_timer();
insert into financial_deadlines(job,kind,due_at)
select id,'expire',(service_date+make_time(hour,0,0)) at time zone 'America/Denver' from jobs where state='Awaiting payment'
union all select id,'release',finished_at+interval '48 hours' from jobs where state='Confirm completion'
union all select job,k,opened_at+duration from disputes join jobs on jobs.id=job
 cross join (values ('remind24',interval '24 hours'),('remind48',interval '48 hours'),('escalate',interval '72 hours')) timers(k,duration)
 where jobs.state='Disputed';
