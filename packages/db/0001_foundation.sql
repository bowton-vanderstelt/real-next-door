create extension if not exists postgis;
create table neighborhoods(id text primary key, boundary geometry(Polygon,4326) not null check(st_isvalid(boundary)), centroid geometry(Point,4326) generated always as (st_centroid(boundary)) stored);
create table users(id text primary key, alias text not null, neighborhood text not null references neighborhoods);
create table user_roles(user_id text references users, role text check(role in ('WORKER','HOMEOWNER','GUARDIAN','ADMIN')),primary key(user_id,role));
create table feature_flags(name text primary key check(name in ('feed','faves','free_text','sms','weather','broadcast','search')),enabled boolean not null default false);
create table outbox_events(id text primary key,kind text not null, payload jsonb not null default '{}', due_at timestamptz not null, delivered_at timestamptz);
create index pending on outbox_events(due_at,id) where delivered_at is null;
create table audit_logs(event_id text primary key,action text not null, recorded_at timestamptz not null);
create function protect_history() returns trigger language plpgsql as $$
begin raise exception 'append only'; end $$;
create trigger immutable before update or delete or truncate on audit_logs for each statement execute function protect_history();
