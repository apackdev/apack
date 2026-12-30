// The page "Your data": what it asks for and what it asks first, what every window shows of what goes on, and where the
// person hears how it ended
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataWork, SettingsFeature } from '@apackdev/host/fe';
import type { FeatureAsks, ViewsOf } from '@apackdev/sdk/define';
import type { Confirmation } from '@apackdev/sdk/fe';
import type { BackupInspection, BackupSummary, RestoredBackup } from '@apackdev/sdk/services';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import { formatDateTime, formatSize } from '@apackdev/ui/format';
import YourData from '@/views/settings/pages/data/YourData.vue';
import { fakeFeature, Refusal } from '../../_support/feature.ts';

type Asks = FeatureAsks<SettingsFeature>;

const BACKUP: BackupSummary = {
  timestamp: Date.UTC(2026, 10, 3, 14, 5),
  appVersion: '0.4.0',
  parts: ['database', 'media'],
  missing: [],
  unknownDatabases: [],
  size: 2_100_000,
};
const RESTORED: RestoredBackup = { parts: ['database', 'media'], missing: [], unknownEntityTypes: [] };

const NONE: BackupInspection = { problem: 'No backup found in this folder' };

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
        const found = backups[folder];
        return found ? { found } : NONE;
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
  eraseDrafts: vi.fn(async () => {}),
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
    drafts: { erase: bridge.eraseDrafts },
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
  ['Back up', 'Restore…', 'Reset apack…'].map((name) =>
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
    byRole('checkbox', 'Include flow run history').click();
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
    ['folder', 'Back up to', "Enter the folder's full path."],
    ['name', 'Name', '/backups/weekly already exists.'],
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
      `Couldn't back up ${when} The disk is full`,
      `Restored ${when}`,
      `Couldn't reset apack ${when} The files are locked`,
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
    expect(prompts.notices[1]).toEqual({ kind: 'error', title: "Couldn't restore the backup", text: 'The disk is full' });
  });

  it.each([
    ['busy', 'A pack is being installed.', 'A pack is being installed.'],
    ['disconnected', 'The link closed', "apack's backend stopped before it finished. Check your data before you try again."],
  ])('is told in a notice when the app keeps no end of it: %s', async (kind, message, text) => {
    does.exportBackup = async () => {
      throw new Refusal(kind, message);
    };
    await ready();
    await press('Back up');
    expect(prompts.notices).toEqual([{ kind: 'error', title: "Couldn't back up", text }]);
    expect(buttons()).toEqual(['on', 'on', 'on']);
  });
});

describe('restoring', () => {
  const about = () => [...document.querySelectorAll('dd')].map((said) => said.textContent);

  it('says what the backup in the folder is, and why there is none', async () => {
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    await open();
    expect(about()).toEqual([
      `${formatDateTime(BACKUP.timestamp)}, with apack 0.4.0`,
      'Your content, your settings, and your images and files',
      formatSize(BACKUP.size),
    ]);
    await press('Restore from: choose a folder…');
    expect(field('Restore from').value).toBe('/chosen');
    expect(about()).toEqual([]);
    expect(problemOf('Restore from')).toContain('No backup found in this folder');
    expect(button('Restore…').disabled).toBe(true);
  });

  it('says what a backup has lost, and nothing of when it was made when that isn’t known', async () => {
    backups['/backups/weekly'] = { ...BACKUP, timestamp: undefined, parts: ['database'], missing: ['runHistory', 'media'] };
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    await open();
    expect(about()).toEqual([
      'Your content and your settings',
      'Your flow run history and your images and files, which this backup once had',
      formatSize(BACKUP.size),
    ]);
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

  it.each<[string, BackupSummary['parts'], RegExp, string | undefined]>([
    ['the data alone', ['database'], /replaces your content and your settings\./, 'your flow run history and your images and files'],
    [
      'the data and the pictures',
      ['database', 'media'],
      /replaces your content, your settings, and your images and files\./,
      'your flow run history',
    ],
    [
      'everything',
      ['database', 'runHistory', 'media'],
      /replaces your content, your settings, your flow run history, and your images and files\./,
      undefined,
    ],
  ])(
    'names what goes and what stays before a backup of %s is restored, and does nothing when the person backs out',
    async (_what, parts, goes, stays) => {
      backups['/backups/weekly'] = { ...BACKUP, parts };
      localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
      await open();
      await press('Restore…');
      expect(prompts.confirmations).toMatchObject([{ title: 'Restore this backup?', action: 'Restore', danger: true }]);
      const question = questions()[0]!;
      expect(question).toMatch(goes);
      expect(/Not in the backup, so kept as it is: (.*)\./.exec(question)?.[1]).toBe(stays);
      expect(question).toContain('running flows, scripts and agents are stopped');
      expect(question).toContain("can't be undone");
      expect(question).not.toContain('newer version');
      expect(asked('importBackup')).toEqual([]);
    },
  );

  it('says in words what of it stayed as it was, and whose data can’t be seen here', async () => {
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    answers = [true];
    await open();
    await press('Restore…');
    expect(asked('importBackup')).toEqual([{ folder: '/backups/weekly', skipUnknownDatabases: false }]);
    const result: RestoredBackup = {
      parts: ['database'],
      missing: ['runHistory'],
      unknownEntityTypes: [
        { type: 'Recipe', count: 8, pack: 'Cooking' },
        { type: 'Ingredient', count: 4, pack: 'Cooking' },
        { type: 'Relic', count: 1 },
      ],
    };
    show({ restore: { at: Date.now(), result } });
    await settle();
    const said = ends()[1];
    expect(said).toContain('The backup is missing your flow run history, so the current data was kept.');
    expect(said).toContain("The pack “Cooking” isn't running. Its data was restored too (12 entries)");
    expect(said).toContain("The backup also contains 1 entry from a pack that isn't installed (Relic).");
  });

  it.each([true, false])(
    'says of a backup of a newer app what it can’t take, and leaves that out once it is told to: %s',
    async (goesOn) => {
      backups['/backups/weekly'] = { ...BACKUP, unknownDatabases: ['searchIndex'] };
      localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
      answers = [goesOn];
      await open();
      await press('Restore…');
      expect(questions()).toEqual([
        expect.stringMatching(/newer version of apack\. It also contains searchIndex, which this version can't restore\./),
      ]);
      expect(asked('importBackup')).toEqual(goesOn ? [{ folder: '/backups/weekly', skipUnknownDatabases: true }] : []);
    },
  );

  it('tells of a backup that holds more by then than the person was asked about', async () => {
    localStorage.setItem('host/settings:restore-folder', '/backups/weekly');
    does.importBackup = async () => {
      throw new Refusal('unknown-databases', 'It also holds searchIndex');
    };
    answers = [true];
    await open();
    await press('Restore…');
    expect(prompts.notices).toEqual([{ kind: 'error', title: "Couldn't restore the backup", text: 'It also holds searchIndex' }]);
  });
});

describe('resetting', () => {
  it('names what goes, and does nothing when the person backs out', async () => {
    await open();
    await press('Reset apack…');
    expect(prompts.confirmations).toMatchObject([{ action: 'Erase everything', danger: true }]);
    for (const what of [
      'your content',
      'unsaved changes',
      'images and files',
      'settings',
      'flow run history',
      'API keys',
      "can't be undone",
    ])
      expect(questions()[0]).toContain(what);
    expect(app.asked).toEqual([]);
  });

  it('starts the app over once everything is erased, what nobody saved too, and asks for that where the window can’t', async () => {
    const reset = underWay<void>();
    does.resetApp = reset.run;
    answers = [true, true];
    await open();
    await press('Reset apack…');
    expect([bridge.eraseDrafts, bridge.relaunch].map(({ mock }) => mock.calls.length)).toEqual([0, 0]);
    reset.resolve();
    await settle();
    expect(bridge.relaunch).toHaveBeenCalledOnce();
    // A window that closes says what is left in it
    expect(bridge.eraseDrafts).toHaveBeenCalledBefore(bridge.relaunch);
    expect(prompts.notices).toEqual([]);

    Reflect.deleteProperty(window, 'electronAPI');
    await press('Reset apack…');
    expect(prompts.notices).toEqual([{ kind: 'warning', title: 'Everything was erased', text: 'Quit apack and open it again to finish.' }]);
  });

  it('leaves the app running when it could not be reset', async () => {
    does.resetApp = async () => {
      throw new Refusal('failed', 'The files are locked');
    };
    answers = [true];
    await open();
    await press('Reset apack…');
    expect([bridge.eraseDrafts, bridge.relaunch].map(({ mock }) => mock.calls.length)).toEqual([0, 0]);
    // The app keeps how it ended, which the page shows
    expect(prompts.notices).toEqual([]);
  });
});

describe('a backup first', () => {
  const FIRST = [
    ['Restore…', 'importBackup'],
    ['Reset apack…', 'resetApp'],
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
    expect(questions()[1]).toContain('Your current data is backed up in /backups/by the time.');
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
      throw new Refusal('folder', "Enter the folder's full path.");
    };
    answers = ['instead', true];
    await open();
    await press('Reset apack…');
    expect(problemOf('Back up to')).toContain("Enter the folder's full path.");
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
    await press('Reset apack…');
    expect(prompts.notices).toEqual([{ kind: 'error', title: "Couldn't back up", text: 'The disk is full' }]);
    expect([questions().length, asked('resetApp')]).toEqual([1, []]);
  });

  it('asks nothing more of a person who has left the page meanwhile', async () => {
    localStorage.setItem('host/settings:backup-folder', '/backups');
    const backup = underWay<string>();
    does.exportBackup = backup.run;
    answers = ['instead', true];
    await open();
    await press('Reset apack…');
    unmountAll();
    backup.resolve('/backups/one');
    await settle();
    expect([questions().length, asked('resetApp')]).toEqual([1, []]);
    expect(prompts.notices).toMatchObject([{ title: 'Backed up' }]);
  });
});
