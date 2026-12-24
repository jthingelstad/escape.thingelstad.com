#!/usr/bin/env bash
# Publish what is in the Grist document: sync, test, build, commit "Update room data.", push, wait
# for the deploy, and check the live site. When nothing changed in Grist it stops after the sync.
#
# The otto-ops job publish-escaping-things runs this when someone starts it in Dagu. It works in a
# throwaway worktree of origin/main, so an edit in progress in this checkout is neither used nor
# touched. The Grist key is read from this checkout's .env.
#
#   scripts/publish.sh            publish
#   scripts/publish.sh --check    stop before the commit, and say what would be published
set -euo pipefail

site="https://escape.thingelstad.com"
github="jthingelstad/escape.thingelstad.com"
data=(src/_data/airtable src/_data/roomRouteAliases.json src/images/rooms)

fail() { echo "Error: $*" >&2; exit 1; }

# shellcheck disable=SC2329  # the trap in main runs it
clean_up() {
    cd "$repo"
    git worktree remove --force "$work/site" 2>/dev/null || true
    rm -rf "$work"
    git worktree prune
}

# In a function, so bash has read all of it before the pull at the end can change this file.
main() {
    local check="${1:-}"
    [[ -z "$check" || "$check" == "--check" ]] || fail "unknown option $check"
    repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
    export PATH="/opt/homebrew/opt/node@24/bin:$PATH"
    [[ "$(node --version)" == v24.* ]] || fail "this needs Node 24, not $(node --version)"
    [[ -f "$repo/.env" ]] || fail "$repo/.env is missing, so there is no Grist key"

    work="$(mktemp -d "${TMPDIR:-/tmp}/publish-escaping-things.XXXXXX")"
    trap clean_up EXIT
    git -C "$repo" fetch --quiet origin main
    git -C "$repo" worktree add --quiet --detach "$work/site" origin/main
    cd "$work/site"
    ln -s "$repo/.env" .env

    echo "==> Syncing from Grist"
    npm ci --no-audit --no-fund --silent
    npm run --silent sync
    git add -- "${data[@]}"
    # Every sync stamps syncedAt, which is not a change.
    if [[ -z "$(git diff --cached -I '"syncedAt":' -- "${data[@]}")" ]]; then
        echo "Nothing has changed in Grist since the last publish."
        return
    fi
    git diff --cached --stat -I '"syncedAt":' -- "${data[@]}"

    echo "==> Testing and building"
    npm test --silent
    npm run --silent build
    npm run --silent test:e2e

    if [[ "$check" == "--check" ]]; then
        echo "Checked only: nothing was committed or published."
        return
    fi

    echo "==> Publishing"
    git commit --quiet -m "Update room data."
    git push --quiet origin HEAD:main || fail "the push was refused. If main moved, run this again."
    local sha run=""
    sha="$(git rev-parse HEAD)"
    for _ in {1..30}; do
        run="$(gh run list -R "$github" --workflow deploy.yml --commit "$sha" --json databaseId --jq '.[0].databaseId // empty')"
        [[ -n "$run" ]] && break
        sleep 10
    done
    [[ -n "$run" ]] || fail "pushed ${sha:0:7}, but no deploy started for it"
    gh run watch "$run" -R "$github" --interval 15 --exit-status >/dev/null ||
        fail "the deploy failed: https://github.com/$github/actions/runs/$run"

    # The deploy built the same commit, so the live room data must be this build's.
    curl --fail --silent --show-error --retry 5 --retry-all-errors "$site/rooms.json" --output "$work/live.json"
    cmp -s _site/rooms.json "$work/live.json" || fail "deployed, but $site/rooms.json is not what was built"
    echo "Published ${sha:0:7}: $(jq -r '"\(.counts.rooms) rooms, the newest played \(.latest_room_date)"' "$work/live.json")."

    if [[ "$(git -C "$repo" branch --show-current)" == main ]]; then
        git -C "$repo" pull --quiet --ff-only || echo "The checkout in $repo was left as it is."
    fi
}

main "$@"
exit
