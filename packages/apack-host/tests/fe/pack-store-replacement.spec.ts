import { state } from '@apackdev/state';
import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { describe, expect, it, vi } from 'vitest';
import type { PackFERegistration } from '@apackdev/sdk/fe';
import type { StepDefinition } from '@apackdev/sdk/steps';

const formTarget = { kind: 'pack', packId: 'owner', groupId: 'preferences' } as const;

const registration = (name: string): PackFERegistration => ({
  id: 'owner',
  features: { code: { designation: 'editor', surface: { label: name, state: state()({}) } } },
  settingsForms: { preferences: { name } },
  appExtensions: { toolbar: { name } },
});

/** A registry holding the pack's first frontend, and what its listeners hear from here on */
function replacing() {
  const packs = createNativeFrontendTestRegistry();
  packs.registerFixture(registration('Old'));
  const notified = vi.fn();
  packs.onChanged(notified);
  return { packs, notified };
}

describe('prepared frontend replacement', () => {
  it('refuses a role another pack holds, and keeps the frontend that was there', () => {
    const { packs, notified } = replacing();
    const step: StepDefinition = { type: 'taken', node: { label: 'Taken' } };
    packs.registerFixture({ id: 'neighbour', features: { occupied: { designation: 'reserved' } } });
    notified.mockClear();
    const previous = packs.settingsForm(formTarget);
    expect(() => packs.replaceFixture({ ...registration('New'), features: { code: { designation: 'reserved' } }, steps: [step] })).toThrow(
      /Designation collision/,
    );
    expect(step.fe?.components).toBeUndefined();
    expect(packs.settingsForm(formTarget)).toBe(previous);
    expect(packs.getRegisteredSurfaces()[0].label).toBe('Old');
    expect(notified).not.toHaveBeenCalled();
  });

  it('publishes a replacement whole, once', () => {
    const { packs, notified } = replacing();
    notified.mockImplementation(() => {
      expect(packs.settingsForm(formTarget)).toMatchObject({ name: 'New' });
      expect(packs.getRegisteredSurfaces().map(({ label }) => label)).toEqual(['New']);
    });
    packs.replaceFixture(registration('New'));
    expect(notified).toHaveBeenCalledOnce();
    expect(packs.designation('editor')).toBe('owner/code');
  });

  it('stages a candidate without publishing it, and gives it up on disposal', () => {
    const { packs, notified } = replacing();
    const candidate = packs.prepareFixture(registration('New'), true);
    expect(candidate.surfaces.map(({ label }) => label)).toEqual(['New']);
    candidate.dispose();
    candidate.dispose();
    expect(() => candidate.commit()).toThrow('pending');
    expect(packs.settingsForm(formTarget)).toMatchObject({ name: 'Old' });
    expect(notified).not.toHaveBeenCalled();
  });

  it('refuses to publish a candidate the registry changed under', () => {
    const { packs } = replacing();
    const candidate = packs.prepareFixture(registration('New'), true);
    packs.registerFixture({ id: 'other' });
    expect(() => candidate.commit()).toThrow('changed while');
    expect(packs.settingsForm(formTarget)).toMatchObject({ name: 'Old' });
    expect(packs.hasPackFE('other')).toBe(true);
  });

  it('publishes nothing when what is committed with it fails', () => {
    const { packs, notified } = replacing();
    const candidate = packs.prepareFixture(registration('New'), true);
    expect(() =>
      candidate.commit(() => {
        throw new Error('style commit refused');
      }),
    ).toThrow('style commit refused');
    expect(() => candidate.commit()).toThrow('pending');
    expect(packs.settingsForm(formTarget)).toMatchObject({ name: 'Old' });
    expect(notified).not.toHaveBeenCalled();
  });

  it('refuses duplicate roles within one owner', () => {
    const packs = createNativeFrontendTestRegistry();
    expect(() =>
      packs.registerFixture({ id: 'owner', features: { first: { designation: 'editor' }, second: { designation: 'editor' } } }),
    ).toThrow('declares designation "editor" twice');
    expect(packs.designation('editor')).toBeUndefined();
    expect(packs.hasPackFE('owner')).toBe(false);
  });

  it('captures feature membership and role values once', () => {
    const packs = createNativeFrontendTestRegistry();
    const id = vi.fn(() => 'owner');
    const role = vi.fn(() => 'editor');
    const features = vi.fn(() => ({
      code: {
        get designation() {
          return role();
        },
      },
    }));
    packs.registerPackFE(
      { kind: 'native', declaration: { id: 'owner', features: { code: { description: 'Fixture.', designation: 'editor' } } } },
      {
        get id() {
          return id();
        },
        get features() {
          return features();
        },
      },
    );
    packs.registerFixture({ id: 'other' });
    packs.unregisterPackFE('owner');
    expect(id).toHaveBeenCalledOnce();
    expect(features).toHaveBeenCalledOnce();
    expect(role).toHaveBeenCalledOnce();
    expect(packs.designation('editor')).toBeUndefined();
  });

  it('prepares a removal without publishing it until it commits', () => {
    const { packs, notified } = replacing();
    packs.prepareUnregisterPackFE('owner').dispose();
    const removal = packs.prepareUnregisterPackFE('owner');
    expect(packs.hasPackFE('owner')).toBe(true);
    expect(notified).not.toHaveBeenCalled();
    removal.commit();
    expect(packs.hasPackFE('owner')).toBe(false);
    expect(packs.settingsForm(formTarget)).toBeUndefined();
  });

  it('never rereads authored collection membership during another commit or removal', () => {
    const packs = createNativeFrontendTestRegistry();
    const type = vi.fn(() => 'captured');
    const steps: StepDefinition[] = [
      {
        get type() {
          return type();
        },
        node: { label: 'Captured' },
      },
    ];
    packs.registerPackFE(
      { kind: 'native', declaration: { id: 'owner', steps: { captured: { node: { label: 'Captured' } } } } },
      { id: 'owner', steps },
    );
    steps.length = 0;
    packs.registerFixture({ id: 'other' });
    expect(type).toHaveBeenCalledOnce();
    expect(packs.stepBindings().get('captured')).toBeDefined();
    packs.unregisterPackFE('owner');
    expect(packs.stepBindings().get('captured')).toBeUndefined();
  });
});
