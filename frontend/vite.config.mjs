import {defineConfig} from 'vite';
import {releaseVersion} from '../packaging/releases/version.mjs';
export default defineConfig({define:{__PLANEJA_VERSION__:JSON.stringify(releaseVersion(process.env.GITHUB_RUN_NUMBER).name)},server:{host:'127.0.0.1'},build:{manifest:true}});
