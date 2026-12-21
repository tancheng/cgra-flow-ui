export function createPeConnectionsLayer(root) {
  const group = root
    .append('g')
    .attr('class', 'layer-pe-connections')
    .attr('stroke', '#60a5fa')
    .attr('stroke-width', 2)
    .attr('stroke-opacity', 0.55)
    .attr('fill', 'none')
    .attr('pointer-events', 'none');
  const clampOpacity = (value) =>
    Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;

  // Custom links (possibly between non-adjacent PEs) bow out as a dashed
  // arc so they do not run straight through the PEs in between. The two
  // directions of a bidirectional link bow to opposite sides.
  const pathFor = (d) => {
    if (d.direction !== 'link') {
      return `M${d.x1},${d.y1}L${d.x2},${d.y2}`;
    }
    const dx = d.x2 - d.x1;
    const dy = d.y2 - d.y1;
    const bow = 0.2;
    const cx = (d.x1 + d.x2) / 2 - dy * bow;
    const cy = (d.y1 + d.y2) / 2 + dx * bow;
    return `M${d.x1},${d.y1}Q${cx},${cy} ${d.x2},${d.y2}`;
  };

  const render = (connections = []) => {
    const linkSelection = group.selectAll('path.pe-connection').data(connections, (d) => d.id);

    linkSelection.exit().remove();

    linkSelection
      .enter()
      .append('path')
      .attr('class', 'pe-connection')
      .attr('marker-end', 'url(#pe-arrow)')
      .attr('stroke-linecap', 'round')
      .merge(linkSelection)
      .attr('d', pathFor)
      .attr('stroke-dasharray', (d) => (d.direction === 'link' ? '6 4' : null));
  };

  const handleZoom = () => {};

  const setVisibility = (visible) => {
    group.attr('display', visible ? null : 'none');
  };

  const setOpacity = (value) => {
    group.attr('opacity', clampOpacity(value));
  };

  const destroy = () => {
    group.remove();
  };

  return {
    render,
    handleZoom,
    setVisibility,
    setOpacity,
    destroy
  };
}
