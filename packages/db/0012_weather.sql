create table weather_stations (
 source_id text, station_or_grid_id text, neighborhood text not null references neighborhoods,
 location geometry(Point,4326) not null, elevation_m int not null, coverage_km int not null check(coverage_km>0),
 role text not null check(role in ('primary','backup')), measurement_type text not null check(measurement_type in ('OBSERVED','MODELED')),
 primary key(source_id,station_or_grid_id),unique(neighborhood,role,measurement_type)
);
create table weather_observations (
 source_id text,station_or_grid_id text,metric text,interval_start timestamptz,interval_end timestamptz,
 observed_at timestamptz not null,received_at timestamptz not null default now(),value numeric not null,unit text not null,
 measurement_type text not null check(measurement_type in ('OBSERVED','MODELED')),quality_status text not null,
 revision int check(revision>0),raw_payload_reference text not null,
 primary key(source_id,station_or_grid_id,metric,interval_start,interval_end,revision),
 foreign key(source_id,station_or_grid_id) references weather_stations,check(interval_end>interval_start)
);
create trigger immutable before update or delete on weather_observations for each statement execute function protect_history();
create table weather_episodes (
 id uuid primary key default gen_random_uuid(),neighborhood text not null references neighborhoods,metric text not null,
 started_at timestamptz not null,last_wet_at timestamptz not null,reset_hours int not null default 6,
 peak numeric not null default 0,ended_at timestamptz,unique(neighborhood,metric,started_at)
);
create unique index current_episode on weather_episodes(neighborhood,metric) where ended_at is null;
create table weather_evaluations (
 id bigint generated always as identity primary key,episode uuid not null references weather_episodes,
 subscription uuid not null,revision int not null,foreign key(subscription,revision) references subscription_revisions,
 evaluated_at timestamptz not null default now(), evidence jsonb not null, outcome text not null
);
create trigger immutable before update or delete on weather_evaluations for each statement execute function protect_history();
create table weather_safety(neighborhood text primary key references neighborhoods, dangerous boolean not null);
alter table subscription_revisions add column weather_operator text generated always as (terms->'weather'->>'operator') stored check(weather_operator in ('GT','GTE'));
alter table recurring_occurrences add column episode uuid references weather_episodes,add column measurement jsonb;
alter table recurring_occurrences add unique(subscription,episode);
alter table worker_reservations add column episode uuid references weather_episodes;
create index storm_capacity on worker_reservations(worker,episode);
