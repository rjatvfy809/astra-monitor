#!/bin/bash
clear

# Function to log messages
log_message() {
    echo "[`date +"%Y-%m-%d %H:%M:%S"`] $1"
}

cd "$(dirname "$(realpath "$0")")" || exit 1

# Always compile the schemas: with an outdated file the extension doesn't start
command -v glib-compile-schemas >/dev/null 2>&1 || { log_message "Error: glib-compile-schemas is required but it's not installed. Aborting."; exit 1; }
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

exit 0
