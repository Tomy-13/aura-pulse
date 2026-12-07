import {defineConfig} from '@playwright/test'
export default defineConfig({
  testDir:'./test/browser',timeout:120000,workers:1,
  use:{baseURL:process.env.APP_URL||'http://127.0.0.1:5185',reducedMotion:'reduce',launchOptions:{args:['--enable-unsafe-swiftshader']}},
  projects:[{name:'desktop',use:{viewport:{width:1280,height:800}}},{name:'móvil',use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}}]
})
