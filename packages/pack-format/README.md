# @apackdev/pack-format

Reads the release of an [apack](https://github.com/apackdev/apack) pack as the app does, without running any of it. It
works wherever there are web streams and `crypto.subtle`: in Node, in a browser and on Cloudflare Workers.

A release is the three files that `apack pack export` writes, which its author attaches to a GitHub release:
`<id>-<version>.tgz`, `.tgz.sha256` and `.tgz.integrity.json`.

```ts
import { isHostCompatible, parseRelease } from '@apackdev/pack-format';

// Throws a sentence that says what is wrong, for any release the app wouldn't install
const { manifest, integrity, sha256 } = await parseRelease(
  { name: 'demo-pack-1.2.0.tgz', archive, checksum, integrity: sidecar },
  { unpacked: 32 * 1024 ** 2, described: 4 * 1024 ** 2 },
);
manifest.features; // what the pack has, each feature with a sentence about it
integrity.provenance; // the repository and the commit it says it was made from
isHostCompatible(manifest.hostVersion, '0.4.0');
```

`example/` holds such a release, made by the command that makes every other: for the tests of whatever reads one.
