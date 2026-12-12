#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
node_release=v24.23.0
runtime="${EDITING_WORKFLOW_HOME:-$HOME/Library/Application Support/Editing Workflow}"
node_bin="$runtime/node-$node_release/bin/node"
setup_start_sec="$(date +%s)"
first_arg="${1:-}"
check_only=0
tool_mode=0
bootstrap_logged=0
[[ "$first_arg" == --check ]] && check_only=1
[[ "$first_arg" == --run || "$first_arg" == --paths ]] && tool_mode=1

log_progress() {
  if [[ "$tool_mode" -eq 1 ]]; then
    printf '%s\n' "$1" >&2
  else
    printf '%s\n' "$1"
  fi
}

format_sec() {
  local s="${1:-0}"
  if (( s < 60 )); then
    printf '%ds' "$s"
  elif (( s % 60 == 0 )); then
    printf '%dm' "$((s / 60))"
  else
    printf '%dm %ds' "$((s / 60))" "$((s % 60))"
  fi
}

parse_content_length() {
  local header_file="$1"
  if [[ ! -f "$header_file" ]]; then
    echo 0
    return
  fi
  awk '
    /^HTTP\/[0-9]/ || /^http\/[0-9]/ { len = 0 }
    {
      if (tolower($1) == "content-length:") {
        val = $2
        gsub(/\r/, "", val)
        len = val + 0
      }
    }
    END { print len + 0 }
  ' "$header_file" 2>/dev/null || echo 0
}

if [[ "$(uname -s)" != Darwin ]]; then
  echo 'INCOMPLETE — use setup.ps1 on Windows. The shell installer supports macOS.' >&2
  exit 1
fi

if command -v node >/dev/null && node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 19) ? 0 : 1)'; then
  node_bin="$(command -v node)"
elif [[ ! -x "$node_bin" ]]; then
  case "$(uname -m)" in
    arm64) architecture=arm64; checksum=fceeebf57c1f4f18aa6aa92114e60e3a55fa8a31210fffac52a2886b24a957c6 ;;
    x86_64) architecture=x64; checksum=fea7684ed898b204119a840a8283e7062eb61c5a185c1965996d2ebfc36ef666 ;;
    *)
      if [[ "$check_only" -eq 1 ]]; then
        echo "Editing Workflow — check (darwin / $(uname -m)) — read-only, 10 steps"
        echo "✗ [1/10] Node.js runtime — failed (unsupported Mac architecture: $(uname -m)) (9 steps remaining | elapsed 0s)" >&2
        echo 'INCOMPLETE — this Mac architecture is unsupported.' >&2
      else
        echo 'INCOMPLETE — this Mac architecture is unsupported.' >&2
      fi
      exit 1
      ;;
  esac

  if [[ "$check_only" -eq 1 ]]; then
    echo "Editing Workflow — check (darwin / $architecture) — read-only, 10 steps"
    echo '✗ [1/10] Node.js runtime — failed (missing; --check is read-only) (9 steps remaining | elapsed 0s)' >&2
    echo 'Summary: 0 already installed, 0 installed, 1 failed (9 steps unchecked — Node.js is required for remaining checks) | elapsed 0s'
    echo 'INCOMPLETE — Node.js is missing. Run ./setup.sh to install.'
    exit 1
  fi

  if [[ "$tool_mode" -eq 0 ]]; then
    bootstrap_logged=1
    log_progress "Editing Workflow — automatic setup (darwin / $architecture) — 10 steps"
  fi
  step_start="$(date +%s)"
  log_progress "→ [1/10] Node.js runtime ($node_release) — installing (typical ~15s–1m, network-dependent | 9 steps remaining after this | elapsed 0s)"

  mkdir -p "$runtime"
  stage="$(mktemp -d "$runtime/node-install.XXXXXXXX")"
  curl_pid=""
  cleanup() {
    if [[ -n "${curl_pid:-}" ]] && kill -0 "$curl_pid" 2>/dev/null; then
      kill "$curl_pid" 2>/dev/null || true
    fi
    if [[ -n "${stage:-}" && -d "$stage" ]]; then
      rm -rf -- "$stage"
    fi
  }
  trap cleanup EXIT

  archive="node-$node_release-darwin-$architecture.tar.gz"
  archive_path="$stage/$archive"
  header_file="$stage/headers.txt"
  curl_err="$stage/curl.err"

  log_progress "  [1/10] Downloading $archive… (step 0s | total $(format_sec "$(( $(date +%s) - setup_start_sec ))"))"
  curl -fsSL --retry 2 --connect-timeout 20 --max-time 240 -D "$header_file" "https://nodejs.org/dist/$node_release/$archive" -o "$archive_path" 2>"$curl_err" &
  curl_pid=$!
  dl_start="$(date +%s)"

  while kill -0 "$curl_pid" 2>/dev/null; do
    sleep 4
    kill -0 "$curl_pid" 2>/dev/null || break
    now="$(date +%s)"
    dl_elapsed=$((now - dl_start))
    step_elapsed=$((now - step_start))
    total_elapsed=$((now - setup_start_sec))
    bytes=0
    if [[ -f "$archive_path" ]]; then
      bytes="$(stat -f%z "$archive_path" 2>/dev/null || echo 0)"
    fi
    total_bytes="$(parse_content_length "$header_file")"
    if (( bytes <= 0 )); then
      log_progress "  [1/10] Connecting / waiting for $archive… (step $(format_sec "$step_elapsed") | total $(format_sec "$total_elapsed"))"
    elif (( total_bytes > 0 && bytes <= total_bytes )); then
      progress_line="$(awk -v b="$bytes" -v t="$total_bytes" -v e="$dl_elapsed" 'BEGIN {
        pct = int((b * 100 / t) + 0.5); if (pct > 100) pct = 100;
        bm = b / 1048576; tm = t / 1048576;
        if (e >= 2 && b > 0) {
          spd = bm / e;
          eta = int(((t - b) / (b / e)) + 0.5);
          if (eta < 60) eta_s = eta "s"; else eta_s = int(eta / 60) "m " (eta % 60) "s";
          printf "%.1f / %.1f MB (%d%%, %.1f MB/s, est. ~%s left)", bm, tm, pct, spd, eta_s;
        } else {
          printf "%.1f / %.1f MB (%d%%)", bm, tm, pct;
        }
      }')"
      log_progress "  [1/10] Downloading $archive: $progress_line (step $(format_sec "$step_elapsed") | total $(format_sec "$total_elapsed"))"
    else
      progress_line="$(awk -v b="$bytes" -v e="$dl_elapsed" 'BEGIN {
        bm = b / 1048576;
        if (e >= 2 && b > 0) printf "%.1f MB downloaded (%.1f MB/s, total size unknown)", bm, bm / e;
        else printf "%.1f MB downloaded", bm;
      }')"
      log_progress "  [1/10] Downloading $archive: $progress_line (step $(format_sec "$step_elapsed") | total $(format_sec "$total_elapsed"))"
    fi
  done

  if ! wait "$curl_pid"; then
    curl_pid=""
    err_msg="$(tr '\n' ' ' < "$curl_err" 2>/dev/null | sed 's/[[:space:]]*$//' || true)"
    step_elapsed=$(( $(date +%s) - step_start ))
    total_elapsed=$(( $(date +%s) - setup_start_sec ))
    echo "✗ [1/10] Node.js runtime — failed after $(format_sec "$step_elapsed") (${err_msg:-download failed}) (9 steps remaining | elapsed $(format_sec "$total_elapsed"))" >&2
    if [[ "$tool_mode" -eq 0 ]]; then
      echo "Summary: 0 already installed, 0 installed, 1 failed (9 steps unchecked) | elapsed $(format_sec "$total_elapsed")"
      echo 'INCOMPLETE — setup could not install Node.js.'
    fi
    exit 1
  fi
  curl_pid=""

  log_progress "  [1/10] Verifying SHA-256 checksum for $archive… (step $(format_sec "$(( $(date +%s) - step_start ))") | total $(format_sec "$(( $(date +%s) - setup_start_sec ))"))"
  if ! printf '%s  %s\n' "$checksum" "$archive_path" | shasum -a 256 -c - >/dev/null 2>&1; then
    step_elapsed=$(( $(date +%s) - step_start ))
    total_elapsed=$(( $(date +%s) - setup_start_sec ))
    echo "✗ [1/10] Node.js runtime — failed after $(format_sec "$step_elapsed") (Node.js checksum mismatch) (9 steps remaining | elapsed $(format_sec "$total_elapsed"))" >&2
    if [[ "$tool_mode" -eq 0 ]]; then
      echo "Summary: 0 already installed, 0 installed, 1 failed (9 steps unchecked) | elapsed $(format_sec "$total_elapsed")"
      echo 'INCOMPLETE — setup could not verify Node.js.'
    fi
    exit 1
  fi

  log_progress "  [1/10] Extracting $archive… (step $(format_sec "$(( $(date +%s) - step_start ))") | total $(format_sec "$(( $(date +%s) - setup_start_sec ))"))"
  if ! tar -xzf "$archive_path" -C "$stage"; then
    step_elapsed=$(( $(date +%s) - step_start ))
    total_elapsed=$(( $(date +%s) - setup_start_sec ))
    echo "✗ [1/10] Node.js runtime — failed after $(format_sec "$step_elapsed") (failed to extract Node.js archive) (9 steps remaining | elapsed $(format_sec "$total_elapsed"))" >&2
    if [[ "$tool_mode" -eq 0 ]]; then
      echo "Summary: 0 already installed, 0 installed, 1 failed (9 steps unchecked) | elapsed $(format_sec "$total_elapsed")"
      echo 'INCOMPLETE — setup could not extract Node.js.'
    fi
    exit 1
  fi

  mv "$stage/${archive%.tar.gz}" "$runtime/node-$node_release"
  rm -rf -- "$stage"
  stage=""

  step_elapsed=$(( $(date +%s) - step_start ))
  total_elapsed=$(( $(date +%s) - setup_start_sec ))
  log_progress "✓ [1/10] Node.js runtime — installed in $(format_sec "$step_elapsed") (9 steps remaining | elapsed $(format_sec "$total_elapsed"))"
fi

if [[ "$bootstrap_logged" -eq 1 ]]; then
  EDITING_WORKFLOW_SETUP_START="$setup_start_sec" EDITING_WORKFLOW_BOOTSTRAP_LOGGED=1 "$node_bin" "$root/scripts/setup.mjs" "$@"
else
  "$node_bin" "$root/scripts/setup.mjs" "$@"
fi
