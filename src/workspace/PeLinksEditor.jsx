import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import {
  Box,
  Button,
  FormControlLabel,
  IconButton,
  MenuItem,
  Switch,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import {
  addCustomPeLink,
  buildPeSpatialIndex,
  isBaseNeighbor,
  listCustomLinksForPe
} from './peConnections.js';
import { computeTilePortUsage, finiteDim, MAX_TILE_PORTS } from './tilePorts.js';

const peLabel = (meta) => (meta ? `(${meta.localColumn}, ${meta.localRow})` : '?');

/**
 * Lists and edits the custom links of one PE: links to any other PE of the
 * same CGRA, including non-adjacent ones. A link that would give either end
 * more ports than the architecture allows (maxPortsPerTile, default
 * MAX_TILE_PORTS) cannot be added.
 */
function PeLinksEditor({ architecture, peId, onChange, disabled = false }) {
  const [pending, setPending] = useState({ peId, destinationPeId: '' });
  const [bidirectional, setBidirectional] = useState(true);
  // A destination picked for another PE does not carry over.
  const destinationPeId = pending.peId === peId ? pending.destinationPeId : '';
  const setDestinationPeId = (id) => setPending({ peId, destinationPeId: id });

  const index = useMemo(() => buildPeSpatialIndex(architecture), [architecture]);
  const self = index.peById.get(peId);
  const usage = useMemo(() => computeTilePortUsage(architecture), [architecture]);
  const links = useMemo(
    () => listCustomLinksForPe(peId, architecture?.PEConnections),
    [architecture, peId]
  );

  const candidates = useMemo(() => {
    if (!self) return [];
    return [...index.peById.values()]
      .filter(
        (meta) =>
          meta.cgra === self.cgra &&
          meta.id !== peId &&
          !meta.pe?.disabled &&
          // The base topology already links these both ways.
          !isBaseNeighbor(self, meta)
      )
      .sort((a, b) => a.localRow - b.localRow || a.localColumn - b.localColumn);
  }, [index, self, peId]);

  const destinationValid = candidates.some((meta) => meta.id === destinationPeId);

  // Port usage of both ends if the pending link were added.
  const pendingError = useMemo(() => {
    if (!destinationPeId || !destinationValid) return null;
    // The Neura yaml builds every CGRA with the first CGRA's size, so an end
    // outside it cannot be exported (and has no port usage entry).
    const first = architecture?.CGRAs?.[0] ?? {};
    const rows = finiteDim(first.perCgraRows);
    const columns = finiteDim(first.perCgraColumns);
    const outside = [peId, destinationPeId]
      .map((id) => index.peById.get(id))
      .filter((meta) => meta && ((meta.pe?.x ?? 0) >= columns || (meta.pe?.y ?? 0) >= rows));
    if (outside.length > 0) {
      return outside
        .map(
          (meta) =>
            `Tile ${peLabel(meta)} is outside the ${columns}x${rows} size of the first CGRA, ` +
            'which every CGRA is mapped with.'
        )
        .join(' ');
    }
    const next = addCustomPeLink(architecture, peId, destinationPeId, bidirectional);
    const nextUsage = computeTilePortUsage(architecture, next);
    const over = [peId, destinationPeId]
      .map((id) => ({ id, entry: nextUsage.get(id) }))
      .filter(({ entry }) => entry?.overLimit);
    if (over.length === 0) return null;
    return over
      .map(
        ({ id, entry }) =>
          `Tile ${peLabel(index.peById.get(id))} would need ${entry.count} ports, but a tile has ${entry.limit}.`
      )
      .join(' ');
  }, [architecture, peId, destinationPeId, destinationValid, bidirectional, index]);

  if (!self) return null;
  const own = usage.get(peId);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }} data-testid="pe-links-editor">
      <Typography variant="subtitle2" sx={{ color: 'text.primary' }}>
        Custom Links
      </Typography>
      <Typography
        variant="body2"
        data-testid="pe-port-usage"
        sx={{ color: own?.overLimit ? 'error.main' : 'text.secondary' }}
        title={own?.ports.map((port) => port.name).join(' ')}
      >
        Ports used: {own?.count ?? 0} / {own?.limit ?? MAX_TILE_PORTS} (edge-facing cardinal ports are reserved)
      </Typography>

      {links.map((link) => {
        const outgoing = link.source.peId === peId;
        const other = index.peById.get(outgoing ? link.destination.peId : link.source.peId);
        const arrow = link.bidirectional ? '↔' : outgoing ? '→' : '←';
        return (
          <Box key={link.id} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              {peLabel(self)} {arrow} {peLabel(other)}
            </Typography>
            <Tooltip title="Remove link">
              <span>
                <IconButton
                  size="small"
                  aria-label={`Remove link to ${peLabel(other)}`}
                  disabled={disabled}
                  onClick={() => onChange('customLinks.remove', link.id)}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        );
      })}

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <TextField
          select
          size="small"
          label="Link to PE"
          value={destinationPeId}
          disabled={disabled}
          onChange={(event) => setDestinationPeId(event.target.value)}
          sx={{ minWidth: 120 }}
          inputProps={{ 'data-testid': 'pe-link-destination' }}
        >
          {candidates.map((meta) => (
            <MenuItem key={meta.id} value={meta.id}>
              {peLabel(meta)}
            </MenuItem>
          ))}
        </TextField>
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={bidirectional}
              disabled={disabled}
              onChange={(event) => setBidirectional(event.target.checked)}
            />
          }
          label="Both ways"
        />
        <Button
          size="small"
          variant="outlined"
          data-testid="pe-link-add"
          disabled={disabled || !destinationValid || Boolean(pendingError)}
          onClick={() => {
            onChange('customLinks.add', { destinationPeId, bidirectional });
            setDestinationPeId('');
          }}
        >
          Add
        </Button>
      </Box>
      {pendingError ? (
        <Typography variant="body2" sx={{ color: 'error.main' }} data-testid="pe-link-error">
          {pendingError}
        </Typography>
      ) : null}
    </Box>
  );
}

PeLinksEditor.propTypes = {
  architecture: PropTypes.shape({
    CGRAs: PropTypes.arrayOf(PropTypes.object),
    PEConnections: PropTypes.arrayOf(PropTypes.object)
  }),
  peId: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  disabled: PropTypes.bool
};

export default PeLinksEditor;
