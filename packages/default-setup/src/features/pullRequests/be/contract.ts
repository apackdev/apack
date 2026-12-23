// What the pull requests' system is told. What is asked of them is a command (`commands.ts`), and what they tell is the
// Code surface's to hear (`PullRequestNews`).

/** The app's stored secrets changed (no values), the sign-in to GitHub perhaps among them */
type IncomingPullRequestEvents = { type: 'SECRETS_CHANGED' };

export type Contract = { incoming: IncomingPullRequestEvents; outgoing: never };
