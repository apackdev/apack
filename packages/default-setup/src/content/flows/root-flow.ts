import { action, branch, entry, on, subflow, type FlowDSL } from '#features/brain/be/words.ts';

export default {
  'Root Flow': [
    entry([subflow('Command Listener')], [subflow('Claude Code')], [subflow('Codex')]),
    on('client.ready', [[action('Check Onboarding'), branch([{ if: '$.lastStep.result.needed', steps: [subflow('Onboarding Flow')] }])]]),
    // A turn's diff artifact asks for the turn to be taken back, whichever agent ran it
    on('user.turn.takeBack', [
      [
        action('Take Back Turn', {
          map: { artifactId: '$.event.data.payload.artifactId', overwrite: '$.event.data.payload.overwrite' },
        }),
      ],
    ]),
  ],
} satisfies FlowDSL;
