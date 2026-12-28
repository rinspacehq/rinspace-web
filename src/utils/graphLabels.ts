type NodeLabel = { id: string; kind: string; label: string; x: number; y: number; radius: number };

/** Choose captions in graph coordinates, so zooming and panning never reshuffle the labels. */
export function graphLabels(nodes: NodeLabel[], selected: string | undefined, neighbors: Set<string>) {
  const labels = new Map<string, string>();
  const placed: { x: number; y: number; halfWidth: number }[] = [];
  const priority = (node: NodeLabel) =>
    node.id === selected ? 0 : neighbors.has(node.id) ? 1 : node.kind === 'tag' ? 2 : 3;
  for (const node of [...nodes].sort((a, b) => priority(a) - priority(b))) {
    const characters = Array.from(node.label);
    const label = characters.length > 18 ? characters.slice(0, 17).join('') + '…' : node.label;
    const halfWidth = Array.from(label).reduce((w, ch) => w + (ch.charCodeAt(0) < 128 ? 4.5 : 7), 4);
    const y = node.y + node.radius + 10;
    if (node.id !== selected && placed.some((other) =>
      Math.abs(y - other.y) < 19 && Math.abs(node.x - other.x) < halfWidth + other.halfWidth
    )) continue;
    placed.push({ x: node.x, y, halfWidth });
    labels.set(node.id, label);
  }
  return labels;
}
