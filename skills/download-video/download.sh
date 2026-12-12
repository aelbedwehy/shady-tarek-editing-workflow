#!/usr/bin/env bash
# Compatibility entry point for older project instructions.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
exec bash "$root/setup.sh" --run download-video "$@"
