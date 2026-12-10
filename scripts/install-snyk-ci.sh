#!/usr/bin/env bash
set -euo pipefail
: "$RUNNER_TEMP" "$GITHUB_PATH"
dir="$(mktemp -d "$RUNNER_TEMP/jit-snyk.XXXXXX")"
curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 \
  --output "$dir/snyk" 'https://github.com/snyk/cli/releases/download/v1.1309.1/snyk-linux'
printf '%s  %s\n' '728976a87371c5c631bd51a2d6f7d8dfcdcb59033cb020894c2ea85acb498d15' "$dir/snyk" | sha256sum -c -
chmod 0755 "$dir/snyk"
test "$("$dir/snyk" --version)" = '1.1309.1'
printf '%s\n' "$dir" >> "$GITHUB_PATH"
