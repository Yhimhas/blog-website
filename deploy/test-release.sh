#!/usr/bin/env bash
# Use a dedicated empty, loopback-only CI database. Retain releases and logs.
set -euo pipefail
: "${TEST_DATABASE_URL:?}" "${RELEASE_TEST_BIN:?}" "${SEO_FRONTEND_DIR:?}"
[[ "$TEST_DATABASE_URL" =~ ^postgres://[^/]+@(localhost|127\.0\.0\.1):[0-9]+/release_test_[0-9]+\?sslmode=disable$ ]] || exit 2
deploy=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
echo "Retained release test $work"
export DATABASE_URL=$TEST_DATABASE_URL
export BLOG_SITE_DIR="$work/site" BLOG_BACKUP_OUTPUT="$work/backups"
export SEO_OPERATIONS_DIR="$work/site/operations" SEO_CURRENT_LINK="$work/site/current"
export SEO_ASSETS_DIR="$work/site/assets" SEO_RELEASES_DIR="$work/site/releases"
export APP_ENV=production HTTP_ADDR=127.0.0.1:18081 MUSIC_MEDIA_ADDR=127.0.0.1:18082
export MUSIC_AUTO_SYNC=false MUSIC_SYNC_ENABLED=false MUSIC_CANDIDATE_CHECKS_ENABLED=false MUSIC_PLAYBACK_ENABLED=false
export ALLOWED_ORIGIN=https://127.0.0.1:18443 VITE_SITE_URL=https://127.0.0.1:18443
export SEO_API_ORIGIN=http://127.0.0.1:18081 FRONTEND_BUILD_ID=ci-A
export NODE_EXTRA_CA_CERTS="$work/site.crt" PATH="$RELEASE_TEST_BIN:$PATH"
mkdir -p "$SEO_OPERATIONS_DIR" "$work/bin" "$work/tmp"
cp "$RELEASE_TEST_BIN/seo-refresh" "$work/bin/"
cp "$deploy"/{start-seo-refresh,operations}.mjs "$work/"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$work/site.key" -out "$work/site.crt" \
  -days 1 -subj '/CN=localhost' -addext 'subjectAltName=IP:127.0.0.1' 2>"$work/tls.log"
# Resolve paths under nginx -p and the config directory. Substituting $work
# directly would rewrite its own /tmp/ prefix in a later sed expression.
sed -e 's|root /site|root site|g;s| /tls/| |g;s| /tmp/| tmp/|g' \
  -e "s|/etc/nginx/mime.types|${TEST_MIME_TYPES:-/etc/nginx/mime.types}|" \
  -e 's/__BIND_IP__/127.0.0.1/g;s/:8081/:18081/g;s/:8082/:18082/g;s/:8088/:18088/g;s/:8443/:18443/g;s/worker_processes auto/worker_processes 1/' \
  "$deploy/nginx.production.conf.template" > "$work/nginx.conf"
# Like the proxy below, give /dev/stdout and /dev/stderr user-owned files.
nginx -t -p "$work" -c "$work/nginx.conf" -e stderr > "$work/nginx-check.log" 2>&1 || {
  cat "$work/nginx-check.log" >&2
  exit 1
}
"$RELEASE_TEST_BIN/manage" migrate
ADMIN_USERNAME=quality ADMIN_PASSWORD=quality-test-only "$RELEASE_TEST_BIN/manage" create-admin
"$RELEASE_TEST_BIN/api" > "$work/api.log" 2>&1 &
api=$!
trap 'for pid in ${scheduler:-} ${proxy:-} "$api"; do kill "$pid" 2>/dev/null || true; done; wait || true' EXIT
nginx -p "$work" -c "$work/nginx.conf" -g 'daemon off;' -e stderr > "$work/nginx.log" 2>&1 &
proxy=$!
wait_for_https() {
  local i
  for i in {1..30}; do
    if ! kill -0 "$api" 2>/dev/null; then
      echo "API exited before readiness. See $work/api.log" >&2
      return 1
    fi
    if ! kill -0 "$proxy" 2>/dev/null; then
      echo "Nginx exited before readiness" >&2
      tail -n 20 "$work/nginx.log" >&2
      return 1
    fi
    if curl --silent --show-error --fail --max-time 2 --cacert "$work/site.crt" \
      "$VITE_SITE_URL/api/v1/ready" 2>"$work/ready.log"; then
      return 0
    fi
    sleep 0.5
  done
  echo "HTTPS readiness failed after 30 attempts" >&2
  cat "$work/ready.log" >&2
  tail -n 20 "$work/nginx.log" >&2
  return 1
}
wait_for_https
node "$work/start-seo-refresh.mjs" > "$work/worker.log" 2>&1 &
scheduler=$!
for i in {1..120}; do
  if grep -qs '"result":"ok"' "$SEO_OPERATIONS_DIR/worker.json"; then break; fi
  sleep 1
done
grep -q '"result":"ok"' "$SEO_OPERATIONS_DIR/worker.json" || { tail -25 "$work/worker.log"; exit 1; }
kill "$scheduler"
wait "$scheduler"
scheduler=
node "$deploy/test-publication.mjs"
umask 077
printf 'DATABASE_URL=%s\n' "$DATABASE_URL" > "$work/api.env"
python3 "$deploy/backup-database.py" --env-file "$work/api.env" --output "$BLOG_BACKUP_OUTPUT"
# Recheck from the supervisor after the direct CLI rollback.
node "$work/start-seo-refresh.mjs" >> "$work/worker.log" 2>&1 &
scheduler=$!
revision=$(seo-refresh --status | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).revision')
for i in {1..35}; do
  if grep -qs "\"currentRevision\":\"$revision\"" "$SEO_OPERATIONS_DIR/worker.json" && grep -qs '"phase":"idle"' "$SEO_OPERATIONS_DIR/worker.json"; then break; fi
  sleep 1
done
grep -q "\"currentRevision\":\"$revision\"" "$SEO_OPERATIONS_DIR/worker.json"
seo-refresh --status | node "$deploy/check-site.mjs" --verify

# Restore only into a freshly created sibling database in this disposable cluster.
python3 - "$BLOG_BACKUP_OUTPUT" <<'PY'
import os, pathlib, subprocess, sys, time, urllib.parse
source = urllib.parse.urlsplit(os.environ['TEST_DATABASE_URL'])
db = source.path[1:]
target = db + '_restore'
env = dict(os.environ, PGHOST=source.hostname, PGPORT=str(source.port), PGUSER=source.username,
           PGPASSWORD=source.password, PGSSLMODE='disable')
dump, = pathlib.Path(sys.argv[1]).glob('*.dump')
start = time.monotonic()
subprocess.run(['createdb',target],env=env,check=True)
subprocess.run(['pg_restore','--exit-on-error','-d',target,str(dump)],env=env,check=True)
sql = """select version,dirty,(select count(*) from admin_users),
(select count(*) from posts),(select count(*) from posts where status='published'),
(select count(*) from music_items),(select count(*) from source_items where active)
from schema_migrations"""
def counts(name):
    return subprocess.check_output(['psql','-XAt','-d',name,'-c',sql],env=env,text=True).strip()
restored = counts(target)
if restored != counts(db) or not restored.startswith('8|f|1|1|0|'):
    raise RuntimeError('Restored database mismatch')
print('Restored', restored, 'from',dump.name,'in',round(time.monotonic()-start,2),'s')
PY
