import { type ReactNode, useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

/** Render LaTeX math in text. Use $...$ for inline and $$...$$ for display math. */
export function renderMath(text: string): ReactNode {
  // Match $$...$$ (display) or $...$ (inline), non-greedy
  const pattern = /\$\$([^$]+)\$\$|\$([^$]+)\$/g;
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIndex = 0;

  while ((match = pattern.exec(text)) !== null) {
    // Add text before match
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const display = match[1]; // $$...$$ content
    const inline = match[2]; // $...$ content
    const latex = display ?? inline;
    const isDisplay = display !== undefined;

    try {
      const html = katex.renderToString(latex, {
        displayMode: isDisplay,
        throwOnError: false,
        strict: false,
      });
      parts.push(
        <span
          key={keyIndex++}
          className={isDisplay ? 'lc-math-display' : 'lc-math-inline'}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } catch {
      // Fallback to raw text if KaTeX fails
      parts.push(isDisplay ? `$$${latex}$$` : `$${latex}$`);
    }

    lastIndex = match.index + match[0].length;
  }

  // Add remaining text
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length > 0 ? parts : text;
}

/** Hook version that memoizes the result. */
export function useMath(text: string): ReactNode {
  return useMemo(() => renderMath(text), [text]);
}
