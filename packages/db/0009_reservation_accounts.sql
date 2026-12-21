alter table mock_results add column processor_fee int not null default 0 check(processor_fee between 0 and cents);
alter table ledger_transactions drop constraint ledger_transactions_kind_check,drop constraint ledger_transactions_check,
 add constraint financial_kind check(kind in ('capture','release','refund','settlement','withdrawal','refund_paid','chargeback','loss','reversal','late_capture','fee','failed_transfer','reserve','restore')),
 add constraint financial_scope check((job is null)=(kind in ('withdrawal','failed_transfer','reserve','restore')));
