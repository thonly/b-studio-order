# b-studio-order

How each day's order in [B-Studio](https://thonly.com)'s search is drawn, kept where anyone can check it.

Search results in B-Studio are never ranked. The words choose which B-Skills match, and a draw puts them in order, the same for everyone. For the draw to be fair, the list of who is in it has to be fixed before the random number exists. This repository keeps that list, with timestamps made by others.

## What happens each day (UTC)

1. **From 12:00 the day before**, thonly.com publishes the day's list at `https://thonly.com/data/day/<day>.json`.
2. **This repository fetches it**, as anyone can, and keeps its exact bytes at `days/<year>/<day>.json`. Three timestamp authorities sign it (`.tsr`, RFC 3161), and [OpenTimestamps](https://opentimestamps.org) commits it to Bitcoin (`.ots`). GitHub's own runner does this, from [`stamp.yml`](.github/workflows/stamp.yml).
3. **Until the number exists, it fetches the list again** several times. A list that changed makes the run fail, and the first copy stays.
4. **At 00:00**, [drand](https://drand.love), run by many independent organizations, publishes a random number. The list and the number give the order.

## The rule

- **The round** is the first one of drand's `quicknet` at or after 00:00 UTC that day.
- **The salt** is the SHA-256 of `b-studio/salt/v1`, a line break and the date.
- **The entries** are one per person and one for each of the organizations behind B-Studio. Each has its own B-Skills.
- **The draw** is [B-Called](https://www.npmjs.com/package/@333eco/primitives) v2: the entries are drawn first (`b-studio/<day>/entries`), then each entry's B-Skills (`b-studio/<day>/items/<entry>`). The order takes one B-Skill from each entry in turn, so having many buys nothing.

The round and the salt follow from the date so that they can't be chosen. A timestamp shows that a list existed by a time. It can't show that it was the only list.

## Check a day

```sh
npm ci
node verify.mjs 2026-12-13
ots verify days/2026/2026-12-13.json.ots
```

Or in your browser, at [explorer.333.eco/b-studio](https://explorer.333.eco/b-studio).

## What this can't show

That everyone who should be on a list is on it. Anyone can read the list and see who is.

## License

[CC0 1.0](LICENSE). The authorities' root certificates in `ca/` are their own.
