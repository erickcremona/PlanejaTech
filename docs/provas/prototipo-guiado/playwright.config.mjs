import{defineConfig}from'@playwright/test';
export default defineConfig({use:{baseURL:'http://127.0.0.1:4173',locale:'pt-BR',viewport:{width:1487,height:1058},launchOptions:{}},webServer:{command:'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',url:'http://127.0.0.1:4173',reuseExistingServer:false,timeout:15000},testDir:'./tests',reporter:'list'});
