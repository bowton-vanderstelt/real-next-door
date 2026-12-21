create table service_subscriptions(
 id uuid primary key, owner_id text not null references users, neighborhood text not null references neighborhoods,
 revision int not null default 1,status text not null default 'REVIEW' check(status in ('REVIEW','ACTIVE','PAUSED','CANCELED')),
 require_action boolean not null default false
);
create table subscription_revisions(
 subscription uuid references service_subscriptions,revision int check(revision>0),
 primary_worker text not null references users,backup text references users,
 broadcast boolean not null,skill text not null references service_categories,
 cents int not null check(cents between 1 and 100000),cap int not null check(cap>=0),
 cadence text not null check(cadence in ('weekly','alternating','monthly')),
 first_day date not null,last_day date not null,hour int not null check(hour between 9 and 15),
 terms jsonb not null, primary key(subscription,revision),check(primary_worker<>backup),check(last_day>=first_day)
);
create table subscription_revision_votes(
 subscription uuid,revision int,worker text references users,role text check(role in ('WORKER','GUARDIAN','HOMEOWNER')),
 voter text not null references users,primary key(subscription,revision,worker,role),
 unique(subscription,revision,worker,voter),foreign key(subscription,revision) references subscription_revisions
);
create table recurring_occurrences(
 id uuid primary key default gen_random_uuid(),subscription uuid not null,revision int not null,
 original_local timestamp not null,zone text not null default 'America/Denver',
 earliest_start_at timestamptz not null,latest_finish_at timestamptz not null,
 status text not null default 'PLANNED' check(status in ('PLANNED','DISPATCHED','PENDING_FUNDING','ASSIGNED','COMPLETED','CANCELED','SKIPPED','SUPERSEDED','EXPIRED')),
 job uuid unique references jobs,reason text,unique(subscription,original_local,zone),
 foreign key(subscription,revision) references subscription_revisions
);
create table subscription_dispatches(
 id uuid primary key default gen_random_uuid(), occurrence uuid not null references recurring_occurrences,
 triggered_at timestamptz not null,round int not null default 0,
 status text not null default 'OFFERING' check(status in ('OFFERING','PENDING_FUNDING','ASSIGNED','INVALIDATED','EXPIRED')),
 payment_action_required boolean not null default false
);
create unique index one_live_dispatch on subscription_dispatches(occurrence) where status in ('OFFERING','PENDING_FUNDING','ASSIGNED');
create table dispatch_offers(
 id uuid primary key default gen_random_uuid(), dispatch uuid not null references subscription_dispatches,worker text not null references users,
 guardian text references users,revision int not null,round int not null check(round between 1 and 3),
 status text not null check(status in ('WAITING','DELIVERED','DECLINED','ACCEPTED','EXPIRED','INVALIDATED')),
 eligible_to_notify_at timestamptz not null,offered_at timestamptz,response_deadline_at timestamptz,
 responded_at timestamptz,reason text,unique(dispatch,worker),
 check(response_deadline_at is null or (offered_at is not null and response_deadline_at>offered_at))
);
create table worker_reservations(
 job uuid primary key references jobs,worker text not null references users,offer uuid unique not null references dispatch_offers,
 starts_at timestamptz not null,ends_at timestamptz not null,active boolean not null default true,check(ends_at>starts_at)
);
create unique index held_slot on worker_reservations(worker,starts_at) where active;
create table spending_reservations(
 job uuid primary key references jobs,subscription uuid not null references service_subscriptions,
 service_month date not null,cents int not null check(cents>0),
 status text not null default 'HELD' check(status in ('HELD','CONSUMED','RELEASED'))
);
create index cap_usage on spending_reservations(subscription,service_month);
alter table guardian_policies add column daily_visits int not null default 3 check(daily_visits between 0 and 24);
create trigger immutable before update or delete on subscription_revisions for each statement execute function protect_history();
create trigger immutable before update or delete on subscription_revision_votes for each statement execute function protect_history();

-- The job write, provider posting and reservation transitions share a transaction.
create function visit_job_change() returns trigger language plpgsql as $$
declare visit uuid; start_time timestamptz;
begin
 select id into visit from recurring_occurrences where job=new.id for update;
 if visit is null then return new; end if;
 if new.payment='CAPTURED' and old.payment='UNFUNDED' then
  update spending_reservations set status='CONSUMED' where job=new.id and status='HELD';
  if not found then raise exception 'Missing spending hold'; end if;
  update subscription_dispatches set status='ASSIGNED',payment_action_required=false where occurrence=visit and status='PENDING_FUNDING';
  update recurring_occurrences set status='ASSIGNED' where id=visit;
 end if;
 if new.state='Scheduled' then
  start_time:=(new.service_date+make_time(new.hour,0,0)) at time zone 'America/Denver';
  update worker_reservations set starts_at=start_time,ends_at=start_time+interval '1 hour' where job=new.id;
  update recurring_occurrences set earliest_start_at=start_time,latest_finish_at=start_time+interval '1 hour' where id=visit;
 end if;
 if new.state in ('Paid','Canceled','Refunded','Confirm completion','Disputed') then
  update worker_reservations set active=false where job=new.id;
 end if;
 if new.state in ('Canceled','Refunded') and old.payment='UNFUNDED' then
  update spending_reservations set status='RELEASED' where job=new.id and status='HELD';
  update subscription_dispatches set status='OFFERING',payment_action_required=false where occurrence=visit and status='PENDING_FUNDING';
  update recurring_occurrences set status='DISPATCHED',job=null where id=visit;
 elsif new.state in ('Canceled','Refunded','Paid') then
  update recurring_occurrences set status=case when new.state='Paid' then 'COMPLETED' else 'CANCELED' end where id=visit;
 end if;
 return new;
end $$;
create trigger visit_job after update of state on jobs for each row execute function visit_job_change();
