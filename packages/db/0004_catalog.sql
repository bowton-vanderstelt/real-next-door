create table service_categories (
 skill text primary key check(skill in ('leaves','water','sweep')),
 enabled boolean not null default true
);
insert into service_categories(skill) values ('leaves'),('water'),('sweep');

create table worker_profiles (
 worker text primary key references users,
 age smallint not null check(age between 12 and 16),
 revision integer not null default 0 check(revision>=0)
);
create table service_offerings (
 worker text references worker_profiles, skill text references service_categories,
 primary key(worker,skill)
);
create table worker_availability_slots (
 worker text references worker_profiles,
 day smallint check(day in (0,6)),
 start_hour smallint not null check(start_hour>=9),
 end_hour smallint not null check(end_hour<=16 and end_hour>start_hour),
 primary key(worker,day)
);
create table availability_exceptions (
 worker text references worker_profiles, unavailable date,
 primary key(worker,unavailable)
);
create table blocks (
 actor text references users, target text references users,
 primary key(actor,target), check(actor<>target)
);
