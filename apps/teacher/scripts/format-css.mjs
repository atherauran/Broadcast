import { readFile, writeFile } from 'node:fs/promises';
import postcss from 'postcss';

// Keep each rule on one line without changing selectors or declaration values.
const path = new URL('../app/globals.css', import.meta.url);
const source = await readFile(path, 'utf8');
const root = postcss.parse(source);

function print(node, depth = 0) {
  const indent = '  '.repeat(depth);
  if (node.type === 'comment') return `${indent}/* ${node.text} */`;
  if (node.type === 'atrule' && !node.nodes) return `${indent}@${node.name}${node.params ? ` ${node.params}` : ''};`;
  const title = node.type === 'atrule' ? `@${node.name}${node.params ? ` ${node.params}` : ''}` : node.selector;
  if (!node.nodes.length) return `${indent}${title} {}`;
  if (node.nodes.every(child => child.type === 'decl')) {
    const declarations = node.nodes.map(decl => `${decl.prop}: ${decl.value}${decl.important ? ' !important' : ''};`);
    return `${indent}${title} { ${declarations.join(' ')} }`;
  }
  return `${indent}${title} {\n${node.nodes.map(child => print(child, depth + 1)).join('\n')}\n${indent}}`;
}

const formatted = root.nodes.map((node, index) => (node.type === 'comment' && index ? '\n' : '') + print(node)).join('\n') + '\n';
// Refuse to write if the parsed stylesheet changes in any way other than formatting.
function structure(node) {
  return {
    type: node.type, name: node.name, params: node.params, selector: node.selector,
    prop: node.prop, value: node.value, important: node.important, text: node.text,
    nodes: node.nodes?.map(structure),
  };
}
if (JSON.stringify(structure(root)) !== JSON.stringify(structure(postcss.parse(formatted)))) {
  throw new Error('Formatting would change the stylesheet');
}
await writeFile(path, formatted);
