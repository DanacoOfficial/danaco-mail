#!/bin/bash
# Wdrożenie webmaila na produkcję (danaco-kvm-gra2 → kontener danaco-mail-kvm) z podanego commita (domyślnie origin/main).
# Użycie: deploy/rollout/run.sh [commit]      (z klonu repozytorium na danaco-nexus; wymaga ssh danaco-kvm-gra2 z sudo)
# Wdrożenie jest pod blokadą /run/danaco-mail-wdrozenie.lock (wspólną dla wszystkich agentów i sesji).
# Zawartość i kolejność kroków: deploy/rollout/remote.sh.
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
SHA=$(git -C "$REPO" rev-parse "${1:-origin/main}")
{
  echo "SHA=$SHA"
  echo "cat > /run/danaco-mail-rollout.b64 <<'PAYLOAD'"
  git -C "$REPO" archive --format=tar "$SHA" \
    apps/mail/group/server/src apps/mail/group/server/scripts apps/mail/group/server/package.json apps/mail/group/server/pnpm-lock.yaml apps/mail/group/server/tsconfig.json \
    apps/mail/group/web apps/mail/group/package.json \
    apps/mail/core/server/src apps/mail/core/server/package.json apps/mail/core/server/pnpm-lock.yaml apps/mail/core/server/tsconfig.json \
    apps/mail/core/web apps/mail/core/package.json deploy | base64 -w0
  echo
  echo PAYLOAD
  cat "$REPO/deploy/rollout/remote.sh"
} | ssh -o BatchMode=yes -T danaco-kvm-gra2 'sudo flock -w 1800 /run/danaco-mail-wdrozenie.lock bash -s'
