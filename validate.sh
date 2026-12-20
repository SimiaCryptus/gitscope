#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

for arg in "$@"; do
  case "$arg" in
    --no-recurse) ;; # leaf repo; accepted for uniform invocation
    -h|--help)
      echo "Usage: ./validate.sh [--no-recurse]"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 2
      ;;
  esac
done

npm run build
npm run format:check
npm run lint
npm run test:coverage

cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
if command -v cargo-llvm-cov >/dev/null 2>&1; then
  cargo llvm-cov
else
  cargo test
fi
