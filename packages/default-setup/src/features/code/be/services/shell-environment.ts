// What a process this app starts for the user does **not** inherit from it.
//
// **The app's identity reaches every process it starts.** `@app/main` sets variables of its own when it spawns the
// API (`APP_PROCESS_ENV_VARS`, `@apackdev/sdk/utils`, which is the same declaration that construction is typed
// by), and anything the API starts inherits them. A child that inherits `ELECTRON_RUN_AS_NODE=1` breaks any
// Electron app launched from it; one that inherits `APACK_USER_DATA_DIR` or `SHIPPED_PACKS_DIR` tells
// whatever it runs where the app's data is. The strip is the SDK's, beside the list, so one declaration
// serves both this and the broker the host starts.
//
// **This file is the agent child's half.** A terminal's shell is started by the broker, which the host starts, so
// the other half is there (`brokerEnvironment`): hygiene lives where the spawn is.
import { withoutAppProcessEnv } from '@apackdev/sdk/utils';

/**
 * The environment an agent child is spawned with: this process's, minus everything the app set on it. What that is
 * comes from the declaration, not from a list of its own here, which would miss the variable that is added next.
 */
export function agentChildEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return withoutAppProcessEnv(env);
}
