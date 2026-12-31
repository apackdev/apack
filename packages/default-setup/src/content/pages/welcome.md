---
title: Welcome to apack
icon: 👋
---

apack is an AI-development environment and work platform. It features persistent conversations — with rich artifacts, interactive permissions, and automation you can see and customize.

---

## ⚡ What You Can Do

- **Chat with a coding agent**, Claude Code or Codex, in threaded conversations that persist across sessions
  - **Import existing sessions** you had with it in a terminal
  - **Allow or deny** file edits, bash commands, and other tool requests inline
  - **Fork, revert, and rewind** conversations — branch from any message or roll back changes
  - **View diffs and plans** beside your conversation, with the session's settings and what it has used
- **Organize work** with threads, tags, statuses, and a kanban board
- **Write pages** in a tree of your own, with tasks, slash commands, and folders on disk among them
- **Build automation flows** — steps that run when something happens or at a time you choose: your own JavaScript, a model, another flow
- **Edit code** with a built-in code editor — including source control, a file explorer, and a terminal

---

## 🧭 How It Works

The window has these parts:

- **Toolbar** (left) — goes to Threads, Code, Pages, Settings, and more. Right-click it to choose which have a button there: the browser, Flows and Scripts have none at first
- **Main area** (top) — what you have open: a thread, a file, a page, a setting
- **Chat** (bottom) — where you send messages, and answer what an agent asks
- **Side panel** (right) — more about what is open in the main area. **Cmd or Ctrl+B** shows or hides it
- **Recent threads** (bottom edge) — goes back to one of them, or begins a new one

---

## 🚀 Getting Started

1. **Send your first message** — click `+ New thread` at the bottom of the chat, type a request, and hit Send
2. **Choose a folder** — a new thread works in the folder that is open in Code, and the chat asks for one if you haven't opened any. The arrow beside `+ New thread` starts a thread in another project
3. **Handle permissions** — an agent edits the files in its folder by itself, and asks you in the chat about most other things: choose **Allow** or **Deny**
4. **Review artifacts** — diffs and plans are under **Artifacts** in Threads, beside the session's settings and usage
5. **Import past sessions** — use `/import` to bring in the sessions you had with the agent in a terminal

---

## 🧠 Key Concepts

- **Thread** — a conversation container. Each thread carries its own artifacts, tags, and status.
- **Artifact** — rich content attached to a thread: code diffs, plans, pages, and more.
- **Flow** — steps that run when something happens, or at a time you choose. Each has a switch, and a button that runs it now.
- **Script** — an action that does something, or a prompt that says something to a model. Flows are made of them, and you can change the ones that come with the app.
- **Agent** — who replies in a thread: Claude Code or Codex. You choose it under the message box, with its model, and with its mode, which says what it does without asking.

---

## 💡 Tips

- **Resize the chat** by dragging the divider between the main area and the chat. Right-click the divider to maximize the chat.
- **Use commands**: type `/` in the chat. The list has the app's own, like `/resume`, `/fork`, `/compact`, and `/context`, those you wrote as pages, and the agent's own skills and commands.
- **Fork a conversation** from any message to explore a different approach without losing your original thread.
- **Look at a flow's runs** to see what each of its steps did, as it happens — useful when one doesn't do what you meant.
