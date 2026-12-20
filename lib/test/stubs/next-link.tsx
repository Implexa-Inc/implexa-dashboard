import { createElement, type ReactNode } from 'react';

export default function Link({ href, children, prefetch, ...rest }: { href: unknown; children?: ReactNode; [key: string]: unknown }) {
  void prefetch; // Consumed by Next, never forwarded to the anchor.
  return createElement('a', { href: String(href), ...rest }, children);
}
