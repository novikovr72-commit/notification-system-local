#!/usr/bin/env bash
# Одна запись в локальный топик event-topic (docker compose из этой папки).
# Формат value как в spl-claim: строковое поле eventAttributes с JSON внутри.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
SAMPLE="$DIR/sample-claim-sap-async-event.json"
TOPIC="${KAFKA_TOPIC:-event-topic}"
if [[ ! -f "$SAMPLE" ]]; then
  echo "Нет файла $SAMPLE" >&2
  exit 1
fi
if command -v jq >/dev/null 2>&1; then
  MSG="$(jq -c . "$SAMPLE")"
else
  MSG="$(python3 -c "import json,sys; print(json.dumps(json.load(open(sys.argv[1])), separators=(',', ':')))" "$SAMPLE")"
fi
docker compose exec -T broker /opt/kafka/bin/kafka-console-producer.sh \
  --bootstrap-server localhost:9092 \
  --topic "$TOPIC" <<< "$MSG"
echo "Отправлено в топик: $TOPIC"
