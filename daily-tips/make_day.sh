#!/usr/bin/env bash
# Render all tips for one day: ./make_day.sh 2  -> output/day2/tip-*.mp4
set -euo pipefail
cd "$(dirname "$0")"
DAY="${1:?usage: make_day.sh <day>}"
mkdir -p "output/day$DAY"
IDS=$(python3 -c "import json;print(' '.join(t['id'] for t in json.load(open('tips.json'))['tips'] if t['day']==$DAY))")
[ -n "$IDS" ] || { echo "No tips for day $DAY in tips.json"; exit 1; }
pids=()
for id in $IDS; do
  python3 make_tip.py "$id" "output/day$DAY/tip-$id.mp4" > "output/day$DAY/$id.log" 2>&1 & pids+=($!)
done
fail=0; for p in "${pids[@]}"; do wait "$p" || fail=1; done
cat output/day$DAY/*.log; rm -f output/day$DAY/*.log
exit $fail
