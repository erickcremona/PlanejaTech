import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'./tests',testMatch:['prospective-c01-reload-recovery.spec.mjs'],timeout:15000,workers:1,retries:0,forbidOnly:true,outputDir:process.env.PLANEJA_BROWSER_RESULTS,use:{headless:true,launchOptions:{executablePath:process.env.PLANEJA_BROWSER_EXEC,chromiumSandbox:true},screenshot:'only-on-failure'}});
