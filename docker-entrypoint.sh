#!/bin/sh
set -eu

DATA_DIR="${LUMINA_DATA_DIR:-/app/data}"
SEED_DIR="/app/data-seed"

mkdir -p "$DATA_DIR"

if [ -d "$SEED_DIR" ]; then
  for seed in "$SEED_DIR"/*.sample.json; do
    [ -e "$seed" ] || continue
    base="$(basename "$seed")"
    if [ ! -e "$DATA_DIR/$base" ]; then
      cp "$seed" "$DATA_DIR/$base"
    fi
  done
fi

exec "$@"
