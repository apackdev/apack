// `services.repository` of scripts: for the actions of `src/content/actions` and those a person wrote. Goes with `features/actions`
import { transact } from '#generated/ears.ts';
import { actionCommands, actionQueries } from '../features/actions/be/repository/index.ts';
import { brainCommands, brainQueries } from '../features/brain/be/repository/index.ts';
import { flowsCommands, flowsQueries } from '../features/flows/be/repository/index.ts';
import { libraryCommands, libraryQueries } from '../features/library/be/repository/index.ts';
import { noteCommands, noteQueries } from '../features/notes/be/repository/index.ts';
import { promptCommands, promptQueries } from '../features/prompts/be/repository/index.ts';
import { terminalCommands, terminalQueries } from '../features/terminal/be/repository/index.ts';
import { chatCommands, chatQueries, threadCommands, threadQueries } from '../features/threads/be/repository/index.ts';

/** Everything a script writes through one of these is a unit of its own */
const inUnits = <Commands extends object>(commands: Commands): Commands =>
  new Proxy(commands, {
    get(target, name) {
      const member: unknown = Reflect.get(target, name);
      if (typeof member !== 'function' || member.constructor.name === 'AsyncFunction') return member;
      return (...args: unknown[]) => transact((): unknown => Reflect.apply(member, target, args));
    },
  });

export const scriptRepositories = {
  get threadQueries() {
    return threadQueries;
  },
  get threadCommands() {
    return inUnits(threadCommands);
  },
  get chatQueries() {
    return chatQueries;
  },
  get chatCommands() {
    return inUnits(chatCommands);
  },
  get terminalQueries() {
    return terminalQueries;
  },
  get terminalCommands() {
    return inUnits(terminalCommands);
  },
  get noteQueries() {
    return noteQueries;
  },
  get noteCommands() {
    return inUnits(noteCommands);
  },
  get libraryQueries() {
    return libraryQueries;
  },
  get libraryCommands() {
    return inUnits(libraryCommands);
  },
  get flowsQueries() {
    return flowsQueries;
  },
  get flowsCommands() {
    return inUnits(flowsCommands);
  },
  get actionQueries() {
    return actionQueries;
  },
  get actionCommands() {
    return inUnits(actionCommands);
  },
  get promptQueries() {
    return promptQueries;
  },
  get promptCommands() {
    return inUnits(promptCommands);
  },
  get brainQueries() {
    return brainQueries;
  },
  get brainCommands() {
    return inUnits(brainCommands);
  },
};
