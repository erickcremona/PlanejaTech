import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'./tests',timeout:30000,workers:1,retries:0,forbidOnly:true,use:{headless:true,launchOptions:{executablePath:'/usr/bin/chromium',chromiumSandbox:true}}});
