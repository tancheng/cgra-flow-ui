import { Fragment, useMemo, useState } from 'react';
import {
  Box,
  Divider,
  FormControlLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Switch,
  TextField,
  Tooltip,
  Typography
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { PROPERTY_SCHEMAS, PROPERTY_TITLES } from './propertySchemas';
import { deriveOutgoingLinksForPe } from './peConnections.js';
import PeLinksEditor from './PeLinksEditor.jsx';

const getValueAtPath = (object, keyPath) => {
  if (!object || !keyPath) return undefined;
  return keyPath.split('.').reduce((current, key) => {
    if (current == null) return undefined;
    return current[key];
  }, object);
};

function PropertyInspector({ architecture, selection, onPropertyChange, disabled = false }) {
  // Track collapsed sections - start with all expanded
  const [collapsedSections, setCollapsedSections] = useState(new Set());

  const toggleSection = (section) => {
    setCollapsedSections((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(section)) {
        newSet.delete(section);
      } else {
        newSet.add(section);
      }
      return newSet;
    });
  };

  const { entity, schema, target, title, description, emptyMessage } = useMemo(() => {
    if (!architecture) {
      return {
        entity: null,
        schema: null,
        target: null,
        title: PROPERTY_TITLES.device,
        description: null,
        emptyMessage: 'No architecture data available.'
      };
    }

    if (!selection) {
      return {
        entity: architecture,
        schema: PROPERTY_SCHEMAS.device,
        target: { type: 'device', id: architecture.id },
        title: PROPERTY_TITLES.device,
        description: 'Configure the device-wide fabric characteristics.',
        emptyMessage: null
      };
    }

    if (selection.type === 'cgra') {
      const found = architecture.CGRAs.find((cgra) => cgra.id === selection.id);
      if (!found) {
        return {
          entity: null,
          schema: null,
          target: null,
          title: PROPERTY_TITLES.cgra,
          description: null,
          emptyMessage: 'The selected CGRA is no longer part of the device.'
        };
      }

      return {
        entity: found,
        schema: PROPERTY_SCHEMAS.cgra,
        target: selection,
        title: PROPERTY_TITLES.cgra,
        description: 'Adjust parameters for the selected CGRA tile.',
        emptyMessage: null
      };
    }

    if (selection.type === 'pe') {
      const parent = architecture.CGRAs.find((cgra) => cgra.id === selection.cgraId);
      const found = parent?.PEs.find((pe) => pe.id === selection.id);
      if (!found) {
        return {
          entity: null,
          schema: null,
          target: null,
          title: PROPERTY_TITLES.pe,
          description: null,
          emptyMessage: 'The selected PE is no longer part of the device.'
        };
      }

      const outgoingLinks = deriveOutgoingLinksForPe(
        found?.id,
        architecture?.PEConnections
      );

      return {
        entity: { ...found, outgoingLinks },
        schema: PROPERTY_SCHEMAS.pe,
        target: selection,
        title: PROPERTY_TITLES.pe,
        description: 'Model the processing element capabilities and connectivity.',
        emptyMessage: null
      };
    }

    return {
      entity: null,
      schema: null,
      target: null,
      title: PROPERTY_TITLES.device,
      description: null,
      emptyMessage: 'Select an item in the canvas to see its properties.'
    };
  }, [architecture, selection]);

  const handleTextOrNumberChange = (property) => (event) => {
    const { value } = event.target;
    if (!target || !property.mutable) return;

    if (property.type === 'number') {
      if (value === '') {
        onPropertyChange(target, property.key, null);
        return;
      }

      const numericValue = Number(value);
      if (Number.isNaN(numericValue)) return;

      let clampedValue = numericValue;
      if (typeof property.min === 'number') {
        clampedValue = Math.max(property.min, clampedValue);
      }
      if (typeof property.max === 'number') {
        clampedValue = Math.min(property.max, clampedValue);
      }

      onPropertyChange(target, property.key, clampedValue);
      return;
    }

    onPropertyChange(target, property.key, value);
  };

  const handleBooleanChange = (property) => (event) => {
    if (!target || !property.mutable) return;
    onPropertyChange(target, property.key, event.target.checked);
  };

  const handleStepNumberChange = (property, delta) => () => {
    if (!target || !property.mutable || disabled) return;
    const step = typeof property.step === 'number' && property.step > 0 ? property.step : 1;
    const rawCurrent = getValueAtPath(entity, property.key);
    const base =
      typeof rawCurrent === 'number' && !Number.isNaN(rawCurrent)
        ? rawCurrent
        : typeof property.min === 'number'
          ? property.min
          : 0;
    let nextValue = base + delta * step;
    if (typeof property.min === 'number') {
      nextValue = Math.max(property.min, nextValue);
    }
    if (typeof property.max === 'number') {
      nextValue = Math.min(property.max, nextValue);
    }
    if (nextValue !== rawCurrent) {
      onPropertyChange(target, property.key, nextValue);
    }
  };

  const evaluateProperty = (property) => {
    const dependencyMet = property.disabledWhen
      ? (() => {
          const dependencyValue = getValueAtPath(entity, property.disabledWhen.key);
          if (Object.prototype.hasOwnProperty.call(property.disabledWhen, 'equals')) {
            return dependencyValue === property.disabledWhen.equals;
          }
          return Boolean(dependencyValue);
        })()
      : false;

    const isDisabled = disabled || property.mutable === false || dependencyMet;
    const value = getValueAtPath(entity, property.key);

    return { isDisabled, value };
  };

  if (!entity || !schema) {
    return (
      <Box
        sx={{
          height: '100%',
          p: { xs: 1.5, md: 2.5 },
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
          borderRadius: 1,
          bgcolor: 'rgba(148,163,184,0.08)',
          color: 'text.secondary'
        }}
      >
        <Typography variant="subtitle1" color="text.primary">
          {title}
        </Typography>
        <Typography variant="body2">{emptyMessage}</Typography>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        height: '100%',
        p: { xs: 1.5, md: 2.5 },
        display: 'flex',
        flexDirection: 'column',
        gap: { xs: 1.25, md: 2 },
        borderRadius: 1,
        bgcolor: 'rgba(148,163,184,0.08)',
        color: 'text.secondary',
        overflow: 'auto'
      }}
    >
      <Typography variant="subtitle1" color="text.primary">
        {title}
      </Typography>
      {description ? (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {description}
        </Typography>
      ) : null}
      <Divider flexItem sx={{ borderColor: 'rgba(148,163,184,0.3)' }} />
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: 'minmax(112px, 0.85fr) minmax(136px, 1fr)',
            sm: 'minmax(140px, 0.65fr) 1fr'
          },
          rowGap: 1.25,
          columnGap: { xs: 1.25, sm: 2 },
          alignItems: 'center'
        }}
      >
        {(() => {
          const rows = [];
          let currentSection = null;
          const processedSectionToggleGroups = new Set();

          // Group properties by section and toggleGroup
          const getSectionToggleKey = (section, toggleGroup) => `${section || ''}::${toggleGroup}`;

          // Build a map of section+toggleGroup -> properties
          const sectionToggleGroupMap = schema.reduce((accumulator, property) => {
            if (property.toggleGroup) {
              const key = getSectionToggleKey(property.section, property.toggleGroup);
              if (!accumulator.has(key)) {
                accumulator.set(key, []);
              }
              accumulator.get(key).push(property);
            }
            return accumulator;
          }, new Map());

          // Track which sections have collapsible content
          const collapsibleSections = new Set(
            schema.filter((p) => p.collapsible && p.section).map((p) => p.section)
          );

          schema.forEach((property) => {
            if (property.section && property.section !== currentSection) {
              currentSection = property.section;
              const isCollapsible = collapsibleSections.has(property.section);
              const isCollapsed = collapsedSections.has(property.section);

              rows.push(
                <Box
                  key={`section-${property.section}`}
                  sx={{
                    gridColumn: '1 / -1',
                    display: 'flex',
                    alignItems: 'center',
                    mt: rows.length > 0 ? 1 : 0,
                    cursor: isCollapsible ? 'pointer' : 'default',
                    userSelect: 'none',
                    '&:hover': isCollapsible ? {
                      bgcolor: 'rgba(148,163,184,0.1)',
                      borderRadius: 1
                    } : {},
                    '&:focus-visible': isCollapsible ? {
                      outline: '2px solid',
                      outlineColor: 'primary.main',
                      outlineOffset: 2,
                      borderRadius: 1
                    } : {}
                  }}
                  role={isCollapsible ? 'button' : undefined}
                  tabIndex={isCollapsible ? 0 : undefined}
                  onClick={isCollapsible ? () => toggleSection(property.section) : undefined}
                  onKeyDown={
                    isCollapsible
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            toggleSection(property.section);
                          }
                        }
                      : undefined
                  }
                >
                  {isCollapsible && (
                    <IconButton
                      size="small"
                      sx={{ p: 0, mr: 0.5 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSection(property.section);
                      }}
                    >
                      {isCollapsed ? (
                        <ChevronRightIcon fontSize="small" />
                      ) : (
                        <ExpandMoreIcon fontSize="small" />
                      )}
                    </IconButton>
                  )}
                  <Typography
                    variant="caption"
                    sx={{
                      textTransform: 'uppercase',
                      letterSpacing: 1,
                      fontWeight: 600,
                      color: 'text.secondary'
                    }}
                  >
                    {property.section}
                  </Typography>
                </Box>
              );
            }

            // Skip rendering content if section is collapsed
            if (property.collapsible && collapsedSections.has(property.section)) {
              return;
            }

            if (property.toggleGroup) {
              const sectionToggleKey = getSectionToggleKey(property.section, property.toggleGroup);
              if (processedSectionToggleGroups.has(sectionToggleKey)) {
                return;
              }

              processedSectionToggleGroups.add(sectionToggleKey);
              const groupProperties = sectionToggleGroupMap.get(sectionToggleKey) ?? [];

              // Skip if all properties in this group are in a collapsed section
              if (groupProperties.every((p) => p.collapsible && collapsedSections.has(p.section))) {
                return;
              }

              rows.push(
                <Box
                  key={`group-${sectionToggleKey}`}
                  sx={{
                    gridColumn: '1 / -1',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1
                  }}
                >
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: 1
                    }}
                  >
                    {groupProperties.map((groupProperty) => {
                      const { isDisabled: groupDisabled, value: groupValue } =
                        evaluateProperty(groupProperty);

                      return (
                        <Tooltip
                          key={groupProperty.key}
                          title={groupProperty.sublabel ? `Instructions: ${groupProperty.sublabel}` : ''}
                          placement="top"
                          arrow
                        >
                          <Box sx={{ width: 'fit-content' }}>
                            <FormControlLabel
                              control={
                                <Switch
                                  checked={Boolean(groupValue)}
                                  onChange={handleBooleanChange(groupProperty)}
                                  color="primary"
                                  disabled={groupDisabled}
                                  size="small"
                                />
                              }
                              label={
                                <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                                  <Typography
                                    variant="body2"
                                    sx={{
                                      color: groupDisabled ? 'text.disabled' : 'text.secondary',
                                      fontWeight: 500
                                    }}
                                  >
                                    {groupProperty.label}
                                  </Typography>
                                  {groupProperty.sublabel && (
                                    <Typography
                                      variant="caption"
                                      sx={{
                                        color: groupDisabled ? 'text.disabled' : 'text.secondary',
                                        opacity: 0.7,
                                        fontSize: '0.7rem',
                                        lineHeight: 1.2
                                      }}
                                    >
                                      {groupProperty.sublabel}
                                    </Typography>
                                  )}
                                </Box>
                              }
                              sx={{
                                m: 0,
                                alignItems: 'flex-start',
                                '& .MuiSwitch-root': { mt: 0.5 }
                              }}
                            />
                          </Box>
                        </Tooltip>
                      );
                    })}
                  </Box>
                </Box>
              );

              return;
            }

            const { isDisabled, value } = evaluateProperty(property);
            const testId = `property-${property.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
            const commonProps = {
              fullWidth: true,
              size: 'small',
              disabled: isDisabled
            };

            let input = null;

            if (property.type === 'select') {
              input = (
                <TextField
                  {...commonProps}
                  select
                  value={value ?? ''}
                  onChange={handleTextOrNumberChange(property)}
                  inputProps={{ 'data-testid': testId }}
                >
                  {property.options.map((option) => (
                    <MenuItem key={option} value={option}>
                      {option}
                    </MenuItem>
                  ))}
                </TextField>
              );
            } else if (property.type === 'boolean') {
              input = (
                <Switch
                  checked={Boolean(value)}
                  onChange={handleBooleanChange(property)}
                  color="primary"
                  disabled={isDisabled}
                  size="small"
                  inputProps={{ 'data-testid': testId }}
                />
              );
            } else if (property.type === 'number') {
              const numericVal = typeof value === 'number' && !Number.isNaN(value) ? value : null;
              const atMin =
                typeof property.min === 'number' && numericVal !== null && numericVal <= property.min;
              const atMax =
                typeof property.max === 'number' && numericVal !== null && numericVal >= property.max;

              input = (
                <TextField
                  {...commonProps}
                  type="number"
                  value={value ?? ''}
                  onChange={handleTextOrNumberChange(property)}
                  inputProps={{
                    min: property.min,
                    max: property.max,
                    step: property.step,
                    inputMode: 'numeric',
                    'data-testid': testId
                  }}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start" sx={{ mr: 0.25 }}>
                        <IconButton
                          size="small"
                          edge="start"
                          disabled={isDisabled || atMin}
                          onClick={handleStepNumberChange(property, -1)}
                          aria-label={`Decrease ${property.label}`}
                          data-testid={`${testId}-decrement`}
                          sx={{
                            p: 0.4,
                            borderRadius: 1,
                            color: 'text.primary',
                            border: '1px solid rgba(148,163,184,0.3)',
                            '&:hover': { bgcolor: 'rgba(148,163,184,0.16)' }
                          }}
                        >
                          <RemoveIcon sx={{ fontSize: 15 }} />
                        </IconButton>
                      </InputAdornment>
                    ),
                    endAdornment: (
                      <InputAdornment position="end" sx={{ ml: 0.25 }}>
                        <IconButton
                          size="small"
                          edge="end"
                          disabled={isDisabled || atMax}
                          onClick={handleStepNumberChange(property, 1)}
                          aria-label={`Increase ${property.label}`}
                          data-testid={`${testId}-increment`}
                          sx={{
                            p: 0.4,
                            borderRadius: 1,
                            color: 'text.primary',
                            border: '1px solid rgba(148,163,184,0.3)',
                            '&:hover': { bgcolor: 'rgba(148,163,184,0.16)' }
                          }}
                        >
                          <AddIcon sx={{ fontSize: 15 }} />
                        </IconButton>
                      </InputAdornment>
                    )
                  }}
                  sx={{
                    '& .MuiOutlinedInput-root': {
                      px: 1
                    },
                    '& input[type=number]': {
                      textAlign: 'center',
                      MozAppearance: 'textfield',
                      px: 0.5
                    },
                    '& input[type=number]::-webkit-inner-spin-button, & input[type=number]::-webkit-outer-spin-button': {
                      WebkitAppearance: 'none',
                      margin: 0,
                      display: 'none'
                    }
                  }}
                />
              );
            } else {
              input = (
                <TextField
                  {...commonProps}
                  type="text"
                  value={value ?? ''}
                  onChange={handleTextOrNumberChange(property)}
                  inputProps={{
                    'data-testid': testId
                  }}
                  multiline={property.multiline}
                  minRows={property.multiline ? 3 : undefined}
                />
              );
            }

            rows.push(
              <Fragment key={property.key}>
                <Typography
                  variant="body2"
                  sx={{ color: isDisabled ? 'text.disabled' : 'text.secondary' }}
                >
                  {property.label}
                </Typography>
                <Box sx={{ opacity: isDisabled ? 0.6 : 1 }}>{input}</Box>
              </Fragment>
            );
          });

          return rows;
        })()}
      </Box>
      {target?.type === 'pe' ? (
        <>
          <Divider flexItem sx={{ borderColor: 'rgba(148,163,184,0.3)' }} />
          <PeLinksEditor
            architecture={architecture}
            peId={target.id}
            disabled={disabled || Boolean(entity?.disabled)}
            onChange={(key, value) => onPropertyChange(target, key, value)}
          />
        </>
      ) : null}
    </Box>
  );
}

export default PropertyInspector;
