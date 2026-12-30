#!/bin/bash
# The full race, in parts of a few minutes. Interrupted, it goes on after the same command: finished parts are skipped.
#   ./series.sh                    everything that is not there yet (about 5 hours)
#   ./series.sh --plan             only the list of the parts and what is already there
#   ./series.sh --limit 20         at most that many parts and stop
#   ./series.sh --part 2/4         every fourth part, from the second (for separate evenings)
#   ./series.sh --table            only the table of what is already there
#   --rounds 5  --browsers chrome,firefox  --density 1,2  --scenes "character,crowd large" (a comma: together in one part)  --start "character,still" (or "")
#   --who a,b (such parts have names of their own, so they do not count as done in a run with other contestants)  --to DIRECTORY
# A broken part is not lost either: its file stays (*.unfinished.json) and goes on from the next visit.
# Result: TO/race.json (all the visits) and TO/race.txt (the tables), refreshed after every part; raw parts in TO/parts. TO is results/latest by default.
# The pages are built once, at the beginning, to TO/public, so the whole series runs on one version of the engine. A new version needs a new directory
# or --fresh (the old one stays next to it, with a date).
cd "$(dirname "$0")" || exit 1
TO=results/latest; ROUNDS=5; BROWSERS="chrome firefox"; DENSITIES="1 2"; SCENES="character,crowd,large still,line morph,parallax"; START="character,still"; WHO=; PART=1/1; LIMIT=100000; PLAN=; TABLE=; FRESH=
while [ $# -gt 0 ]; do case $1 in
  --rounds) ROUNDS=$2; shift;; --browsers) BROWSERS=${2//,/ }; shift;; --density) DENSITIES=${2//,/ }; shift;; --scenes) SCENES=$2; shift;; --start) START=$2; shift;; --who) WHO=$2; shift;;
  --to) TO=$2; shift;; --part) PART=$2; shift;; --limit) LIMIT=$2; shift;; --plan) PLAN=1;; --table) TABLE=1;; --fresh) FRESH=1;; *) echo "Unknown option: $1"; exit 2;; esac; shift; done
[ -n "$FRESH" ] && [ -d "$TO" ] && mv "$TO" "${TO%/}-$(date +%m%d-%H%M%S)"
mkdir -p "$TO/parts" || exit 1
TO=$(cd "$TO" && pwd); RAW=$TO/parts
finished() { find "$RAW" -maxdepth 1 -name 'r*.json' ! -name '*.unfinished.json' | sort; }
table() { [ -n "$(finished)" ] || { echo "nothing yet"; return; }; { echo "Engine: $(cat "$TO/public/engine.txt")"; finished | tr '\n' '\0' | xargs -0 node summary.mjs --join "$TO/race.json.$$"; } > "$TO/race.txt.$$" && mv "$TO/race.json.$$" "$TO/race.json" && mv "$TO/race.txt.$$" "$TO/race.txt"; }
[ -n "$TABLE" ] && { table; cat "$TO/race.txt" 2>/dev/null; exit; }

# First the whole round 1, then the whole round 2…: the repetitions are spread over time, and after an interruption there is a complete set with fewer rounds.
PARTS=(); BY=${WHO:+@$WHO}
for ((r = 1; r <= ROUNDS; r++)); do for sc in $SCENES; do for d in $DENSITIES; do for b in $BROWSERS; do PARTS+=("r$r-$b-${d}x-$sc$BY"); done; done; done
  for sc in $START; do for b in $BROWSERS; do PARTS+=("r$r-$b-1x-start_$sc$BY"); done; done; done
count() { n=0; for p in "${PARTS[@]}"; do [ -f "$RAW/$p.json" ] && n=$((n + 1)); done; echo "$n of ${#PARTS[@]}"; }
if [ -n "$PLAN" ]; then for p in "${PARTS[@]}"; do if [ -f "$RAW/$p.json" ]; then echo "done  $p"; else echo "      $p"; fi; done; echo "finished $(count)"; exit; fi

export BENCH_PAGES="$TO/public"
if [ ! -s "$BENCH_PAGES/engine.txt" ]; then node build.mjs || exit 1; fi
echo "Engine: $(cat "$BENCH_PAGES/engine.txt")"
pmset -g 2>/dev/null | grep -q 'lowpowermode *1' && echo "NOTE: low power mode is on, milliseconds and the start will come out worse than usual"
echo "Load of the computer: $(sysctl -n vm.loadavg)   (above about 4 trust only the instructions, not the milliseconds)"
caffeinate -i -w $$ & # the computer will not fall asleep while this script works

MINE=; trap '[ -n "$MINE" ] && rm -rf "$MINE"' EXIT; trap 'exit 130' INT TERM
number=0; made=0; failed=0; began=$SECONDS
for p in "${PARTS[@]}"; do
  number=$((number + 1)); [ $(((number - 1) % ${PART#*/})) -eq $((${PART%/*} - 1)) ] || continue
  [ -f "$RAW/$p.json" ] && continue
  [ $made -ge "$LIMIT" ] && break
  # Whoever creates the directory first does this part. After a killed script the directory stays, so check whether its process is alive.
  if ! mkdir "$RAW/$p.running" 2>/dev/null; then pid=$(cat "$RAW/$p.running/pid" 2>/dev/null); { [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; } && continue; fi
  MINE="$RAW/$p.running"; echo $$ > "$MINE/pid"
  IFS=- read -r r b d sc <<< "${p%"$BY"}"; args=("$b" --density "${d%x}" --first-round "${r#r}" --seed "$number" --out "$RAW/$p.unfinished.json" --scenes "${sc#start_}"); [ -n "$WHO" ] && args+=(--who "$WHO"); [[ $sc == start_* ]] && args+=(--start)
  echo "== $p ($number of ${#PARTS[@]}), $(date +%H:%M:%S)"; t0=$SECONDS
  good=; for try in 1 2; do node measure.mjs "${args[@]}"; code=$?; [ $code -eq 0 ] && { good=1; break; }; [ $code -eq 2 ] && exit 2; echo "   interrupted, try $try"; done # 2: a wrong name or not a Mac, so another try would not help
  if [ -n "$good" ] && [ -s "$RAW/$p.unfinished.json" ]; then mv "$RAW/$p.unfinished.json" "$RAW/$p.json"; made=$((made + 1)); table; echo "   $((SECONDS - t0)) s"; else failed=$((failed + 1)); echo "   PART $p FAILED, the next run will continue it"; fi
  rm -rf "$MINE"; MINE=
done
echo "This time: $made parts in $((SECONDS - began)) s, failed $failed. Finished $(count). Table: $TO/race.txt"
[ $failed -eq 0 ]
