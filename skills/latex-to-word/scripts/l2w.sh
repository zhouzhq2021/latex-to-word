#!/usr/bin/env bash
# Run the latex-to-word CLI: the checkout's own CLI when this skill lives in
# the repository, else the installed command, else npx (downloads on demand).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
if [ -f "$here/../../bin/cli.mjs" ]; then
  exec node "$here/../../bin/cli.mjs" "$@"
fi
if command -v latex-to-word >/dev/null 2>&1; then
  exec latex-to-word "$@"
fi
exec npx -y latex-to-word "$@"
