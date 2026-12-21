-- Snapshot recipients before commit, including invitations written after job audit.
create function route_alert() returns trigger language plpgsql as $$
declare
 data jsonb := new.payload;
 child_id text;
 job_id uuid;
 label text;
begin
 if new.kind='job.changed' and data->>'action' not in ('withdraw','report','moderate','post') then
  job_id := (data->>'id')::uuid;
  select worker into child_id from jobs where id=job_id;
  label := case data->>'action' when 'message' then 'Conversation updated'
    when 'offer' then 'Offer awaiting review' when 'accept' then 'Guardian review requested'
    when 'invite' then 'New invitation' else 'Job updated' end;
  if data->>'action' in ('safe-stop','contact-blocked') then
    label := 'Safety intervention recorded';
    job_id := null;
  end if;
 elsif new.kind in ('consent.revoked','identity.changed','catalog.changed') then
  child_id := coalesce(data->>'subject',data->>'worker');
  if not exists(select from guardian_policies where child=child_id) then return new; end if;
  label := case when new.kind='catalog.changed' then 'Offerings updated' else 'Guardian access updated' end;
 else return new;
 end if;
 insert into notification_deliveries(event_id,recipient,job,child,topic)
 select new.id,r,job_id,child_id,label from (
 select child_id r union select guardian from guardian_links where child=child_id
 union select owner_id from jobs where id=job_id
 union select worker from job_invitations where job=job_id and status='pending') recipients
 where r is not null and r is distinct from data->>'actor' on conflict do nothing;
 return new;
end $$;
create constraint trigger route after insert on outbox_events deferrable initially deferred
 for each row execute function route_alert();
