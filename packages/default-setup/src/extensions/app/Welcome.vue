<template>
  <div role="presentation" class="welcome-container" @click.self="closeDevLetter">
    <!-- The app is behind the letter, so the focus stays in it. It starts on the letter rather than on its first link -->
    <FocusScope as-child trapped loop @mount-auto-focus.prevent="letter?.focus()">
    <div ref="letter" role="dialog" aria-modal="true" :aria-labelledby="titleId" tabindex="-1" class="welcome-content">
      <div class="welcome-header">
        <h1 :id="titleId" class="title">A Letter from the Dev</h1>
      </div>

      <div class="letter-body">
        <p>Hello Testers,</p>
        <p>
          Welcome to apack! First off, thank you for being here early. Your feedback is invaluable as I work
          to make apack the best AI-powered tool for developers.
        </p>
        <p>
          apack isn't a project I started last month—it's an idea I've been iterating on, in different forms,
          since 2017. In recent years, I've watched a pattern emerge: as AI systems become more powerful, they
          also become more opaque. Access gets gated. Integrating with them becomes clunky and restrictive.
          You're expected to adapt to the system instead of helping shape it.
        </p>
        <p>apack is my attempt to flip that on its head.</p>
        <p>
          It's built to be <strong>local-first</strong>, transparent, and adaptable—something that works
          <em>with</em> you, not behind a curtain. I believe you should be able to understand what your tools
          are doing, customize them, and trust them.
        </p>
        <p>
          That said, this is still early. You'll run into rough edges, missing pieces, and things that don't
          quite click yet.
        </p>
        <p>That's where you come in.</p>
        <p>
          What feels powerful? What feels frustrating? What would make this actually useful in your daily flow?
        </p>
        <p>
          Your <a href="#" @click.prevent="openLink(DISCORD_URL)">feedback</a> directly shapes what I build next.
        </p>
        <p>Thanks for taking a chance on this.</p>
        <p><em>— The Developer</em></p>
      </div>

      <div class="welcome-actions">
        <button
          type="button"
          @click="closeDevLetter"
          class="btn btn-primary"
        >
          Get Started
        </button>
      </div>
    </div>
    </FocusScope>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, useId, useTemplateRef } from 'vue';
import { FocusScope } from 'reka-ui';
import { openLink, useShell } from '@apackdev/sdk/fe';

/**
 * The letter is **markup, not markdown**, and that is the point rather than a shortcut.
 *
 * It was a markdown string rendered through a full Tiptap viewer, which is this pack's editor: the editor
 * carries every registered pack's tiptap extensions, so drawing eleven static paragraphs mounted the
 * reference and slash-command popups, and those read the threads, notes and library surfaces' state. This
 * component is rendered by the *host*, in no surface's scope and before those surfaces are running, so the one
 * screen a first-time user sees depended on three of this pack's features having started.
 *
 * The rule about untrusted text (`CLAUDE.md`: markdown renders in a Tiptap viewer, which emits no raw HTML)
 * is not in play: this copy is authored here, in the template, and no value interpolated into it comes from
 * outside this file.
 */
// The app's Settings view shows this too; a copy here rather than an import across the boundary
const DISCORD_URL = 'https://discord.gg/JvbHRXcYp6';

const shell = useShell();
const letter = useTemplateRef<HTMLElement>('letter');
const titleId = useId();

const closeDevLetter = () => {
  shell.closeDevLetter();
};

// Enter on the letter's link or button is that control's
const handleKeydown = (event: KeyboardEvent) => {
  const onControl = event.target instanceof Element && event.target.closest('a, button');
  if (event.key === 'Escape' || (event.key === 'Enter' && !onControl)) {
    closeDevLetter();
  }
};

onMounted(() => {
  window.addEventListener('keydown', handleKeydown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown);
});
</script>

<style scoped>
.welcome-container {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.7);
  z-index: 9999;
  padding: 2rem;
  cursor: pointer;
}

.welcome-content {
  background: #262626;
  border-radius: 16px;
  padding: 3rem;
  max-width: 800px;
  width: 100%;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  cursor: default;
  outline: none;
}

.welcome-header {
  text-align: center;
  margin-bottom: 2rem;
}

.title {
  font-size: 2rem;
  font-weight: 700;
  color: #fff;
}

.letter-body {
  margin-bottom: 2.5rem;
  line-height: 1.7;
  color: #ccc;
  font-size: 1.05rem;
  max-height: 60vh;
  overflow-y: auto;
}

/* The typography the Tiptap viewer used to supply */
.letter-body p {
  margin: 0 0 1rem;
}

.letter-body p:last-child {
  margin-bottom: 0;
}

.letter-body strong {
  color: #fff;
  font-weight: 600;
}

.letter-body a {
  color: #4a9eff;
  text-decoration: underline;
}

.letter-body a:hover {
  color: #6bb0ff;
}

.welcome-actions {
  display: flex;
  justify-content: center;
}

.btn {
  padding: 0.75rem 2rem;
  border-radius: 8px;
  font-size: 1rem;
  font-weight: 600;
  border: none;
  cursor: pointer;
  transition: background-color 0.15s ease, transform 0.15s ease;
  will-change: transform;
}

.btn-primary {
  background: #4a9eff;
  color: white;
}

.btn-primary:hover {
  background: #3a8eef;
  transform: translateY(-2px);
}
</style>
