#!/bin/sh
set -e

LOCK_HASH_FILE=node_modules/.mmotd-lock-hash
CURRENT="$(sha256sum package-lock.json | awk '{print $1}')"

need_install=0
if [ ! -x node_modules/.bin/vite ]; then
  need_install=1
elif [ ! -d node_modules/@tailwindcss/vite ]; then
  need_install=1
elif [ ! -f "$LOCK_HASH_FILE" ] || [ "$(cat "$LOCK_HASH_FILE")" != "$CURRENT" ]; then
  need_install=1
fi

if [ "$need_install" -eq 1 ]; then
  echo "Installing npm dependencies…"
  npm ci
  echo "$CURRENT" > "$LOCK_HASH_FILE"
fi

exec "$@"
