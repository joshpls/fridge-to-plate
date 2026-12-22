#!/usr/bin/env bash
set -euo pipefail

OUTPUT_FILE="${1:-client_ts_dump.txt}"

find client/src -type f -name '*.ts*' -print0 | sort -z | while IFS= read -r -d '' file; do
  printf '================================================================================\nFILE: %s\n================================================================================\n' "$file"
  cat "$file"
  printf '\n\n'
done > "$OUTPUT_FILE"

echo "Dumped all .ts files into $OUTPUT_FILE"
