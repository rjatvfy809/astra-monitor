#!/usr/bin/env bash
# Builds Astra Monitor from this source tree and installs it for the current user.
# Type checking is skipped, so none of the npm development dependencies are needed.

set -euo pipefail

source_dir=$(dirname -- "$(readlink -f -- "$0")")
cd -P -- "$source_dir"

fail() {
    echo "error: $*" >&2
    exit 1
}

# "noCheck" appeared in TypeScript 5.6
tsc_ok() {
    local version major minor
    version=$("$@" --version 2>/dev/null) || return 1
    IFS=. read -r major minor _ <<<"${version#Version }"
    ((major == 6 || (major == 5 && minor >= 6)))
}

. ./metadata.sh
uuid=$(metadata_field uuid)
domain=$(metadata_field gettext-domain)
[ -n "$uuid" ] && [ -n "$domain" ] || fail "cannot read uuid and gettext-domain from metadata.json"

command -v glib-compile-schemas >/dev/null ||
    fail "glib-compile-schemas not found (package libglib2.0-bin or glib2)"

extensions="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
target="$extensions/$uuid"
[ ! -L "$target" ] || fail "$target is a symlink (development setup?), not replacing it"

# A second copy of the extension running from this tree would conflict with the new one
for link in "$extensions"/*; do
    if [ -L "$link" ] && [[ "$(readlink -f -- "$link")/" == "$(pwd -P)"/* ]]; then
        fail "$link already runs the extension from this source tree; rebuild it instead"
    fi
done

if tsc_ok node_modules/.bin/tsc; then
    tsc=(node_modules/.bin/tsc)
elif tsc_ok tsc; then
    tsc=(tsc)
elif command -v npx >/dev/null; then
    tsc=(npx --yes --package 'typescript@^5.6' tsc)
else
    fail "TypeScript 5.6 or newer not found; install Node.js (npm) and run this script again"
fi

mkdir -p "$extensions"
# Built next to the extensions directory: same filesystem, and GNOME Shell does not scan it
stage=$(mktemp -d "${extensions%/*}/.astra-install.XXXXXX")
cleanup() {
    # Put the previous version back if the swap was interrupted
    if [ -d "$stage/old" ] && [ ! -e "$target" ]; then
        mv "$stage/old" "$target"
    fi
    rm -rf "$stage"
}
trap cleanup EXIT

new="$stage/new"
echo "Building..."
"${tsc[@]}" -p tsconfig.build.json --outDir "$new"

cp -r metadata.json stylesheet.css LICENSE icons "$new/"
mkdir "$new/schemas"
cp schemas/*.xml "$new/schemas/"
glib-compile-schemas "$new/schemas"

for po in po/*.po; do
    messages="$new/locale/$(basename "$po" .po)/LC_MESSAGES"
    mkdir -p "$messages"
    node po2mo.mjs "$po" "$messages/$domain.mo"
done

if [ -e "$target" ]; then
    mv "$target" "$stage/old"
fi
mv "$new" "$target"

echo "Installed to $target"
echo "Log out and back in, then run: gnome-extensions enable $uuid"
