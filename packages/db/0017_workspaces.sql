create table if not exists job_interest(job uuid references jobs, helper text references users, primary key(job,helper));
create table if not exists job_drafts(id uuid primary key, author text references users not null, neighborhood text not null, content jsonb not null);
