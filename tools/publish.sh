#!/bin/sh
# Build and publish to the gh-pages branch.
set -e; cd "$(dirname "$0")/.."; npx vite build >/dev/null; touch dist/.nojekyll; W=$(mktemp -d); cp -r dist/. "$W"; N=$(git config user.name); M=$(git config user.email); cd "$W"
git init -q -b gh-pages; git config user.name "$N"; git config user.email "$M"; git add -A
git commit -qm "Publish site

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
git push -q -f https://github.com/adgsenpai/namaqualand.git gh-pages 2>&1 | grep -v remote: || true; rm -rf "$W"; echo published
