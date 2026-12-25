// Ephemeral CI diagnostic configuration: copy into frontend/ as
// playwright.ec03-full.config.mjs. Not a frozen-test/source change.
// Official Chromium channel uses the full Chrome for Testing executable;
// headless:true keeps the test independent of a physical display.
import base from './playwright.config.mjs';
export default {...base,use:{...base.use,channel:'chromium',headless:true}};
