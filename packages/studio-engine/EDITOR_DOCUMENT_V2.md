# Editor Document V2 — Core Invariants

> Slim architectural contract (completed migration log and command directory list removed; TypeScript definitions under `editor-document/` are the source of truth).

## Non-Negotiable Invariants

1. An empty timeline and an empty primary-narrative track are valid document states.
2. `EditorDocumentV2` is the sole in-memory authority after load. `Composition` is a read-only render projection (`projectDocumentToComposition`) with **no reverse writer**.
3. Media identity lives in `assets`; timeline clips reference `assetId`. Runtime `blob:` / `data:` URLs are never identities and are stripped before hashing or persistence.
4. Every placed item has explicit `startFrame` and `durationFrames` at the project FPS; source trims remain source seconds.
5. Primary narration and managed captions are track roles referenced by stable IDs — **never** by track index (`tracks[0]`).
6. Transcript and scene semantics live above the timeline and reference stable asset/clip IDs.
7. Ripple, overwrite, and lift are document commands operating by track/clip ID and sync-lock policy; feature code never shifts sibling arrays directly.
8. Preview time belongs to the timeline; a `<video>` element may discipline the clock when present, never gate playback.
9. Runtime reads and writes are V2-only.
10. Multi-track UI is an exposure step, not a schema change.
11. The primary-narrative picture is the base canvas; all non-primary visual, graphic, and caption tracks share one global bottom-to-top stack above it.

## Persistence & Opaque Artifacts

- Historical DB column `studio_projects.comp` keeps its column name even though stored values are `EditorDocumentV2`.
- `semantics.artifacts` stores optional opaque AI/editorial artifacts (e.g., Markdown Director Plan, `scene-designs.md`). The core envelope never validates their internal shape; unsupported or damaged artifacts stay preserved without invalidating or hiding the timeline.
- Replacing the full Director Plan invalidates derived `scene-designs.md` without deleting already-compiled timeline clips.
