#!/bin/sh
# The curl half of the ship gate (docs/DEPLOY.md, "After every deploy"). Owner: deploy prep. Read-only: GET, OPTIONS and
# one ping. No key, no admin token. Exit 1 if any FAIL.
#   STUDIO_URL=https://... PAGES_URL=https://... DATA_API_URL=https://... PUBLISHABLE_KEY=... [BAKED_SLUG=...] sh docs/ship-gate.sh
# Locally against the production builds: PORT=4700 node e2e/serve-prod.mjs --build, then
#   STUDIO_URL=http://localhost:4700 PAGES_URL=http://localhost:4800 DATA_API_URL=http://127.0.0.1:4800 PUBLISHABLE_KEY=hpk_v1.local
set -u
: "${STUDIO_URL:?}" "${PAGES_URL:?}" "${DATA_API_URL:?}" "${PUBLISHABLE_KEY:?}"
S=${STUDIO_URL%/} P=${PAGES_URL%/} A=${DATA_API_URL%/}
API_ORIGIN=$(printf %s "$A" | sed -E 's#^(https?://[^/]+).*#\1#')
fails=0
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT

ok() { echo "PASS $1"; }
no() { echo "FAIL $1"; fails=$((fails + 1)); }
# get <url>: body in $T/b, headers in $T/h, status in $code
get() { code=$(curl -s -o "$T/b" -D "$T/h" -w '%{http_code}' --max-time 30 "$1"); }
# meta: the page's CSP meta content with the HTML entities for quotes decoded
meta() { grep -o 'http-equiv="Content-Security-Policy" content="[^"]*"' "$T/b" | sed -e "s/&#x27;/'/g" -e "s/&#39;/'/g"; }
hdr() { grep -i "^$1:" "$T/h" | head -1 | cut -d: -f2- | tr -d '\r'; }
has() { grep -q -- "$1" "$T/b"; }

for path in / /examples/ /calibration/ /about/ /privacy/ /studio/ /runs/; do
  get "$S$path"
  if [ "$code" = 200 ] && has '<h1'; then ok "studio $path 200 with an <h1>"; else no "studio $path answered $code or has no <h1>"; fi
done
get "$S/about/"
has 'IdeaStress' && has 'Lumina' && ok "studio /about/ lists the neighbours" || no "studio /about/ misses neighbours (amendment 12)"

get "$S/"
hdr content-security-policy | grep -q "frame-ancestors 'none'" && ok "studio CSP header has frame-ancestors 'none'" || no "studio CSP header missing (host headers, DEPLOY.md)"
[ "$(hdr referrer-policy | tr -d ' ')" = no-referrer ] && ok "studio Referrer-Policy no-referrer" || no "studio Referrer-Policy header missing"
meta | grep -q "connect-src 'self' https://api.anthropic.com $API_ORIGIN;" && ok "studio meta CSP connects only to self, Anthropic and $API_ORIGIN" || no "studio meta CSP connect-src is not 'self' https://api.anthropic.com $API_ORIGIN (build env?)"
ex=$(grep -o 'href="/examples/[a-z0-9-]*/"' "$T/b" | head -1 | cut -d'"' -f2)
if [ -n "$ex" ]; then get "$S$ex"; [ "$code" = 200 ] && has '<h1' && ok "example $ex reads as HTML" || no "example $ex answered $code"; else no "home page links no example run"; fi
get "$S/no-such-page-$$/"
[ "$code" = 404 ] && ok "studio unknown path 404" || no "studio unknown path answered $code"

get "$P/p/ship-gate-$$/"
case $code in
  200) ok "pages /p/<slug>/ 200 (rewrite)" ;;
  404) has 'id="root"' && echo "WARN pages /p/<slug>/ falls back to 404.html (works in a browser, status 404): add the rewrite" || no "pages /p/<slug>/ 404 without the app" ;;
  *) no "pages /p/<slug>/ answered $code" ;;
esac
[ "$(hdr x-robots-tag | tr -d ' ')" = noindex ] && ok "pages X-Robots-Tag noindex" || no "pages X-Robots-Tag header missing"
hdr content-security-policy | grep -q "frame-ancestors 'none'" && ok "pages CSP header has frame-ancestors 'none'" || no "pages CSP header missing"
has 'name="robots" content="noindex"' && ok "pages meta robots noindex" || no "pages meta robots missing"
meta | grep -q "connect-src 'self' $API_ORIGIN;" && ok "pages meta CSP connects only to self and $API_ORIGIN" || no "pages meta CSP connect-src wrong (build env?)"
grep -q 'api.anthropic.com' "$T/b" && no "pages HTML names api.anthropic.com" || ok "pages HTML never names api.anthropic.com"
for path in /stats/ /admin/; do get "$P$path"; [ "$code" = 200 ] && ok "pages $path 200" || no "pages $path answered $code"; done
if [ -n "${BAKED_SLUG:-}" ]; then
  get "$P/p/$BAKED_SLUG/"
  [ "$code" = 200 ] && has 'Test ended' && has 'What real visitors did' && ! grep -qi '<script' "$T/b" && ok "baked p/$BAKED_SLUG/ is static text" || no "baked p/$BAKED_SLUG/ missing, scripted or answered $code"
fi

body=$(curl -s --max-time 60 -X POST "$A/rest/rpc/ping" -H "apikey: $PUBLISHABLE_KEY" -H 'content-type: application/json' -d '{}')
printf %s "$body" | grep -q '"ok": *true' && ok "Data API ping" || no "Data API ping answered: $(printf %s "$body" | head -c 200)"
for origin in "$(printf %s "$S" | sed -E 's#^(https?://[^/]+).*#\1#')" "$(printf %s "$P" | sed -E 's#^(https?://[^/]+).*#\1#')"; do
  curl -s -o /dev/null -D "$T/h" --max-time 30 -X OPTIONS "$A/rest/rpc/ping" -H "Origin: $origin" -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: apikey, content-type'
  [ "$(hdr access-control-allow-origin | tr -d ' ')" = "$origin" ] || [ "$(hdr access-control-allow-origin | tr -d ' ')" = '*' ] && ok "Data API allows $origin" || no "Data API CORS refuses $origin (trustedOrigins)"
done
curl -s -o /dev/null -D "$T/h" --max-time 30 -X OPTIONS "$A/rest/rpc/ping" -H 'Origin: https://not-ours.example' -H 'Access-Control-Request-Method: POST'
[ "$(hdr access-control-allow-origin | tr -d ' ')" = 'https://not-ours.example' ] && echo "WARN Data API echoes any origin (trustedOrigins not applied?)" || ok "Data API does not echo a foreign origin"

echo "$fails failure(s)"
[ "$fails" = 0 ]
