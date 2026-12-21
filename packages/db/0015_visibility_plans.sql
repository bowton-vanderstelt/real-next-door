-- Cache permission plans across feed rows. Constrain join planning for nested policy views.
create or replace function neighbor(viewer text, subject text) returns boolean language plpgsql stable set join_collapse_limit=1 set from_collapse_limit=1 as $$
begin
 return exists(select from users a join users b on a.neighborhood=b.neighborhood
 join neighborhood_memberships ma on ma.user_id=a.id and ma.neighborhood=a.neighborhood and ma.status='active'
 join neighborhood_memberships mb on mb.user_id=b.id and mb.neighborhood=b.neighborhood and mb.status='active'
 where a.id=viewer and b.id=subject
 and not exists(select from blocks where (actor=viewer and target=subject) or (actor=subject and target=viewer))
 and not exists(select from worker_profiles p where p.worker in(viewer,subject) and not exists(
 select from visible_workers w join guardian_policies g on g.child=w.id where w.id=p.worker and g.local_scope)));
end $$;
create or replace function post_visible(viewer text,post_id uuid) returns boolean language plpgsql stable set join_collapse_limit=1 set from_collapse_limit=1 as $$
begin
 return exists(select from feed_posts p left join feed_posts root on root.id=p.parent
 where p.id=post_id and not p.hidden and neighbor(viewer,p.author)
 and p.neighborhood=(select neighborhood from users where id=viewer)
 and (root.id is null or (not root.hidden and neighbor(viewer,root.author) and neighbor(p.author,root.author)))
 and (coalesce(root.worker,p.worker) is null or exists(select from community_services s
 where s.id=coalesce(root.worker,p.worker) and s.skill=coalesce(root.skill,p.skill) and neighbor(viewer,s.id) and neighbor(p.author,s.id) and neighbor(coalesce(root.author,p.author),s.id))));
end $$;
