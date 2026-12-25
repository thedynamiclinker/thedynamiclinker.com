#!/usr/bin/env bash
# Rendezvous between two still-running simulator jobs in the same workflow attempt.
set -euo pipefail
event=${1:?Pass the event name}
peer=${2:?Pass the other job name}
name="touchris-${GITHUB_RUN_ATTEMPT}-$event"
repo="repos/$GITHUB_REPOSITORY"
dir="$RUNNER_TEMP/touchris-exchange/$event"
mkdir -p "$dir"
for attempt in $(seq 1 160); do
  id=$(gh api "$repo/actions/runs/$GITHUB_RUN_ID/artifacts?name=$name" --jq '.artifacts[] | select(.expired == false) | .id' | head -1)
  if [[ "$id" =~ ^[0-9]+$ ]]; then
    gh api "$repo/actions/artifacts/$id/zip" >"$dir/signal.zip"
    unzip -p "$dir/signal.zip" message.txt >"$dir/message.txt"
    cat "$dir/message.txt"
    exit 0
  fi
  if (( attempt % 5 == 0 )); then
    status=$(gh api "$repo/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT/jobs" \
      --jq ".jobs[] | select(.name == \"$peer\") | .conclusion // empty")
    if [[ -n "$status" && "$status" != success ]]; then
      echo "$peer finished with $status before $event." >&2
      exit 1
    fi
  fi
  sleep 3
done
echo "Timed out waiting for $event from $peer." >&2
exit 1
