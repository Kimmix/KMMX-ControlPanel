import { expect, test } from 'vitest';
import { App } from './app';

test('App renders the placeholder heading', () => {
  const vnode = App();
  expect(vnode.props.children).toMatchObject({ type: 'h1', props: { children: 'KMMX Control Panel' } });
});
