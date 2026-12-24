---
title: Welcome to apack
icon: 👋
---

apack is an AI-development environment and work platform. It features persistent conversations — with rich artifacts, interactive permissions, and automation you can see and customize.

---

## ⚡ What You Can Do

- **Chat with Claude Code** in threaded conversations that persist across sessions
  - **Import existing sessions** from your Claude Code CLI history
  - **Approve or deny** file edits, bash commands, and other tool requests inline
  - **Fork, revert, and rewind** conversations — branch from any message or roll back changes
  - **View diffs, plans, and session stats** as artifacts alongside your conversation
- **Organize work** with threads, tags, statuses, and a kanban board
- **Write pages** in a tree of your own, with tasks, slash commands, and folders on disk among them
- **Build automation flows** — steps that run when something happens or at a time you choose: your own JavaScript, a model, another flow
- **Edit code** with a built-in code editor — including source control, a file explorer, and a terminal

---

## 🧭 How It Works

The interface has four areas:

- **Toolbar** (left) — switch between surfaces: Threads, Code, Pages, Flows, and more
- **Canvas** (top) — the main content area, changes based on the active surface
- **Chat** (bottom) — where you send messages and respond to permission requests
- **Inspection panel** (right, toggleable) — contextual details for the active surface
- **Recent bar** (bottom edge) — quick-switch between recent threads

---

## 🚀 Getting Started

1. **Send your first message** — click `+ New thread` at the bottom of the chat, type a request, and hit Send
2. **Set a project directory** — you'll be prompted to select a working directory
3. **Handle permissions** — when an agent wants to edit files, you'll see an approve/deny prompt inline
4. **Review artifacts** — diffs, plans, and session details appear as artifacts in the thread dashboard
5. **Import past sessions** — use `/cc-import` to bring in existing Claude Code CLI sessions

---

## 🧠 Key Concepts

- **Thread** — a conversation container. Each thread carries its own artifacts, tags, and status.
- **Artifact** — rich content attached to a thread: code diffs, plans, session stats, pages, and more.
- **Flow** — steps that run when something happens, or at a time you choose. Each has a switch, and a button that runs it now.
- **Script** — an action that does something, or a prompt that says something to a model. Flows are made of them, and you can change the ones that come with the app.
- **Mode** — threads operate in modes that determine how messages are routed and processed.

---

## 💡 Tips

- **Resize the chat** by dragging the divider between canvas and chat. Right-click the divider to maximize chat.
- **Use commands** like `/cc-resume`, `/cc-fork`, `/cc-compact`, and `/cc-context` directly in chat. A page can be a command of your own.
- **Fork a conversation** from any message to explore a different approach without losing your original thread.
- **Look at a flow's runs** to see what each of its steps did, as it happens — useful when one doesn't do what you meant.
