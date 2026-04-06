#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# Docker CLI не всегда в PATH (например, Desktop установлен, но «Install CLI» не жали).
docker_bin() {
  if command -v docker >/dev/null 2>&1; then
    command -v docker
    return 0
  fi
  local mac="/Applications/Docker.app/Contents/Resources/bin/docker"
  if [[ -x "$mac" ]]; then
    echo "$mac"
    return 0
  fi
  return 1
}

if ! dbin=$(docker_bin); then
  echo "Не найден Docker CLI." >&2
  echo "Варианты:" >&2
  echo "  1) Установите Docker Desktop и откройте приложение: https://docs.docker.com/desktop/install/mac-install/" >&2
  echo "  2) В этом терминале: source \"$(pwd)/path-docker-macos.sh\" затем снова ./start.sh" >&2
  echo "  3) Постоянно в ~/.zshrc: echo 'export PATH=\"/Applications/Docker.app/Contents/Resources/bin:\$PATH\"' >> ~/.zshrc && source ~/.zshrc" >&2
  exit 1
fi

export PATH="$(dirname "$dbin"):$PATH"

"$dbin" compose up -d
echo "Ожидание брокера (15 с)…"
sleep 15
"$dbin" compose exec -T broker /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 \
  --create \
  --topic events-topic \
  --if-not-exists \
  --partitions 1 \
  --replication-factor 1
"$dbin" compose exec -T broker /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 \
  --list
echo "Готово: localhost:9092, топик events-topic"
