/*
  This file is part of Ultimate Spotify Search.

  Ultimate Spotify Search is free software: you can redistribute it and/or modify
  it under the terms of the GNU General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  Ultimate Spotify Search is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
  GNU General Public License for more details.

  You should have received a copy of the GNU General Public License
  along with Ultimate Spotify Search.  If not, see <http://www.gnu.org/licenses/>.
*/

const WEBSITES = [
  {
    pattern: RegExp(/.*:\/\/(www\.)?youtube\.com\/watch.*/),
    file: "js/youtube.js",
  },
  {
    pattern: RegExp(/.*:\/\/(www\.)?soundcloud\.com.*/),
    file: "js/soundcloud.js",
  },
  { pattern: RegExp(/.*:\/\/.*\.bandcamp\.com.*/), file: "js/bandcamp.js" },
];
const searchOnWeb = (tabId, term) => {
  chrome.tabs.create({ url: "https://open.spotify.com/search/" + term });
};
const searchOnDesktop = (tabId, term) => {
  chrome.tabs.update(tabId, { url: "spotify:search:" + '"' + term + '"' });
};
const searchHandlers = { web: searchOnWeb, desktop: searchOnDesktop };

const getStorageAndSearch = async (tabId, term) => {
  const result = await chrome.storage.local.get("ultimateSpotifyButton");
  const handler = searchHandlers[result.ultimateSpotifyButton];
  handler(tabId, term);
};

// Matches https://open.spotify.com/search/<term> and the localized
// https://open.spotify.com/intl-xx/search/<term> variant.
const SPOTIFY_SEARCH_URL =
  /^https:\/\/open\.spotify\.com\/(?:intl-[a-zA-Z-]+\/)?search\/([^/?#]+)/;

// Tabs currently being redirected, so a second onUpdated event for the
// same navigation (e.g. a title/favicon update firing before the tab is
// actually removed) doesn't try to handle it twice.
const redirectingTabs = new Set();

/*
 * If a tab navigates to an open.spotify.com search URL from outside the
 * extension (a link clicked in another app, a bookmark, etc.) and the
 * "Redirect Web Player Spotify Searches to the Desktop App" option is
 * enabled, hand the search off to the app instead and close the
 * now-unused web player tab.
 */
const redirectExternalSearchToDesktop = async (tabId, url) => {
  const match = url.match(SPOTIFY_SEARCH_URL);
  if (!match || redirectingTabs.has(tabId)) {
    return;
  }

  const result = await chrome.storage.local.get(
    "redirectWebSearchesToDesktop",
  );
  if (result.redirectWebSearchesToDesktop !== true) {
    return;
  }

  // Spotify treats a bare " - " like a NOT/exclude operator, so a term
  // built as "Artist - Title" can return no results in the app. Strip
  // that separator down to a plain space. Hyphens inside words (e.g.
  // "T-Rex") are left alone since they're not surrounded by spaces.
  const term = decodeURIComponent(match[1].replace(/\+/g, " "))
    .replace(/\s+-\s+/g, " ")
    .trim();

  if (!term) {
    return;
  }

  redirectingTabs.add(tabId);
  chrome.tabs.update(tabId, { url: "spotify:search:" + '"' + term + '"' });

  // Give the browser a moment to actually hand off to the spotify: URI
  // before we pull the tab out from under it.
  setTimeout(async () => {
    try {
      await chrome.tabs.remove(tabId);
    } catch {
      // Tab may already be gone (e.g. the user closed it manually).
    } finally {
      redirectingTabs.delete(tabId);
    }
  }, 300);
};

// On install
chrome.runtime.onInstalled.addListener((details) => {
  // Opens the first run page
  if (details.reason == chrome.runtime.OnInstalledReason.UPDATE || details.reason == chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.tabs.create({ url: "firstrun/firstrun.html" });
  }

  // Adds the context menu item
  chrome.contextMenus.create({
    id: "spotisearchcontext",
    title: "Search on Spotify",
    contexts: ["selection"],
  });

  // Sets the default setting for the search target
  if (details.reason == chrome.runtime.OnInstalledReason.INSTALL) {
    chrome.storage.local.set({
      ultimateSpotifyButton: "desktop",
      redirectWebSearchesToDesktop: false,
    });
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  getStorageAndSearch(tab.id, info.selectionText);
});
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  getStorageAndSearch(sender.tab.id, request.terms);
});

// New page load listener
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url) {
    redirectExternalSearchToDesktop(tabId, changeInfo.url);
  }

  for (const website of WEBSITES) {
    if (website.pattern.test(tab.url)) {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["js/lib/jquery.min.js", "js/common.js", website.file],
      });
      break;
    }
  }
});
