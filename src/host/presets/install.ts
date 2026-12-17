/**
 * The preset installer lives one level up: modules under presets/ may not
 * import the platform registry (index.ts). This path stays the public entry.
 */
export { installPresetPlatforms } from '../install-presets.ts'
