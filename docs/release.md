# Simulation release candidate

## Build and run locally

Use the pinned Node and pnpm versions in package.json. Run `pnpm run setup` twice on an isolated fictional demo database, then `pnpm dev`. Never point setup, tests or reset at an operational database.

The three targets in infra/Dockerfile share one dependency layer. Build from the repository root on Docker with sufficient build storage.

```sh
for role in api worker web; do
  docker build -f infra/Dockerfile --target "$role" -t "bowton-$role:rc" . || exit 1
done
```

For a locked local smoke check, use the already migrated PostGIS service from setup. Keep its network private. Use a separate, disposable simulation database for the worker as it processes pending work. With the default Compose service and no dev processes running, use these commands in separate terminals in order. Use an external env file containing only DATABASE_URL pointing to host db port 5432 on the Compose network and WEB_ORIGIN=http://localhost:3000. BOWTON_ENV_FILE is the absolute path. Keep APP_ENV=production and API_PORT=4000 defaults. The API shares the web network namespace because Next and Fastify communicate on loopback.

```sh
network=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.NetworkID}}{{end}}' "$(docker compose -f infra/docker-compose.yml ps -q db)")
docker run --rm --name bowton-web --network "$network" -p 127.0.0.1:3000:3000 bowton-web:rc
docker run --rm --network container:bowton-web --env-file "$BOWTON_ENV_FILE" bowton-api:rc
# Reuse the network ID from the first terminal
docker run --rm --network "$network" --env-file "$BOWTON_ENV_FILE" bowton-worker:rc
```

Check the health indicator at localhost:3000 after API startup. Locked mode refuses fixture sign-in. Use guarded development for the four-role walkthrough. Stop with Ctrl+C in reverse order. No image publication or deployment is part of verification.

## Secret and release checklist

- Keep DATABASE_URL outside source, build context, shell history and logs. For any future deployment require separate least-privilege runtime and migration credentials, database TLS, encrypted backups, rotation and restore rehearsal.
- Require a reviewed HTTPS WEB_ORIGIN, secure cookies, same-origin WebSocket forwarding, TLS termination, trusted proxy configuration and session revocation procedure. Verify origin checks and production guard failures before access. Scope secrets per process. Never expose them through NEXT_PUBLIC variables.
- Keep LIVE_PAYMENTS_ENABLED, PUBLIC_SIGNUP_ENABLED, REAL_ADDRESSES_ENABLED and REAL_MINORS_ENABLED false. Leave VISIT_TEST_DAYTIME, LOCAL_MAILPIT and LOCAL_MINIO unset. Never supply real payment, webhook, geocoding, SMTP, VAPID, SMS or object storage credentials. Future integrations require independent approval, provider verification, scoped secrets, rotation and incident ownership. Review legal, insurance, youth safety and payout obligations separately.
- Scan images and dependency locks, review logs for personal data and audit all flags. No simulation setting authorizes real users or money.

## Pare-down and rollback

Record flag values and counts of outstanding assignments, subscriptions, payments, outbox events, unread alerts and media reviews first. Keep recovery workers and protected safety and financial paths running throughout.

- Disable search and faves to hide discovery. Saved filters and endorsements stay stored and recheck permissions on return. Resolve feed reports and quarantined feed attachments before switching off feed because its attachments also become inaccessible. Keep evidence and private originals policy intact. Pause new uploads at ingress if retiring media, drain review and retain authorized proof for disputes. Never publish a bucket.
- Turn off free_text only after pending reviews. Presets and protected reporting remain. Drain consented deliveries before disabling SMS or explicitly record suppression. Retain the in-app inbox. Disabling optional mirrors leaves private database capture available. Inspect failed and quiet deliveries and retry through the existing worker without changing deadlines.
- Before disabling broadcast, review all opted-in plans, resolve live rounds and secure approved fallback changes. For weather or subscription retirement, stop new proposals, pause future occurrences with owners and retain accepted jobs, provider attempts, capacity and cap records. Do not assume a database switch exists for each surface. Never stop the scheduler to disable enrollment.
- Reconcile every funded job through completion, cancellation with refund or dispute settlement. Compare ledger totals and outstanding queues before and after. Restore flags gradually if counts diverge. Recheck access and replay the outbox before resuming intake. Never roll back money by deleting ledger rows.

## Browser and resilience verification

Use a freshly reset local demo per project. Each reset clears fictional data. CI isolates projects on separate runners.

```sh
pnpm exec playwright install chromium
pnpm demo:reset && pnpm test:e2e --project=desktop
pnpm demo:reset && pnpm test:e2e --project=mobile
```

The suite exercises all roles, axe scans, keyboard skip and route navigation, focus, target size, viewport overflow and offline isolation. Test on localhost or HTTPS. Only the fixed offline page and two icons enter the service worker cache. Navigation uses the network first. API, socket, media and mutation requests bypass the worker. Increment the cache version on shell changes. The integration suite reopens an independent database connection and replays a committed event concurrently to check one durable effect. Automated checks cannot establish complete assistive technology compatibility.
