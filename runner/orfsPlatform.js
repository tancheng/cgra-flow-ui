/**
 * OpenROAD-flow-scripts platform selection shared by the synthesis and layout executors.
 *
 * The Docker image ships a CgraTemplateRTL design config for each supported platform
 * under /opt/orfs-flow/designs/<platform>/CgraTemplateRTL/ (see cgra-flow-docker/Dockerfile.openroad).
 *
 * nangate45 is the default: its detailed route fits comfortably on a laptop (a 2x2 CGRA
 * peaks around 6 GB), whereas asap7 detailed route needs >32 GB even for small designs.
 */
export const ORFS_PLATFORMS = ['nangate45', 'asap7', 'sky130hd'];
export const DEFAULT_ORFS_PLATFORM = 'nangate45';

/**
 * @param {unknown} requested - job.info.platform from the UI (may be missing or invalid)
 * @returns {string} a supported ORFS platform name
 */
export function resolveOrfsPlatform(requested) {
  if (typeof requested === 'string' && ORFS_PLATFORMS.includes(requested)) return requested;
  if (requested) {
    console.warn(`  ⚠️  Unsupported platform "${requested}", falling back to ${DEFAULT_ORFS_PLATFORM}`);
  }
  return DEFAULT_ORFS_PLATFORM;
}
