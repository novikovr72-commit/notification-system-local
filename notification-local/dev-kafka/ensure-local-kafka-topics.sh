#!/usr/bin/env bash
# Создаёт топики в брокере nb-kafka (docker compose из этой папки).
# Устраняет UnknownTopicOrPartitionException, если топик ещё не создан.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
if ! docker compose ps broker --status running -q 2>/dev/null | grep -q .; then
  echo "Брокер не запущен. Выполните: cd $DIR && docker compose up -d" >&2
  exit 1
fi
BOOT="localhost:9092"
for topic in event-topic events-topic; do
  docker compose exec -T broker /opt/kafka/bin/kafka-topics.sh \
    --bootstrap-server "$BOOT" \
    --create \
    --topic "$topic" \
    --if-not-exists \
    --partitions 1 \
    --replication-factor 1
  echo "OK: $topic"
done
docker compose exec -T broker /opt/kafka/bin/kafka-topics.sh --bootstrap-server "$BOOT" --list
