---
features: [threads, agents]
order: 1
---
# How do I choose a model, and what an agent does without asking?

Under the message box are the agent, its model and its mode. Each opens a menu.

**The mode** says what the agent does without asking you:

- **Ask**: it reads files, and asks before it changes one.
- **Edits**: it changes the files in its folder, and asks about most other things. New threads start with this.
- **Plan**: it makes a plan, and changes nothing until you approve that. There you also choose the mode it goes on in.
- **Auto**: it asks a second model instead of you. That checks what it is about to do, and stops what you wouldn't want.
- **Everything**: it does nearly everything without asking. The button is colored for as long as that is so.

You can choose another mode while the agent works. Claude Code goes by it at once. Codex goes by it from its next turn on, but who it asks changes at once: you, or with **Auto** and **Everything** its own reviewer.

**Shift+Tab** in the message box takes the next mode, but never **Everything**.

**The model's menu** has how much it thinks too, and its fast mode if it has one, with what that costs. What you choose there holds from the next turn on.

**To choose what new threads start with,** right-click the button. The same is under Settings → Agents.

**To choose without the mouse,** type a command as the message: **/model**, **/effort**, **/fast**, **/permissions** or **/plan**. You can add what you want, as in **/effort high**. What you write after **/plan** is what the agent plans, once it has finished what it is doing.
