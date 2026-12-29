#!/usr/bin/env bash
# Runs conclave.sh against a fake `opencode`, so it needs no models and costs nothing.
set -u
script="$(cd "$(dirname "$0")/.." && pwd)/skill/scripts/conclave.sh"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir "$work/bin"
cat > "$work/bin/opencode" <<'EOF'
#!/usr/bin/env bash
while [ $# -gt 0 ]; do case "$1" in -m) model=$2; shift ;; --title) title=$2; shift ;; esac; shift; done
prompt=$(cat)
case "$model" in
  */broken) echo "Error: no credits left. Go to example.com to buy more." >&2; exit 1 ;;
  */slow) echo $$ >> "$SLOW_PIDS"; exec sleep 30 ;;
  */search) echo "answer without search"; echo "Error: Cancelled a request for input this run cannot answer: Web search" >&2; exit 1 ;;
esac
if [ "$model" = x/untitled ]; then printf 'Run this first, an advisor a day:\n```sh\n# a comment\nls\n```\n'; exit; fi
if [ "$title" = "conclave: judge" ]; then printf '%s' "$prompt" > "$JUDGE_SAW"; printf "Let me check.\n# Judged\nAdvisor B was right\n"; else echo "answer from $model"; fi
EOF
chmod +x "$work/bin/opencode"
export PATH="$work/bin:$PATH" CONCLAVE_CONF="$work/new/conclave.conf" XDG_STATE_HOME="$work/state" JUDGE_SAW="$work/judge" SLOW_PIDS="$work/slow" TMPDIR="$work"
export OPENCODE_SESSION_ID=ses_test
echo "Tabs or spaces?" > "$work/brief.md"

failed=0
check() { # name, command...
  local name=$1; shift
  if "$@" > /dev/null 2>&1; then echo "ok    $name"; else echo "FAIL  $name"; failed=1; fi
}
has() { grep -qF -- "$2" <<< "$1"; }
lacks() { ! has "$@"; }
lineup() { mkdir -p "$work/new"; printf '%s\n' "$@" > "$CONCLAVE_CONF"; }

out=$(bash "$script" "$work/brief.md" 2>&1); code=$?
check "asks for setup when there is no config" test $code -eq 2
check "names the setup command" has "$out" "/conclave-setup"

out=$(bash "$script" --setup x/judge x/one x/broken 2>&1); code=$?
check "setup fails if a model fails" test $code -eq 1
check "setup says why" has "$out" "no credits left"
check "setup saves nothing after a failure" test ! -e "$CONCLAVE_CONF"

out=$(bash "$script" --setup x/one x/one x/two#medium 2>&1); code=$?
check "setup saves a working lineup" grep -qx "advisor x/two#medium" "$CONCLAVE_CONF"
check "setup tests a judge who is also an advisor once" test "$(grep -c '^ok .*x/one$' <<< "$out")" -eq 1

lineup "advisor x/one" "advisor x/two" "judge x/judge"
out=$(bash "$script" "$work/brief.md" 2>&1); code=$?
check "returns the judge's answer" has "$out" "# Judged"
check "reports the time" has "$out" "Conclave · 2 of 2 advisors · 0m 0"
check "marks where the answer ends" has "$out" "End of conclave"
check "drops chatter before the title" lacks "$out" "Let me check"
check "shows model names, not letters" has "$out" "two was right"
check "judge gets the brief" grep -qF "Tabs or spaces?" "$JUDGE_SAW"
check "judge gets every answer" grep -qF "answer from x/two" "$JUDGE_SAW"
check "judge gets letters for names" grep -qF '<advisor id="B">' "$JUDGE_SAW"
check "keeps the last conclave for the live view" test -e "$work/state/opencode/conclave/ses_test.last"
check "removes the running status" test "$(ls "$work/state/opencode/conclave" | wc -l)" -eq 1

lineup "advisor x/one" "advisor x/broken" "judge x/judge"
out=$(bash "$script" "$work/brief.md" 2>&1); code=$?
check "carries on when an advisor fails" test $code -eq 0
check "names the failed advisor" has "$out" "x/broken FAILED (Error: no credits left"
check "warns when only one advisor answered" has "$out" "Only one advisor answered"
check "tells the user who did not answer" has "$out" "*broken did not answer: no credits left*"

lineup "advisor x/one" "advisor x/slow" "judge x/judge" "timeout 2"
out=$(bash "$script" "$work/brief.md" 2>&1)
check "stops an advisor that takes too long" has "$out" "x/slow FAILED (timed out after 2s"

lineup "advisor x/one" "advisor x/two" "judge x/broken"
out=$(bash "$script" "$work/brief.md" 2>&1); code=$?
check "fails when the judge fails" test $code -eq 1
check "points to the answers when the judge fails" has "$out" "Full answers:"

lineup "advisor x/broken" "advisor x/broken" "judge x/judge"
out=$(bash "$script" "$work/brief.md" 2>&1); code=$?
check "fails when nobody answers" test $code -eq 1

lineup "advisor x/slow" "advisor x/slow" "judge x/judge"
bash "$script" "$work/brief.md" > /dev/null 2>&1 & pid=$!
sleep 1; kill -TERM $pid; wait $pid; code=$?
check "stops cleanly when cancelled" test $code -eq 143
gone() { local pid; for pid in $(cat "$SLOW_PIDS"); do ! kill -0 "$pid" 2>/dev/null || return 1; done; }
check "had models to stop" test -s "$SLOW_PIDS"
check "leaves no models running" gone

lineup "advisor x/one" "advisor x/search" "judge x/judge"
out=$(bash "$script" "$work/brief.md" 2>&1)
check "keeps an answer when only web search was refused" has "$out" "2 of 2 advisors"

lineup "advisor x/one" "advisor x/two" "judge x/untitled"
out=$(bash "$script" "$work/brief.md" 2>&1)
check "keeps an answer without a title whole" has "$out" "Run this first"
check "leaves ordinary words alone" has "$out" "an advisor a day"

new=$(bash "$script" --new)
check "makes a folder for the brief" test -d "$new"
check "puts it where advisors may read" has "$new" "$(cd "$work" && pwd -P)/opencode/conclave-"
check "cleans up after setup" test -z "$(ls -d "$work"/conclave.*/0.md 2>/dev/null)"
exit $failed
