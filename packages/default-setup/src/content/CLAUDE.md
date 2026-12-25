# Content

`pages/` holds the pages the pack ships (`documents` in `pack.ts`): one Markdown file for each, with front matter as an exported page has it, `title`, `icon`, `tags`, `type` and the rest (`features/pages/codec.ts`). A folder holds what is under the page beside it that has its name. The build carries the folder along as it is, and the Pages feature writes them (`features/pages/pack-pages.ts`) at every start and whenever a pack changes. A page keeps its place and its id as long as its file keeps its name.

It holds a hash of what it wrote for each page. A page that is still as it was written follows its file; one the user changed is theirs, and its menu puts it back; one the user deleted stays deleted until the pack's pages are brought back in Settings, on the pack's own page. A page whose file is gone goes too, unless the user changed it.

A page of type `command` is a slash command: its title is what is typed, its text what is sent. Without a text it only names a command, which a flow of the user's carries out: it starts on the event `user.command`.
