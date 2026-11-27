#!/bin/sh
# Startet die Probe als eigene App, damit macOS die Freigabe ihr zuordnet und nicht dem Terminal. Die Ausgabe läuft über
# eine Datei zurück ins Terminal. Strg+C erreicht die App so nicht: sie endet nach --seconds (Standard 10) von selbst.
set -eu
dir="$(cd "$(dirname "$0")" && pwd)"
log="$(mktemp "${TMPDIR:-/tmp}/relayprobe.XXXXXX")"
# relative Pfade nach --wav auf den aktuellen Ordner beziehen: die App startet in einem anderen
previous=""
count=$#
while [ "$count" -gt 0 ]; do
  argument="$1"; shift
  if [ "$previous" = "--wav" ]; then case "$argument" in /*) ;; *) argument="$PWD/$argument" ;; esac; fi
  previous="$argument"
  set -- "$@" "$argument"
  count=$((count - 1))
done
tail -f "$log" &
follow=$!
# „wait“ danach: sonst meldet die Shell das beendete tail als „Terminated: 15“
trap 'kill "$follow" 2>/dev/null || true; wait "$follow" 2>/dev/null || true; rm -f "$log"' EXIT
open -n -W --stdout "$log" --stderr "$log" "$dir/RelayProbe.app" --args "$@"
sleep 1
