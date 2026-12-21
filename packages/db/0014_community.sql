create function neighbor(viewer text, subject text) returns boolean language sql stable as $$
 select exists(select from users a join users b on a.neighborhood=b.neighborhood
 join neighborhood_memberships ma on ma.user_id=a.id and ma.neighborhood=a.neighborhood and ma.status='active'
 join neighborhood_memberships mb on mb.user_id=b.id and mb.neighborhood=b.neighborhood and mb.status='active'
 where a.id=viewer and b.id=subject
 and not exists(select from blocks where (actor=viewer and target=subject) or (actor=subject and target=viewer))
 and not exists(select from worker_profiles p where p.worker in(viewer,subject) and not exists(
 select from visible_workers w join guardian_policies g on g.child=w.id where w.id=p.worker and g.local_scope)))
$$;
create view community_services as
 select w.id,w.alias,w.neighborhood,o.skill from visible_workers w join guardian_policies g on g.child=w.id
 join service_offerings o on o.worker=w.id join service_categories c using(skill) join worker_profiles p on p.worker=w.id
 where g.local_scope and g.weekly_hours>0 and o.skill=any(g.categories) and c.enabled and p.age between (case when o.skill='sweep' then 15 else 12 end) and 16
 and exists(select from worker_availability_slots where worker=w.id);
create table feed_posts(
 id uuid primary key default gen_random_uuid(),author text not null references users,neighborhood text not null references neighborhoods,
 kind text not null check(kind in ('showcase','recommendation','update','comment')),body text not null,
 parent uuid references feed_posts,worker text references users,skill text references service_categories,
 hidden boolean not null default false, created_at timestamptz not null default now(),
 check((kind='comment')=(parent is not null)),check((kind in ('showcase','recommendation'))=(worker is not null)));
create index feed_text on feed_posts using gin(to_tsvector('english',body));
create function post_visible(viewer text,post_id uuid) returns boolean language sql stable as $$
 select exists(select from feed_posts p left join feed_posts root on root.id=p.parent
 where p.id=post_id and not p.hidden and neighbor(viewer,p.author)
 and p.neighborhood=(select neighborhood from users where id=viewer)
 and (root.id is null or (not root.hidden and neighbor(viewer,root.author) and neighbor(p.author,root.author)))
 and (coalesce(root.worker,p.worker) is null or exists(select from community_services s
 where s.id=coalesce(root.worker,p.worker) and s.skill=coalesce(root.skill,p.skill) and neighbor(viewer,s.id) and neighbor(p.author,s.id) and neighbor(coalesce(root.author,p.author),s.id))))
$$;
create table feed_reactions(post uuid references feed_posts,actor text references users,reaction text not null,primary key(post,actor));
create table community_reports(id uuid primary key default gen_random_uuid(),post uuid not null references feed_posts,reporter text not null references users,evidence jsonb not null,reviewer text references users,decision text,unique(post,reporter));
create table local_faves(owner_id text references users,worker text references users,primary key(owner_id,worker),check(owner_id<>worker));
create table saved_searches(id uuid primary key default gen_random_uuid(),owner_id text not null references users,query text not null,skill text not null,kind text not null,unique(owner_id,query,skill,kind));
create table media_assets(id uuid primary key,owner_id text not null references users,kind text not null check(kind in ('profile','service','feed','proof')),
 skill text references service_categories,post uuid references feed_posts,job uuid references jobs,
 content bytea not null, storage text not null,status text not null default 'quarantine' check(status in ('quarantine','approved','rejected')),
 reviewer text references users,check(reviewer<>owner_id),check((kind='proof')=(job is not null)),check((kind='feed')=(post is not null)),check((kind='service')=(skill is not null)));
alter table notifications drop constraint notifications_event_id_recipient_fkey;
alter table notification_deliveries drop constraint notification_deliveries_pkey, drop constraint notification_deliveries_channel_check;
alter table notification_deliveries add primary key(event_id,recipient,channel),add check(channel in ('in_app','push','email','sms'));
alter table notifications add column channel text not null default 'in_app' check(channel='in_app'),add foreign key(event_id,recipient,channel) references notification_deliveries;
create table channel_subscriptions(recipient text references users,channel text check(channel in ('push','email','sms')),endpoint uuid not null default gen_random_uuid(),primary key(recipient,channel));
create table channel_captures(event_id text,recipient text,channel text,payload text not null,via text not null, created_at timestamptz default now(),primary key(event_id,recipient,channel),foreign key(event_id,recipient,channel) references notification_deliveries);
create function fanout_alert() returns trigger language plpgsql as $$
begin
 insert into notification_deliveries(event_id,recipient,channel,job,child,topic)
 select new.event_id,new.recipient,c.channel,new.job,new.child,'Neighborhood activity'
 from channel_subscriptions c where c.recipient=new.recipient on conflict do nothing;
 return new;
end $$;
create trigger additional_channels after insert on notification_deliveries for each row when (new.channel='in_app') execute function fanout_alert();
