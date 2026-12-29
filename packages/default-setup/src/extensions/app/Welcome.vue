<template>
  <Dialog open title="A letter from the dev" @update:open="shell.closeDevLetter()">
    <div class="flex flex-col gap-3 leading-relaxed">
      <p>Hello Testers,</p>
      <p>
        Welcome to apack! First off, thank you for being here early. Your feedback is invaluable as I work to make apack the best AI-powered
        tool for developers.
      </p>
      <p>
        apack isn't a project I started last month—it's an idea I've been iterating on, in different forms, since 2017. In recent years,
        I've watched a pattern emerge: as AI systems become more powerful, they also become more opaque. Access gets gated. Integrating with
        them becomes clunky and restrictive. You're expected to adapt to the system instead of helping shape it.
      </p>
      <p>apack is my attempt to flip that on its head.</p>
      <p>
        It's built to be <strong>local-first</strong>, transparent, and adaptable—something that works <em>with</em> you, not behind a
        curtain. I believe you should be able to understand what your tools are doing, customize them, and trust them.
      </p>
      <p>That said, this is still early. You'll run into rough edges, missing pieces, and things that don't quite click yet.</p>
      <p>That's where you come in.</p>
      <p>What feels powerful? What feels frustrating? What would make this actually useful in your daily flow?</p>
      <p>Your <Button variant="link" tone="accent" @click="openLink(DISCORD_URL)">feedback</Button> directly shapes what I build next.</p>
      <p>Thanks for taking a chance on this.</p>
      <p><em>— The Developer</em></p>
    </div>
    <template #footer="{ close }">
      <Button @click="close">Get started</Button>
      <Button variant="solid" tone="accent" autofocus :loading="isOpening" @click="showAround">Show me around</Button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import Button from '@apackdev/ui/design/Button';
import Dialog from '@apackdev/ui/design/Dialog';
import { openLink, useShell } from '@apackdev/sdk/fe';
import { takeTour } from '../tour/fe/take-tour.ts';

/**
 * What a person sees first. It is drawn by the app before any surface runs, so nothing here may read one, which this pack's
 * text viewer does through what it offers in a text: the letter is markup.
 */
const shell = useShell();

const isOpening = ref(false);
/** The tour has a window of its own. Whoever closes that is back here, and goes on with setting up */
async function showAround() {
  isOpening.value = true;
  if (await takeTour()) shell.closeDevLetter();
  isOpening.value = false;
}

// The app's Settings has this address too, and no pack reads the app's own source
const DISCORD_URL = 'https://discord.gg/JvbHRXcYp6';
</script>
