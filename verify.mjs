// Checks one day's order in B-Studio's search, from this repository and from where the public number is made.
//   npm ci && node verify.mjs 2026-12-13
// It trusts neither thonly.com nor this repository's own words: the list's bytes are checked against three timestamp authorities' roots
// (ca/), the number is read from drand, and the order is drawn again here. Then it compares that order with the one thonly.com states.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { QUICKNET, commit, randomnessMatchesSignature, roundTime, verify } from "@333eco/primitives/b-called/v2";

const day = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? "")) { console.error("which day? node verify.mjs 2026-12-13"); process.exit(2); }
let bad = 0;
const say = (ok, text) => { console.log(`${ok === true ? "ok  " : ok === false ? "FAIL" : "    "} ${text}`); if (ok === false) bad = 1; };
const file = `days/${day.slice(0, 4)}/${day}.json`;
if (!existsSync(file)) { say(false, `no list was kept for ${day}`); process.exit(1); }
const bytes = readFileSync(file), { roster, commitments } = JSON.parse(bytes);
console.log(`${file}\n     SHA-256 ${createHash("sha256").update(bytes).digest("hex")}`);

// 1. Nothing in the list but who is in it was anyone's to choose: the round and the salt follow from the date.
const round = Math.ceil((Date.parse(`${day}T00:00:00Z`) / 1000 - QUICKNET.genesisTime) / QUICKNET.period) + 1, number = roundTime(QUICKNET, round);
say(roster.day === day && roster.round === round && (roster.network ?? QUICKNET.hash) === QUICKNET.hash, `the number is drand's round ${round}, the first at or after 00:00 UTC that day`);
say(roster.salt === createHash("sha256").update(`b-studio/salt/v1\n${day}`).digest("hex"), "the salt is the SHA-256 of a fixed text and the date");

// 2. The list existed before the number did.
let before = 0;
for (const name of ["aped-gr", "accv-es", "freetsa-de"]) {
    const token = `${file}.${name}.tsr`;
    if (!existsSync(token)) { say(null, `${name}: no timestamp here`); continue; }
    try {
        const shown = execFileSync("openssl", ["ts", "-reply", "-in", token, "-text"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        const at = Date.parse(/^Time stamp: (.+)$/m.exec(shown)[1]) / 1000;
        // Checked as of the time it was signed: an authority's certificate may have expired since.
        execFileSync("openssl", ["ts", "-verify", "-data", file, "-in", token, "-CAfile", `ca/${name}.pem`, "-attime", String(at)], { stdio: "ignore" });
        say(at < number, `${name} signed this exact list at ${new Date(at * 1000).toISOString()}, ${Math.round((number - at) / 60)} minutes before the number`);
        if (at < number) before++;
    } catch { say(false, `${name}: the timestamp does not check`); }
}
if (!before) say(false, "no authority's timestamp shows the list before the number");
say(null, `Bitcoin: ots verify ${file}.ots`);

// 3. The number, from where it is made, and the order it gives.
const drawn = (drawId, ids) => ({ network: QUICKNET.hash, round, salt: roster.salt, form: "turn", regime: "public", previousLast: null, drawId, roster: [...ids].sort((a, b) => (a < b ? -1 : 1)) });
const entries = roster.entries.filter((e) => e.items.length);
if (Date.now() / 1000 < number) {
    say(null, `the number comes out at ${new Date(number * 1000).toISOString()}`);
    let fits = commitments.entries === (entries.length ? await commit(drawn(`b-studio/${day}/entries`, entries.map((e) => e.id))) : null) && Object.keys(commitments.items).length === entries.length;
    for (const e of entries) fits &&= commitments.items[e.id] === await commit(drawn(`b-studio/${day}/items/${e.id}`, e.items));
    say(fits, "the commitments are this list's");
    process.exit(bad);
}
const beacon = await (await fetch(`https://api.drand.sh/${QUICKNET.hash}/public/${round}`)).json();
say(beacon.round === round && await randomnessMatchesSignature(beacon.randomness, beacon.signature), `drand's number is ${beacon.randomness}`);
let order = [];
try {
    if (entries.length) {
        const first = await verify(commitments.entries, drawn(`b-studio/${day}/entries`, entries.map((e) => e.id)), beacon.randomness), own = new Map();
        for (const e of entries) own.set(e.id, (await verify(commitments.items[e.id], drawn(`b-studio/${day}/items/${e.id}`, e.items), beacon.randomness)).order);
        for (let i = 0; i < Math.max(...entries.map((e) => e.items.length)); i++) for (const id of first.order) if (own.get(id)[i]) order.push(own.get(id)[i]); // one from each in turn
    }
    say(true, "the list and the number give one order, drawn again here");
} catch (e) { say(false, `the list does not fit its commitments: ${e.message}`); }

// 4. What thonly.com states for that day.
try {
    const r = await fetch(`https://thonly.com/data/day/${day}.json`), said = r.ok ? await r.json() : null;
    if (!said) say(null, `thonly.com has no answer for that day (${r.status})`);
    else say(JSON.stringify(said.roster) === JSON.stringify(roster) && JSON.stringify(said.commitments) === JSON.stringify(commitments) && JSON.stringify(said.order) === JSON.stringify(order), "thonly.com states the same list and the same order");
} catch { say(null, "thonly.com could not be read just now"); }
process.exit(bad);
