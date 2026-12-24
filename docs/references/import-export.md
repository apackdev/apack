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

## Actions, prompts and flows

Each is exported to one JSON file and imported from it, on the feature's own page of Settings.

- **An action or a prompt** is brought in as another row, whatever is there already. An item without its label or its
  code is left out and named, and the rest are taken in.
- **Flows** are checked first against the actions and prompts there are. One reference that leads nowhere refuses the
  whole file, by name. An export leaves out a flow that has no trigger yet, and says which.

## What packs ship

**Pages follow their pack until the person changes one** (`pages/shipped.ts`; `documents` in `pack.ts`). Of each the app
keeps a hash of what it wrote last. A page that still has it is updated, and goes when the pack ships it no more; any
other is the person's. One they deleted stays deleted, and can be asked back.

**Actions, prompts and flows are compiled into the pack** and applied as it starts (`applyPacks`,
`packages/apack-host/src/packs/runtime/apply.ts`), the packs it depends on first.

- One hash over the files' names and bytes says whether anything changed; if nothing did, nothing is written. File times
  are not in it, since an install replaces every file.
- What was written is recorded for each row, a hash for each part (`appliedContent`,
  `packages/apack-host/src/app-state/applied-content.ts`). That record tells a row the person deleted from one that never
  was, and a part they changed from one the pack did: theirs stays, and the pack's newer version of it is offered.
- An apply that failed is run again once a pack it depends on has written something since.

**Putting a pack's content back on purpose** is "Import pack content", on the page Application of Settings. It reads the
folder a pack's content was built into (`runtime/content/` of an installed pack, `dist/runtime/content/` of one built
from source), shows what is in it, and imports what is chosen: in place of what is there already, only what is missing,
or after everything of the chosen kinds was deleted.
