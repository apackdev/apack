// The page "Your data": what it asks for and what it asks first, what every window shows of what goes on, and where the
// person hears how it ended
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataWork, SettingsFeature } from '@apackdev/host/fe';
import type { FeatureAsks, ViewsOf } from '@apackdev/sdk/define';
import type { Confirmation } from '@apackdev/sdk/fe';
import type { BackupSummary, RestoredBackup } from '@apackdev/sdk/services';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { formatDateTime, formatSize } from '@apackdev/ui/format';
import YourData from '@/views/settings/pages/data/YourData.vue';
import { fakeFeature, Refusal } from '../../_support/feature.ts';

type Asks = FeatureAsks<SettingsFeature>;

const BACKUP: BackupSummary = {
  timestamp: Date.UTC(2026, 10, 3, 14, 5),
  databases: ['lmdb'],
  size: 2_100_000,
  hasMedia: true,
  appVersion: '0.4.0',
};
const RESTORED: RestoredBackup = { databases: ['lmdb'], missingDatabases: [], unknownEntityTypes: [] };

/** The app's half: the backups there are by their folder, what goes on, and what comes of each thing it is asked to do */
let backups: Record<string, BackupSummary>;
let work: DataWork;
let does: { [Name in 'exportBackup' | 'importBackup' | 'resetApp']: (args: Asks[Name]['args']) => Promise<Asks[Name]['answer']> };
let app: ReturnType<typeof startApp>;
const show = (next: DataWork) => {
  work = next;
  app.changed('dataWork');
};
const startApp = () =>
  fakeFeature<ViewsOf<SettingsFeature>, Asks>({
    views: {
      dataWork: () => work,
      backup: ({ folder }) => {
        if (folder === '/locked') throw new Error('permission denied');
        return backups[folder] ?? null;
      },
    },
    commands: {
      exportBackup: (args) => does.exportBackup(args),
      importBackup: (args) => does.importBackup(args),
      resetApp: (args) => does.resetApp(args),
    },
  });

/** Something the case ends itself, with what it is told to end with */
const underWay = <T>() => {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  return { run: () => promise, resolve, reject };
};

const originalElectron = Object.getOwnPropertyDescriptor(window, 'electronAPI');
const bridge = {
  selectDirectory: vi.fn<() => Promise<string | null>>(async () => '/chosen'),
  showItemInFolder: vi.fn(),
  relaunch: vi.fn(async () => {}),
};
/** What the person answers to each question, in order: `instead` takes what it offers. Any more they back out of */
let answers: (boolean | 'instead')[];
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
beforeEach(() => {
  backups = { '/backups/weekly': BACKUP };
  work = {};
  does = {
    exportBackup: async ({ folder, name }) => `${folder}/${name || 'by the time'}`,
    importBackup: async () => RESTORED,
    resetApp: async () => {},
  };
  app = startApp();
  answers = [];
  prompts = fakePrompts({
    confirm(confirmation) {
      const answer = answers.shift() ?? false;
      if (answer === 'instead') confirmation.instead!.run();
      return answer === true;
    },
  });
  stopHost = startFeTestRuntime({ client: app.client, prompts });
  const value = {
    fileUtils: { selectDirectory: bridge.selectDirectory },
    shell: { showItemInFolder: bridge.showItemInFolder },
    apiStatus: { relaunch: bridge.relaunch },
  };
  Object.defineProperty(window, 'electronAPI', { configurable: true, value });
});
afterEach(() => {
  vi.useRealTimers();
  unmountAll();
  stopHost();
  localStorage.clear();
  vi.clearAllMocks();
  if (originalElectron) Object.defineProperty(window, 'electronAPI', originalElectron);
  else Reflect.deleteProperty(window, 'electronAPI');
});

const open = async () => {
  await mount(YourData, { title: 'Your data' });
  await settle();
};
const button = (name: string) => byRole('button', name) as HTMLButtonElement;
const press = async (name: string) => {
  button(name).click();
  await settle();
};
const field = (name: string) => byRole('textbox', name) as HTMLInputElement;
const write = (name: string, value: string) => {
  field(name).value = value;
  field(name).dispatchEvent(new Event('input', { bubbles: true }));
};
/** What is wrong with a field, as a screen reader says it after its name */
const problemOf = (name: string) =>
  field(name).getAttribute('aria-invalid') === 'true'
    ? field(name)
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent.trim())
        .join(' ')
    : undefined;
/** How each ended, in the order of the page: backing up, restoring, resetting */
const ends = () =>
  [...document.querySelectorAll('[role="status"]')].map((end) => {
    const texts = document.createTreeWalker(end, NodeFilter.SHOW_TEXT);
    const said: string[] = [];
    while (texts.nextNode()) said.push(texts.currentNode.textContent!.trim());
    return said.filter(Boolean).join(' ');
  });
/** What each of its three buttons is at */
const buttons = () =>
  ['Back up', 'Restore…', 'Reset app…'].map((name) =>
    button(name).getAttribute('aria-busy') === 'true' ? 'busy' : button(name).disabled ? 'off' : 'on',
  );
const asked = (name: string) => app.asked.filter(([each]) => each === name).map(([, args]) => args);
const questions = () => prompts.confirmations.map(({ title, text }: Confirmation) => `${title} ${text}`);

describe('backing up', () => {
  it('copies what is asked for to the folder in the field, and says where it is', async () => {
    await open();
    expect(button('Back up').disabled).toBe(true);
    write('Back up to', '~/Backups');
    write('Name', 'weekly');
    byRole('checkbox', 'With the history of flow runs').click();
    await settle();
    await press('Back up');
    expect(asked('exportBackup')).toEqual([{ folder: '~/Backups', name: 'weekly', withRunHistory: true }]);
    expect(field('Name').value).toBe('');

    show({ backup: { at: Date.now(), result: '/home/me/Backups/weekly' } });
    await settle();
    expect(ends()[0]).toMatch(/^Backed up Today, .*\/home\/me\/Backups\/weekly Show in folder$/);
    await press('Show in folder');
    expect(bridge.showItemInFolder).toHaveBeenCalledWith('/home/me/Backups/weekly');
    expect(prompts.notices).toEqual([]);
  });

  it.each([
    ['folder', 'Back up to', 'Give the whole path of the folder.'],
    ['name', 'Name', 'There is something at /backups/weekly already.'],
  ])('says beside the field what is wrong with the %s, until one of them is changed', async (kind, name, message) => {
    localStorage.setItem('host/settings:backup-folder', 'backups');
    does.exportBackup = async () => {
      throw new Refusal(kind, message);
    };
    await open();
    await press('Back up');
    expect(problemOf(name)).toContain(message);
    expect(document.activeElement, 'where it is put right').toBe(field(name));
    expect(prompts.notices).toEqual([]);
    write('Name', 'monthly');
    await settle();
    expect(problemOf(name)).toBeUndefined();
  });

  it('knows its folder again the next time the app runs, and takes one from the system’s dialog', async () => {
    await open();
    await press('Back up to: choose a folder…');
    expect(field('Back up to').value).toBe('/chosen');
    unmountAll();
    await open();
    expect(field('Back up to').value).toBe('/chosen');

    bridge.selectDirectory.mockResolvedValueOnce(null);
    await press('Back up to: choose a folder…');
    expect(field('Back up to').value).toBe('/chosen');
  });
});

describe('what goes on', () => {
  const ready = async () => {
    for (const name of ['backup-folder', 'restore-folder']) localStorage.setItem(`host/settings:${name}`, '/backups/weekly');
    await open();
  };

  it('is shown whoever began it, and leaves the rest until it is done', async () => {
    await ready();
    expect(buttons()).toEqual(['on', 'on', 'on']);
    for (const [doing, shown] of [
      ['backup', ['busy', 'off', 'off']],
      ['restore', ['off', 'busy', 'off']],
      ['reset', ['off', 'off', 'busy']],
    ] as const) {
      show({ doing });
      await settle();
      expect(buttons()).toEqual(shown);
    }
  });

  it('is shown as soon as it is asked for, before the app says so', async () => {
    const backup = underWay<string>();
    does.exportBackup = backup.run;
    await ready();
    await press('Back up');
    expect(buttons()).toEqual(['busy', 'off', 'off']);
    await press('Back up');
    expect(asked('exportBackup')).toHaveLength(1);
    backup.resolve('/backups/weekly/one');
    await settle();
    expect(buttons()).toEqual(['on', 'on', 'on']);
  });

  it('is found with how it ended by whoever opens the page after that', async () => {
    const at = Date.UTC(2026, 11, 1, 9, 30);
    work = {
      backup: { at, problem: 'The disk is full' },
      restore: { at, result: RESTORED },
      reset: { at, problem: 'The files are locked' },
    };
    await open();
    const when = formatDateTime(at);
    expect(ends()).toEqual([
      `The backup failed ${when} The disk is full`,
      `Restored ${when}`,
      `The app could not be reset ${when} The files are locked`,
    ]);
  });

  it('is told in a notice when nobody is on the page by then', async () => {
    const [backup, failing] = [underWay<string>(), underWay<RestoredBackup>()];
    [does.exportBackup, does.importBackup] = [backup.run, failing.run];
    await ready();
    await press('Back up');
    unmountAll();
    backup.resolve('/backups/weekly/one');
    await settle();
    expect(prompts.notices).toEqual([{ kind: 'success', title: 'Backed up', text: '/backups/weekly/one' }]);

    answers = [true];
    await open();
    await press('Restore…');
    unmountAll();
    failing.reject(new Refusal('failed', 'The disk is full'));
    await settle();
    expect(prompts.notices[1]).toEqual({ kind: 'error', title: 'The backup could not be restored', text: 'The disk is full' });
  });

  it.each([
    ['busy', 'A pack is being installed.', 'A pack is being installed.'],
    ['disconnected', 'The link closed', 'The app’s backend stopped before it was done. Look at what is there before you try again.'],
  ])('is told in a notice when the app keeps no end of it: %s', async (kind, message, text) => {
    does.exportBackup = async () => {
      throw new Refusal(kind, message);
    };
    await ready();
    await press('Back up');
    expect(prompts.notices).toEqual([{ kind: 'error', title: 'The backup failed', text }]);
    expect(buttons()).toEqual(['on', 'on', 'on']);
  });
});

describe('restoring', () => {
  const about = () => [...document.querySelectorAll('dd')].map((said) => said.textContent);

  it('says what the backup in the folder is, and that there is none', async () => {
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    await open();
    expect(about()).toEqual([
      `${formatDateTime(BACKUP.timestamp)}, by version 0.4.0`,
      'What you made, your settings, and your pictures and files',
      formatSize(BACKUP.size),
    ]);
    await press('Restore from: choose a folder…');
    expect(field('Restore from').value).toBe('/chosen');
    expect(about()).toEqual([]);
    expect(problemOf('Restore from')).toContain('There is no backup in this folder.');
    expect(button('Restore…').disabled).toBe(true);
  });

  it('looks into a folder once it is typed, and says and restores nothing of another one until then', async () => {
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    await open();
    vi.useFakeTimers();
    write('Restore from', '/locked');
    await vi.advanceTimersByTimeAsync(299);
    expect(app.read.backup).toEqual({ folder: '/backups/weekly' });
    expect([about(), button('Restore…').disabled, problemOf('Restore from')]).toEqual([[], true, undefined]);
    await vi.advanceTimersByTimeAsync(1);
    expect(app.read.backup).toEqual({ folder: '/locked' });
    expect(problemOf('Restore from')).toContain('permission denied');
    write('Restore from', '  ');
    await vi.advanceTimersByTimeAsync(0);
    expect(problemOf('Restore from')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(300);
    expect(problemOf('Restore from')).toBeUndefined();
  });

  it('looks again into a folder that had none once a backup is made', async () => {
    localStorage.setItem('host/settings:restore-folder', '/backups/new');
    await open();
    expect(problemOf('Restore from')).toBeDefined();
    backups['/backups/new'] = BACKUP;
    show({ backup: { at: Date.now(), result: '/backups/new' } });
    await settle();
    expect(problemOf('Restore from')).toBeUndefined();
    expect(button('Restore…').disabled).toBe(false);
  });

  it.each<[string, Partial<BackupSummary>, RegExp, boolean]>([
    ['the data alone', { hasMedia: false }, /replaces what you made and your settings\./, true],
    [
      'everything',
      { databases: ['lmdb', 'runHistory'] },
      /replaces what you made, your settings, the history of flow runs, and your pictures and files\./,
      false,
    ],
  ])('names what goes before a backup of %s is restored, and does nothing when the person backs out', async (_what, held, goes, stays) => {
    backups['/backups/weekly'] = { ...BACKUP, ...held };
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    await open();
    await press('Restore…');
    expect(prompts.confirmations).toMatchObject([{ title: 'Restore this backup?', action: 'Restore', danger: true }]);
    expect(questions()[0]).toMatch(goes);
    expect(questions()[0]!.includes('The history of flow runs stays as it is')).toBe(stays);
    expect(questions()[0]).toContain('cannot be undone');
    expect(asked('importBackup')).toEqual([]);
  });

  it('says in words what of it stayed as it was, and whose data can’t be seen here', async () => {
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    answers = [true];
    await open();
    await press('Restore…');
    expect(asked('importBackup')).toEqual([{ folder: '/backups/weekly', skipUnknownDatabases: false }]);
    const result: RestoredBackup = {
      databases: ['lmdb'],
      missingDatabases: ['runHistory'],
      unknownEntityTypes: [
        { type: 'Recipe', count: 8, pack: 'Cooking' },
        { type: 'Ingredient', count: 4, pack: 'Cooking' },
        { type: 'Relic', count: 1 },
      ],
    };
    show({ restore: { at: Date.now(), result } });
    await settle();
    const said = ends()[1];
    expect(said).toContain('The backup has lost the history of flow runs, so what you had of that stayed as it was.');
    expect(said).toContain('The pack “Cooking” isn’t running here. What it keeps came back too (12 entries)');
    expect(said).toContain('1 entry came back of a pack that isn’t here (Relic).');
  });

  it.each([true, false])('asks again about a backup of a newer app before it leaves out what it can’t take: %s', async (goesOn) => {
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    does.importBackup = async ({ skipUnknownDatabases }) => {
      if (!skipUnknownDatabases) throw new Refusal('unknown-databases', 'It holds more', { databases: ['searchIndex'] });
      return RESTORED;
    };
    answers = [true, goesOn];
    await open();
    await press('Restore…');
    expect(questions()[1]).toMatch(/also holds searchIndex, .* Nothing has been changed yet\./);
    expect(asked('importBackup')).toHaveLength(goesOn ? 2 : 1);
    expect(prompts.notices).toEqual([]);
  });
});

describe('resetting', () => {
  it('names what goes, and does nothing when the person backs out', async () => {
    await open();
    await press('Reset app…');
    expect(prompts.confirmations).toMatchObject([{ action: 'Erase everything', danger: true }]);
    for (const what of ['What you made', 'pictures and files', 'settings', 'history of flow runs', 'API keys', 'cannot be undone'])
      expect(questions()[0]).toContain(what);
    expect(app.asked).toEqual([]);
  });

  it('starts the app over once everything is erased, and asks for that where the window can’t', async () => {
    const reset = underWay<void>();
    does.resetApp = reset.run;
    answers = [true, true];
    await open();
    await press('Reset app…');
    expect(bridge.relaunch).not.toHaveBeenCalled();
    reset.resolve();
    await settle();
    expect(bridge.relaunch).toHaveBeenCalledOnce();
    expect(prompts.notices).toEqual([]);

    Reflect.deleteProperty(window, 'electronAPI');
    await press('Reset app…');
    expect(prompts.notices).toEqual([{ kind: 'warning', title: 'Everything is erased', text: 'Close apack and open it again to finish.' }]);
  });

  it('leaves the app running when it could not be reset', async () => {
    does.resetApp = async () => {
      throw new Refusal('failed', 'The files are locked');
    };
    answers = [true];
    await open();
    await press('Reset app…');
    expect(bridge.relaunch).not.toHaveBeenCalled();
    // The app keeps how it ended, which the page shows
    expect(prompts.notices).toEqual([]);
  });
});

describe('a backup first', () => {
  const FIRST = [
    ['Restore…', 'importBackup'],
    ['Reset app…', 'resetApp'],
  ] as const;
  beforeEach(() => {
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
  });

  it.each(FIRST)('is made of all there is, after which %s asks again and says where it is', async (name, ask) => {
    localStorage.setItem('host/settings:backup-folder', '/backups');
    answers = ['instead', true];
    await open();
    write('Name', 'half written');
    await press(name);
    expect(asked('exportBackup')).toEqual([{ folder: '/backups', withRunHistory: true }]);
    expect(questions()).toHaveLength(2);
    expect(questions()[1]).toContain('What there is now is backed up in /backups/by the time.');
    expect(prompts.notices, 'the question says it').toEqual([]);
    expect(prompts.confirmations[1]!.instead).toBeUndefined();
    expect(asked(ask)).toHaveLength(1);
  });

  it.each(FIRST)('asks where to when no folder is known, and leaves %s undone without one', async (name, ask) => {
    bridge.selectDirectory.mockResolvedValueOnce(null);
    answers = ['instead', 'instead', true];
    await open();
    await press(name);
    expect([asked('exportBackup'), questions().length]).toEqual([[], 1]);
    await press(name);
    expect(asked('exportBackup')).toMatchObject([{ folder: '/chosen' }]);
    expect(asked(ask)).toHaveLength(1);
  });

  it('that could not be made is no reason to go on', async () => {
    localStorage.setItem('host/settings:backup-folder', 'backups');
    does.exportBackup = async () => {
      throw new Refusal('folder', 'Give the whole path of the folder.');
    };
    answers = ['instead', true];
    await open();
    await press('Reset app…');
    expect(problemOf('Back up to')).toContain('Give the whole path of the folder.');
    expect(document.activeElement, 'far from what was pressed').toBe(field('Back up to'));
    expect([questions().length, asked('resetApp')]).toEqual([1, []]);
  });

  it('that failed is told where the person is, who doesn’t see how backing up ended', async () => {
    localStorage.setItem('host/settings:backup-folder', '/backups');
    does.exportBackup = async () => {
      throw new Refusal('failed', 'The disk is full');
    };
    answers = ['instead', true];
    await open();
    await press('Reset app…');
    expect(prompts.notices).toEqual([{ kind: 'error', title: 'The backup failed', text: 'The disk is full' }]);
    expect([questions().length, asked('resetApp')]).toEqual([1, []]);
  });

  it('asks nothing more of a person who has left the page meanwhile', async () => {
    localStorage.setItem('host/settings:backup-folder', '/backups');
    const backup = underWay<string>();
    does.exportBackup = backup.run;
    answers = ['instead', true];
    await open();
    await press('Reset app…');
    unmountAll();
    backup.resolve('/backups/one');
    await settle();
    expect([questions().length, asked('resetApp')]).toEqual([1, []]);
    expect(prompts.notices).toMatchObject([{ title: 'Backed up' }]);
  });
});
