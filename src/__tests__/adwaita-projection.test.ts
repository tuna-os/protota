import { describe, expect, it } from 'vitest';
import type { AdwNode } from '../types/mockup';
import {
  childSlot, findPrimaryHeaderBarId, nodeProps, plainText, wrapperSlot,
} from '../components/adwaitaProjection';

const n = (o: Partial<AdwNode> & { id: string; type: string }) => o as AdwNode;

describe('adwaita projection (no store/context)', () => {
  it('maps a button to attributes', () => {
    expect(nodeProps(n({ id: 'b', type: 'button', title: 'Go', iconName: 'list-add-symbolic', suggested: true }))).toMatchObject({
      label: 'Go', icon: 'list-add', suggested: '',
    });
  });

  it('clamps bar fill into a CSS custom property', () => {
    expect(nodeProps(n({ id: 'p', type: 'progress-bar', value: '5', min: 0, max: 1 })).style).toBe('--protota-fill: 100.0%');
  });

  it('routes the default slot to no slot attribute', () => {
    expect(wrapperSlot(undefined, 'child')).toBeUndefined();
    expect(wrapperSlot('end', 'child')).toBe('end');
  });

  it('assigns toolbar-view and header-bar slots', () => {
    const hb = n({ id: 'h', type: 'header-bar' });
    const tv = n({ id: 't', type: 'toolbar-view', children: [hb] });
    expect(childSlot(tv, hb, 0)).toBe('top');
    expect(childSlot(tv, n({ id: 'c', type: 'box' }), 1)).toBe('content');
    expect(childSlot(hb, n({ id: 'x', type: 'window-title', slot: 'title' }), 0)).toBe('center');
  });

  it('picks the first visible non-sidebar header bar', () => {
    const side = n({ id: 'side', type: 'header-bar', slot: 'sidebar' });
    const main = n({ id: 'main', type: 'header-bar' });
    const root = n({ id: 'w', type: 'window', children: [n({ id: 's', type: 'box', slot: 'sidebar', children: [side] }), main] });
    expect(findPrimaryHeaderBarId(root)).toBe('main');
  });

  it('strips Pango markup', () => {
    expect(plainText('<b>Hi</b> there')).toBe('Hi there');
  });
});
