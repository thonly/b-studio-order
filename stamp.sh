#!/usr/bin/env bash
#
# Keeps one copy of each day's list, with timestamps made by others. Run several times a day by this repository's own workflow.
#
#   1. Fetches tomorrow's list from thonly.com, as anyone can, and keeps its exact bytes: days/<year>/<day>.json.
#   2. Has three timestamp authorities sign it (RFC 3161) and OpenTimestamps commit it to Bitcoin.
#   3. On every later run before the day's number exists, fetches the list again. A list that CHANGED is an error, and the first
#      copy stays.
#   4. Completes the Bitcoin proofs that have confirmed.
#
# Nothing is added for a day once its number is out: a timestamp made after the number shows nothing about the list.
set -euo pipefail
cd "$(dirname "$0")"
BASE="${BASE:-https://thonly.com}"
NOW="${NOW:-$(date -u +%s)}"                       # tests set it
at() { date -u -d "@$1" "+$2" 2>/dev/null || date -u -r "$1" "+$2"; }
DAY="$(at $((NOW + 86400)) %Y-%m-%d)"
F="days/${DAY%%-*}/$DAY.json"
say() { echo "$*"; if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- $*" >> "$GITHUB_STEP_SUMMARY"; fi; }
fail=0

TSAS="aped-gr|https://timestamp.aped.gov.gr/qtss
accv-es|http://tss.accv.es:8318/tsa
freetsa-de|https://freetsa.org/tsr"

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
code="$(curl -sS -o "$T/list" -w '%{http_code}' --max-time 30 --retry 3 "$BASE/data/day/$DAY.json" || echo 000)"
if [ "$code" = 200 ]; then
    # Tomorrow's list, with no number and no order in it: its number does not exist yet.
    if ! jq -e --arg d "$DAY" '.format == "b-studio/day/v1" and .roster.day == $d and (has("order") or has("randomness") | not)' "$T/list" >/dev/null; then
        say "$DAY: what was served is not an undrawn list for that day; nothing was kept"; fail=1
    elif [ ! -f "$F" ]; then
        mkdir -p "$(dirname "$F")"; cp "$T/list" "$F"; say "$DAY: kept, SHA-256 $(openssl dgst -sha256 -r "$F" | cut -d' ' -f1)"
    elif ! cmp -s "$T/list" "$F"; then
        say "$DAY: THE LIST CHANGED after it was published. The first copy stays."; fail=1
    fi
elif [ "$code" = 404 ]; then
    if [ "$(at "$NOW" %H)" -ge 13 ]; then say "$DAY: no list at $(at "$NOW" %H:%M) UTC, though one is due from 12:00"; fail=1; else say "$DAY: no list yet"; fi
else say "$DAY: thonly.com answered $code"; fail=1; fi

if [ -f "$F" ]; then
    signed=0
    while IFS='|' read -r name url; do
        out="$F.$name.tsr"
        if [ ! -f "$out" ]; then
            openssl ts -query -data "$F" -sha256 -cert -out "$T/q" 2>/dev/null
            if curl -sS -o "$T/r" --max-time 45 --fail -H 'Content-Type: application/timestamp-query' --data-binary "@$T/q" "$url" 2>/dev/null \
               && openssl ts -verify -data "$F" -in "$T/r" -CAfile "ca/$name.pem" >/dev/null 2>&1; then
                cp "$T/r" "$out"; say "$DAY: signed by $name, $(openssl ts -reply -in "$out" -text 2>/dev/null | sed -n 's/^Time stamp: //p')"
            else say "$DAY: $name could not be reached, or its answer did not check; tried again on the next run"; fi
        fi
        if [ -f "$out" ]; then signed=$((signed + 1)); fi
    done <<< "$TSAS"
    if [ "$signed" = 0 ]; then fail=1; fi
    if [ ! -f "$F.ots" ]; then ots stamp "$F" >/dev/null 2>&1 && say "$DAY: sent to Bitcoin (a few hours)" || { say "$DAY: OpenTimestamps could not be reached"; }; fi
fi

# A proof that waits on Bitcoin names a calendar; a complete one names a block. One file at a time: `ots upgrade` stops at the first still waiting.
find days -name '*.bak' -delete
for p in $(find days -name '*.ots' | sort | tail -n 30); do
    if ! ots info "$p" 2>/dev/null | grep -q BitcoinBlockHeaderAttestation; then ots upgrade "$p" >/dev/null 2>&1 && say "$(basename "$p"): confirmed by Bitcoin" || true; fi
done
find days -name '*.bak' -delete
exit "$fail"
