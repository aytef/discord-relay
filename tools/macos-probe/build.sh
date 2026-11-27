#!/bin/sh
# Baut RelayProbe.app. Nötig sind nur die Command Line Tools:  xcode-select --install
set -eu
cd "$(dirname "$0")"
rm -rf RelayProbe.app
mkdir -p RelayProbe.app/Contents/MacOS
cp Info.plist RelayProbe.app/Contents/Info.plist
swiftc -O -target arm64-apple-macos14.4 probe.swift -o RelayProbe.app/Contents/MacOS/RelayProbe
# lokal signieren („ad hoc“): ohne Signatur merkt sich macOS keine Freigabe
codesign --force --sign - RelayProbe.app
echo "Fertig. Weiter mit:  ./run.sh list"
