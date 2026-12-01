# Sourced by scripts/start.sh and scripts/ship-app.sh: is the INSTALLED rKeyChat running, and which processes is it?
#
# It is found by its EXECUTABLE, never by searching command lines. `pgrep -f '…rKeyChat.app/Contents/MacOS/rKeyChat'`
# also finds every process that merely NAMES that path in its arguments: an agent's shell waiting on the start, an
# editor, a grep. On 2026-12-01 the first real-data start from the Beta icon found the agent's own command that way,
# told an app that was not running to quit (the sentence that STARTS it), waited 30 s and gave up; `pkill -f` on the
# same words in the ship would have killed that shell (lesson a-process-is-found-by-its-executable).
# The helpers ("rKeyChat Helper…") and the test build (…/rKeyChat Beta.app/Contents/MacOS/Electron) are not it.
installed_rkeychat_pids() {
  local all
  all="$(ps -axo pid=,comm= 2>/dev/null || true)"
  awk '{ pid = $1; sub(/^[ ]*[0-9]+[ ]+/, ""); if ($0 ~ /\/rKeyChat\.app\/Contents\/MacOS\/rKeyChat$/) print pid }' <<<"$all"
}
installed_rkeychat_running() { [ -n "$(installed_rkeychat_pids)" ]; }
