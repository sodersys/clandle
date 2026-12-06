#!/usr/bin/env bash
# Build the image, copy it to the Sataria box, restart the service.
# Tunnel route (Zero Trust dashboard): clandle.men -> http://clandle:8030.
set -euo pipefail
cd "$(dirname "$0")/.."

HOST="${DEPLOY_HOST:-sataria}"
STACK="${DEPLOY_STACK:-~/sataria}"
IMAGE="ghcr.io/sodersys/clandle:local"

echo "→ building image"
docker build --platform linux/amd64 -t "$IMAGE" .

echo "→ uploading image"
docker save "$IMAGE" | gzip | ssh "$HOST" 'gunzip | docker load'

echo "→ restarting"
ssh "$HOST" "mkdir -p $STACK/data/clandle && cd $STACK && docker compose up -d clandle"
echo "✔ deployed"
