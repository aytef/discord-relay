// Testton (/test): beweist, dass Sprachverbindung und Verschlüsselung stehen, noch ohne Companion-App. Fertig kodiert
// eingebettet (tools/make-tone.ts): ein Encoder zur Laufzeit ließe sich nicht mit in die kompilierte Datei packen.
import frames from "./tone-frames.json";

export const testTone = (): Buffer[] => frames.map((f) => Buffer.from(f, "base64"));
