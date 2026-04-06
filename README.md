# notification-local (NL)

Автономный контур: конструктор/мониторинг уведомлений, приём событий по HTTP и Kafka, схема `sp_notification`.

## Состав

| Каталог | Назначение |
|--------|------------|
| `notification-local-core` | Общий backend (JDBC, Kafka profiles, constructor API, api-ingest) |
| `notification-local-event-worker` | Consumer Kafka → журнал → рантайм (подключается в монолит) |
| `notification-local` | Spring Boot монолит, порт по умолчанию **3022** |
| `notification-local-ui` | Vite/React UI (сборка вызывается из `notification-local/pom.xml`) |

Зависимостей на `notification-builder` / `employees-backend` из монорепозитория **нет** (только Maven Central).

## Требования

- JDK **21**
- Node.js **20+** и npm (для сборки UI при `mvn package`)
- PostgreSQL, Kafka — по сценарию

## Сборка из корня репозитория

```bash
mvn -q install -DskipTests
```

Артефакт: `notification-local/target/notification-local-1.0.0.jar`.

Только backend без пересборки UI:

```bash
mvn -q install -DskipTests -pl notification-local -am -DskipUiBuild=true
```

## Запуск

Из каталога `notification-local`:

```bash
java -jar target/notification-local-1.0.0.jar
```

Переменные и `application.yml` — как в модуле (порт `NOTIFICATION_LOCAL_PORT`, JDBC и т.д.).

## Отделение от монорепозитория Cursor

Из корня монорепозитория, где лежит этот каталог `tools/notification-local-standalone/`:

```bash
./tools/notification-local-standalone/export.sh /путь/к/новому/клону-nl
cd /путь/к/новому/клону-nl
git init
git add .
git commit -m "Initial import: notification-local standalone"
```

Дальше создайте пустой репозиторий на сервере и `git remote add origin …`, `git push`.

Скрипт копирует только исходники (без `target/`, без `node_modules/`). Файлы `pom.xml`, `.gitignore`, `README.md` в корень выгрузки кладутся из `tools/notification-local-standalone/`.
