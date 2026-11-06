#!/bin/sh
# Installs Compendium's toolchain inside this repo, in .toolchain/ (git-ignored).
# Nothing outside the repo folder is touched: no Homebrew, no global installs,
# no edits to ~/.zshrc or any other shell profile.
#
#   scripts/setup.sh        install or update everything, then the dependencies
#
# What it installs:
#   - Hutch, Electrobun's toolchain manager (it also fetches the pinned Bun + Electrobun)
#   - gitleaks, the secret scanner used by the git pre-commit hook
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TOOLS="$ROOT/.toolchain"

HUTCH_VERSION="0.29.0"
HUTCH_INSTALLER_URL="https://hutch.blackboard.sh/hutch/install.sh"
HUTCH_INSTALLER_SHA256="ac0ad498dfb09d2bc80fc9a6a0254c183cd0f125c83dce32defff65a1cf793e7"

GITLEAKS_VERSION="8.30.1"
GITLEAKS_URL="https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_darwin_arm64.tar.gz"
GITLEAKS_SHA256="b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5"

say() { printf '\033[1m%s\033[0m\n' "$*"; }
fail() { printf 'setup: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] && [ "$(uname -m)" = "arm64" ] || fail "v1 supports macOS on Apple Silicon only"

verify_sha256() { # file expected
	actual="$(shasum -a 256 "$1" | cut -d' ' -f1)"
	[ "$actual" = "$2" ] || fail "checksum mismatch for $(basename "$1"): expected $2, got $actual. If upstream changed it on purpose, review the new file and update the pin in scripts/setup.sh."
}

mkdir -p "$TOOLS/bin" "$TOOLS/tmp"

# 1. Hutch ---------------------------------------------------------------------
HUTCH_BIN="$TOOLS/hutch/bin/hutch"
if [ -x "$HUTCH_BIN" ] && [ "$(HUTCH_HOME="$TOOLS/hutch" "$HUTCH_BIN" --version 2>/dev/null)" = "$HUTCH_VERSION" ]; then
	say "Hutch $HUTCH_VERSION already installed"
else
	say "Installing Hutch $HUTCH_VERSION into .toolchain/hutch"
	curl --proto '=https' --tlsv1.2 -fsSL "$HUTCH_INSTALLER_URL" -o "$TOOLS/tmp/hutch-install.sh"
	verify_sha256 "$TOOLS/tmp/hutch-install.sh" "$HUTCH_INSTALLER_SHA256"
	HUTCH_HOME="$TOOLS/hutch" sh "$TOOLS/tmp/hutch-install.sh" \
		--hutch-home "$TOOLS/hutch" --no-modify-path --channel stable --version "$HUTCH_VERSION"
fi

# 2. gitleaks ------------------------------------------------------------------
if [ -x "$TOOLS/bin/gitleaks" ] && "$TOOLS/bin/gitleaks" version 2>/dev/null | grep -q "$GITLEAKS_VERSION"; then
	say "gitleaks $GITLEAKS_VERSION already installed"
else
	say "Installing gitleaks $GITLEAKS_VERSION into .toolchain/bin"
	curl --proto '=https' --tlsv1.2 -fsSL "$GITLEAKS_URL" -o "$TOOLS/tmp/gitleaks.tar.gz"
	verify_sha256 "$TOOLS/tmp/gitleaks.tar.gz" "$GITLEAKS_SHA256"
	tar -xzf "$TOOLS/tmp/gitleaks.tar.gz" -C "$TOOLS/tmp" gitleaks
	mv "$TOOLS/tmp/gitleaks" "$TOOLS/bin/gitleaks"
	chmod +x "$TOOLS/bin/gitleaks"
fi

# 3. Git hook ------------------------------------------------------------------
if git -C "$ROOT" rev-parse --git-dir >/dev/null 2>&1; then
	git -C "$ROOT" config core.hooksPath .githooks
	say "Pre-commit secret scan enabled (.githooks/pre-commit)"
fi

# 4. Dependencies --------------------------------------------------------------
if [ -f "$ROOT/hutch.config.ts" ]; then
	say "Installing dependencies"
	(cd "$ROOT" && ./hutch install --frozen-lockfile 2>/dev/null || ./hutch install)
fi

rm -rf "$TOOLS/tmp"
say "Done. Try: ./hutch run dev"
