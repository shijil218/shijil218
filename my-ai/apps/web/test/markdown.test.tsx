import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Markdown } from '../src/components/Markdown';

describe('Markdown', () => {
  it('renders code blocks with a copy button and GFM tables', () => {
    const { container } = render(<Markdown text={'```ts\nconst a = 1\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |'} />);
    expect(container.querySelector('pre')?.textContent).toContain('const a = 1');
    expect(screen.getByLabelText('Copy code')).toBeTruthy();
    expect(container.querySelector('table')).toBeTruthy();
  });
  it('does not render raw HTML (XSS)', () => {
    const { container } = render(<Markdown text={'<img src=x onerror=alert(1)><script>alert(1)</script>hello'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });
  it('opens links safely', () => {
    const { container } = render(<Markdown text="[x](https://example.com)" />);
    const a = container.querySelector('a')!;
    expect(a.getAttribute('rel')).toContain('noopener');
  });
  it('renders Malayalam text', () => {
    render(<Markdown text="നമസ്കാരം" />);
    expect(screen.getByText('നമസ്കാരം')).toBeTruthy();
  });
});
