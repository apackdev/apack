import { choice } from '@apackdev/sdk/define';

/** In a file of its own: the list below reads its order from here */
export const settings = {
  order: choice({ options: { changed: 'Last changed', title: 'Title' }, default: 'changed', label: 'Order of the list' }),
};
