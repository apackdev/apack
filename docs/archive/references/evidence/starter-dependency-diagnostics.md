# Starter dependency diagnostics

Status: **pointless** since 2026-12-23. A pack names no other pack, so none can be missing when one goes, and the
diagnostic is gone. Two packs that claim one name are told apart instead (`packages/apack-host/src/packs/claims.ts`).
What follows is the record as it was taken.

Before the diagnostic, a CLI install could warn that a named dependency was missing. The list of installed packs, which is a page of Settings now, had no equivalent after a provider was disabled or removed. This change reads the profile's accepted declarations, refused builds, enablement and activation failures when the Packs list is published. It reuses the manifest dependency parser so a version range inside a GitHub source is checked too.

The host fixture supplied `starter-b` with a starter role while a dependent still named `starter-a`. The list continued to name A as the required provider. It distinguished absence, a refused build, disablement, an incompatible version and activation failure. Restoring a compatible A cleared the warning. The renderer test checked the diagnostic in pack details.

This checkpoint covers user-visible diagnostics over the current host. Packaged role switching, ownership, retained data and restart across the integrated archive-layout builds remain Phase 2 acceptance.
