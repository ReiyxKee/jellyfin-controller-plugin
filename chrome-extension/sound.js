'use strict';
const site = new URLSearchParams(location.search).get('site') || '';
document.getElementById('site').textContent = site;
document.getElementById('open').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://settings/content/siteDetails?site=' + encodeURIComponent(site) });
});
