import type { BundledGamePresetDefinition, PresetHierarchySegment } from "./presets/shared";

export type { PresetHierarchySegment } from "./presets/shared";

export type BundledPresetTreeNode =
  | {
      kind: "group";
      id: string;
      category: string;
      name: string;
      children: BundledPresetTreeNode[];
    }
  | {
      kind: "preset";
      presetId: string;
    };

function compareTreeNodes(
  left: BundledPresetTreeNode,
  right: BundledPresetTreeNode,
  presetNames: ReadonlyMap<string, string>,
): number {
  if (left.kind === "group" && right.kind === "group") {
    const nameOrder = left.name.localeCompare(right.name);
    if (nameOrder !== 0) {
      return nameOrder;
    }
    return left.category.localeCompare(right.category);
  }

  if (left.kind === "preset" && right.kind === "preset") {
    const leftName = presetNames.get(left.presetId) ?? left.presetId;
    const rightName = presetNames.get(right.presetId) ?? right.presetId;
    return leftName.localeCompare(rightName);
  }

  return left.kind === "group" ? -1 : 1;
}

function findOrCreateGroup(
  nodes: BundledPresetTreeNode[],
  segment: PresetHierarchySegment,
  presetNames: ReadonlyMap<string, string>,
): BundledPresetTreeNode[] {
  const existing = nodes.find(
    (node): node is Extract<BundledPresetTreeNode, { kind: "group" }> =>
      node.kind === "group" && node.id === segment.id,
  );

  if (existing) {
    return existing.children;
  }

  nodes.push({
    kind: "group",
    id: segment.id,
    category: segment.category,
    name: segment.name,
    children: [],
  });
  nodes.sort((left, right) => compareTreeNodes(left, right, presetNames));
  return nodes.find(
    (node): node is Extract<BundledPresetTreeNode, { kind: "group" }> =>
      node.kind === "group" && node.id === segment.id,
  )!.children;
}

function countPresetsInTree(node: BundledPresetTreeNode): number {
  if (node.kind === "preset") {
    return 1;
  }
  return node.children.reduce((sum, child) => sum + countPresetsInTree(child), 0);
}

function findSolePreset(
  node: BundledPresetTreeNode,
): Extract<BundledPresetTreeNode, { kind: "preset" }> | null {
  if (node.kind === "preset") {
    return node;
  }
  for (const child of node.children) {
    const hit = findSolePreset(child);
    if (hit) {
      return hit;
    }
  }
  return null;
}

const KEEP_UNARY_GROUP_CATEGORIES = new Set(["Continent", "Country", "Constituent country"]);

function collapseUnaryPresetChains(
  nodes: BundledPresetTreeNode[],
  presetNames: ReadonlyMap<string, string>,
): BundledPresetTreeNode[] {
  const collapsed: BundledPresetTreeNode[] = [];
  for (const node of nodes) {
    if (node.kind === "preset") {
      collapsed.push(node);
      continue;
    }
    const children = collapseUnaryPresetChains(node.children, presetNames);
    const group: BundledPresetTreeNode = { ...node, children };
    const keep = KEEP_UNARY_GROUP_CATEGORIES.has(node.category) || countPresetsInTree(group) !== 1;
    if (keep) {
      collapsed.push(group);
    } else {
      const sole = findSolePreset(group);
      collapsed.push(sole ?? group);
    }
  }
  return collapsed.sort((left, right) => compareTreeNodes(left, right, presetNames));
}

export function buildBundledPresetTree(
  definitions: readonly BundledGamePresetDefinition[],
): BundledPresetTreeNode[] {
  const presetNames = new Map(definitions.map((definition) => [definition.id, definition.name]));
  const root: BundledPresetTreeNode[] = [];

  for (const definition of definitions) {
    let children = root;
    for (const segment of definition.hierarchy) {
      children = findOrCreateGroup(children, segment, presetNames);
    }

    children.push({ kind: "preset", presetId: definition.id });
    children.sort((left, right) => compareTreeNodes(left, right, presetNames));
  }

  return collapseUnaryPresetChains(root, presetNames);
}

export function formatBundledPresetLocation(definition: BundledGamePresetDefinition): string {
  return definition.hierarchy.map((segment) => segment.name).join(" · ");
}

export function formatBundledPresetSelectGroupLabel(
  definition: BundledGamePresetDefinition,
): string {
  const { hierarchy } = definition;
  if (hierarchy.length === 0) {
    return "Bundled";
  }
  if (hierarchy.length === 1) {
    return hierarchy[0]!.name;
  }
  return hierarchy
    .slice(0, -1)
    .map((segment) => segment.name)
    .join(" · ");
}

export interface BundledPresetSelectGroup {
  label: string;
  options: Array<{ presetId: string; name: string }>;
}

export function buildBundledPresetSelectGroups(
  definitions: readonly BundledGamePresetDefinition[],
): BundledPresetSelectGroup[] {
  const groups = new Map<string, BundledPresetSelectGroup>();

  for (const definition of definitions) {
    const label = formatBundledPresetSelectGroupLabel(definition);
    const group = groups.get(label) ?? { label, options: [] };
    group.options.push({ presetId: definition.id, name: definition.name });
    groups.set(label, group);
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      options: [...group.options].sort((left, right) => left.name.localeCompare(right.name)),
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}
