import { bool, choice } from '@apackdev/sdk/define';

export const settings = {
  tasklistPanelPosition: choice({ options: ['left', 'right'], default: 'left' }),
  showCollapseIcon: bool({ default: true }),
};
