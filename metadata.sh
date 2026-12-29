# Sourced by the build scripts, run from the repository root.

# Prints a string or number field of metadata.json
metadata_field() {
    sed -n \
        -e "s/^[[:space:]]*\"$1\"[[:space:]]*:[[:space:]]*\"\([^\"]*\)\".*/\1/p" \
        -e "s/^[[:space:]]*\"$1\"[[:space:]]*:[[:space:]]*\([0-9][0-9.]*\).*/\1/p" \
        metadata.json
}
