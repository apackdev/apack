/** The id of a tree item's element, by which the tree says which item it stands on; an id can't hold a space */
export const treeItemId = (path: string) => `explorer-item-${encodeURIComponent(path)}`;
