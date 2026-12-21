import { describe, it, expect } from 'vitest';
import { explainerHtml, explainerCss, explainerJs } from './explainer.js';

describe('explainerHtml', () => {
  const html = explainerHtml();

  it('contains demo headings', () => {
    expect(html).toContain('One issue, start to finish');
    expect(html).toContain('Bad fixes it refuses');
    expect(html).toContain('Pull the plug');
  });

  it('contains the 8 stage titles', () => {
    expect(html).toContain('Scout');
    expect(html).toContain('Fix');
    expect(html).toContain('Verify');
    expect(html).toContain('Review');
    expect(html).toContain('Pull request');
    expect(html).toContain('Quality gate');
    expect(html).toContain('Merge');
    expect(html).toContain('Post-merge check');
  });

  it('contains the 5 bad-fix titles', () => {
    expect(html).toContain('Swapped md5 for sha256');
    expect(html).toContain('Deleted a yield');
    expect(html).toContain('Python 3.11-only regex');
    expect(html).toContain('Reported success, changed nothing');
    expect(html).toContain('Weakened a test');
  });

  it('contains the 7 check names', () => {
    expect(html).toContain('Rule allowlist');
    expect(html).toContain('Fix recipe');
    expect(html).toContain('Diff guard');
    expect(html).toContain('Related tests');
    expect(html).toContain('Reviewer agent');
    expect(html).toContain('SonarQube PR gate');
    expect(html).toContain('Post-merge tests');
  });

  it('contains PR #3 reference', () => {
    expect(html).toContain('PR #3');
  });

  it('contains usedforsecurity=False', () => {
    expect(html).toContain('usedforsecurity=False');
  });

  it('contains diff-line del and diff-line add classes', () => {
    // Demo 1 diff lines should have color-coded span classes
    expect(html).toContain('diff-line del');
    expect(html).toContain('diff-line add');
  });

  it('contains required buttons', () => {
    expect(html).toContain('Play');
    expect(html).toContain('kill -9');
    expect(html).toContain('Restart');
  });

  it('places killed-overlay inside workflow-steps-wrapper, not containing buttons', () => {
    // Extract the part of demo3
    const demo3Match = html.match(/<div class="demo-section" id="demo3">[\s\S]*?<\/section>/);
    expect(demo3Match).not.toBeNull();
    const demo3 = demo3Match?.[0] ?? '';

    // Find workflow-steps-wrapper
    const wrapperMatch = demo3.match(/<div class="workflow-steps-wrapper"[^>]*>([\s\S]*?)<\/div>\s*<div class="workflow-controls">/);
    expect(wrapperMatch).not.toBeNull();
    const wrapperContent = wrapperMatch?.[1] ?? '';

    // killed-overlay should be inside workflow-steps-wrapper
    expect(wrapperContent).toContain('killed-overlay');

    // Buttons should NOT be inside workflow-steps-wrapper
    expect(wrapperContent).not.toContain('id="runBtn"');
    expect(wrapperContent).not.toContain('id="killBtn"');
    expect(wrapperContent).not.toContain('id="restartBtn"');
    expect(wrapperContent).not.toContain('id="resetBtn"');
  });
});

describe('explainerCss', () => {
  const css = explainerCss();

  it('prefixes every selector with #how', () => {
    // Extract top-level selectors (outside @media and @keyframes)
    const lines = css.split('\n');
    const selectors: string[] = [];
    let braceDepth = 0;
    let inMediaOrKeyframes = false;

    for (const line of lines) {
      const trimmed = line.trim();

      // Track media/keyframes blocks
      if (trimmed.startsWith('@media') || trimmed.startsWith('@keyframes')) {
        inMediaOrKeyframes = true;
      }

      // Track brace depth
      braceDepth += (line.match(/{/g) || []).length;
      braceDepth -= (line.match(/}/g) || []).length;

      if (braceDepth === 0) inMediaOrKeyframes = false;

      // Collect selectors only when at root level and not in media/keyframes
      if (!inMediaOrKeyframes && braceDepth > 0 && trimmed.includes('{')) {
        const selector = trimmed.split('{')[0].trim();
        if (selector) selectors.push(selector);
      }
    }

    // Check all top-level selectors start with #how
    for (const selector of selectors) {
      expect(selector.startsWith('#how')).toBe(true);
    }
  });

  it('contains prefers-reduced-motion', () => {
    expect(css).toContain('prefers-reduced-motion');
  });

  it('does not contain uppercase', () => {
    // Labels are sentence case, 12px, --dusk, font-weight 500, no letter-spacing
    expect(css).not.toContain('uppercase');
  });

  it('does not contain box-shadow', () => {
    expect(css).not.toContain('box-shadow');
  });

  it('does not contain gradient', () => {
    expect(css.toLowerCase()).not.toContain('gradient');
  });

  it('contains #how [hidden] rule with display none', () => {
    expect(css).toContain('#how [hidden]');
    expect(css).toContain('display: none !important');
  });

  it('killed-overlay never sets pointer-events: auto', () => {
    // .killed-overlay should never have pointer-events: auto
    // Remove all whitespace and check the rule doesn't contain pointer-events: auto for killed-overlay
    const lines = css.split('\n');
    let inKilledOverlayRule = false;
    let braceDepth = 0;

    for (const line of lines) {
      const trimmed = line.trim();

      // Track if we're inside .killed-overlay rule (ignoring nested rules for simplicity)
      if (trimmed.includes('.killed-overlay') && trimmed.includes('{')) {
        inKilledOverlayRule = true;
        braceDepth = 1;
      } else if (inKilledOverlayRule) {
        braceDepth += (line.match(/{/g) || []).length;
        braceDepth -= (line.match(/}/g) || []).length;

        if (braceDepth <= 0) {
          inKilledOverlayRule = false;
        } else {
          // Check this line doesn't set pointer-events: auto
          expect(trimmed).not.toBe('pointer-events: auto;');
          expect(trimmed).not.toContain('pointer-events:auto');
        }
      }
    }
  });
});

describe('explainerJs', () => {
  const js = explainerJs();

  it('is a single IIFE', () => {
    expect(js.trim().startsWith('(function()')).toBe(true);
    expect(js.trim().endsWith('})();')).toBe(true);
  });

  it('does not contain fetch(', () => {
    expect(js).not.toContain('fetch(');
  });

  it('does not contain import', () => {
    expect(js).not.toContain('import ');
    expect(js).not.toContain('import(');
  });

  it('does not contain http', () => {
    expect(js.toLowerCase()).not.toContain('http:');
    expect(js.toLowerCase()).not.toContain('https:');
    expect(js.toLowerCase()).not.toContain('http://');
    expect(js.toLowerCase()).not.toContain('https://');
  });

  it('is valid JavaScript syntax', () => {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- Validate JS syntax by parsing
    expect(() => new Function(js)).not.toThrow();
  });
});
