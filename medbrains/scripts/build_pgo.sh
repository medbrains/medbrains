#!/usr/bin/env bash
# 3-stage Profile-Guided Optimization (PGO) build for medbrains-server using
# medbrains-loadtest as the training workload (Shopify Rust tuning pattern).
#
# Usage:
#   bash scripts/build_pgo.sh [--cpu x86-64-v3|neoverse-n1|native] [--url http://127.0.0.1:3000]
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
PGO_DIR="${PGO_DIR:-/tmp/medbrains-pgo}"
TARGET_CPU="native"
LOADTEST_URL="${LOADTEST_URL:-http://127.0.0.1:3000}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --cpu) TARGET_CPU="$2"; shift 2 ;;
    --url) LOADTEST_URL="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

[[ "${PGO_SKIP_BUILD_GUARD:-0}" == "1" ]] || bash "${SCRIPT_DIR}/build_guard.sh" --wait

LLVM_PROFDATA="$(rustc --print sysroot)/lib/rustlib/$(rustc -vV | awk '/host:/ {print $2}')/bin/llvm-profdata"
if [[ ! -x "${LLVM_PROFDATA}" ]]; then
  echo "Missing llvm-profdata; install with: rustup component add llvm-tools-preview" >&2
  exit 1
fi

rm -rf "${PGO_DIR}"
mkdir -p "${PGO_DIR}"

echo "[1/3] Building PGO-instrumented medbrains-server (target-cpu=${TARGET_CPU})..."
RUSTFLAGS="-C profile-generate=${PGO_DIR} -C target-cpu=${TARGET_CPU}" \
  SQLX_OFFLINE=true \
  cargo build --locked --profile release-appliance \
    --manifest-path "${ROOT_DIR}/Cargo.toml" \
    -p medbrains-server --bin medbrains-server

echo "[2/3] Run your instrumented binary at ${LOADTEST_URL} and train with medbrains-loadtest:"
echo "  ${ROOT_DIR}/target/release-appliance/medbrains-server &"
echo "  cargo run --locked --release -p medbrains-loadtest -- --url ${LOADTEST_URL}"
if [[ "${PGO_RUN_LOADTEST:-0}" == "1" ]]; then
  SERVER_BIN="${PGO_SERVER_BIN:-${ROOT_DIR}/target/release-appliance/medbrains-server}"
  HEALTH_URL="${PGO_HEALTH_URL:-${LOADTEST_URL%/}/api/health}"
  READY_TIMEOUT="${PGO_READY_TIMEOUT_SECS:-30}"
  SERVER_PID=""
  cleanup_server() { [[ -n "${SERVER_PID}" ]] && kill -TERM "${SERVER_PID}" 2>/dev/null || true; [[ -n "${SERVER_PID}" ]] && wait "${SERVER_PID}" 2>/dev/null || true; }
  trap cleanup_server EXIT
  LLVM_PROFILE_FILE="${PGO_DIR}/medbrains-%p-%m.profraw" "${SERVER_BIN}" &
  SERVER_PID=$!
  ready=0
  for ((i = 0; i < READY_TIMEOUT; i++)); do
    kill -0 "${SERVER_PID}" 2>/dev/null || { echo "Instrumented medbrains-server exited early." >&2; exit 1; }
    if curl -fsS --max-time 2 "${HEALTH_URL}" >/dev/null 2>&1; then ready=1; break; fi
    sleep 1
  done
  [[ "${ready}" == "1" ]] || { echo "Timed out waiting for ${HEALTH_URL}." >&2; exit 1; }
  cargo run --locked --release \
    --manifest-path "${ROOT_DIR}/Cargo.toml" \
    -p medbrains-loadtest -- --url "${LOADTEST_URL}"
  kill -TERM "${SERVER_PID}"; wait "${SERVER_PID}" || true; SERVER_PID=""
fi

if ls "${PGO_DIR}"/*.profraw >/dev/null 2>&1; then
  "${LLVM_PROFDATA}" merge -o "${PGO_DIR}/merged.profdata" "${PGO_DIR}"/*.profraw
  echo "[3/3] Rebuilding PGO-optimized medbrains-server (lto=fat, panic=abort, target-cpu=${TARGET_CPU})..."
  RUSTFLAGS="-C profile-use=${PGO_DIR}/merged.profdata -C target-cpu=${TARGET_CPU}" \
    SQLX_OFFLINE=true \
    cargo build --locked --profile release-appliance \
      --manifest-path "${ROOT_DIR}/Cargo.toml" \
      -p medbrains-server --bin medbrains-server
  echo "PGO binary ready: ${ROOT_DIR}/target/release-appliance/medbrains-server"
else
  echo "No .profraw files in ${PGO_DIR} yet. Run training workload, then re-run merge + Stage 3." >&2
  if [[ "${PGO_RUN_LOADTEST:-0}" == "1" ]]; then
    exit 1
  fi
fi
