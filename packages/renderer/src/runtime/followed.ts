import type { ViewUpdate } from '@apackdev/sdk/framework';
import type { FollowView } from '@apackdev/host/fe';
import { windowTransport } from '@/transport';

/** One of the app's own views, followed over this window's connection */
export const followHost =
  <T>(feature: string, view: string): FollowView<T> =>
  (next, over) => {
    const following = windowTransport.follow(
      feature,
      view,
      {},
      (shown) => {
        const update = shown as ViewUpdate<T>;
        if (update.ok) next(update.value);
        else over(update.error);
      },
      ({ message }) => over(message),
    );
    return () => following.stop();
  };
