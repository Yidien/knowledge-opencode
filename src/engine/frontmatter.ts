import { ErrorHandler } from '../utils/errorHandler';

export interface Frontmatter {
  tags: string[];
  title?: string;
  [key: string]: unknown;
}

/**
 * Check if the content starts with YAML frontmatter (--- markers).
 */
export function hasFrontmatter(content: string): boolean {
  if (!content) {
    return false;
  }
  return /^---\s*\n/.test(content);
}

/**
 * Extract YAML frontmatter from Markdown content.
 *
 * Parses content between `---\n` and `\n---` at the start of file.
 * Handles:
 *   - Simple key: value pairs
 *   - tags: [tag1, tag2] inline array
 *   - tags:\n  - tag1\n  - tag2 list format
 *   - String, number, boolean values
 *
 * @returns Parsed Frontmatter object, or null if no/invalid frontmatter
 */
export function extractFrontmatter(content: string): Frontmatter | null {
  if (!content) {
    return null;
  }

  // Match frontmatter: must start with ---\n and end with --- at the start of a line
  const frontmatterRegex = /^---\s*\n([\s\S]*?)(?:\n---|---)/;
  const match = content.match(frontmatterRegex);

  if (!match) {
    return null;
  }

  const yamlContent = match[1].trim();

  // Empty frontmatter
  if (!yamlContent) {
    return { tags: [] };
  }

  try {
    return parseSimpleYaml(yamlContent);
  } catch (err) {
    ErrorHandler.logError(ErrorHandler.handle(err));
    ErrorHandler.showUserMessage({ category: 'FILE_SYSTEM', userMessage: '文件读取失败', detail: 'Malformed YAML frontmatter', retryable: false });
    return null;
  }
}

/**
 * Simple YAML parser for frontmatter.
 * Supports key: value, inline arrays [a, b], and list format - item.
 * Does NOT support nested objects or complex YAML features.
 */
function parseSimpleYaml(yamlContent: string): Frontmatter {
  const result: Frontmatter = { tags: [] };
  const lines = yamlContent.split('\n');
  let currentKey: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Skip empty lines
    if (!line.trim()) {
      continue;
    }

    // Check for list continuation (indented - item under a key)
    const listItemMatch = line.match(/^\s+-\s+(.*)$/);
    if (listItemMatch && currentKey) {
      const value = listItemMatch[1].trim();
      if (!Array.isArray(result[currentKey])) {
        result[currentKey] = [];
      }
      (result[currentKey] as unknown[]).push(parseYamlValue(value));
      continue;
    }

    // Check for key: value pair
    const keyValueMatch = line.match(/^(\w+)\s*:\s*(.*)$/);
    if (keyValueMatch) {
      const key = keyValueMatch[1];
      let value = keyValueMatch[2].trim();
      currentKey = key;

      // Detect malformed inline array (starts with [ but doesn't end with ])
      if (value.startsWith('[') && !value.endsWith(']')) {
        throw new Error(`Unbalanced brackets in value for key: ${key}`);
      }

      // Handle inline array: tags: [tag1, tag2]
      if (value.startsWith('[') && value.endsWith(']')) {
        const items = value.slice(1, -1).split(',').map(item => item.trim().replace(/^['"]|['"]$/g, ''));
        result[key] = items;
        if (key === 'tags') {
          result.tags = items;
        }
        continue;
      }

      // Handle quoted values
      if ((value.startsWith("'") && value.endsWith("'")) ||
          (value.startsWith('"') && value.endsWith('"'))) {
        value = value.slice(1, -1);
      }

      // Empty value means this key might have list items below
      if (value === '' || value === '>') {
        if (key === 'tags') {
          result.tags = [];
        }
        continue;
      }

      const parsedValue = parseYamlValue(value);
      result[key] = parsedValue;

      if (key === 'title' && typeof parsedValue === 'string') {
        result.title = parsedValue;
      }
      if (key === 'tags' && Array.isArray(parsedValue)) {
        result.tags = parsedValue as string[];
      }

      continue;
    }

    // If line doesn't match anything expected, it's malformed
    throw new Error(`Unexpected YAML syntax at line ${i + 1}: ${line}`);
  }

  return result;
}

/**
 * Parse a YAML value string into its proper type.
 */
function parseYamlValue(value: string): unknown {
  // Boolean
  if (value === 'true' || value === 'yes') return true;
  if (value === 'false' || value === 'no') return false;
  if (value === 'null' || value === '~') return null;

  // Number
  const num = Number(value);
  if (!isNaN(num) && value !== '' && value.trim() === value) {
    return num;
  }

  // String
  return value;
}