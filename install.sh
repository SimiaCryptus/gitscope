#!/bin/sh
# git-scope installer
#
# Pipe to a shell:
#   curl -fsSL https://raw.githubusercontent.com/SimiaCryptus/gitscope/main/install.sh | sh
#
# Or source directly in your current shell (also updates PATH immediately):
#   source <(curl -fsSL https://raw.githubusercontent.com/SimiaCryptus/gitscope/main/install.sh)
#
# Environment variables:
#   GITSCOPE_VERSION      Pin a specific release tag (e.g. v0.2.0). Defaults to latest.
#   GITSCOPE_INSTALL_DIR  Installation directory. Defaults to ${XDG_BIN_HOME:-$HOME/.local/bin}.
#   GITSCOPE_REPO         GitHub owner/repo. Defaults to SimiaCryptus/gitscope.
#   GITSCOPE_SKIP_VERIFY  Set to 1 to skip SHA-256 checksum verification.
#   GITSCOPE_MODIFY_PATH  Set to 1 to append to shell rc file without prompting, or 0 to skip.
#   GITSCOPE_LOCAL        Set to 1 to force local build, or 0 to force remote download.
#   GITSCOPE_NO_UI        Set to 1 in --local mode to skip building dist-server.
#   GITHUB_TOKEN          Optional GitHub token for API fallback requests.

_gs_log() { printf '%s\n' "git-scope: $*"; }
_gs_err() { printf '%s\n' "git-scope: error: $*" >&2; }
_gs_have() { command -v "$1" >/dev/null 2>&1; }

_gs_usage() {
    cat <<'EOF'
Usage: install.sh [OPTIONS]

Install the git-scope binary (with embedded GitScope UI) for this OS and architecture.
For the full suite (git-untangle, git-scope, pgit, git-fs-watcher), see SimiaCryptus/git-tools.

Options:
  --local               Build and install from the local gitscope checkout (auto inside repo)
  --remote              Force downloading a prebuilt GitHub release even inside a local checkout
  --no-ui               In --local mode, skip building dist-server
  --version <tag>       Install a specific release tag (implies --remote)
  --install-dir <dir>   Target directory for binaries (default: ~/.local/bin)
  --repo <owner/repo>   GitHub repository (default: SimiaCryptus/gitscope)
  --skip-verify         Skip SHA-256 checksum verification
  --modify-path         Append install directory to shell rc file without prompting
  --no-modify-path      Do not modify shell rc files or prompt
  -h, --help            Show this help message
EOF
}

_gs_detect_target() {
    _gs_os="$(uname -s 2>/dev/null)" || return 1
    _gs_arch="$(uname -m 2>/dev/null)" || return 1
    if [ "$_gs_os" = "Darwin" ] && [ "$_gs_arch" = "x86_64" ]; then
        if [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || printf '0')" = "1" ]; then
            _gs_arch="arm64"
        fi
    fi
    case "$_gs_arch" in
        x86_64|amd64) _gs_arch_norm="x86_64" ;;
        aarch64|arm64) _gs_arch_norm="aarch64" ;;
        *) _gs_err "unsupported architecture: ${_gs_arch}"; return 1 ;;
    esac
    case "$_gs_os" in
        Linux)
            _gs_target="${_gs_arch_norm}-unknown-linux-gnu"
            _gs_archive_ext="tar.gz"
            _gs_bin_ext=""
            ;;
        Darwin)
            _gs_target="${_gs_arch_norm}-apple-darwin"
            _gs_archive_ext="tar.gz"
            _gs_bin_ext=""
            ;;
        MINGW*|MSYS*|CYGWIN*)
            _gs_target="x86_64-pc-windows-msvc"
            _gs_archive_ext="zip"
            _gs_bin_ext=".exe"
            ;;
        *) _gs_err "unsupported operating system: ${_gs_os}"; return 1 ;;
    esac
    return 0
}

_gs_download() {
    if _gs_have curl; then
        curl -fsSL --retry 3 "$1" -o "$2"
    elif _gs_have wget; then
        wget -qO "$2" "$1"
    else
        _gs_err "either curl or wget is required"
        return 1
    fi
}

_gs_resolve_latest_version() {
    _gs_latest_url="https://github.com/${_gs_repo}/releases/latest"
    _gs_tag=""
    if _gs_have curl; then
        _gs_effective="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$_gs_latest_url" 2>/dev/null || true)"
        case "$_gs_effective" in
            */releases/tag/*)
                _gs_tag="${_gs_effective##*/releases/tag/}"
                _gs_tag="${_gs_tag%%\?*}"
                _gs_tag="${_gs_tag%%#*}"
                ;;
        esac
    fi
    if [ -z "$_gs_tag" ]; then
        _gs_err "could not determine latest release for ${_gs_repo}"
        return 1
    fi
    _gs_version="$_gs_tag"
    return 0
}

_gs_sha256() {
    if _gs_have sha256sum; then sha256sum "$1" | awk '{print $1}'
    elif _gs_have shasum; then shasum -a 256 "$1" | awk '{print $1}'
    elif _gs_have openssl; then openssl dgst -sha256 "$1" | awk '{print $NF}'
    else return 1; fi
}

_gs_verify_checksum() {
    [ "$_gs_skip_verify" = "1" ] || [ ! -f "$3" ] && return 0
    _gs_expected="$(awk -v name="$2" '$2 == name || $2 == "*" name {print $1; exit}' "$3")"
    [ -z "$_gs_expected" ] && return 0
    _gs_actual="$(_gs_sha256 "$1" 2>/dev/null || true)"
    [ -z "$_gs_actual" ] && return 0
    if [ "$_gs_actual" != "$_gs_expected" ]; then
        _gs_err "SHA-256 checksum mismatch for $2"
        return 1
    fi
    _gs_log "verified SHA-256 checksum"
    return 0
}

_gs_extract() {
    case "$_gs_archive_ext" in
        tar.gz) tar -xzf "$1" -C "$2" ;;
        zip)
            if _gs_have unzip; then unzip -q "$1" -d "$2"
            elif _gs_have 7z; then 7z x -y "-o${2}" "$1" >/dev/null
            else tar -xf "$1" -C "$2"; fi
            ;;
    esac
}

_gs_install_bin() {
    if _gs_have install; then install -m 755 "$1" "$2"
    else cp "$1" "$2" && chmod 755 "$2"; fi
}

_gs_cleanup() {
    [ -n "${_gs_tmpdir:-}" ] && [ -d "${_gs_tmpdir}" ] && rm -rf "$_gs_tmpdir"
    unset _gs_repo _gs_version _gs_install_dir _gs_skip_verify _gs_modify_path \
        _gs_local_mode _gs_no_ui _gs_os _gs_arch _gs_arch_norm _gs_target \
        _gs_archive_ext _gs_bin_ext _gs_tmpdir _gs_stage_name _gs_archive_name \
        _gs_base_url _gs_stage_dir _gs_bin _gs_man_dir _gs_cargo_bin 2>/dev/null || true
}

git_scope_install() {
    _gs_repo="${GITSCOPE_REPO:-SimiaCryptus/gitscope}"
    _gs_version="${GITSCOPE_VERSION:-}"
    _gs_install_dir="${GITSCOPE_INSTALL_DIR:-${XDG_BIN_HOME:-${HOME}/.local/bin}}"
    _gs_skip_verify="${GITSCOPE_SKIP_VERIFY:-0}"
    _gs_modify_path="${GITSCOPE_MODIFY_PATH:-}"
    _gs_local_mode="${GITSCOPE_LOCAL:-auto}"
    _gs_no_ui="${GITSCOPE_NO_UI:-0}"
    _gs_tmpdir=""

    while [ $# -gt 0 ]; do
        case "$1" in
            --local) _gs_local_mode="1"; shift ;;
            --remote) _gs_local_mode="0"; shift ;;
            --no-ui) _gs_no_ui="1"; shift ;;
            --version) _gs_version="$2"; _gs_local_mode="0"; shift 2 ;;
            --install-dir) _gs_install_dir="$2"; shift 2 ;;
            --repo) _gs_repo="$2"; shift 2 ;;
            --skip-verify) _gs_skip_verify="1"; shift ;;
            --modify-path) _gs_modify_path="1"; shift ;;
            --no-modify-path) _gs_modify_path="0"; shift ;;
            -h|--help) _gs_usage; _gs_cleanup; return 0 ;;
            *) _gs_err "unknown option: $1"; _gs_cleanup; return 1 ;;
        esac
    done

    _gs_detect_target || { _gs_cleanup; return 1; }

    if [ "$_gs_local_mode" = "auto" ]; then
        if [ -z "$_gs_version" ] && [ -f "./Cargo.toml" ] && [ -f "./rust/src/main.rs" ] && _gs_have cargo; then
            _gs_local_mode="1"
        else
            _gs_local_mode="0"
        fi
    fi

    if [ "$_gs_local_mode" = "1" ]; then
        if [ "$_gs_no_ui" != "1" ] && [ ! -f "./dist-server/index.html" ] && _gs_have npm; then
            _gs_log "building embedded GitScope server UI bundle..."
            ([ -d node_modules ] || npm ci) && npm run build:server || _gs_log "warning: UI build failed; continuing without embedded UI"
        fi
        _gs_log "building local git-scope release binary..."
        cargo build --release --bin git-scope || { _gs_cleanup; return 1; }
        mkdir -p "$_gs_install_dir" || { _gs_cleanup; return 1; }
        _gs_bin="./target/release/git-scope${_gs_bin_ext}"
        _gs_install_bin "$_gs_bin" "${_gs_install_dir}/git-scope${_gs_bin_ext}" || { _gs_cleanup; return 1; }
        _gs_man_dir="${XDG_DATA_HOME:-${HOME}/.local/share}/man/man1"
        mkdir -p "$_gs_man_dir" 2>/dev/null || true
        [ -d "$_gs_man_dir" ] && "$_gs_bin" --generate-manpage > "${_gs_man_dir}/git-scope.1" 2>/dev/null || true
        _gs_cargo_bin="${CARGO_HOME:-${HOME}/.cargo}/bin"
        if [ "$_gs_cargo_bin" != "$_gs_install_dir" ] && [ -f "${_gs_cargo_bin}/git-scope${_gs_bin_ext}" ]; then
            _gs_install_bin "${_gs_install_dir}/git-scope${_gs_bin_ext}" "${_gs_cargo_bin}/git-scope${_gs_bin_ext}" 2>/dev/null || true
        fi
        _gs_log "installed local build (git-scope${_gs_bin_ext}) to ${_gs_install_dir}"
        _gs_cleanup
        return 0
    fi

    if [ -z "$_gs_version" ]; then
        _gs_resolve_latest_version || { _gs_cleanup; return 1; }
    else
        case "$_gs_version" in v*) ;; *) _gs_version="v${_gs_version}" ;; esac
    fi

    _gs_stage_name="git-scope-${_gs_version}-${_gs_target}"
    _gs_archive_name="${_gs_stage_name}.${_gs_archive_ext}"
    _gs_base_url="${GITSCOPE_DOWNLOAD_BASE_URL:-https://github.com/${_gs_repo}/releases/download/${_gs_version}}"
    _gs_tmpdir="$(mktemp -d 2>/dev/null || mktemp -d -t git-scope)" || { _gs_cleanup; return 1; }

    _gs_log "downloading ${_gs_archive_name}..."
    _gs_download "${_gs_base_url}/${_gs_archive_name}" "${_gs_tmpdir}/${_gs_archive_name}" || { _gs_cleanup; return 1; }
    if [ "$_gs_skip_verify" != "1" ]; then
        _gs_download "${_gs_base_url}/SHA256SUMS.txt" "${_gs_tmpdir}/SHA256SUMS.txt" 2>/dev/null || true
        _gs_verify_checksum "${_gs_tmpdir}/${_gs_archive_name}" "$_gs_archive_name" "${_gs_tmpdir}/SHA256SUMS.txt" || { _gs_cleanup; return 1; }
    fi

    mkdir -p "${_gs_tmpdir}/extract" "$_gs_install_dir" || { _gs_cleanup; return 1; }
    _gs_extract "${_gs_tmpdir}/${_gs_archive_name}" "${_gs_tmpdir}/extract" || { _gs_cleanup; return 1; }
    _gs_stage_dir="${_gs_tmpdir}/extract/${_gs_stage_name}"
    [ -d "$_gs_stage_dir" ] || _gs_stage_dir="${_gs_tmpdir}/extract"

    _gs_install_bin "${_gs_stage_dir}/git-scope${_gs_bin_ext}" "${_gs_install_dir}/git-scope${_gs_bin_ext}" || { _gs_cleanup; return 1; }
    if [ -f "${_gs_stage_dir}/man/git-scope.1" ]; then
        _gs_man_dir="${XDG_DATA_HOME:-${HOME}/.local/share}/man/man1"
        mkdir -p "$_gs_man_dir" 2>/dev/null && cp "${_gs_stage_dir}/man/git-scope.1" "$_gs_man_dir/" 2>/dev/null || true
    fi
    _gs_log "installed ${_gs_version} (git-scope${_gs_bin_ext}) to ${_gs_install_dir}"
    _gs_cleanup
    return 0
}

git_scope_install "$@"
