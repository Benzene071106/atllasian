import { build } from 'vite';
import { tourBuild } from './launch-tour-build.mjs';

await build(tourBuild);
