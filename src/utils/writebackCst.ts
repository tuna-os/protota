/**
 * Source structure of a Blueprint bundle: span-preserving tokenizer/CST,
 * the bundle index (which file defines which widget), and class resolution.
 * Environment-free; knows nothing about MockupDocument diffing or patching.
 */
import type { BlueprintSourceFile } from './blueprintImport';

// ---------------------------------------------------------------------------
// Span-preserving Blueprint CST
// ---------------------------------------------------------------------------

interface SpanToken {
  value: string;
  kind: 'string' | 'number' | 'word' | 'punct';
  start: number;
  end: number;
}

export interface CstProp {
  name: string;
  start: number;
  valueStart: number;
  valueEnd: number;
  end: number;
}

export interface CstStyles {
  start: number;
  listStart: number;
  listEnd: number;
  end: number;
  entries: string[];
}

export interface CstLayout {
  start: number;
  bodyStart: number;
  end: number;
  props: CstProp[];
}

export interface CstNode {
  className: string;
  id: string | null;
  isTemplate: boolean;
  templateName: string | null;
  slot: string | null;
  depth: number;
  start: number;
  bodyStart: number;
  closeBrace: number;
  end: number;
  props: CstProp[];
  styles: CstStyles | null;
  layout: CstLayout | null;
  children: CstNode[];
}

export interface BlueprintCst {
  roots: CstNode[];
  templates: CstNode[];
}

function tokenizeWithSpans(text: string): SpanToken[] {
  const tokens: SpanToken[] = [];
  const wordPattern = /\$?[A-Za-z_][A-Za-z0-9_.-]*/y;
  const numberPattern = /-?\d+(?:\.\d+)?/y;
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    if (character === '/' && text[index + 1] === '/') {
      const lineEnd = text.indexOf('\n', index);
      index = lineEnd === -1 ? text.length : lineEnd + 1;
      continue;
    }
    if (character === '/' && text[index + 1] === '*') {
      const commentEnd = text.indexOf('*/', index + 2);
      index = commentEnd === -1 ? text.length : commentEnd + 2;
      continue;
    }
    if (character === '"') {
      let end = index + 1;
      while (end < text.length && text[end] !== '"') {
        if (text[end] === '\\') end++;
        end++;
      }
      tokens.push({ value: text.slice(index, end + 1), kind: 'string', start: index, end: end + 1 });
      index = end + 1;
      continue;
    }
    numberPattern.lastIndex = index;
    const number = numberPattern.exec(text);
    if (number) {
      tokens.push({ value: number[0], kind: 'number', start: index, end: numberPattern.lastIndex });
      index = numberPattern.lastIndex;
      continue;
    }
    wordPattern.lastIndex = index;
    const word = wordPattern.exec(text);
    if (word) {
      tokens.push({ value: word[0], kind: 'word', start: index, end: wordPattern.lastIndex });
      index = wordPattern.lastIndex;
      continue;
    }
    if ('{}[]:;,()'.includes(character)) tokens.push({ value: character, kind: 'punct', start: index, end: index + 1 });
    index++;
  }
  return tokens;
}

/**
 * Parse one Blueprint file into a CST whose every node/property/styles-list
 * carries its byte span in the original text. Menus and other non-widget
 * top-level blocks are skipped with balanced braces so spans stay honest.
 */
export function parseBlueprintCst(text: string): BlueprintCst {
  const tokens = tokenizeWithSpans(text);
  let cursor = 0;
  const isClassWord = (token: SpanToken | undefined): boolean =>
    token?.kind === 'word' && (token.value.startsWith('$') || token.value.includes('.') || /^[A-Z]/.test(token.value));
  const isObjectStart = (offset = 0): boolean =>
    isClassWord(tokens[cursor + offset]) &&
    (tokens[cursor + offset + 1]?.value === '{' ||
      (tokens[cursor + offset + 1]?.kind === 'word' && tokens[cursor + offset + 2]?.value === '{'));

  const skipBalancedBraces = () => {
    let depth = 0;
    while (cursor < tokens.length) {
      const value = tokens[cursor++].value;
      if (value === '{') depth++;
      if (value === '}' && --depth === 0) return;
    }
  };

  const parseBody = (node: CstNode, depth: number) => {
    let pendingSlot: string | null = null;
    let pendingStart: number | null = null;
    while (cursor < tokens.length && tokens[cursor].value !== '}') {
      const token = tokens[cursor];
      if (token.value === '[' && tokens[cursor + 1]?.kind === 'word' && tokens[cursor + 2]?.value === ']') {
        pendingSlot = tokens[cursor + 1].value;
        pendingStart = token.start;
        cursor += 3;
        continue;
      }
      if (token.value === 'styles' && tokens[cursor + 1]?.value === '[') {
        const start = token.start;
        cursor += 2;
        const listStart = tokens[cursor - 1].end;
        const entries: string[] = [];
        while (cursor < tokens.length && tokens[cursor].value !== ']') {
          if (tokens[cursor].kind === 'string') {
            try { entries.push(JSON.parse(tokens[cursor].value)); } catch { /* keep span-only */ }
          }
          cursor++;
        }
        const listEnd = tokens[cursor]?.start ?? listStart;
        let end = tokens[cursor]?.end ?? listEnd;
        if (tokens[cursor]?.value === ']') cursor++;
        if (tokens[cursor]?.value === ';') { end = tokens[cursor].end; cursor++; }
        node.styles = { start, listStart, listEnd, end, entries };
        continue;
      }
      if (token.value === 'layout' && tokens[cursor + 1]?.value === '{') {
        const start = token.start;
        cursor += 2;
        const layout: CstLayout = { start, bodyStart: tokens[cursor - 1].end, end: 0, props: [] };
        while (cursor < tokens.length && tokens[cursor].value !== '}') {
          if (tokens[cursor].kind === 'word' && tokens[cursor + 1]?.value === ':') {
            const nameToken = tokens[cursor];
            cursor += 2;
            const valueToken = tokens[cursor];
            while (cursor < tokens.length && tokens[cursor].value !== ';' && tokens[cursor].value !== '}') cursor++;
            const lastToken = tokens[cursor - 1];
            let statementEnd = lastToken?.end ?? nameToken.end;
            if (tokens[cursor]?.value === ';') { statementEnd = tokens[cursor].end; cursor++; }
            layout.props.push({
              name: nameToken.value.replace(/_/g, '-'),
              start: nameToken.start,
              valueStart: valueToken?.start ?? statementEnd,
              valueEnd: lastToken?.end ?? statementEnd,
              end: statementEnd,
            });
          } else cursor++;
        }
        if (tokens[cursor]?.value === '}') { layout.end = tokens[cursor].end; cursor++; }
        node.layout = layout;
        continue;
      }
      if (token.kind === 'word' && tokens[cursor + 1]?.value === ':') {
        const nameToken = token;
        cursor += 2;
        if (isObjectStart()) {
          node.children.push(parseObject(depth + 1, nameToken.value, nameToken.start, true));
          continue;
        }
        const valueToken = tokens[cursor];
        let level = 0;
        while (cursor < tokens.length) {
          const value = tokens[cursor].value;
          if (!level && (value === ';' || value === '}')) break;
          if (value === '{') level++;
          if (value === '}') level--;
          cursor++;
        }
        const lastToken = tokens[cursor - 1];
        const valueEnd = lastToken?.end ?? nameToken.end;
        let statementEnd = valueEnd;
        if (tokens[cursor]?.value === ';') { statementEnd = tokens[cursor].end; cursor++; }
        node.props.push({
          name: nameToken.value.replace(/_/g, '-'),
          start: nameToken.start,
          valueStart: valueToken?.start ?? valueEnd,
          valueEnd,
          end: statementEnd,
        });
        continue;
      }
      if (isObjectStart()) {
        node.children.push(parseObject(depth + 1, pendingSlot, pendingStart, false));
        pendingSlot = null;
        pendingStart = null;
        continue;
      }
      if (token.kind === 'word' && tokens[cursor + 1]?.value === '{') {
        // Slot block (`content { … }`) or metadata block (`accessibility { … }`).
        const slotName = token.value;
        cursor += 2;
        while (cursor < tokens.length && tokens[cursor].value !== '}') {
          if (isObjectStart()) { node.children.push(parseObject(depth + 1, slotName, null, false)); continue; }
          if (tokens[cursor].value === '{') { skipBalancedBraces(); continue; }
          cursor++;
        }
        if (tokens[cursor]?.value === '}') cursor++;
        continue;
      }
      cursor++;
    }
    if (tokens[cursor]?.value === '}') {
      node.closeBrace = tokens[cursor].start;
      node.end = tokens[cursor].end;
      cursor++;
    }
  };

  const parseObject = (
    depth: number,
    slot: string | null,
    annotationStart: number | null,
    isPropertyValue: boolean,
  ): CstNode => {
    const classToken = tokens[cursor++];
    let id: string | null = null;
    if (tokens[cursor]?.kind === 'word' && tokens[cursor + 1]?.value === '{') {
      id = tokens[cursor].value;
      cursor++;
    }
    const node: CstNode = {
      className: classToken.value, id, isTemplate: false, templateName: null,
      slot: slot ?? null, depth,
      start: annotationStart ?? classToken.start, bodyStart: 0, closeBrace: 0, end: 0,
      props: [], styles: null, layout: null, children: [],
    };
    if (tokens[cursor]?.value === '{') { node.bodyStart = tokens[cursor].end; cursor++; }
    parseBody(node, depth);
    if (isPropertyValue && tokens[cursor]?.value === ';') { node.end = tokens[cursor].end; cursor++; }
    return node;
  };

  const parseTemplate = (): CstNode => {
    const start = tokens[cursor++].start; // 'template'
    const nameToken = tokens[cursor++]; // $Name
    if (tokens[cursor]?.value === ':') cursor++;
    const classToken = tokens[cursor]?.kind === 'word' ? tokens[cursor++] : null;
    const node: CstNode = {
      className: classToken?.value ?? 'Gtk.Widget', id: null,
      isTemplate: true, templateName: nameToken.value.replace(/^\$/, ''),
      slot: null, depth: 0,
      start, bodyStart: 0, closeBrace: 0, end: 0,
      props: [], styles: null, layout: null, children: [],
    };
    if (tokens[cursor]?.value === '{') {
      node.bodyStart = tokens[cursor].end;
      cursor++;
      parseBody(node, 0);
    }
    return node;
  };

  const roots: CstNode[] = [];
  const templates: CstNode[] = [];
  while (cursor < tokens.length) {
    const token = tokens[cursor];
    if (token.kind === 'word' && token.value === 'using') {
      while (cursor < tokens.length && tokens[cursor].value !== ';') cursor++;
      cursor++;
      continue;
    }
    if (token.kind === 'word' && token.value === 'template') { templates.push(parseTemplate()); continue; }
    if (isObjectStart()) { roots.push(parseObject(0, null, null, false)); continue; }
    if (token.kind === 'word' && tokens[cursor + 1]?.kind === 'word' && tokens[cursor + 2]?.value === '{') {
      // `menu primary_menu { … }` and friends: skip with balanced braces.
      cursor += 2;
      skipBalancedBraces();
      continue;
    }
    cursor++;
  }
  return { roots, templates };
}

// ---------------------------------------------------------------------------
// Bundle CST index — which file defines which widget
// ---------------------------------------------------------------------------

export const canonicalClass = (raw: string): string => {
  const match = /^(Adw|GtkSource|Gtk|Gio)([A-Z][A-Za-z0-9]*)$/.exec(raw);
  return match ? `${match[1]}.${match[2]}` : raw;
};

export const GENERATED_ID = /^(imported|template-imported)-\d+$/;

export interface CstLocation {
  path: string;
  node: CstNode;
}

export interface BundleCstIndex {
  csts: Map<string, BlueprintCst & { text: string }>;
  templates: Map<string, CstLocation>;
  idIndex: Map<string, CstLocation[]>;
}

export function indexBundleCst(files: BlueprintSourceFile[]): BundleCstIndex {
  const csts = new Map<string, BlueprintCst & { text: string }>();
  const templates = new Map<string, CstLocation>();
  const idIndex = new Map<string, CstLocation[]>();
  const register = (path: string, node: CstNode) => {
    if (node.id) {
      const hits = idIndex.get(node.id) ?? [];
      hits.push({ path, node });
      idIndex.set(node.id, hits);
    }
    node.children.forEach((child) => register(path, child));
  };
  for (const file of files) {
    if (!file.path.endsWith('.blp')) continue;
    const cst = parseBlueprintCst(file.content);
    csts.set(file.path, { ...cst, text: file.content });
    for (const template of cst.templates) {
      templates.set(template.templateName!, { path: file.path, node: template });
      register(file.path, template);
    }
    for (const root of cst.roots) register(file.path, root);
  }
  return { csts, templates, idIndex };
}

/** The class a CST node resolves to once template linking is applied. */
export function effectiveClass(node: CstNode, templates: Map<string, CstLocation>): string {
  if (node.className.startsWith('$')) {
    const name = node.className.slice(1);
    const template = templates.get(name);
    return template ? canonicalClass(template.node.className) : canonicalClass(name);
  }
  return canonicalClass(node.className);
}
