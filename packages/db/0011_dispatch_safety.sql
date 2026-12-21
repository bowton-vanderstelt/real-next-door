-- A later consent grant must not revive an old actionable offer.
create function revoke_visit_offers() returns trigger language plpgsql as $$
begin
 update dispatch_offers set status='INVALIDATED',reason='Consent revoked'
 where worker=new.child and status in ('WAITING','DELIVERED');
 update notification_deliveries set status='suppressed'
 where child=new.child and status in ('pending','quiet','failed')
 and event_id in (select id from outbox_events where kind='visit.changed');
 return new;
end $$;
create trigger revoke_visit_offers after update of consent on guardian_policies
 for each row when (old.consent and not new.consent) execute function revoke_visit_offers();

-- A failed pending visit must never reopen a canceled or superseded series.
create function close_old_dispatch() returns trigger language plpgsql as $$
begin
 if exists(select from service_subscriptions s where s.id=new.subscription
           and (s.status='CANCELED' or s.revision<>new.revision)) then
  new.status:='CANCELED';
  update subscription_dispatches set status='EXPIRED' where occurrence=new.id and status='OFFERING';
 end if;
 return new;
end $$;
create trigger close_old_dispatch before update on recurring_occurrences
 for each row when (old.status='PENDING_FUNDING' and new.status='DISPATCHED') execute function close_old_dispatch();
