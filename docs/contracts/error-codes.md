# Command failures

Return a stable code, safe message and retry indicator. No sensitive details.

|HTTP|Codes and handling|
|---|---|
|401|AUTH_REQUIRED, establish identity|
|403|GUARDIAN_APPROVAL_REQUIRED, GUARDIAN_CONSENT_REVOKED, SELF_DEALING_NOT_ALLOWED, FEATURE_LOCKED_BY_DEPLOYMENT, DEMO_RESET_REFUSED. Stop until authorized|
|409|JOB_VERSION_CONFLICT, TERMS_REVISION_STALE, DISPATCH_ALREADY_ASSIGNED, DISPATCH_OFFER_EXPIRED. Reload without replaying stale approval|
|422|WORKER_CAPACITY_EXCEEDED, MONTHLY_CAP_EXCEEDED, SERVICE_WINDOW_INVALID, UNSAFE_WEATHER. Reevaluate policy|
|422|PAYMENT_ACTION_REQUIRED, PAYMENT_NOT_FUNDED, INSUFFICIENT_BALANCE. Resolve funding before retry with same operation ID|

Use the same guard codes for CLI refusal and exit unsuccessfully.
