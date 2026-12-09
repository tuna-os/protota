import type { AdwNode } from '../types/mockup';

// Pure model → adwaita-web projection. No store, context, or React imports: see #480.

/** Adw.Dialog and its subclasses — their header bars carry dialog chrome. */
export const DIALOG_TYPES = new Set<string>([
  'dialog', 'preferences-dialog', 'alert-dialog', 'about-dialog',
]);

/**
 * The header bar that carries the window controls: the first visible one
 * outside a split-view sidebar. Sidebar headers sit left of the content and
 * do not own the controls; header bars inside hidden pages are not shown at
 * all, so they must not claim them either.
 */
export function findPrimaryHeaderBarId(node: AdwNode): string | undefined {
  const search = (candidate: AdwNode, inSidebar: boolean): string | undefined => {
    if (candidate.visible === false) return undefined;
    if (candidate.type === 'header-bar' && !inSidebar) return candidate.id;
    // Only the visible child of a one-at-a-time container is on screen.
    const shown = (candidate.type === 'stack' || candidate.type === 'view-stack' || candidate.type === 'navigation-view')
      ? candidate.children?.slice(0, 1) ?? []
      : candidate.children ?? [];
    for (const child of shown) {
      const found = search(child, inSidebar || child.slot === 'sidebar');
      if (found) return found;
    }
    return undefined;
  };
  return search(node, false) ?? (() => {
    // A window whose only header bars are in sidebars still shows controls.
    let fallback: string | undefined;
    const visit = (candidate: AdwNode) => {
      if (!fallback && candidate.type === 'header-bar') fallback = candidate.id;
      candidate.children?.forEach(visit);
    };
    visit(node);
    return fallback;
  })();
}

/**
 * Maps our HIG widget type names to @gjsify/adwaita-web custom element tags.
 * Types without a direct custom element are rendered as semantic divs.
 */
export const TAG_MAP: Record<string, string | null> = {
  window:                'adw-window',
  'preferences-dialog':  'adw-preferences-dialog',
  dialog:                'adw-dialog',
  'alert-dialog':        'adw-alert-dialog',
  'about-dialog':        'adw-about-dialog',
  'toolbar-view':        'adw-toolbar-view',
  'header-bar':          'adw-header-bar',
  'window-title':        'adw-window-title',
  // adw-view-stack keeps only adw-view-stack-page children: connectedCallback
  // snapshots those and calls replaceChildren, destroying everything else. Our
  // pages are stack-page nodes, and the model already selects the visible one,
  // so render the stack ourselves (as with stack and navigation-view).
  'view-stack':          null,
  'view-switcher':       'adw-view-switcher',
  'navigation-view':     'adw-navigation-view',
  'tab-view':            'adw-tab-view',
  'tab-page':            'adw-tab-page',
  // No adw-tab-bar custom element exists; the strip is drawn as a styled div
  // whose tabs derive from the linked tab-view's pages (see utils/tabBar.ts).
  'tab-bar':             null,
  'overlay-split':       'adw-overlay-split-view',
  clamp:                 'adw-clamp',
  bin:                   null,
  'custom-widget':       null,
  avatar:                'adw-avatar',
  'wrap-box':            'adw-wrap-box',
  'drop-down':           'gtk-drop-down',
  'progress-bar':        null,
  scale:                 null,
  'level-bar':           null,
  popover:               null,
  'list-box-row':        null,
  'action-row':          'adw-action-row',
  'switch-row':          'adw-switch-row',
  'combo-row':           'adw-combo-row',
  'spin-row':            'adw-spin-row',
  'button-row':          'adw-button-row',
  'expander-row':        'adw-expander-row',
  'entry-row':           'adw-entry-row',
  'password-row':        'adw-password-entry-row',
  'preferences-page':    'adw-preferences-page',
  'preferences-group':   'adw-preferences-group',
  button:                'gtk-button',
  'split-button':        'adw-split-button',
  'menu-button':         'gtk-menu-button',
  toggle:                'adw-toggle',
  'toggle-group':        'adw-toggle-group',
  entry:                 'gtk-entry',
  'status-page':         'adw-status-page',
  'toast-overlay':       'adw-toast-overlay',
  banner:                'adw-banner',
  spinner:               'adw-spinner',
  'flow-box':            'adw-wrap-box',
  // These lack custom elements — rendered as styled divs
  box:                   null,
  grid:                  null,
  'center-box':          null,
  stack:                 null,
  'stack-page':          null,
  'scrolled-window':     null,
  overlay:               null,
  'search-entry':        null,
  'switch-widget':       null,
  'check-button':        null,
  'list-box':            null,
  label:                 null,
  inscription:           null,
};

/** Div-only types: render a semantic container with Adwaita-styled layout.
 * navigation-view and view-stack are here because their custom elements
 * manage only their own page elements — adw-navigation-page and
 * adw-view-stack-page — and hide or discard everything else; the model
 * already selects the visible page. */
export const DIV_TYPES = new Set([
  'bin', 'custom-widget', 'box', 'grid', 'center-box', 'stack', 'stack-page', 'scrolled-window', 'search-entry', 'switch-widget',
  'check-button', 'list-box', 'label', 'inscription', 'navigation-view', 'view-stack', 'overlay',
  'progress-bar', 'scale', 'level-bar', 'popover', 'list-box-row', 'tab-bar', 'tab-view', 'tab-page',
  // adw-overlay-split-view collects [slot="content"] with an unscoped query,
  // so it hoists the content child of any nested toolbar view into its own
  // pane. Render the panes ourselves, as with navigation-view.
  'overlay-split',
]);

export function nodeProps(node: AdwNode, inheritedSlot?: string): Record<string, string> {
  const p: Record<string, string> = {};
  const t = node.type;
  void inheritedSlot;

  // Layout attributes are part of the GTK widget model, rather than styling
  // hints.  In particular, GtkBox orientation must survive the model → DOM
  // boundary for every imported Blueprint and preset.
  if (t === 'box' && node.orientation) p.orientation = node.orientation;
  // GtkBox homogeneous gives every child an equal share of the main axis;
  // the stylesheet applies the equal split to the box's children.
  if (t === 'box' && node.homogeneous) p.homogeneous = '';
  if (t === 'overlay-split') p['show-sidebar'] = '';
  if (t === 'tab-view' && (node.children?.length ?? 0) <= 1) p.autohide = '';
  if (node.sensitive === false) p.disabled = '';
  const icon = node.iconName?.replace(/-symbolic$/, '');

  // Text-bearing widgets
  if (t === 'header-bar' || t === 'window-title') {
    if (node.title) p.title = node.title;
    if (t === 'window-title' && node.subtitle) p.subtitle = node.subtitle;
  }
  if (t === 'action-row' || t === 'switch-row' || t === 'combo-row' ||
      t === 'spin-row' || t === 'entry-row' || t === 'password-row' || t === 'expander-row') {
    if (node.title) p.title = node.title;
    if (node.subtitle) p.subtitle = node.subtitle;
  }
  if (t === 'button-row') { if (node.title) p.title = node.title; if (node.iconName) p.icon = node.iconName; }
  if (t === 'preferences-page') { if (node.title) p.title = node.title; }
  if (t === 'preferences-group') { if (node.title) p.title = node.title; if (node.description) p.description = node.description; }
  if (t === 'status-page') {
    if (node.title) p.title = node.title;
    if (node.description) p.description = node.description;
    if (node.iconName) p.icon = node.iconName;
  }
  if (t === 'button') {
    if (node.title) p.label = node.title;
    if (icon) p.icon = icon;
  }
  // Bar and meter widgets carry their fill as a CSS custom property so the
  // stylesheet can draw the trough and the filled portion.
  if (t === 'progress-bar' || t === 'level-bar' || t === 'scale') {
    const min = typeof node.min === 'number' ? node.min : 0;
    const max = typeof node.max === 'number' ? node.max : 1;
    const raw = typeof node.value === 'number' ? node.value : Number(node.value ?? 0);
    const span = max - min || 1;
    const fraction = Math.min(1, Math.max(0, (raw - min) / span));
    p.style = `--protota-fill: ${(fraction * 100).toFixed(1)}%`;
    if (node.title) p['aria-label'] = node.title;
  }
  if (t === 'avatar') {
    if (node.title) p.text = node.title;
    if (node.value) p.size = String(node.value);
  }

  if (t === 'menu-button') {
    // A labelled MenuButton (mode selector, open button) renders its text
    // with a dropdown indicator; adw-menu-button itself is icon-only.
    if (node.title) {
      p.label = `${node.title} ▾`;
      if (icon) p.icon = icon;
    } else if (icon) {
      p['icon-name'] = icon;
    }
  }
  if (t === 'split-button') {
    if (node.title) p.label = node.title;
    if (icon) p['icon-name'] = icon;
  }
  if (t === 'entry') {
    if (node.value ?? node.title) p.value = String(node.value ?? node.title);
    if (node.placeholder) p.placeholder = node.placeholder;
  }
  if (t === 'entry-row' || t === 'password-row') {
    if (node.value) p.value = node.value;
    if (node.placeholder) p.placeholder = node.placeholder;
  }
  if (t === 'combo-row' && node.options?.length) {
    p.items = JSON.stringify(node.options);
    p.selected = String(node.selectedIndex ?? 0);
  }

  // Boolean attribute flags (set as empty string so hasAttribute() returns true)
  const boolFlags: Record<string, string[]> = {
    button: ['suggested', 'destructive', 'flat', 'circular'],
    'header-bar': ['showTitleButtons'],
    'switch-row': ['active'],
    'button-row': ['destructive'],
    'switch-widget': ['active'],
    'check-button': ['active'],
    'spin-row': ['min', 'max', 'step'],
    'combo-row': ['selectedIndex'],
  };
  for (const [key, value] of Object.entries(node)) {
    const flags = boolFlags[t] || [];
    if (flags.includes(key) && value !== undefined && value !== false && value !== 0) {
      p[key] = typeof value === 'boolean' ? '' : String(value);
    }
  }

  return p;
}

/**
 * Pre-slot mockups used direct ToolbarView children. Preserve that valid GTK
 * structure while documents imported from Blueprint keep their explicit slot.
 */
export function childSlot(parent: AdwNode, child: AdwNode, index: number): string | undefined {
  // GtkBuilder names AdwHeaderBar's title-widget child `title`; adwaita-web
  // exposes the equivalent light-DOM slot as `center`.
  if (parent.type === 'header-bar' && (child.slot === 'title' || child.slot === 'title-widget')) return 'center';
  if (child.slot) return child.slot;
  if (parent.type === 'toolbar-view') {
    return child.type === 'header-bar' ? 'top' : 'content';
  }
  if (parent.type === 'overlay-split') {
    return index === 0 ? 'sidebar' : 'content';
  }
  if (parent.type === 'header-bar') {
    const children = parent.children ?? [];
    const centerIndex = children.findIndex((candidate) =>
      ['window-title', 'view-switcher', 'search-entry', 'entry', 'combo-row', 'toggle-group']
        .includes(candidate.type),
    );
    if (index === centerIndex) return 'center';
    if (centerIndex !== -1) return index < centerIndex ? 'start' : 'end';
    return child.type === 'menu-button' ? 'end' : 'start';
  }
  // AdwActionRow and its editable/selectable row subclasses treat ordinary
  // GtkBuilder children as suffix widgets. adwaita-web exposes that implicit
  // GTK child role as an explicit light-DOM slot.
  if (['action-row', 'switch-row', 'combo-row', 'spin-row', 'entry-row', 'password-row']
    .includes(parent.type)) return 'suffix';
  return undefined;
}

/**
 * The light-DOM `slot=` for a rendered node's wrapper — the ONE place the
 * model's slot vocabulary is translated into adwaita-web's.
 *
 * The model names the default child slot `child` (the GTK `<child>` tag), but
 * adwaita-web takes that child as the DEFAULT slot, with no `slot=` attribute.
 * An unmatched name is routed nowhere, and an element that installs its own
 * subtree with `replaceChildren` (`adw-dialog`, `adw-toast-overlay`) then
 * DESTROYS the child — `files/browser` collapsed from 173 nodes to 2.
 */
export function wrapperSlot(inherited: string | undefined, own: string | undefined): string | undefined {
  const slot = inherited ?? own;
  return slot === 'child' ? undefined : slot;
}

/** GTK label markup (Pango) is not renderable text; show the plain string. */
export function plainText(text: string): string {
  return text.replace(/<[^>]+>/g, '');
}
