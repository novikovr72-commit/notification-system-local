# Подключить CLI Docker Desktop в текущую сессию zsh/bash:
#   source "$(dirname "$0")/path-docker-macos.sh"
# или из dev-kafka:
#   source /path/to/notification-builder/dev-kafka/path-docker-macos.sh

if [[ -x "/Applications/Docker.app/Contents/Resources/bin/docker" ]]; then
  export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
else
  echo "Нет /Applications/Docker.app — установите Docker Desktop или используйте Colima (brew install colima docker)." >&2
  return 1 2>/dev/null || exit 1
fi
