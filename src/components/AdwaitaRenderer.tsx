import React, { useRef, useEffect, useCallback, useEffectEvent } from 'react';
import type { AdwNode } from '../types/mockup';
import { useMockupStore } from '../store/mockupStore';
import { useDiagnosticsStore } from '../store/diagnosticsStore';
import { useEditorStore } from '../store/editorStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { ensureAdwIcon } from '../utils/adwIcons';
import { filterDiagnostics, getDiagnosticsForNode, worstTier } from '../diagnostics/engine';
import {
  boundaryGeometryConfidence, boundaryGeometryFacts, containerLayout,
  parentFlowOf, placementLayout, type ParentFlow,
} from '../utils/nodeGeometry';
import { headerBarControls, headerBarFallbackTitle } from '../utils/headerBarChrome';
import { tabBarModel } from '../utils/tabBar';
import {
  DIALOG_TYPES, DIV_TYPES, TAG_MAP, childSlot, findPrimaryHeaderBarId, nodeProps, plainText, wrapperSlot,
} from './adwaitaProjection';
import { usePreview } from '../preview/PreviewContext';

interface Props {
  node: AdwNode;
  screenId: string;
  screenWidth?: number;
  screenHeight?: number;
  inheritedSlot?: string;
  /** How this node's parent arranges its children, so alignment can apply. */
  parentFlow?: ParentFlow;
  /** The parent node, so container-driven boundary geometry can be audited. */
  parentNode?: AdwNode;
  /**
   * Id of the header bar that carries the window controls. GTK draws them
   * once per window, on the content-side header — not on every header bar a
   * split view happens to contain. Computed per screen at the root.
   */
  primaryHeaderBarId?: string;
  /**
   * True when any ancestor node is an Adw dialog. A header bar inside a
   * dialog never shows minimize/maximize — at most a close button.
   */
  dialogAncestor?: boolean;
  /** Nearest ancestor window/dialog title, for AdwHeaderBar's title fallback. */
  surfaceTitle?: string;
  /**
   * Render-time property overrides from the active Adw.Breakpoints
   * (utils/breakpoints.ts), keyed by node id. Derived state — the document
   * is never mutated; resizing the screen recomputes them.
   */
  overrides?: Record<string, Partial<AdwNode>>;
  /**
   * Render-time color-scheme override (URL render mode's `theme` param and
   * `protota.renderScreenshot({ theme })`): wins over the document's
   * colorScheme without touching it. See the .theme-light/.theme-dark
   * variable scopes in index.css.
   */
  forcedColorScheme?: 'light' | 'dark';
}


// --- Interactive preview (prototype mode) -------------------------------
//
// Widget types whose tap is an ACTIVATION: in preview it follows the
// current screen's outgoing flow edge (screen-level edges — see doc.edges).
const PREVIEW_ACTIVATION_TYPES = new Set<string>([
  'button', 'button-row', 'split-button', 'list-box-row',
]);
// Widget types whose adw-* custom element (or inner native input) already
// behaves interactively on its own — switch rows toggle their checkbox,
// expander rows disclose, toggle groups re-select, entries take focus and
// text. The preview handler only stops the click from bubbling into an
// ancestor activation; the element's own ephemeral behavior does the rest.
// (menu-button is here deliberately: it has no modeled menu, so it does
// nothing — but its tap must not leak into a parent activator either.)
const PREVIEW_LOCAL_TYPES = new Set<string>([
  'switch-row', 'expander-row', 'toggle-group', 'toggle',
  'entry', 'entry-row', 'password-row', 'search-entry',
  'spin-row', 'combo-row', 'drop-down', 'menu-button', 'scale',
]);

/** First one-visible-child stack in the screen — what a ViewSwitcher drives. */
function findFirstStack(node: AdwNode): AdwNode | null {
  if (node.type === 'view-stack' || node.type === 'stack') return node;
  for (const child of node.children ?? []) {
    const found = findFirstStack(child);
    if (found) return found;
  }
  return null;
}

function findViewSwitcherStack(node: AdwNode, id: string): AdwNode | null {
  const candidates: AdwNode[] = [];
  const visit = (candidate: AdwNode): void => {
    if (candidate.id === id) candidates.push(candidate);
    candidate.children?.forEach(visit);
  };
  visit(node);
  // GtkBuilder ids are template-scoped, so an expanded composite can legally
  // contain another `stack`. A ViewSwitcher binds to an AdwViewStack; prefer
  // that typed candidate instead of whichever duplicate id traversal meets.
  return candidates.find((candidate) => candidate.type === 'view-stack') ?? candidates[0] ?? null;
}

/** The stack child a visibleChildName selects (renderer matching rules). */
function visibleStackChild(stack: AdwNode, visibleChildName: unknown): AdwNode | undefined {
  const children = (stack.children ?? []).filter((child) => child.visible !== false);
  return children.find((child) => typeof visibleChildName === 'string' &&
    (child.id === visibleChildName || child.title === visibleChildName ||
      (child as { name?: unknown }).name === visibleChildName)) ?? children[0];
}

export const AdwaitaRenderer: React.FC<Props> = ({
  node, screenId, screenWidth, screenHeight,
  inheritedSlot, primaryHeaderBarId, parentFlow = 'column', parentNode,
  dialogAncestor = false, surfaceTitle, overrides, forcedColorScheme,
}) => {
  // Active-breakpoint setters apply as a derived patch over the document
  // node — the same non-mutating family as the runtime-evidence geometry
  // overrides. A node is (or is not) a breakpoint independently of the
  // patch, so hook order below stays stable.
  const patch = overrides?.[node.id];
  if (patch) node = { ...node, ...patch };
  // The screen root resolves which header bar owns the window controls.
  const primaryHeaderBar = primaryHeaderBarId ?? (screenWidth ? findPrimaryHeaderBarId(node) : undefined);
  const doc = useMockupStore((s) => s.doc);
  const {
    diagnosticsEnabled, diagnostics, tierFilters, ignoredRules, ignoredInstances,
  } = useDiagnosticsStore();
  const { selectedNodeId, selectedNodeIds, selectNode, toggleNodeSelection } = useEditorStore();
  const windowButtons = usePreferencesStore((s) => s.windowButtons);
  // Interactive preview (prototype mode): non-null inside the full-screen
  // preview overlay. All editing chrome is suppressed and clicks act on the
  // mockup instead of selecting.
  const preview = usePreview();
  const isSelected = !preview && selectedNodeId === node.id;
  // Multi-selection member that is not the primary: distinct dashed outline,
  // no badge/add-buttons — those belong to the primary only (#79).
  const isMultiSelected = !isSelected && !preview && selectedNodeIds.includes(node.id);

  // Diagnostics outlines (#95, design §5.4): visible (filtered, non-ignored)
  // diagnostics tint this node by their worst tier. Editor chrome only —
  // excluded from PNG capture alongside the selection outline.
  const nodeDiagnostics = diagnosticsEnabled && !preview
    ? getDiagnosticsForNode(
        filterDiagnostics(diagnostics, tierFilters, ignoredRules, ignoredInstances),
        screenId, node.id)
    : [];
  const diagnosticTier = worstTier(nodeDiagnostics);

  const elRef = useRef<HTMLElement>(null);

  // `Adw.ActionRow:activatable` is GETTER-ONLY in 0.52 (derived from
  // `activatable-widget`), and React 19 assigns a custom-element prop as a
  // PROPERTY when the name already exists on the instance — passing it through
  // JSX threw and blanked the screen (#335). The element observes the
  // ATTRIBUTE, so set that from a ref CALLBACK: the keyed host remount
  // (hostKey) swaps the element without changing this component's deps, so an
  // effect-applied attribute would be lost.
  const hostRef = useCallback((el: HTMLElement | null) => {
    elRef.current = el;
    if (el && node.type === 'action-row') {
      el.toggleAttribute('activatable', node.activatable === true);
    }
  }, [node.type, node.activatable]);

  // Adw.TabBar derives its tabs from the linked tab-view's declared pages;
  // its autohide semantics can hide the whole strip (checked after hooks).
  const tabBar = node.type === 'tab-bar'
    ? tabBarModel(node, doc.screens.find((screen) => screen.id === screenId)?.rootNode)
    : null;

  // A dialog used as a canvas screen renders as a window-like surface; the
  // real dialog elements are modals, hidden until runtime opens them.
  const isDialogRoot = Boolean(screenWidth) &&
    (node.type === 'dialog' || node.type === 'preferences-dialog' || node.type === 'about-dialog' || node.type === 'alert-dialog');

  // Root window/dialog sizing is part of the element's style prop (merged
  // into the createElement style below) rather than an imperative effect:
  // the keyed host remount (see hostKey) replaces the element without
  // changing this component's deps, so an effect-applied size would be lost
  // on the fresh element while React-managed style always re-applies.
  // The screen's size is the surface's size, exactly: it is the window the
  // user resized, or the native window a capture is being compared against.
  // A root window carries GTK size requests like any other widget, and
  // placementLayout turns those into min-width/min-height — which CSS ranks
  // above width/height, so a source-declared `height-request` would silently
  // stretch the surface past the requested size (GNOME Calculator's
  // `height-request: 616` rendering a 460px screen 616px tall). The request
  // is a minimum for a window free to pick its own size; a screen with a
  // declared size has already picked one. Pin both bounds so neither the
  // request nor content overflow can move the surface off that size.
  const rootSizeStyle: React.CSSProperties | undefined =
    (node.type === 'window' || node.type === 'dialog' || isDialogRoot) && screenWidth
      ? {
          width: `${screenWidth}px`, minWidth: `${screenWidth}px`, maxWidth: `${screenWidth}px`,
          ...(screenHeight
            ? { height: `${screenHeight}px`, minHeight: `${screenHeight}px`, maxHeight: `${screenHeight}px` }
            : {}),
        }
      : undefined;
  const splitPaneStyle = node.type === 'overlay-split' && typeof node.sidebarWidthFraction === 'number'
    ? { '--protota-sidebar-width': `${node.sidebarWidthFraction * 100}%` } as React.CSSProperties
    : undefined;
  const labelTextStyle: React.CSSProperties | undefined = node.type === 'label'
    ? { textAlign: (node.xalign ?? 0.5) <= 0.25 ? 'left' : (node.xalign ?? 0.5) >= 0.75 ? 'right' : 'center' }
    : undefined;

  useEffect(() => {
    ensureAdwIcon(node.iconName);
  }, [node.iconName]);

  const tabIconNames = tabBar?.tabs.map((tab) => tab.iconName).filter(Boolean).join(' ') ?? '';
  useEffect(() => {
    for (const iconName of tabIconNames.split(' ')) if (iconName) ensureAdwIcon(iconName);
  }, [tabIconNames]);

  // Selection must use a native listener: the adw-* custom elements build
  // and reparent internal DOM, and clicks originating there never reach
  // React's delegated events. Plain DOM bubbling always does. stopPropagation
  // keeps the innermost node's handler authoritative and suppresses the
  // canvas's deselect.
  const wrapperRef = useRef<HTMLDivElement>(null);
  // The native listener is registered once, so it reads the latest node/preview
  // through an effect event rather than a render-time binding: node identity
  // changes when a breakpoint patch applies, and preview flips when the overlay
  // opens, but neither should re-attach the listener.
  const handleNativeClick = useEffectEvent((event: MouseEvent) => {
    const current = node;
    const previewInteraction = preview;
    if (previewInteraction) {
      // Prototype mode: the click acts on the mockup. Handled types stop
      // here; anything else bubbles up to the nearest interactive ancestor
      // (e.g. a label inside a button). Unmodeled widgets do nothing.
      const type = current.type;
      if (type === 'view-switcher') {
        event.stopPropagation();
        const tab = (event.target as Element).closest?.('[data-preview-page]') as HTMLElement | null;
        if (tab?.dataset.previewPage && tab.dataset.previewStack) {
          previewInteraction.setNodeState(tab.dataset.previewStack, {
            visibleChildName: tab.dataset.previewPage,
          });
        }
        return;
      }
      if (type === 'switch-widget' || type === 'check-button') {
        // Div-rendered toggles have no custom element behind them: flip
        // the attribute the stylesheet draws from. DOM-only state — reset
        // by the remount on navigation/exit, never stored.
        event.stopPropagation();
        elRef.current?.toggleAttribute('active');
        return;
      }
      if (PREVIEW_ACTIVATION_TYPES.has(type) ||
          (type === 'action-row' && current.activatable)) {
        event.stopPropagation();
        previewInteraction.activate(current);
        return;
      }
      if (PREVIEW_LOCAL_TYPES.has(type)) {
        // The custom element's own (ephemeral) behavior handles it.
        event.stopPropagation();
        return;
      }
      return;
    }
      // The "+" chip now lives in the screen-level SelectionOverlay (#382),
      // outside every wrapper, so its clicks never reach this listener.
      event.stopPropagation();
      // Ctrl/Cmd-click toggles multi-selection membership (#79, study §3).
      if (event.ctrlKey || event.metaKey) toggleNodeSelection(node.id, screenId);
      else selectNode(node.id, screenId);
  });

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    wrapper.addEventListener('click', handleNativeClick);
    return () => wrapper.removeEventListener('click', handleNativeClick);
  }, []);

  // GTK visibility: a hidden widget takes no space and draws nothing — but it
  // must keep a stable DOM placeholder rather than render null. Several adw-*
  // custom elements adopt their light-DOM children into internal wrappers on
  // connect (see the hostKey note below); if a child later flipped to null,
  // React would removeChild() through the adopting host and crash (#137). A
  // display:none shell draws nothing, takes no space, and is reconciled in
  // place (div → div), so React never performs a structural op on the host.
  // These checks come after every hook so React's hook order stays stable.
  const hiddenShell = (
    <div
      ref={wrapperRef}
      slot={wrapperSlot(inheritedSlot, node.slot)}
      className="adw-node-wrapper"
      style={{ display: 'none' }}
      data-hidden-node-id={node.id}
    />
  );
  if (node.visible === false) return hiddenShell;
  // An Adw.Breakpoint is structure, not a widget: GTK never draws it. Its
  // condition/setters are evaluated by utils/breakpoints.ts instead.
  if (node.breakpointCondition !== undefined || node.sourceClass === 'Adw.Breakpoint') return hiddenShell;
  // Adw.TabBar autohide: with fewer than two tabs the bar takes no space,
  // exactly like a hidden widget (unless a finishing file pinned a runtime
  // allocation via heightRequest — see utils/tabBar.ts).
  if (tabBar?.hidden) return hiddenShell;

  // In preview a ViewSwitcher becomes live chrome: one tab per page of the
  // first stack in its screen; tapping a tab flips that stack's visible
  // child through an ephemeral override (never the document). The
  // adw-view-switcher element is pageless in our model (pages live on the
  // stack), so preview draws its own tab strip in a plain div.
  const screenRoot = doc.screens.find((screen) => screen.id === screenId)?.rootNode;
  const boundStackId = typeof node.stack === 'string' ? node.stack : null;
  const switcherStack = node.type === 'view-switcher'
    ? boundStackId && screenRoot
      ? findViewSwitcherStack(screenRoot, boundStackId)
      : preview ? findFirstStack(screenRoot ?? node) : null
    : null;
  const headerSwitcherNode = node.type === 'header-bar'
    ? node.children?.find((child) => child.type === 'view-switcher')
    : undefined;
  const headerSwitcherStackId = typeof headerSwitcherNode?.stack === 'string' ? headerSwitcherNode.stack : null;
  const headerSwitcherStack = headerSwitcherStackId && screenRoot
    ? findViewSwitcherStack(screenRoot, headerSwitcherStackId)
    : null;
  // The generated page elements are consumed immediately by the custom
  // element, so register their source icons before that first connection.
  headerSwitcherStack?.children?.forEach((page) => ensureAdwIcon(page.iconName));
  const headerSwitcherPages = (headerSwitcherStack?.children ?? []).filter((page) => page.visible !== false);
  const headerSwitcherActive = Math.max(0, headerSwitcherPages.findIndex((page) =>
    typeof headerSwitcherStack?.visibleChildName === 'string' &&
    (page.id === headerSwitcherStack.visibleChildName ||
      (page as { name?: string }).name === headerSwitcherStack.visibleChildName)));
  const directHeaderSwitcher = headerSwitcherNode && headerSwitcherStack ? React.createElement(
    'adw-view-switcher',
    {
      key: 'header-view-switcher',
      slot: 'center',
      policy: headerSwitcherNode.policy ?? 'wide',
      active: headerSwitcherActive,
      ...(headerSwitcherNode.runtimeEvidence?.relativeBounds
        ? { style: {
            position: 'absolute',
            left: headerSwitcherNode.runtimeEvidence.relativeBounds.x,
            top: headerSwitcherNode.runtimeEvidence.relativeBounds.y,
            width: headerSwitcherNode.runtimeEvidence.relativeBounds.width,
            height: headerSwitcherNode.runtimeEvidence.relativeBounds.height,
          } }
        : {}),
    },
    ...headerSwitcherPages.map((page, index) =>
      React.createElement('adw-view-switcher-page', {
        key: page.id,
        name: (page as { name?: string }).name ?? page.id,
        title: plainText(String(page.title || `Page ${index + 1}`)),
        'icon-name': page.iconName,
      })),
  ) : null;

  const isAppCompositeRow = node.type === 'action-row' && (node.children?.length ?? 0) > 0 &&
    typeof node.sourceClass === 'string' && !/^(Adw|Gtk)[.A-Z]/.test(node.sourceClass);
  const hasAppCompositeRow = node.type === 'preferences-group' && node.children?.some((child) =>
    child.type === 'action-row' && typeof child.sourceClass === 'string' && !/^(Adw|Gtk)[.A-Z]/.test(child.sourceClass));
  const hasNonPreferenceRow = node.type === 'preferences-group' && node.children?.some((child) =>
    !['action-row', 'switch-row', 'combo-row', 'spin-row', 'button-row', 'entry-row', 'password-row', 'expander-row'].includes(child.type));
  const isExpandedPreferenceComposite = isAppCompositeRow || hasAppCompositeRow || hasNonPreferenceRow;

  // gtk-menu-button is icon-only; a labelled MenuButton renders as a button.
  const isGtkSpinButton = node.type === 'entry' && /Gtk[.]?SpinButton$/.test(node.sourceClass ?? '');
  // adwaita-web's tab-view draws its own tab strip. Native AdwTabBar autohides
  // that strip for a lone page, so let the separately modelled TabBar provide
  // chrome and render a single page as transparent layout containers.
  const isSinglePageTabView = node.type === 'tab-view' && (node.children?.length ?? 0) <= 1;
  const isSingleTabPage = node.type === 'tab-page' && parentNode?.type === 'tab-view' &&
    (parentNode.children?.length ?? 0) <= 1;
  const tag = isGtkSpinButton
    ? 'div'
    : isDialogRoot
    ? 'adw-window'
    : node.type === 'navigation-view' || node.type === 'overlay-split' || isExpandedPreferenceComposite ||
        isSinglePageTabView || isSingleTabPage
      ? 'div'
      : node.type === 'menu-button' && node.title
        ? 'gtk-button'
        : TAG_MAP[node.type] || 'div';
  const attrs = nodeProps(node, inheritedSlot);
  // adw-window derives min size from width/height attributes in 0.64.1.
  const isWindowRoot = (node.type === 'window' || node.type === 'dialog' || isDialogRoot) && Boolean(screenWidth || preview);
  if (isWindowRoot) {
    if (screenWidth) {
      attrs.width = String(screenWidth);
      attrs['width-request'] = String(screenWidth);
      if (screenHeight) {
        attrs.height = String(screenHeight);
        attrs['height-request'] = String(screenHeight);
      }
    } else {
      // Responsive preview shell: no minimum, no opened size.
      attrs['width-request'] = '0';
      attrs['height-request'] = '0';
    }
  }
  // AdwHeaderBar with no title-widget shows the enclosing window's/dialog's
  // title centered (the compress dialog's heading comes from this fallback).
  // adw-header-bar only draws the title attribute when its center slot is
  // empty, so a window-title/view-switcher child still wins.
  const fallbackTitle = headerBarFallbackTitle(node, surfaceTitle);
  if (fallbackTitle) attrs.title = fallbackTitle;

  // Apply theme class to window/dialog roots based on doc colorScheme; a
  // render-time forcedColorScheme (render mode / renderScreenshot) wins
  // without mutating the document.
  const isRoot = node.type === 'window' || node.type === 'dialog' ||
    node.type === 'preferences-dialog';
  const effectiveScheme = forcedColorScheme ?? doc.colorScheme;
  const themeClass = isRoot && effectiveScheme !== 'auto'
    ? `theme-${effectiveScheme}` : '';

  // GtkStack, AdwViewStack, and AdwNavigationView show exactly one child.
  // The visible child is the named one when declared (matched by page name,
  // builder id, or title), otherwise the first — GTK's default (a
  // NavigationView starts on its root page).
  const showsOneChild = node.type === 'stack' || node.type === 'view-stack' || node.type === 'navigation-view';
  const visibleChildren = showsOneChild && node.children?.length
    ? [visibleStackChild(node, node.visibleChildName)].filter((child): child is AdwNode => Boolean(child))
    : node.children;

  const childDialogAncestor = dialogAncestor || DIALOG_TYPES.has(node.type) ||
    (node.type === 'window' && node.modal === true);
  const childSurfaceTitle =
    (node.type === 'window' || DIALOG_TYPES.has(node.type)) && node.title
      ? node.title
      : surfaceTitle;
  // Slots resolve against the ORIGINAL child order (childSlot is index-based
  // for slotless children), then a collapsed split view drops its sidebar:
  // Adw.OverlaySplitView with collapsed=true moves the sidebar into an
  // overlay that stays hidden until runtime shows it, so statically the
  // content pane takes the whole allocation. Breakpoint setters flipping
  // `collapsed` are how the imported corpus adapts to narrow widths.
  const slottedChildren = (visibleChildren ?? []).map((child, index) => ({
    child, slot: childSlot(node, child, index),
  }));
  const collapsedSplit = node.type === 'overlay-split' && node.collapsed === true;
  const renderedSlotted = slottedChildren
    .filter(({ child, slot }) => !(collapsedSplit && slot === 'sidebar') && child !== headerSwitcherNode);
  const children = renderedSlotted
    .map(({ child, slot }, index) => (
    <AdwaitaRenderer
      // GtkBuilder IDs are scoped to a template, so expanding several
      // templates can legitimately put repeated IDs under one projected
      // parent. Keep the source ID for editing, but include structural
      // position in React identity so siblings are never omitted/duplicated.
      key={`${child.id}:${index}`}
      node={child}
      screenId={screenId}
      inheritedSlot={slot}
      primaryHeaderBarId={primaryHeaderBar}
      parentFlow={parentFlowOf(node)}
      parentNode={node}
      dialogAncestor={childDialogAncestor}
      surfaceTitle={childSurfaceTitle}
      overrides={overrides}
      forcedColorScheme={forcedColorScheme}
    />
  ));
  // GTK draws window controls in the header bar unless the title-button
  // properties disable them (Adw.HeaderBar defaults to true). Inside a
  // dialog, libadwaita draws at most a close button — never minimize or
  // maximize — and none at all when end title buttons are disabled, exactly
  // like the Files compress dialog. See utils/headerBarChrome.ts.
  const controlsKind = headerBarControls(node, {
    inDialog: dialogAncestor,
    isPrimary: node.id === primaryHeaderBar,
  }, windowButtons);
  const controlOrder = windowButtons.side === 'start'
    ? ['close', 'maximize', 'minimize']
    : ['minimize', 'maximize', 'close'];
  const windowControls = controlsKind !== 'none' ? (
    <div
      key={windowButtons.side === 'start' ? 'window-controls-start' : 'window-controls'}
      slot={windowButtons.side === 'start' ? 'start' : 'end'}
      className={`protota-window-controls${windowButtons.side === 'start' ? ' protota-window-controls-start' : ''}`}
      aria-hidden="true"
    >
      {controlOrder
        .filter((name) => name === 'close' || controlsKind === 'window')
        .map((name) => <span key={name} className={`protota-window-control ${name}`} />)}
    </div>
  ) : null;

  // The tab strip's tabs are renderer-derived chrome (like window controls):
  // one chip per statically declared page of the linked view, first selected
  // (GTK's default). A close affordance is drawn per tab, as native does; a
  // lone tab draws no chip background (libadwaita keeps it flat).
  const tabBarTabs = tabBar && tabBar.tabs.length ? (
    <div key="tab-box" className="protota-tab-box" aria-hidden="true">
      {tabBar.tabs.map((tab, index) => (
        <div key={tab.id} className={`protota-tab${index === 0 ? ' protota-tab-active' : ''}`}>
          {tab.iconName ? (
            <span className={`adw-icon adw-icon--${tab.iconName.replace(/-symbolic$/, '')}`} />
          ) : null}
          <span className="protota-tab-title">{plainText(tab.title)}</span>
          <span className="protota-tab-close" />
        </div>
      ))}
    </div>
  ) : null;
  if (tabBar && tabBar.tabs.length === 1 && tabBar.viewResolved) {
    attrs['data-protota-single-tab'] = 'true';
  }

  // Preview-mode ViewSwitcher tab strip (see previewSwitcherStack above).
  const previewSwitcherTabs = switcherStack ? (() => {
    const visibleName =
      overrides?.[switcherStack.id]?.visibleChildName ?? switcherStack.visibleChildName;
    const active = visibleStackChild(switcherStack, visibleName);
    const pages = (switcherStack.children ?? []).filter((page) => page.visible !== false);
    return pages.length ? pages.map((page, index) => React.createElement('adw-view-switcher-page', {
      key: page.id,
      name: (page as { name?: string }).name ?? page.id,
      title: plainText(String(page.title || `Page ${index + 1}`)),
      'icon-name': page.iconName,
      'data-preview-page': page.id,
      'data-preview-stack': switcherStack.id,
      ...(page === active ? { active: '' } : {}),
    })) : null;
  })() : null;

  const iconPrefix = node.type === 'action-row' && node.iconName ? (
    <span
      aria-hidden="true"
      slot="prefix"
      className={`adw-icon adw-icon--${node.iconName.replace(/-symbolic$/, '')}`}
    />
  ) : null;

  // A Gtk.Image imports as a bin carrying its declared icon-name; drawing
  // that icon is source-grounded (the go-next chevron on a font row).
  const isFolderPaintable = node.type === 'bin' && node.iconName?.replace(/-symbolic$/, '') === 'folder' &&
    /Gtk[.]?Frame$/.test(parentNode?.sourceClass ?? '');
  const binIcon = node.type === 'bin' && node.iconName && !isFolderPaintable ? (
    <span
      aria-hidden="true"
      className={`adw-icon adw-icon--${node.iconName.replace(/-symbolic$/, '')}`}
    />
  ) : null;
  const runtimePicture = node.type === 'bin' && ((/Gtk[.]?Picture$/.test(node.sourceClass ?? '') &&
    /GridCell$/.test(parentNode?.sourceClass ?? '') && !node.iconName) || isFolderPaintable) ? (
    <span aria-hidden="true" className="protota-runtime-picture" />
  ) : null;
  const gtkSpinButton = isGtkSpinButton ? (
    <>
      <button aria-hidden="true" tabIndex={-1}>+</button>
      <span>{plainText(String(node.value ?? node.text ?? 0))}</span>
      <button aria-hidden="true" tabIndex={-1}>−</button>
    </>
  ) : null;

  // Div-only types get Adwaita-styled classes for layout/structure.
  // A custom-widget with projected children is a resolved composite: render it
  // as a plain container, not a striped unresolved boundary.
  const isExpandedBoundary = node.type === 'custom-widget' && (node.children?.length ?? 0) > 0;
  const divClass = DIV_TYPES.has(node.type) || isExpandedPreferenceComposite
    ? isExpandedBoundary ? 'protota-div-custom-widget-expanded' : `protota-div-${node.type}`
    : '';
  // GTK style classes the source declared. Adwaita defines several that
  // change a widget's appearance materially (card, boxed-list, toolbar,
  // dim-label); rendering them is what makes an imported card look like a
  // card rather than plain background.
  const styleClasses = typeof node.styleClasses === 'string'
    ? node.styleClasses.split(/\s+/).filter(Boolean).map((name) => `protota-style-${name}`).join(' ')
    : '';
  // Selection outline wins visually over the diagnostic tint (design §5.4).
  const diagnosticClass = diagnosticTier && !isSelected
    ? `protota-diag-outline-${diagnosticTier}`
    : '';
  // The theme scope belongs in the same class list: React's `className` wins
  // over any `class` attribute, so a root that also carries GTK style classes
  // (Nautilus' window declares `view`) would otherwise lose its theme.
  const elementClass = [isGtkSpinButton ? 'protota-gtk-spin-button' : '', themeClass, divClass, styleClasses, diagnosticClass].filter(Boolean).join(' ');

  // Several custom elements ADOPT their light-DOM children on connect:
  // adw-toolbar-view, adw-header-bar, and adw-toast-overlay snapshot the
  // children React rendered into them and move (or discard) them via
  // this.replaceChildren(...) into internal wrapper divs; gtk-menu-button
  // likewise replaces its children with its own trigger and popover. From
  // then on React's picture of the host's child list disagrees with the real
  // DOM, and the next structural operation on the host — removeChild for a
  // deleted node, insertBefore for an added one — throws NotFoundError and
  // blanks the whole app (#137). Keying the host element on its rendered
  // child list makes any structural change remount the host itself: React
  // only ever removes the old host from the wrapper div it owns (never a
  // reparented child), and the fresh host re-adopts its children on connect.
  // The window-controls child's identity carries the side preference (a
  // different React key and slot), so the host key must record the side too:
  // flipping end→start is a structural change to an adopted host, and keying
  // on controlsKind alone left the host in place to throw on removeChild.
  const windowControlsKey = controlsKind === 'none' ? 'none' : `${controlsKind}@${windowButtons.side}`;
  const hostKey = tag.startsWith('adw-') || tag.startsWith('gtk-')
    ? renderedSlotted.map(({ child, slot }) => `${child.id}@${slot ?? ''}`)
        .concat(windowControlsKey, iconPrefix ? 'icon-prefix' : '')
        .join('|')
    : undefined;

  return (
    <div
      ref={wrapperRef}
      slot={wrapperSlot(inheritedSlot, node.slot)}
      className={`adw-node-wrapper${isSelected ? ' selected-outline' : ''}${isMultiSelected ? ' multi-selected-outline' : ''}`}
    >

      {React.createElement(tag, {
        key: hostKey,
        ref: hostRef,
        ...attrs,
        'data-protota-type': node.type,
        // Hit-testing anchor for drag-and-drop (#79): the rendered element is
        // the node's real box (the wrapper is display: contents), so drop
        // resolution and the insertion indicator both key off this attribute.
        'data-node-id': node.id,
        ...(node.sourceClass ? { 'data-protota-source-class': node.sourceClass } : {}),
        ...(nodeDiagnostics.length > 1 && !isSelected
          ? { 'data-protota-diag-count': String(nodeDiagnostics.length) }
          : {}),
        ...(isExpandedBoundary ? { 'data-protota-expanded': 'true' } : {}),
        // An unresolved boundary publishes the evidence behind its geometry
        // (#55): each fact's origin and confidence, so the Broadway
        // comparison artifact can audit where the allocated region came from
        // instead of trusting an arbitrary placeholder minimum.
        ...(node.type === 'custom-widget' && !isExpandedBoundary
          ? (() => {
              const facts = boundaryGeometryFacts(node, parentNode);
              return {
                'data-protota-geometry': JSON.stringify(facts),
                'data-protota-geometry-confidence': boundaryGeometryConfidence(facts),
                ...(node.sourceClass ? { 'data-protota-source-class': node.sourceClass } : {}),
              };
            })()
          : {}),
        ...((node.type === 'window' || isDialogRoot) && screenWidth ? { 'data-protota-render-surface': 'true' } : {}),
        // Placement lives on the rendered element because the wrapper is
        // layout-transparent (display: contents): the element itself is the
        // flex/grid item its parent lays out, so GTK expand and attach
        // semantics propagate instead of stopping at each wrapper.
        style: { ...containerLayout(node), ...placementLayout(node, parentFlow), ...rootSizeStyle, ...splitPaneStyle, ...labelTextStyle },
        className: elementClass || undefined,
      },
        iconPrefix,
        binIcon,
        runtimePicture,
        gtkSpinButton,
        tabBarTabs,
        previewSwitcherTabs,
        directHeaderSwitcher,
        ...(children ?? []),
        windowControls,
        // For label/inscription — render text content
        ...(node.type === 'label' || node.type === 'inscription' || (node.type === 'custom-widget' && (!node.children || node.children.length === 0))
          ? [plainText(String(node.title || ''))]
          : []),
      )}
    </div>
  );
};
