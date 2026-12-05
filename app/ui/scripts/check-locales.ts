// Checks that every language file has exactly the keys of en.json and the same {placeholders} in every text.
// Run by the build (bun run build); a language with a missing or unknown key stops it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..", "src", "i18n", "locales");
const load = (file: string): Record<string, string> => JSON.parse(readFileSync(join(dir, file), "utf8"));
const placeholders = (text: string) => (text.match(/\{[a-zA-Z]+\}/g) ?? []).sort().join(",");

const english = load("en.json");
let problems = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
  const messages = load(file);
  if (!messages._name) { console.error(`${file}: "_name" is missing`); problems++; }
  for (const [key, text] of Object.entries(english)) {
    if (!(key in messages)) { console.error(`${file}: missing key ${key}`); problems++; }
    else if (placeholders(text) !== placeholders(messages[key]!)) { console.error(`${file}: ${key} has other {placeholders} than English`); problems++; }
  }
  for (const key of Object.keys(messages)) if (!(key in english)) { console.error(`${file}: unknown key ${key}`); problems++; }
}
if (problems) process.exit(1);
console.log("locales ok");
