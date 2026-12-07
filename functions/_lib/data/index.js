// The one place that decides where orders and the catalogue live.
// Pages variable DATA_STORE = "d1" -> the Cloudflare D1 database (./d1.js); anything else -> the
// Google Apps Script (./apps-script.js), which stays the default until the switch-over.
import { createStore as appsScriptStore } from './apps-script.js';
import { createStore as d1Store } from './d1.js';

export function createStore(env) {
  return env.DATA_STORE === 'd1' ? d1Store(env) : appsScriptStore(env);
}
