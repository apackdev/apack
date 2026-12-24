# Import and export

What a person takes out of the app as files and brings in, and how what a pack ships reaches the app. The files here are
in `packages/default-setup/src/features/` unless a path says otherwise. A backup of everything is another thing:
[the host's guide](../../packages/apack-host/CLAUDE.md).

## Pages

Pages are a folder of Markdown files, and that folder has one form (`pages/folder.ts`, `pages/codec.ts`) for an export,
an import and what a pack ships.

```
Pages 2026-12-23/
├── Shopping.md
├── Plans/                  a page with others under it
│   ├── index.md            its own text
│   ├── Garden.md
│   └── media/              the pictures of the pages beside it
└── media/
```

A file is the page's text after a front matter with the rest: `id`, `title`, `type`, `icon`, `description`, `tags`,
`favorite`, `completed`, `hideCompleted`, `path` and `order`. What is as it is for most pages is left out.

- **An export** makes a new folder and never writes into one that is there. It holds the chosen pages, each with all
  under it, or every page.
- **An import** reads any folder of Markdown or text files, one of another app too. A page is the one its `id` says, and
  otherwise goes by where its file is, so the same folder taken in twice adds none. It changes only what the file says,
  brings a page back from the trash, and answers how many it added, changed and left. All of it is one unit.
- What can't be read is named by its file, and the rest is taken in. A front matter that can't be read stays in the
  text, where it can be put right.
- Pictures go along. In the app one is `media://<entity>/<file>`, in a folder `media/<file>` beside the page. An import
  takes only pictures that are inside the folder.

**A folder on disk among the pages is no import**: its files stay where they are and have no rows (`pages/disk.ts`,
`pages/files.ts`). Nothing there is written over: a new file takes a name that is free, a name that is taken is refused,
and so is saving a file that something else has changed meanwhile.

## Scripts and flows

Each is a JSON file of its own, named after it and whole, from the menus of the pages Scripts and Flows.
`scripts/files.ts` does both; `scripts/model/transfer.ts` and `flows/model/transfer.ts` read and write one.

- **A file goes back to where it came from, by its id.** One that is here already is changed, a shipped one becomes the
  person's own version of it, and any other is new. A new flow is off.
- **An import takes in all of the files or none.** A file that isn't one is refused with what is wrong in it and where,
  and a script given to Flows is told where it belongs. When something here would be changed, it asks first, by name.
- An export writes over the file the same thing was exported to before, and beside any other of that name.

## What packs ship

**Scripts and flows are code of the pack** (`scripts` and `flows` in `pack.ts`) and have no rows until a person changes
one, or turns a flow on. The row then keeps what it was made from, and the person's own version goes on beside the
pack's ([what a pack ships](adr/what-a-pack-ships.md)).

**Pages follow their pack until the person changes one** (`pages/shipped.ts`; `documents` in `pack.ts`). Of each the app
keeps a hash of what it wrote last. A page that still has it is updated, and goes when the pack ships it no more; any
other is the person's. One they deleted stays deleted, and can be asked back.

**Rows of a pack's own kinds** (`content` in `pack.ts`) are compiled into the pack and applied as it starts
(`applyPacks`, `packages/apack-host/src/packs/runtime/apply.ts`). The shipped pack has none.

- One hash over the files' names and bytes says whether anything changed; if nothing did, nothing is written. File times
  are not in it, since an install replaces every file.
- What was written is recorded for each row, a hash for each field (`appliedContent`,
  `packages/apack-host/src/app-state/applied-content.ts`). That record tells a row the person deleted, which stays
  deleted, from one that never was, and a field they changed from one the pack did.
- **A row of which they changed any field is theirs from then on, the whole of it**, whether the pack ships another
  version of it or none any more. With `onUserEdit: 'offer'` in `pack.ts` they are told so: the page Packs of Settings
  shows what they changed, and they keep theirs, take the pack's, or delete one that is no longer shipped.
- One that failed would fail again with the same files, so it is applied again once the pack ships others.
- **Bringing them in on purpose** is "Import pack content", on the page Application of Settings. It reads the folder a
  pack's content was built into (`runtime/content/` of an installed pack, `dist/runtime/content/` of one built from
  source), shows what is in it, and imports what is chosen. A row that was deleted is there again, and one in the trash
  stays in it. For a row that is there, *Keep* leaves it alone. *Replace* writes it anew if it came from another version
  of the pack, over what the person changed in it, and leaves alone one that came from this version and one that the
  pack never wrote. *Delete all first* deletes every row of the kinds that are imported, the person's own too.
