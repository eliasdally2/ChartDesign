/**
 * The sample chart ("Insulin response") that the browser tests edit. A first
 * visit opens the Start screen on a blank chart, so the tests that start from
 * the sample chart save it first. A unit test keeps sample-chart.json equal to
 * the app's sample chart.
 */
const SAMPLE = require('./sample-chart.json');

const CHART_KEY = 'chartdesign:chart:v1';

/**
 * Clears this browser's storage, saves the sample chart (or the chart given)
 * and any other entries (a key, a tab), and loads the app again with it. The
 * texts are in sentence case, as the sample is, unless the entries say
 * otherwise ('chartdesign.case': '' for Title Case, the app's default).
 */
async function startWithSample(page, more = {}, chart = SAMPLE) {
  const entries = { 'chartdesign.case': 'sentence', ...more };
  await page.evaluate(
    ([key, chart, more]) => {
      localStorage.clear();
      localStorage.setItem(key, JSON.stringify(chart));
      for (const [k, v] of Object.entries(more)) localStorage.setItem(k, v);
      // Until the reload, the app's own saves (a moment after it loads, and as the page goes away) would write its
      // blank chart over the one put in here: this page writes nothing more under that key.
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k !== key) set.call(this, k, v);
      };
    },
    [CHART_KEY, chart, entries],
  );
  await page.reload();
  await page.waitForSelector('.chart-svg [data-box]');
}

module.exports = { SAMPLE, CHART_KEY, startWithSample };
