import type { Component } from 'vue';
import type { MoveKey } from '../../composables/useMoveKeys.ts';

/** One thing in a tree: a file, a page, a row of a table */
export interface TreeNode<T = unknown> {
  id: string;
  name: string;
  icon?: Component;
  /** What is under it. An empty list is a branch that holds nothing; a leaf has none */
  children?: readonly TreeNode<T>[];
  /** It is a branch whose children aren't known yet: opening it asks for them, with `load` */
  isBranch?: boolean;
  /** Why its children can't be shown, said in their place */
  problem?: string;
  /** Drawn faint, with a name that can still be read: done, hidden, ignored */
  isFaint?: boolean;
  /** It is what is open, where the selection doesn't say so: several can be selected, or something else */
  isCurrent?: boolean;
  /** What it is, for the slots and the events that are given it */
  data: T;
}

export interface TreeRow<T> {
  node: TreeNode<T>;
  parent: TreeNode<T> | undefined;
  /** 1 for what is at the top */
  level: number;
  /** Its place among its siblings, from 1, and how many they are */
  position: number;
  count: number;
  isBranch: boolean;
  isOpen: boolean;
  /** What is said under it while its children can't be drawn: they are on their way, there are none, or why not */
  note: 'loading' | 'empty' | 'problem' | undefined;
}

const isBranch = (node: TreeNode): boolean => node.children !== undefined || node.isBranch === true;

/** The rows a tree shows from top to bottom: every node whose branches above it are all open */
export function shownRows<T>(nodes: readonly TreeNode<T>[], open: ReadonlySet<string>): TreeRow<T>[] {
  const rows: TreeRow<T>[] = [];
  const add = (siblings: readonly TreeNode<T>[], parent: TreeNode<T> | undefined, level: number) => {
    siblings.forEach((node, index) => {
      const isOpen = isBranch(node) && open.has(node.id);
      const note = !isOpen
        ? undefined
        : node.problem
          ? 'problem'
          : !node.children
            ? 'loading'
            : node.children.length === 0
              ? 'empty'
              : undefined;
      rows.push({ node, parent, level, position: index + 1, count: siblings.length, isBranch: isBranch(node), isOpen, note });
      if (isOpen && node.children) add(node.children, node, level + 1);
    });
  };
  add(nodes, undefined, 1);
  return rows;
}

/** Of these nodes, those that are under none of the others: moving a folder takes what is in it along */
export function topmost<T>(rows: readonly TreeRow<T>[], ids: ReadonlySet<string>): TreeNode<T>[] {
  const taken = new Set<TreeNode<T>>();
  const found: TreeNode<T>[] = [];
  for (const { node, parent } of rows) {
    // A row comes after the one it is under, which says of itself whether something above it is taken
    if (parent && taken.has(parent)) taken.add(node);
    else if (ids.has(node.id)) {
      taken.add(node);
      found.push(node);
    }
  }
  return found;
}

/** Where something is put: beside a node, or under it. With no node, at the end of the top level */
export interface TreePlace<T = unknown> {
  target: TreeNode<T> | undefined;
  position: 'before' | 'after' | 'inside';
}

export interface TreeMove<T = unknown> extends TreePlace<T> {
  nodes: TreeNode<T>[];
}

/** Whether a node is one of these, or under one of them */
export function isWithin<T>(node: TreeNode<T>, nodes: readonly TreeNode<T>[]): boolean {
  return nodes.some((other) => other.id === node.id || (other.children !== undefined && isWithin(node, other.children)));
}

/**
 * Where a key moves a node of an ordered tree: up and down past a sibling, in under the one above it, and out beside
 * the one it is under. `undefined` where there is nowhere to go.
 */
export function stepOf<T>(rows: readonly TreeRow<T>[], id: string, key: MoveKey): TreePlace<T> | undefined {
  const row = rows.find(({ node }) => node.id === id);
  if (!row) return undefined;
  const siblings = rows.filter(({ parent, level }) => parent === row.parent && level === row.level);
  const at = siblings.indexOf(row);
  const above = siblings[at - 1]?.node;
  const below = siblings[at + 1]?.node;
  if (key === 'ArrowUp') return above && { target: above, position: 'before' };
  if (key === 'ArrowDown') return below && { target: below, position: 'after' };
  if (key === 'ArrowRight') return above && { target: above, position: 'inside' };
  return row.parent && { target: row.parent, position: 'after' };
}
