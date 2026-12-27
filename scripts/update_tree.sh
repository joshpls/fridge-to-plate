#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# Resolve project root when script is in <project_root>/scripts/
if [ -d "$SCRIPT_DIR/../server" ] || [ -d "$SCRIPT_DIR/../client" ]; then
  PROJECT_ROOT="$( cd "$SCRIPT_DIR/.." && pwd )"
else
  PROJECT_ROOT="$SCRIPT_DIR"
fi

TREE_FILE="$PROJECT_ROOT/tree.txt"

(
  cd "$PROJECT_ROOT"
  find . \
    \( -path './node_modules' -o -path '*/node_modules' -o \
       -path './.git' -o \
       -path './backups' -o \
       -path './client/dist' -o \
       -path './server/public' -o \
       -path './server/dist' \) -prune -o \
    -print \
    | sort \
    | sed 's|^\./||' \
    | awk '
      NR == 1 { next }
      {
        path = $0
        n = split(path, parts, "/")
        indent = ""
        for (i = 1; i < n - 1; i++) {
          indent = indent "│   "
        }
        if (n > 1) {
          indent = indent "├── "
        }
        print indent parts[n]
      }
    '
) > "$TREE_FILE"

echo "Updated $TREE_FILE"
