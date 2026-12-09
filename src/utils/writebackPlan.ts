/**
 * Write-back planning — attributes document edits to source locations in a
 * Blueprint bundle and produces minimal textual patches. Environment-free:
 * it operates on an abstract `{ path, content }[]` list and never touches the
 * filesystem, so the host CLI (scripts/protota-writeback.mjs) and the
 * browser's File System Access flow (components/ExportWritebackDialog.tsx)
 * run the exact same logic.
 *
 * Class identity is sacred: the patcher never touches a class token, so an
 * app-defined `$SomeWidget` can never be replaced by a Protota-invented
 * class. Class/type changes in the edited document are refused, not applied.
 */
import type { AdwNode, MockupDocument } from '../types/mockup';
import { blueprintBundleToDocument, type BlueprintSourceFile } from './blueprintImport';
import { blueprintChildSource } from './blueprintExport';
import {
  blueprintPropertyCandidates,
  blueprintValueSource,
  blueprintStyleClassFor,
  isBlueprintLayoutProperty,
} from './blueprintCodec';
import {
  GENERATED_ID,
  canonicalClass,
  effectiveClass,
  indexBundleCst,
  type CstLocation,
  type CstNode,
  type CstProp,
} from './writebackCst';
import { diffDocuments, type WritebackEdit } from './writebackDiff';

// ---------------------------------------------------------------------------
// Edit attribution and textual patching
// ---------------------------------------------------------------------------

function buildParentMap(document: MockupDocument): Map<AdwNode, AdwNode | null> {
  const parents = new Map<AdwNode, AdwNode | null>();
  const visit = (node: AdwNode, parent: AdwNode | null) => {
    parents.set(node, parent);
    node.children?.forEach((child) => visit(child, node));
  };
  document.screens.forEach((screen) => visit(screen.rootNode, null));
  return parents;
}

const classKeyOf = (node: AdwNode): string | null => (node.sourceClass ? canonicalClass(node.sourceClass) : null);

export interface WritebackPlanInput {
  files: BlueprintSourceFile[];
  entry: string;
  editedDocument: MockupDocument;
}

export interface WritebackPlan {
  original: MockupDocument;
  edits: WritebackEdit[];
  /** Human-readable reasons for every edit that could NOT be written back. */
  unsupported: string[];
  /** path → fully patched new file content (only files that actually change). */
  changedFiles: Map<string, string>;
  /** One entry per applied patch: which file, with a per-edit label. */
  touched: { path: string; label: string }[];
}

/**
 * Plan the write-back of an edited document against a source bundle.
 * Pure: reads file contents from `files`, never touches the filesystem.
 */
export function planWriteback({ files, entry, editedDocument }: WritebackPlanInput): WritebackPlan {
  const original = blueprintBundleToDocument(files, entry);
  const { edits, unsupported } = diffDocuments(original, editedDocument);
  const { csts, templates, idIndex } = indexBundleCst(files);
  const parents = buildParentMap(original);
  const patchesByFile = new Map<string, { start: number; end: number; text: string; label: string }[]>();
  const touched: { path: string; label: string }[] = [];

  const addPatch = (path: string, start: number, end: number, text: string, label: string) => {
    const patches = patchesByFile.get(path) ?? [];
    patches.push({ start, end, text, label });
    patchesByFile.set(path, patches);
    touched.push({ path, label });
  };

  const jumpIntoTemplate = (location: CstLocation): CstLocation => {
    if (!location.node.className?.startsWith('$')) return location;
    const template = templates.get(location.node.className.slice(1));
    return template ? { path: template.path, node: template.node } : location;
  };

  type LocateResult = { error: string; candidates?: undefined } | { error?: undefined; candidates: CstLocation[] };

  /**
   * All CST nodes that can define the given original-document node, most
   * specific first. A template instance yields both the instance block (in
   * the file that uses the template) and the template declaration (in the
   * template's own file).
   */
  const locate = (documentNode: AdwNode): LocateResult => {
    const chain: AdwNode[] = [];
    for (let node: AdwNode | null | undefined = documentNode; node; node = parents.get(node)) chain.unshift(node);

    let anchorIndex = -1;
    let anchors: CstLocation[] | null = null;
    for (let index = chain.length - 1; index >= 0; index--) {
      const candidate = chain[index];
      if (candidate.id && !GENERATED_ID.test(candidate.id) && idIndex.has(candidate.id)) {
        anchorIndex = index;
        anchors = idIndex.get(candidate.id)!;
        break;
      }
    }
    if (anchorIndex === -1) {
      // Fall back to the file's top-level structure: match the screen root
      // against entry-file roots/templates by resolved class.
      const rootNode = chain[0];
      const rootClass = classKeyOf(rootNode);
      const entryCst = csts.get(entry) ?? csts.get([...csts.keys()].find((path) => path.endsWith(`/${entry}`)) ?? '');
      if (!entryCst || !rootClass) return { error: `cannot locate the screen root for widget "${documentNode.id}" in the source bundle.` };
      const topLevel = [...entryCst.templates, ...entryCst.roots]
        .sort((a, b) => a.start - b.start)
        .filter((node) => effectiveClass(node, templates) === rootClass);
      const sameClassScreens = original.screens.filter((screen) => classKeyOf(screen.rootNode) === rootClass);
      const occurrence = sameClassScreens.findIndex((screen) => screen.rootNode === rootNode);
      const anchorNode = topLevel[Math.max(occurrence, 0)];
      if (!anchorNode) return { error: `cannot locate the screen root for widget "${documentNode.id}" in ${entry}.` };
      anchorIndex = 0;
      anchors = [{ path: [...csts.keys()].find((path) => csts.get(path) === entryCst) ?? entry, node: anchorNode }];
    }

    const descend = (start: CstLocation): CstLocation | { error: string } => {
      let current = start;
      for (let index = anchorIndex + 1; index < chain.length; index++) {
        current = jumpIntoTemplate(current);
        if (current.node.className?.startsWith('$')) {
          return { error: `widget "${documentNode.id}" lives inside $${current.node.className.slice(1)}, whose template is not in the bundle.` };
        }
        const step = chain[index];
        const key = classKeyOf(step);
        if (!key) return { error: `widget "${step.id}" has no source class; cannot locate it in the checkout.` };
        const parentDoc = parents.get(step)!;
        const occurrence = (parentDoc.children ?? []).filter((sibling) => classKeyOf(sibling) === key).indexOf(step);
        const matches = current.node.children.filter((child) => effectiveClass(child, templates) === key);
        const target = matches[occurrence];
        if (!target) return { error: `cannot find ${key} (occurrence ${occurrence + 1}) below "${chain[anchorIndex].id ?? 'the file root'}" in ${current.path}.` };
        current = { path: current.path, node: target };
      }
      return current;
    };

    const results: CstLocation[] = [];
    let lastError: string | null = null;
    for (const anchor of anchors!) {
      const outcome = descend(anchor);
      if ('error' in outcome && outcome.error) { lastError = outcome.error; continue; }
      results.push(outcome as CstLocation);
    }
    if (!results.length) return { error: lastError ?? `cannot locate widget "${documentNode.id}" in any Blueprint source file.` };
    // A template instance also resolves to its declaration.
    const expanded: CstLocation[] = [];
    for (const result of results) {
      expanded.push(result);
      if (result.node.className?.startsWith('$')) {
        const template = templates.get(result.node.className.slice(1));
        if (template && !expanded.some((existing) => existing.node === template.node)) {
          expanded.push({ path: template.path, node: template.node });
        }
      }
    }
    return { candidates: expanded };
  };

  const lineStartOf = (text: string, offset: number): number => text.lastIndexOf('\n', offset - 1) + 1;
  const lineEndOf = (text: string, offset: number): number => {
    const next = text.indexOf('\n', offset);
    return next === -1 ? text.length : next + 1;
  };

  /** Delete a span, taking the whole line when the statement owns it. */
  const deletionSpan = (text: string, start: number, end: number): { start: number; end: number } => {
    const lineStart = lineStartOf(text, start);
    const lineEnd = lineEndOf(text, end);
    const before = text.slice(lineStart, start);
    const after = text.slice(end, lineEnd);
    if (/^\s*$/.test(before) && /^\s*$/.test(after)) return { start: lineStart, end: lineEnd };
    return { start, end: end + (text[end] === ' ' ? 1 : 0) };
  };

  const GETTEXT_VALUE = /^(?:C_|NC_|N_|_)\(/;
  const replaceValue = (text: string, prop: CstProp, newSource: string): string => {
    const raw = text.slice(prop.valueStart, prop.valueEnd);
    if (GETTEXT_VALUE.test(raw.trim()) && newSource.startsWith('"')) {
      // Preserve the translation wrapper; swap only the final string literal.
      const literals = [...raw.matchAll(/"(?:[^"\\]|\\.)*"/g)];
      if (literals.length) {
        const last = literals[literals.length - 1];
        return raw.slice(0, last.index!) + newSource + raw.slice(last.index! + last[0].length);
      }
    }
    return newSource;
  };

  const insertStatement = (path: string, cst: { text: string }, node: CstNode, statement: string) => {
    const indent = '  '.repeat(node.depth + 1);
    const bodyRange = cst.text.slice(node.bodyStart, node.closeBrace);
    const insertion = bodyRange.includes('\n')
      ? `\n${indent}${statement}`
      : `\n${indent}${statement}\n${'  '.repeat(node.depth)}`;
    addPatch(path, node.bodyStart, node.bodyStart, insertion, statement);
  };

  const applySet = (edit: Extract<WritebackEdit, { kind: 'set' }>): string | null => {
    const location = locate(edit.target);
    if (location.error) return location.error;
    const propertyNames = blueprintPropertyCandidates(edit.key, edit.editedNode.type);
    const layoutProperty = propertyNames.some((name) => isBlueprintLayoutProperty(name));
    const valueSource = blueprintValueSource(propertyNames[0], edit.value);

    for (const candidate of location.candidates!) {
      const cst = csts.get(candidate.path)!;
      if (layoutProperty && candidate.node.layout) {
        const prop = candidate.node.layout.props.find((entry) => propertyNames.includes(entry.name));
        if (prop) {
          addPatch(candidate.path, prop.valueStart, prop.valueEnd, valueSource, `${prop.name}: ${valueSource}`);
          return null;
        }
        continue;
      }
      const prop = candidate.node.props.find((entry) => propertyNames.includes(entry.name));
      if (prop) {
        addPatch(candidate.path, prop.valueStart, prop.valueEnd, replaceValue(cst.text, prop, valueSource), `${prop.name}: ${valueSource}`);
        return null;
      }
    }
    // Absent everywhere: add it to the most specific defining block.
    const target = location.candidates![0];
    const cst = csts.get(target.path)!;
    if (layoutProperty) {
      if (target.node.layout) {
        const indent = '  '.repeat(target.node.depth + 2);
        addPatch(target.path, target.node.layout.bodyStart, target.node.layout.bodyStart,
          `\n${indent}${propertyNames[0]}: ${valueSource};`, `layout ${propertyNames[0]}`);
      } else {
        insertStatement(target.path, cst, target.node,
          `layout {\n${'  '.repeat(target.node.depth + 2)}${propertyNames[0]}: ${valueSource};\n${'  '.repeat(target.node.depth + 1)}}`);
      }
      return null;
    }
    insertStatement(target.path, cst, target.node, `${propertyNames[0]}: ${valueSource};`);
    return null;
  };

  const applyUnset = (edit: Extract<WritebackEdit, { kind: 'unset' }>): string | null => {
    const location = locate(edit.target);
    if (location.error) return location.error;
    const propertyNames = blueprintPropertyCandidates(edit.key, edit.editedNode.type);
    for (const candidate of location.candidates!) {
      const cst = csts.get(candidate.path)!;
      const pool = propertyNames.some((name) => isBlueprintLayoutProperty(name)) && candidate.node.layout
        ? candidate.node.layout.props
        : candidate.node.props;
      const prop = pool.find((entry) => propertyNames.includes(entry.name));
      if (prop) {
        const span = deletionSpan(cst.text, prop.start, prop.end);
        addPatch(candidate.path, span.start, span.end, '', `remove ${prop.name}`);
        return null;
      }
    }
    return null; // The property never existed in source; nothing to remove.
  };

  const desiredStyles = (node: AdwNode): string[] => {
    const styles = typeof node.styleClasses === 'string' ? node.styleClasses.trim().split(/\s+/).filter(Boolean) : [];
    for (const key of ['suggested', 'destructive', 'flat', 'circular'] as const) {
      const mapped = blueprintStyleClassFor(key);
      if (node[key] === true && mapped && !styles.includes(mapped)) styles.push(mapped);
      if (node[key] !== true && mapped && !(typeof node.styleClasses === 'string' && node.styleClasses.includes(mapped))) {
        const index = styles.indexOf(mapped);
        if (index !== -1) styles.splice(index, 1);
      }
    }
    return [...new Set(styles)];
  };

  const applyStyles = (edit: Extract<WritebackEdit, { kind: 'styles' }>): string | null => {
    const location = locate(edit.target);
    if (location.error) return location.error;
    const styles = desiredStyles(edit.editedNode);
    const withStyles = location.candidates!.find((candidate) => candidate.node.styles);
    const target = withStyles ?? location.candidates![0];
    const cst = csts.get(target.path)!;
    if (target.node.styles) {
      if (!styles.length) {
        const span = deletionSpan(cst.text, target.node.styles.start, target.node.styles.end);
        addPatch(target.path, span.start, span.end, '', 'remove styles');
      } else {
        addPatch(target.path, target.node.styles.listStart, target.node.styles.listEnd,
          ` ${styles.map((name) => `"${name}"`).join(', ')} `, `styles [ ${styles.join(', ')} ]`);
      }
      return null;
    }
    if (!styles.length) return null;
    insertStatement(target.path, cst, target.node, `styles [ ${styles.map((name) => `"${name}"`).join(', ')} ]`);
    return null;
  };

  const applyInsert = (edit: Extract<WritebackEdit, { kind: 'insert' }>): string | null => {
    const location = locate(edit.parent);
    if (location.error) return location.error;
    // Children of an expanded template belong to the template's own file.
    const declaration = location.candidates!.find((candidate) => candidate.node.isTemplate || !candidate.node.className?.startsWith('$'));
    const target = declaration ?? location.candidates![0];
    if (target.node.className?.startsWith('$')) {
      return `cannot insert into "${edit.parent.id}": its template is not part of the bundle.`;
    }
    const cst = csts.get(target.path)!;
    const emitted = blueprintChildSource(edit.node, target.node.depth + 1, effectiveClass(target.node, templates));
    let offset = lineStartOf(cst.text, target.node.closeBrace);
    for (const followingId of edit.followingIds) {
      const sibling = target.node.children.find((child) => child.id === followingId);
      if (sibling) { offset = lineStartOf(cst.text, sibling.start); break; }
    }
    addPatch(target.path, offset, offset, emitted, `insert ${edit.node.type} "${edit.node.id}"`);
    return null;
  };

  const applyRemove = (edit: Extract<WritebackEdit, { kind: 'remove' }>): string | null => {
    const location = locate(edit.child);
    if (location.error) return location.error;
    const target = location.candidates![0];
    const cst = csts.get(target.path)!;
    const span = deletionSpan(cst.text, target.node.start, target.node.end);
    addPatch(target.path, span.start, span.end, '', `remove ${edit.child.type} "${edit.child.id}"`);
    return null;
  };

  for (const edit of edits) {
    let failure: string | null = null;
    if (edit.kind === 'set') failure = applySet(edit);
    else if (edit.kind === 'unset') failure = applyUnset(edit);
    else if (edit.kind === 'styles') failure = applyStyles(edit);
    else if (edit.kind === 'insert') failure = applyInsert(edit);
    else if (edit.kind === 'remove') failure = applyRemove(edit);
    if (failure) unsupported.push(failure);
  }

  const changedFiles = new Map<string, string>();
  for (const [path, patches] of patchesByFile) {
    const cst = csts.get(path)!;
    let text = cst.text;
    const ordered = [...patches].sort((a, b) => b.start - a.start || b.end - a.end);
    for (let index = 1; index < ordered.length; index++) {
      if (ordered[index].end > ordered[index - 1].start) {
        throw new Error(`overlapping edits in ${path} (${ordered[index - 1].label} vs ${ordered[index].label}); refusing to guess.`);
      }
    }
    for (const patch of ordered) text = text.slice(0, patch.start) + patch.text + text.slice(patch.end);
    if (text !== cst.text) changedFiles.set(path, text);
  }
  return { original, edits, unsupported, changedFiles, touched };
}
