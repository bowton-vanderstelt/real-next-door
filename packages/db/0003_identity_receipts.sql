-- A replay must never issue another code or consume a second attempt.
create table identity_receipts(
 actor text references users, request_id uuid, primary key(actor,request_id),
 recorded_at timestamptz not null default now()
);
