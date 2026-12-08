"use strict";

// Only use ordinary web links from external place and photo services.
function parseWebUrl(value) {
  if (typeof value !== "string" || !value) return null;

  let url;
  try {
    url = new URL(value);
  } catch (error) {
    // A malformed link should leave the place visible without a website.
    if (error instanceof TypeError) return null;
    throw error;
  }
  return url.protocol === "https:" || url.protocol === "http:" ? url : null;
}

if (typeof module !== "undefined") module.exports = parseWebUrl;
