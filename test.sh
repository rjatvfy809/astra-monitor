#!/bin/bash
clear

# Function to log messages
log_message() {
    echo "[`date +"%Y-%m-%d %H:%M:%S"`] $1"
}

EXTENSION_NAME="monitor@astraext.github.io"
XEPHYR_DISPLAY=":2"
RESOLUTION=1867x1050 # this fits my 4th monitor perfectly, change it to your needs

EXTENSION_DIR=$(dirname "$(realpath "$0")")
cd "$EXTENSION_DIR" || exit 1
DIST_DIR="${EXTENSION_DIR}/dist"

# Check GNOME Shell version to determine if --nested flag is supported
# --nested was removed in GNOME 49 and replaced by --devkit
GNOME_VERSION=$(gnome-shell --version | grep -oP '\d+' | head -1)
if [ "$GNOME_VERSION" -ge 49 ]; then
    # --devkit requires mutter-devkit (or mutter-dev-bin on Debian/Ubuntu)
    # GNOME Shell runs it from libexec, which is not in the PATH
    if ! PATH="$PATH:/usr/libexec:/usr/lib" command -v mutter-devkit >/dev/null 2>&1; then
         log_message "Error: gnome-shell --devkit requires 'mutter-devkit' which is not installed."
         log_message "Please install it (e.g. 'sudo apt install mutter-dev-bin', 'sudo dnf install mutter' or 'nix-shell')"
         exit 1
    fi
    GNOME_SHELL_CMD="gnome-shell --wayland --mode=minimal --devkit"
    USE_XEPHYR=0
else
    GNOME_SHELL_CMD="gnome-shell --nested --wayland --mode=minimal"
    USE_XEPHYR=1
fi
log_message "Detected GNOME Shell version: $GNOME_VERSION (using: $GNOME_SHELL_CMD)"

# Always compile the schemas: with an outdated file the extension doesn't start
command -v glib-compile-schemas >/dev/null 2>&1 || { echo >&2 "glib-compile-schemas is required but it's not installed. Aborting."; exit 1; }
log_message "Compiling schemas..."
glib-compile-schemas ./schemas || exit 1

# Check if tsc is installed
command -v tsc >/dev/null 2>&1 || { log_message "Error: tsc is required but it's not installed. Aborting."; exit 1; }

# Compile TypeScript
log_message "Building typescript files..."
tsc

# Check for errors
if [ $? -ne 0 ]; then
    log_message "Failed to compile TypeScript"
    exit 1
fi

# Create dist directory
rm -rf "$DIST_DIR"
mkdir -p "$DIST_DIR"

# Copy build directory content to dist directory
cp -r "${EXTENSION_DIR}/build/"* "${DIST_DIR}/"

# Files and directories to include
INCLUDE_FILES="metadata.json stylesheet.css README.md RELEASES.md LICENSE schemas icons po ROADMAP.md COMPARISON.md"

# Copy files to dist directory
for file in $INCLUDE_FILES; do
    if [ -e "${EXTENSION_DIR}/${file}" ]; then
        cp -r "${EXTENSION_DIR}/${file}" "${DIST_DIR}/"
    else
        log_message "File or directory ${file} not found. Aborting."
        rm -rf "$DIST_DIR"
        exit 1
    fi
done

# enter dist directory
cd "$DIST_DIR"

# Pack the extension
gnome-extensions pack --force \
    --podir=./po \
    --extra-source=./src \
    --extra-source=./icons \
    --extra-source=./LICENSE \
    --extra-source=./README.md \
    --extra-source=./RELEASES.md \
    --extra-source=./ROADMAP.md \
    --extra-source=./COMPARISON.md \
    .

# Check for errors
if [ $? -ne 0 ]; then
    log_message "Failed to pack the extension"
    exit 1
fi

# Install the extension
gnome-extensions install --force "./$EXTENSION_NAME.shell-extension.zip"

# Check for errors
if [ $? -ne 0 ]; then
    log_message "Failed to install the extension"
    exit 1
fi

# Return to the main directory
cd ..

# Clean up: remove the dist directory
rm -rf "${DIST_DIR}"

# Check if Xephyr on display :2 is already running
if [ "$USE_XEPHYR" -eq 1 ]; then
    if ! ps ax | grep -v grep | grep "Xephyr.*$XEPHYR_DISPLAY" > /dev/null; then
        log_message "Starting Xephyr on display $XEPHYR_DISPLAY"
        screen -dmS xephyr_session Xephyr -ac -br -noreset -screen $RESOLUTION $XEPHYR_DISPLAY
        sleep 1  # Give Xephyr time to start
    else
        log_message "Xephyr on display $XEPHYR_DISPLAY is already running"
    fi
fi

# Enable the extension
log_message "Enabling the extension..."
extension_status=$(gnome-extensions info "$EXTENSION_NAME" 2>/dev/null | grep -i "state:")
if [ -n "$extension_status" ]; then
    if [[ $extension_status == *"DISABLED"* ]]; then
        gnome-extensions enable "$EXTENSION_NAME"
    fi
else
    # First install: the running session doesn't know the extension yet, but the nested one
    # only reads the setting
    enabled=$(gsettings get org.gnome.shell enabled-extensions)
    if [[ $enabled == *"[]" ]]; then
        gsettings set org.gnome.shell enabled-extensions "['$EXTENSION_NAME']"
    elif [[ $enabled != *"'$EXTENSION_NAME'"* ]]; then
        gsettings set org.gnome.shell enabled-extensions "${enabled%]}, '$EXTENSION_NAME']"
    fi
fi

#export G_MESSAGES_DEBUG=all
export SHELL_DEBUG=all

export MUTTER_DEBUG_DUMMY_MODE_SPECS=$RESOLUTION
#export MUTTER_DEBUG_DUMMY_MONITOR_SCALES=2
export XDG_SESSION_TYPE=wayland
export XDG_CURRENT_DESKTOP=GNOME-Shell
export XDG_SESSION_DESKTOP=GNOME-Shell
export XDG_SESSION_CLASS=user

if [ "$USE_XEPHYR" -eq 1 ]; then
    export DISPLAY=$XEPHYR_DISPLAY
    export WAYLAND_DISPLAY=wayland-1
fi

export ASTRA_MONITOR_NESTED_SESSION=1

# With its own D-Bus session
dbus-run-session -- $GNOME_SHELL_CMD &
SESSION_PID=$!

cleanup() {
    log_message "Terminating gnome-shell..."
    pkill -P "$SESSION_PID" 2>/dev/null
    wait "$SESSION_PID"
}

trap cleanup EXIT INT TERM

wait "$SESSION_PID"
exit 0
