/**
 * Skriver `garnly.angre`-tekstene til temaets locales fra _shared/withdrawal_texts.ts.
 *   deno run scripts/angre-locales.ts  → JSON { nb: {…}, da: {…}, … } på stdout
 */
import { TEKSTER } from "../supabase/functions/_shared/withdrawal_texts.ts";

console.log(JSON.stringify(Object.fromEntries(Object.entries(TEKSTER).map(([sprak, t]) => [sprak, t.side]))));
