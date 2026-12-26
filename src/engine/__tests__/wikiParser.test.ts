import { describe, it, expect } from 'vitest';
import { parseWikiLinks } from '../wikiParser';

const SOURCE = 'test-note.md';

describe('parseWikiLinks', () => {
  it('parses a simple [[target]] link', () => {
    const content = 'Link to [[simple-link]] here.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('simple-link');
    expect(links[0].displayText).toBe('simple-link');
    expect(links[0].alias).toBeUndefined();
    expect(links[0].source).toBe(SOURCE);
    expect(links[0].lineNumber).toBe(1);
  });

  it('parses [[target|alias]] with alias', () => {
    const content = 'See [[link|my alias]] for details.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('link');
    expect(links[0].alias).toBe('my alias');
    expect(links[0].displayText).toBe('my alias');
  });

  it('parses [[target#heading]] ignoring heading anchor', () => {
    const content = 'Check [[note#section-1]] out.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('note');
    expect(links[0].displayText).toBe('note');
    expect(links[0].alias).toBeUndefined();
  });

  it('parses multiple links on same line', () => {
    const content = 'Link to [[a]] and [[b|c]] here.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(2);
    expect(links[0].target).toBe('a');
    expect(links[0].displayText).toBe('a');
    expect(links[1].target).toBe('b');
    expect(links[1].alias).toBe('c');
    expect(links[1].displayText).toBe('c');
  });

  it('ignores escaped brackets \\[[not]]', () => {
    const content = 'This \\[[is not a link]] at all.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(0);
  });

  it('returns empty array for empty content', () => {
    const links = parseWikiLinks('', SOURCE);
    expect(links).toHaveLength(0);
  });

  it('returns empty array when no wiki links exist', () => {
    const content = 'Just plain text with no brackets.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(0);
  });

  it('parses links with spaces in target name', () => {
    const content = 'Link to [[my note]] ok.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('my note');
  });

  it('returns correct 1-based line numbers', () => {
    const content = 'Line one\nLine two with [[link]] here\nLine three';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].lineNumber).toBe(2);
  });

  it('handles [[empty|]] where alias is empty - alias undefined, displayText = target', () => {
    const content = 'Empty alias [[note|]] here.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('note');
    expect(links[0].alias).toBeUndefined();
    expect(links[0].displayText).toBe('note');
  });

  it('parses links across multiple lines', () => {
    const content = 'First line [[link1]]\nSecond line [[link2|alias2]]\nThird line [[link3#head]]';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(3);
    expect(links[0].target).toBe('link1');
    expect(links[0].lineNumber).toBe(1);
    expect(links[1].target).toBe('link2');
    expect(links[1].alias).toBe('alias2');
    expect(links[1].lineNumber).toBe(2);
    expect(links[2].target).toBe('link3');
    expect(links[2].lineNumber).toBe(3);
  });

  it('captures same link appearing twice on same line', () => {
    const content = '[[same]] and again [[same]]';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(2);
    expect(links[0].target).toBe('same');
    expect(links[1].target).toBe('same');
    expect(links[0].lineNumber).toBe(1);
    expect(links[1].lineNumber).toBe(1);
  });

  it('does not parse nested [[ within another [[ as valid wiki link', () => {
    // This tests that something like [[not [[wiki]] link]] isn't parsed
    // as a valid link (inner [[ makes it ambiguous / nested brackets)
    const content1 = '[[not [[wiki]] link]]';
    const links1 = parseWikiLinks(content1, SOURCE);
    // The inner [[ would be matched by [^\]|#]+, making target "not [[wiki"
    // which is technically a match — but we consider this "not a valid wiki link"
    // Since the spec says nested brackets should not be parsed, we skip matches
    // containing inner [[
    expect(links1).toHaveLength(0);
  });

  it('trims whitespace from target name', () => {
    const content = '[[  spaced target  ]]';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('spaced target');
  });

  it('handles [[target|alias#heading]] with both alias and heading', () => {
    const content = '[[note|display#section]]';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('note');
    expect(links[0].alias).toBe('display');
    expect(links[0].displayText).toBe('display');
  });

  it('parses link at start of line', () => {
    const content = '[[start-link]] at beginning.';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('start-link');
  });

  it('parses link at end of line', () => {
    const content = 'At the end [[end-link]]';
    const links = parseWikiLinks(content, SOURCE);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe('end-link');
  });
});