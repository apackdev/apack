import type { Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { Activity, Play, RefreshCw, Power, PlayCircle, Pause } from 'lucide-vue-next';
import type { BrainShape } from './state.ts';

const brainChrome: SurfaceChrome<Value<BrainShape>> = {
  breadcrumb: { label: 'Brain', target: 'root' },
  states: {
    ready: {
      breadcrumb: ({ data }) =>
        !data.flowHierarchy?.length
          ? [{ label: 'Brain', target: 'root' }]
          : data.flowHierarchy.map((flow, i) => ({
              label: i === 0 ? 'Brain' : flow.label,
              target: `flow:${flow.flowRunNodeId}`,
            })),
      menu: ({ data }) => [
        {
          label: 'Watched Events',
          icon: Activity,
          event: { type: 'TOGGLE_LEFT_PANEL' },
          isActive: data.showLeftPanel,
          iconColor: 'text-primary-400',
        },
        {
          label: 'Auto-focus Animations',
          icon: Play,
          event: { type: 'TOGGLE_ANIMATIONS' },
          isActive: data.animationsEnabled,
          iconColor: 'text-blue-400',
        },
        ...(data.brainIsDead
          ? [
              {
                separator: true,
                label: 'Start Brain',
                icon: PlayCircle,
                event: { type: 'RESTART_BRAIN' as const },
                iconColor: 'text-green-400',
              },
            ]
          : [
              ...(data.brainIsPaused
                ? [
                    {
                      separator: true,
                      label: 'Resume Brain',
                      icon: PlayCircle,
                      event: { type: 'RESUME_BRAIN' as const },
                      iconColor: 'text-green-400',
                    },
                  ]
                : [
                    {
                      separator: true,
                      label: 'Pause Brain',
                      icon: Pause,
                      event: { type: 'PAUSE_BRAIN' as const },
                      iconColor: 'text-yellow-400',
                    },
                  ]),
              { label: 'Restart Brain', icon: RefreshCw, event: { type: 'RESTART_BRAIN' as const }, iconColor: 'text-amber-400' },
              { label: 'Kill Brain', icon: Power, event: { type: 'KILL_BRAIN' as const }, iconColor: 'text-red-400' },
            ]),
      ],
    },
  },
};

export default brainChrome;
